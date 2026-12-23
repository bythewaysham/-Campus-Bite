import "dotenv/config";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import pg from "pg";

const url = new URL(process.env.DATABASE_URL || "");
if (
  process.env.NODE_ENV === "production" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
) {
  throw new Error(
    "Local PostgreSQL setup requires a local development DATABASE_URL.",
  );
}
const user = decodeURIComponent(url.username);
const password = decodeURIComponent(url.password);
const database = decodeURIComponent(url.pathname.slice(1));
const port = url.port || "5432";
if (
  !/^[a-zA-Z0-9_]+$/.test(user) ||
  !/^[a-zA-Z0-9_]+$/.test(database) ||
  !password ||
  !/^\d+$/.test(port)
) {
  throw new Error(
    "Use a local database URL with a username, password, database name and valid port.",
  );
}
const local = join(process.cwd(), ".local");
const data = join(local, "pgdata");
const log = join(local, "postgres.log");
const appBin = "/Applications/Postgres.app/Contents/Versions/latest/bin";
const bin = existsSync(join(appBin, "pg_ctl")) ? appBin : "";
const executable = (name) => (bin ? join(bin, name) : name);
function run(name, args) {
  const result = spawnSync(executable(name), args, { encoding: "utf8" });
  if (result.error || result.status !== 0) {
    throw new Error(
      `${name} failed. ${result.error?.message || result.stderr || "See .local/postgres.log"}`,
    );
  }
  return result;
}
const command = process.argv[2] || "start";
if (command === "stop") {
  const status = existsSync(join(data, "PG_VERSION"))
    ? spawnSync(executable("pg_ctl"), ["-D", data, "status"], {
        encoding: "utf8",
      })
    : null;
  if (status?.status === 0) {
    run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
  }
  console.log("Local PostgreSQL stopped.");
} else if (command === "start") {
  mkdirSync(local, { recursive: true, mode: 0o700 });
  chmodSync(local, 0o700);
  const serverReady = spawnSync(
    executable("pg_isready"),
    ["-h", "localhost", "-p", port],
    { encoding: "utf8" },
  );
  if (serverReady.status !== 0) {
    if (!existsSync(join(data, "PG_VERSION"))) {
      const passwordFile = join(local, "initdb-password");
      writeFileSync(passwordFile, password + "\n", { mode: 0o600 });
      try {
        run("initdb", [
          "-D",
          data,
          "-U",
          user,
          "--pwfile",
          passwordFile,
          "--encoding=UTF8",
          "--locale=C",
          "--auth-local=trust",
          "--auth-host=scram-sha-256",
        ]);
      } finally {
        rmSync(passwordFile, { force: true });
      }
    }
    const status = spawnSync(executable("pg_ctl"), ["-D", data, "status"], {
      encoding: "utf8",
    });
    if (status.status !== 0) {
      run("pg_ctl", [
        "-D",
        data,
        "-l",
        log,
        "-o",
        `-h localhost -p ${port} -c unix_socket_directories=''`,
        "-w",
        "start",
      ]);
    }
  }
  const maintenanceUrl = new URL(url);
  maintenanceUrl.pathname = "/postgres";
  const client = new pg.Client({
    connectionString: maintenanceUrl.toString(),
    connectionTimeoutMillis: 5000,
  });
  await client.connect();
  try {
    const existing = await client.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [database],
    );
    if (!existing.rowCount) await client.query(`CREATE DATABASE "${database}"`);
  } finally {
    await client.end();
  }
  console.log(`Local PostgreSQL is ready on port ${port}.`);
} else {
  throw new Error("Use start or stop.");
}
