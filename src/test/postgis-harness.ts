import { execFile } from "node:child_process";
import { promisify } from "node:util";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import pg from "pg";

const execFileAsync = promisify(execFile);

export interface IsolatedDatabase {
  containerId: string;
  connectionString: string;
  createBackup: (databaseUrl: string, backupDir: string) => Promise<string>;
  verifyBackup: (filePath: string) => Promise<void>;
  stop: () => Promise<void>;
}

export const startIsolatedPostgis = async (
  image: string = "postgis/postgis:16-3.4-alpine"
): Promise<IsolatedDatabase> => {
  const containerName = `test-postgis-${Date.now()}-${Math.floor(Math.random() * 10000)}`;

  const { stdout: containerIdRaw } = await execFileAsync("docker", [
    "run",
    "-d",
    "--rm",
    "--name",
    containerName,
    "-e",
    "POSTGRES_USER=test_user",
    "-e",
    "POSTGRES_PASSWORD=test_password",
    "-e",
    "POSTGRES_DB=test_mappy_job",
    "-p",
    "127.0.0.1::5432",
    image,
  ]);

  const containerId = containerIdRaw.trim();

  const stop = async () => {
    try {
      await execFileAsync("docker", ["stop", "-t", "2", containerId]);
    } catch {
      // Container may already be stopped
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
    let ready = false;
    for (let i = 0; i < 60; i++) {
      const client = new pg.Client({ connectionString });
      try {
        await client.connect();
        await client.query("select 1");
        ready = true;
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 500));
      } finally {
        await client.end().catch(() => undefined);
      }
    }

    if (!ready) {
      throw new Error("Isolated PostGIS container failed to accept host connections within timeout");
    }

    const createBackup = async (_databaseUrl: string, backupDir: string): Promise<string> => {
      await fs.mkdir(backupDir, { recursive: true });
      const fileName = `backup-${new Date().toISOString().replace(/[:.]/g, "-")}.dump`;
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

    return { containerId, connectionString, createBackup, verifyBackup, stop };
  } catch (error) {
    await stop();
    throw error;
  }
};
