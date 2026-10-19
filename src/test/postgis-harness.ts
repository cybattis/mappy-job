import { execFile } from "node:child_process";
import { promisify } from "node:util";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";

const execFileAsync = promisify(execFile);

const selectHostPort = (): Promise<number> => new Promise((resolve, reject) => {
  const server = createServer();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    if (address === null || typeof address === "string") {
      server.close();
      reject(new Error("Could not select isolated database port"));
      return;
    }
    server.close((error) => error ? reject(error) : resolve(address.port));
  });
});

const waitForDatabase = async (connectionString: string): Promise<void> => {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const client = new pg.Client({ connectionString, connectionTimeoutMillis: 1000,
      statement_timeout: 1000, query_timeout: 1500 });
    try {
      await client.connect();
      await client.query("select 1");
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    } finally { await client.end().catch(() => undefined); }
  }
  throw new Error("Isolated PostGIS failed to accept connections within timeout");
};

export interface IsolatedDatabase {
  containerId: string;
  connectionString: string;
  createBackup: (databaseUrl: string, backupDir: string) => Promise<string>;
  verifyBackup: (filePath: string) => Promise<void>;
  restoreBackup: (filePath: string) => Promise<string>;
  restart: () => Promise<void>;
  stop: () => Promise<void>;
}

export const startIsolatedPostgis = async (
  image: string = "postgis/postgis:16-3.4-alpine",
  options: { storageDirectory?: string } = {},
): Promise<IsolatedDatabase> => {
  const containerName = `test-postgis-${randomUUID()}`;
  const selectedPort = await selectHostPort();
  // Large opt-in proofs can use workspace disk instead of Docker's small root
  // partition. Always create a fresh child; never adopt an existing data dir.
  const dataDirectory = options.storageDirectory
    ? await fs.mkdtemp(path.join(options.storageDirectory, "postgis-data-")) : undefined;

  const { stdout: containerIdRaw } = await execFileAsync("docker", [
    "run",
    "-d",
    "--rm",
    "--name",
    containerName,
    "--shm-size=256m",
    "-e",
    "POSTGRES_USER=test_user",
    "-e",
    "POSTGRES_PASSWORD=test_password",
    "-e",
    "POSTGRES_DB=test_mappy_job",
    "-p",
    `127.0.0.1:${selectedPort}:5432`,
    ...(dataDirectory ? ["--mount", `type=bind,source=${dataDirectory},target=/var/lib/postgresql/data`] : []),
    image,
  ]);

  const containerId = containerIdRaw.trim();

  const stop = async () => {
    try {
      await execFileAsync("docker", ["stop", "-t", "2", containerId]);
    } catch (error) {
      // A stop error is harmless only when our container is actually gone.
      // Never remove a mounted data directory while PostgreSQL may use it.
      const { stdout } = await execFileAsync("docker", ["ps", "--filter", `id=${containerId}`, "--format", "{{.ID}}"]);
      if (stdout.trim()) throw error;
    }
    if (dataDirectory) {
      // The server owns UID-restricted files. Clean only our newly-created
      // mount through a disposable root helper, after stopping PostgreSQL.
      await execFileAsync("docker", ["run", "--rm", "--network", "none", "--read-only", "--entrypoint", "sh",
        "--mount", `type=bind,source=${dataDirectory},target=/cleanup`, image,
        "-c", "find /cleanup -mindepth 1 -delete"]);
      await fs.rmdir(dataDirectory);
    }
  };

  try {
    const { stdout: portOutput } = await execFileAsync("docker", [
      "port",
      containerId,
      "5432/tcp",
    ]);
    const match = portOutput.trim().match(/:(\d+)$/);
    if (!match || !match[1]) {
      throw new Error(`Failed to determine host port from docker port output: ${portOutput}`);
    }
    const hostPort = match[1];

    const connectionString = `postgres://test_user:test_password@127.0.0.1:${hostPort}/test_mappy_job`;
    await waitForDatabase(connectionString);

    const createBackup = async (_databaseUrl: string, backupDir: string): Promise<string> => {
      await fs.mkdir(backupDir, { recursive: true });
      const fileName = `backup-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID()}.dump`;
      const hostPath = path.join(backupDir, fileName);
      const containerPath = `/tmp/${fileName}`;
      await execFileAsync("docker", [
        "exec",
        containerId,
        "pg_dump",
        "-Fc",
        "-U",
        "test_user",
        "-d",
        "test_mappy_job",
        "-f",
        containerPath,
      ]);
      await execFileAsync("docker", ["cp", `${containerId}:${containerPath}`, hostPath]);
      await execFileAsync("docker", ["exec", containerId, "rm", "-f", containerPath]);
      return hostPath;
    };

    const verifyBackup = async (filePath: string): Promise<void> => {
      const containerPath = `/tmp/verify-${path.basename(filePath)}`;
      await execFileAsync("docker", ["cp", filePath, `${containerId}:${containerPath}`]);
      try {
        await execFileAsync("docker", ["exec", containerId, "pg_restore", "-l", containerPath]);
      } finally {
        await execFileAsync("docker", ["exec", containerId, "rm", "-f", containerPath]);
      }
    };

    const restoreBackup = async (filePath: string): Promise<string> => {
      const databaseName = `restore_${randomUUID().replaceAll("-", "")}`;
      const containerPath = `/tmp/${databaseName}.dump`;
      await execFileAsync("docker", ["exec", containerId, "createdb", "-U", "test_user", databaseName]);
      await execFileAsync("docker", ["cp", filePath, `${containerId}:${containerPath}`]);
      try {
        await execFileAsync("docker", ["exec", containerId, "pg_restore", "--exit-on-error",
          "-U", "test_user", "-d", databaseName, containerPath]);
      } finally {
        await execFileAsync("docker", ["exec", containerId, "rm", "-f", containerPath]);
      }
      const restoredUrl = new URL(connectionString);
      restoredUrl.pathname = `/${databaseName}`;
      return restoredUrl.toString();
    };
    const restart = async (): Promise<void> => {
      await execFileAsync("docker", ["restart", "-t", "2", containerId]);
      await waitForDatabase(connectionString);
    };
    return { containerId, connectionString, createBackup, verifyBackup, restoreBackup, restart, stop };
  } catch (error) {
    await stop();
    throw error;
  }
};
