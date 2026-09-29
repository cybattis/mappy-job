import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";

const execute = promisify(execFile);
const runEntrypoint = async (environment: Record<string, string>) => {
  const directory = await mkdtemp(join(tmpdir(), "mappy-startup-test-"));
  const log = join(directory, "calls");
  try {
    await writeFile(log, "");
    const binaries = {
      sleep: "#!/bin/sh\nprintf 'sleep\\n' >> \"$STARTUP_TEST_LOG\"\n",
      node: `#!/bin/sh
if [ "$1" = 'dist/server/commands/probe-database.js' ]; then
  printf 'probe\\n' >> "$STARTUP_TEST_LOG"
  if [ "$PROBE_BLOCK" = 1 ]; then /bin/sleep 10; fi
  count=$(grep -c '^probe$' "$STARTUP_TEST_LOG")
  if [ "$count" -ge "$READY_AFTER" ]; then exit 0; fi
  echo 'password=upstream-secret' >&2
  exit 1
fi
printf '%s\\n' "$*" >> "$STARTUP_TEST_LOG"
if [ "$1" = 'dist/server/commands/migrate.js' ]; then
  if [ "$MIGRATION_BLOCK" = 1 ]; then /bin/sleep 10; fi
  exit "$MIGRATION_STATUS"
fi
`,
    };
    for (const [name, content] of Object.entries(binaries)) {
      await writeFile(join(directory, name), content, { mode: 0o755 });
    }
    const result = await execute("sh", [resolve("scripts/entrypoint.sh")], {
      timeout: 5000,
      env: {
        ...process.env,
        PATH: `${directory}:${process.env.PATH ?? ""}`,
        DATABASE_URL: "postgres://owner:upstream-secret@localhost/db",
        DATABASE_STARTUP_ATTEMPTS: "3",
        MIGRATION_STARTUP_TIMEOUT_SECONDS: "1",
        MIGRATION_BLOCK: "0",
        PROBE_BLOCK: "0",
        STARTUP_TEST_LOG: log,
        READY_AFTER: "99",
        MIGRATION_STATUS: "0",
        ...environment,
      },
    });
    return { ...result, calls: (await readFile(log, "utf8")).trim().split("\n") };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

it("allows Compose app startup without waiting indefinitely for database health", async () => {
  const compose = await readFile(resolve("docker-compose.yml"), "utf8");
  expect(compose).toContain("condition: service_started");
  expect(compose).not.toContain("condition: service_healthy");
  expect(compose).toContain("DATABASE_STARTUP_ATTEMPTS: ${DATABASE_STARTUP_ATTEMPTS:-30}");
});

it("stops database polling at the configured bound and serves diagnostics without migrating", async () => {
  const result = await runEntrypoint({});
  expect(result.calls).toEqual(["probe", "sleep", "probe", "sleep", "probe", "dist/server/main.js"]);
  expect(result.stdout).toContain("Database unavailable. Skipping migrations");
  expect(result.stdout + result.stderr).not.toContain("upstream-secret");
});

it("migrates only after database recovery within the polling bound", async () => {
  const result = await runEntrypoint({ READY_AFTER: "2" });
  expect(result.calls).toEqual(["probe", "sleep", "probe", "dist/server/commands/migrate.js", "dist/server/main.js"]);
  expect(result.stdout).toContain("Database is ready");
});

it("keeps diagnostics available when migrations fail", async () => {
  const result = await runEntrypoint({ READY_AFTER: "1", MIGRATION_STATUS: "1" });
  expect(result.calls).toEqual(["probe", "dist/server/commands/migrate.js", "dist/server/main.js"]);
  expect(result.stdout).toContain("Migrations failed");
});

it("terminates a stalled probe and still starts diagnostics", async () => {
  const result = await runEntrypoint({ DATABASE_STARTUP_ATTEMPTS: "1", PROBE_BLOCK: "1" });
  expect(result.calls).toEqual(["probe", "dist/server/main.js"]);
  expect(result.stdout).toContain("Database unavailable");
});

it("terminates a stalled migration and still starts diagnostics", async () => {
  const result = await runEntrypoint({ READY_AFTER: "1", MIGRATION_BLOCK: "1" });
  expect(result.calls).toEqual(["probe", "dist/server/commands/migrate.js", "dist/server/main.js"]);
  expect(result.stdout).toContain("Migrations failed or timed out");
});

it("keeps database credentials out of the shell probe invocation", async () => {
  const script = await readFile(resolve("scripts/entrypoint.sh"), "utf8");
  expect(script).not.toContain(' -d "$DATABASE_URL"');
  const result = await runEntrypoint({ READY_AFTER: "1" });
  expect(result.calls.join("\n") + result.stdout + result.stderr).not.toContain("upstream-secret");
});

it("does not poll or migrate without a database URL", async () => {
  const result = await runEntrypoint({ DATABASE_URL: "" });
  expect(result.calls).toEqual(["dist/server/main.js"]);
});

it("rejects invalid migration deadlines before launching subprocesses", async () => {
  for (const value of ["0", "-1", "1.5", "3601", "01", " 2", "no", "99999999999999999999"]) {
    await expect(runEntrypoint({ MIGRATION_STARTUP_TIMEOUT_SECONDS: value }))
      .rejects.toThrow("MIGRATION_STARTUP_TIMEOUT_SECONDS must be an integer from 1 to 3600");
  }
});

it("rejects invalid startup bounds instead of looping indefinitely", async () => {
  for (const attempts of ["0", "-1", "1.5", "no", "301", "01", " 2", "2;exit", "99999999999999999999"]) {
    await expect(runEntrypoint({ DATABASE_STARTUP_ATTEMPTS: attempts }))
      .rejects.toThrow("DATABASE_STARTUP_ATTEMPTS must be an integer from 1 to 300");
  }
});
