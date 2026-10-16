import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";

const execute = promisify(execFile);

it("scopes every journey command and cleanup to a fresh disposable Compose project", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mappy-journey-test-"));
  const log = join(directory, "docker-calls");
  const binaries = {
    docker: `#!/bin/bash
printf '%s\\n' "$*" >> "$JOURNEY_TEST_LOG"
if [[ "$*" == *"ps -q db"* && "$*" =~ --project-name[[:space:]](mappy-job-journey-[0-9]+-[0-9]+) ]]; then
  echo "\${BASH_REMATCH[1]}-db-1"
fi
if [[ "$1" == "inspect" ]]; then
  if [[ "$JOURNEY_TEST_PUBLIC_DB" == "true" ]]; then
    echo '{"5432/tcp":[{"HostIp":"127.0.0.1","HostPort":"5432"}]}'
  else
    echo '{"5432/tcp":null}'
  fi
fi
if [[ "$*" == *"exec -T app sh -c"* ]]; then echo 1; fi
if [[ "$*" == *"exec -T app node dist/server/commands/ingest-fixture-demo.js"* ]]; then
  echo 'OFFLINE_FIXTURE_DEMO: ingested; accepted=3'
fi
`,
    curl: `#!/bin/bash
if [[ "$*" == *"evil.com"* || "$*" == *"malicious.org"* ]]; then
  printf 403
elif [[ "$*" == *"-o /dev/null"* ]]; then
  printf 200
elif [[ "$*" == *"/api/readiness"* ]]; then
  printf '%s' '{"checks":[{"name":"database","status":"ready"},{"name":"schema","status":"ready"},{"name":"source-registry","status":"ready"}]}'
elif [[ "$*" == *"/api/opportunities"* ]]; then
  printf '%s' '{"items":[],"nextCursor":null}'
elif [[ "$*" == *"/api/fixture-preview"* ]]; then
  printf '%s' '{"items":[{"source":{"key":"fixture"},"title":"Synthetic one"},{"source":{"key":"fixture"},"title":"Synthetic two"},{"source":{"key":"fixture"},"title":"Synthetic three"}]}'
else
  printf 'France Job Map'
fi
`,
    nc: "#!/bin/bash\nexit 0\n",
    sleep: "#!/bin/bash\nexit 0\n",
  };
  try {
    for (const [name, content] of Object.entries(binaries)) {
      await writeFile(join(directory, name), content, { mode: 0o755 });
    }
    const script = resolve("scripts/owner-journey.sh");
    const environment = {
      ...process.env,
      PATH: `${directory}:${process.env.PATH ?? ""}`,
      JOURNEY_TEST_LOG: log,
      COMPOSE_PROJECT_NAME: "owner-stack",
      JOURNEY_PROJECT: "owner-stack",
    };
    await execute("bash", [script], { env: environment });
    await execute("bash", [script], { env: environment });
    const calls = (await readFile(log, "utf8")).trim().split("\n");
    const composeCalls = calls.filter(call => call.startsWith("compose "));
    const inspectCalls = calls.filter(call => call.startsWith("inspect "));
    const projects = new Set<string>();
    for (const call of composeCalls) {
      const project = call.match(/^compose --env-file \/dev\/null --project-name (mappy-job-journey-\d+-\d+) --file /)?.[1];
      expect(project).toBeDefined();
      if (project) projects.add(project);
      expect(call).not.toContain("owner-stack");
      expect(call).toContain(resolve("docker-compose.yml"));
    }
    expect(projects.size).toBe(2);
    expect(inspectCalls).toHaveLength(2);
    for (const call of inspectCalls) expect([...projects].some(project => call.endsWith(`${project}-db-1`))).toBe(true);
    expect(calls).toHaveLength(composeCalls.length + inspectCalls.length);
    expect(calls.filter((call) => call.includes("down -v --remove-orphans")).length).toBe(4);
    await expect(execute("bash", [script], { env: { ...environment, JOURNEY_TEST_PUBLIC_DB: "true" } }))
      .rejects.toThrow("proof database publishes a host port");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it("keeps Docker build context deny-by-default with explicit secret exclusions", async () => {
  const rules = (await readFile(resolve(".dockerignore"), "utf8")).split("\n")
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  expect(rules[0]).toBe("**");
  expect(rules.filter((rule) => rule.startsWith("!"))).toEqual([
    "!package.json", "!pnpm-lock.yaml", "!pnpm-workspace.yaml", "!tsconfig.json",
    "!tsconfig.server.json", "!vite.config.ts", "!src/", "!src/**", "!scripts/",
    "!scripts/entrypoint.sh",
  ]);
  for (const secret of ["**/.env", "**/.env.*", "**/secrets/**", "**/*.pem", "**/*.key", "**/*.dump", "**/backups/**"]) {
    expect(rules.indexOf(secret)).toBeGreaterThan(rules.indexOf("!src/**"));
  }
});
