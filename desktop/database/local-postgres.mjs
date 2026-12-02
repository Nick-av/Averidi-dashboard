import { spawn } from "node:child_process";
import { createServer, createConnection } from "node:net";
import { open, lstat, mkdir, readFile, readdir, realpath, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { createRequire } from "node:module";

const DATABASE_NAME = "averidi_dashboard_local";
const ADMIN_USER = "averidi_admin";
const APPLICATION_USER = "averidi_dashboard";
const POSTGRES_MAJOR = "18";
const LOOPBACK = "127.0.0.1";

function platformPackage() {
  if (process.platform === "win32" && process.arch === "x64") return "@embedded-postgres/windows-x64";
  if (process.platform === "darwin" && process.arch === "x64") return "@embedded-postgres/darwin-x64";
  if (process.platform === "darwin" && process.arch === "arm64") return "@embedded-postgres/darwin-arm64";
  throw new Error("DESKTOP_DATABASE_UNSUPPORTED_PLATFORM");
}

export async function resolveLocalPostgresBinaries({ binaryDirectory, backupBinaryDirectory } = {}) {
  let directory = binaryDirectory;
  if (!directory) {
    const packageName = platformPackage();
    let binaries;
    try { binaries = await import(packageName); }
    catch { throw new Error("DESKTOP_DATABASE_POSTGRES_BINARIES_NOT_INSTALLED"); }
    directory = path.dirname(binaries.pg_ctl);
  }
  if (typeof directory !== "string" || !path.isAbsolute(directory)) {
    throw new Error("DESKTOP_DATABASE_INVALID_BINARY_DIRECTORY");
  }
  const extension = process.platform === "win32" ? ".exe" : "";
  if (backupBinaryDirectory !== undefined &&
      (typeof backupBinaryDirectory !== "string" || !path.isAbsolute(backupBinaryDirectory))) {
    throw new Error("DESKTOP_DATABASE_INVALID_BACKUP_BINARY_DIRECTORY");
  }
  const result = Object.freeze({
    initdb: path.join(directory, "initdb" + extension),
    pg_ctl: path.join(directory, "pg_ctl" + extension),
    postgres: path.join(directory, "postgres" + extension),
    ...(backupBinaryDirectory ? {
      pg_dump: path.join(backupBinaryDirectory, "pg_dump" + extension),
      pg_restore: path.join(backupBinaryDirectory, "pg_restore" + extension),
      psql: path.join(backupBinaryDirectory, "psql" + extension)
    } : {})
  });
  for (const [name, executable] of Object.entries(result)) {
    const info = await lstat(executable).catch(() => null);
    if (!info?.isFile() || info.isSymbolicLink()) {
      throw new Error("DESKTOP_DATABASE_POSTGRES_BINARY_MISSING_" + name.toUpperCase());
    }
    const resolved = await realpath(executable);
    const allowedDirectory = ["initdb", "pg_ctl", "postgres"].includes(name) ? directory : backupBinaryDirectory;
    if (!resolved.startsWith(path.resolve(allowedDirectory) + path.sep)) {
      throw new Error("DESKTOP_DATABASE_POSTGRES_BINARY_OUTSIDE_DIRECTORY");
    }
  }
  return result;
}

function commandEnvironment(extra = {}) {
  return {
    PATH: process.env.PATH ?? "",
    ...(process.env.HOME ? { HOME: process.env.HOME } : {}),
    ...(process.env.TMPDIR ? { TMPDIR: process.env.TMPDIR } : {}),
    ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
    ...(process.env.WINDIR ? { WINDIR: process.env.WINDIR } : {}),
    ...extra
  };
}

export function runLocalDatabaseCommand(executable, args, { env = {}, timeoutMs = 60_000, allowFailure = false, cwd, captureOutput = true } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      env: commandEnvironment(env),
      ...(cwd ? { cwd } : {}),
      shell: false,
      windowsHide: true,
      stdio: captureOutput ? ["ignore", "pipe", "pipe"] : ["ignore", "ignore", "ignore"]
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;
    let timer;
    let forceTimer;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(forceTimer);
      if (error) reject(error);
      else resolve(result);
    };
    if (captureOutput) {
      child.stdout.on("data", chunk => { stdout = (stdout + chunk.toString("utf8")).slice(-32_000); });
      child.stderr.on("data", chunk => { stderr = (stderr + chunk.toString("utf8")).slice(-32_000); });
    }
    child.once("error", error => finish(new Error("DESKTOP_DATABASE_COMMAND_START_FAILED", { cause: error })));
    child.once("close", (code, signal) => {
      if (timedOut) {
        finish(new Error("DESKTOP_DATABASE_COMMAND_TIMEOUT: " + path.basename(executable)));
        return;
      }
      const result = { code: code ?? 1, signal, stdout, stderr };
      if (code === 0 || allowFailure) finish(null, result);
      else finish(new Error("DESKTOP_DATABASE_COMMAND_FAILED: " + path.basename(executable) +
        " exited " + (code ?? signal ?? "unknown") + ": " + (stderr || stdout).slice(-4000)));
    });
    timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      forceTimer = setTimeout(() => child.kill("SIGKILL"), 5000);
      forceTimer.unref?.();
    }, timeoutMs);
    timer.unref?.();
  });
}
async function allocateLoopbackPort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, LOOPBACK, resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("DESKTOP_DATABASE_PORT_ALLOCATION_FAILED");
  const port = address.port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function fileExists(file) {
  try { await lstat(file); return true; }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
}

async function directoryIsEmpty(directory) {
  return (await readdir(directory)).length === 0;
}

async function readPostmasterPid(databaseDirectory) {
  const file = path.join(databaseDirectory, "postmaster.pid");
  const lines = (await readFile(file, "utf8")).split(/\r?\n/);
  const pid = Number(lines[0]);
  const storedDirectory = lines[1];
  const port = Number(lines[3]);
  const listenAddresses = lines[5] ?? "";
  if (!Number.isSafeInteger(pid) || pid < 1 || !path.isAbsolute(storedDirectory) ||
      !Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error("DESKTOP_DATABASE_POSTMASTER_PID_INVALID");
  }
  const sameDirectory = process.platform === "win32"
    ? path.resolve(storedDirectory).toLowerCase() === path.resolve(databaseDirectory).toLowerCase()
    : path.resolve(storedDirectory) === path.resolve(databaseDirectory);
  if (!sameDirectory || (listenAddresses && listenAddresses !== LOOPBACK)) {
    throw new Error("DESKTOP_DATABASE_POSTMASTER_IDENTITY_MISMATCH");
  }
  return { pid, port };
}

async function portAcceptsConnections(port, timeoutMs = 500) {
  return new Promise(resolve => {
    const socket = createConnection({ host: LOOPBACK, port });
    const timer = setTimeout(() => { socket.destroy(); resolve(false); }, timeoutMs);
    socket.once("connect", () => { clearTimeout(timer); socket.destroy(); resolve(true); });
    socket.once("error", () => { clearTimeout(timer); resolve(false); });
  });
}

async function waitForPortClosed(port, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!(await portAcceptsConnections(port, 300))) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("DESKTOP_DATABASE_PORT_REMAINS_OPEN_AFTER_SHUTDOWN");
}

function sqlLiteral(value) {
  return "'" + value.replaceAll("'", "''") + "'";
}

export function createDashboardPrismaClient(applicationRoot, url) {
  const require = createRequire(path.join(applicationRoot, "package.json"));
  const { PrismaClient } = require("@prisma/client");
  const { PrismaPg } = require("@prisma/adapter-pg");
  const connection = new URL(url);
  const schema = connection.searchParams.get("schema") || "public";
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(schema)) throw new Error("DESKTOP_DATABASE_INVALID_SCHEMA");
  const existingOptions = connection.searchParams.get("options") || "";
  connection.searchParams.set("options", [existingOptions, `-c search_path=${schema}`].filter(Boolean).join(" "));
  const adapter = new PrismaPg({
    connectionString: connection.toString(),
    max: 4,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000
  }, { schema });
  return new PrismaClient({ adapter });
}

function adminConnectionUrl(port, adminPassword) {
  const url = new URL("postgresql://127.0.0.1");
  url.username = ADMIN_USER;
  url.password = adminPassword;
  url.hostname = LOOPBACK;
  url.port = String(port);
  url.pathname = "/postgres";
  url.searchParams.set("schema", "public");
  return url.toString();
}

async function ensureLocalDatabase({ applicationRoot, port, adminPassword, applicationPassword }) {
  const admin = createDashboardPrismaClient(applicationRoot, adminConnectionUrl(port, adminPassword));
  try {
    const listener = await admin.$queryRawUnsafe("SELECT current_setting('listen_addresses') AS value");
    if (listener[0]?.value !== LOOPBACK) throw new Error("DESKTOP_DATABASE_LISTENER_NOT_LOOPBACK");
    const roles = await admin.$queryRawUnsafe("SELECT 1 AS found FROM pg_roles WHERE rolname = $1", APPLICATION_USER);
    if (roles.length === 0) {
      await admin.$executeRawUnsafe("CREATE ROLE " + APPLICATION_USER + " LOGIN PASSWORD " + sqlLiteral(applicationPassword) +
        " NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION");
    }
    const databases = await admin.$queryRawUnsafe(
      "SELECT r.rolname AS owner FROM pg_database d JOIN pg_roles r ON r.oid = d.datdba WHERE d.datname = $1",
      DATABASE_NAME
    );
    if (roles.length > 0) {
      await admin.$executeRawUnsafe("ALTER ROLE " + APPLICATION_USER + " WITH LOGIN PASSWORD " +
        sqlLiteral(applicationPassword) + " NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION");
    }
    if (databases.length === 0) {
      await admin.$executeRawUnsafe("CREATE DATABASE " + DATABASE_NAME + " OWNER " + APPLICATION_USER);
    } else if (databases[0].owner !== APPLICATION_USER) {
      throw new Error("DESKTOP_DATABASE_APPLICATION_DATABASE_OWNER_MISMATCH");
    }
  } finally {
    await admin.$disconnect();
  }
  const application = createDashboardPrismaClient(applicationRoot, connectionUrl(port, applicationPassword));
  try {
    const identity = await application.$queryRawUnsafe("SELECT current_user AS username, current_database() AS database");
    if (identity[0]?.username !== APPLICATION_USER || identity[0]?.database !== DATABASE_NAME) {
      throw new Error("DESKTOP_DATABASE_APPLICATION_ROLE_VERIFICATION_FAILED");
    }
  } finally {
    await application.$disconnect();
  }
}
function connectionUrl(port, password) {
  const url = new URL("postgresql://127.0.0.1");
  url.username = APPLICATION_USER;
  url.password = password;
  url.hostname = LOOPBACK;
  url.port = String(port);
  url.pathname = "/" + DATABASE_NAME;
  url.searchParams.set("schema", "public");
  return url.toString();
}

/**
 * Start the pinned native PostgreSQL 18 cluster using pg_ctl directly.
 * Shutdown uses pg_ctl's synchronous fast/immediate modes rather than the
 * embedded-postgres wrapper's Windows taskkill process-tree implementation.
 */
export async function startLocalPostgres({
  databaseDirectory,
  logDirectory,
  databaseAdminPassword,
  databasePassword,
  applicationRoot,
  binaryDirectory,
  binaries: injectedBinaries,
  allocatePort = allocateLoopbackPort,
  command = runLocalDatabaseCommand
}) {
  if (typeof databaseDirectory !== "string" || !path.isAbsolute(databaseDirectory) ||
      typeof logDirectory !== "string" || !path.isAbsolute(logDirectory) ||
      typeof applicationRoot !== "string" || !path.isAbsolute(applicationRoot) ||
      typeof databaseAdminPassword !== "string" || !/^[A-Za-z0-9_-]{48,}$/.test(databaseAdminPassword) ||
      typeof databasePassword !== "string" || !/^[A-Za-z0-9_-]{48,}$/.test(databasePassword) ||
      databaseAdminPassword === databasePassword) {
    throw new Error("DESKTOP_DATABASE_INVALID_CONFIGURATION");
  }
  const requestedDatabaseRoot = path.resolve(databaseDirectory);
  const requestedLogsRoot = path.resolve(logDirectory);
  if (requestedDatabaseRoot === path.parse(requestedDatabaseRoot).root ||
      requestedLogsRoot === path.parse(requestedLogsRoot).root) {
    throw new Error("DESKTOP_DATABASE_INVALID_DATA_DIRECTORY");
  }
  await mkdir(requestedDatabaseRoot, { recursive: true, mode: 0o700 });
  await mkdir(requestedLogsRoot, { recursive: true, mode: 0o700 });
  for (const directory of [requestedDatabaseRoot, requestedLogsRoot]) {
    const info = await lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error("DESKTOP_DATABASE_DIRECTORY_NOT_PRIVATE");
    }
  }
  const databaseRoot = await realpath(requestedDatabaseRoot);
  const logsRoot = await realpath(requestedLogsRoot);

  const binaries = injectedBinaries ?? await resolveLocalPostgresBinaries({ binaryDirectory });
  const pgVersionFile = path.join(databaseRoot, "PG_VERSION");
  const pidFile = path.join(databaseRoot, "postmaster.pid");
  const initializationMarker = path.join(path.dirname(databaseRoot), ".postgresql-18-initialized");
  const initialized = await fileExists(pgVersionFile);
  const markerExists = await fileExists(initializationMarker);
  if (markerExists && !initialized) throw new Error("DESKTOP_DATABASE_CLUSTER_MISSING_AFTER_INITIALIZATION");
  if (initialized) {
    const version = (await readFile(pgVersionFile, "utf8")).trim();
    if (version !== POSTGRES_MAJOR) throw new Error("DESKTOP_DATABASE_UNSUPPORTED_CLUSTER_VERSION");
  } else if (!(await directoryIsEmpty(databaseRoot))) {
    throw new Error("DESKTOP_DATABASE_UNINITIALIZED_DIRECTORY_NOT_EMPTY");
  }

  let port;
  let startedHere = false;
  let stopped = false;
  let ownsCluster = false;
  const logFile = path.join(logsRoot, "postgresql.log");
  const passwordFile = path.join(path.dirname(databaseRoot), ".postgres-password-" + randomUUID());

  const run = (executable, args, options = {}) => command(executable, args, options);
  const stop = async () => {
    if (stopped) return;
    if (!(await fileExists(pidFile))) {
      if (port !== undefined) await waitForPortClosed(port);
      stopped = true;
      return;
    }
    let fastError;
    try {
      await run(binaries.pg_ctl, ["-D", databaseRoot, "-m", "fast", "-w", "-t", "30", "stop"], { timeoutMs: 40_000 });
    } catch (error) {
      fastError = error;
      if (await fileExists(pidFile)) {
        await run(binaries.pg_ctl, ["-D", databaseRoot, "-m", "immediate", "-w", "-t", "30", "stop"], {
          timeoutMs: 40_000
        }).catch(() => {});
      }
    }
    if (await fileExists(pidFile)) {
      throw new Error("DESKTOP_DATABASE_POSTGRES_PROCESS_DID_NOT_EXIT", { cause: fastError });
    }
    if (port !== undefined) await waitForPortClosed(port);
    stopped = true;
  };

  try {
    let serverRunning = false;
    if (initialized) {
      const status = await run(binaries.pg_ctl, ["-D", databaseRoot, "status"], {
        timeoutMs: 10_000, allowFailure: true
      });
      serverRunning = status.code === 0;
      if (serverRunning) {
        const pid = await readPostmasterPid(databaseRoot);
        port = pid.port;
        ownsCluster = true;
        if (!(await portAcceptsConnections(port))) {
          throw new Error("DESKTOP_DATABASE_RUNNING_CLUSTER_NOT_ACCEPTING_CONNECTIONS");
        }
      } else if (await fileExists(pidFile)) {
        throw new Error("DESKTOP_DATABASE_STALE_POSTMASTER_PID");
      }
    }

    if (!initialized) {
      const handle = await open(passwordFile, "wx", 0o600);
      try { await handle.writeFile(databaseAdminPassword + "\n", "utf8"); await handle.sync(); }
      finally { await handle.close(); }
      try {
        await run(binaries.initdb, [
          "--pgdata=" + databaseRoot,
          "--username=" + ADMIN_USER,
          "--pwfile=" + passwordFile,
          "--auth-host=scram-sha-256",
          "--auth-local=scram-sha-256",
          "--encoding=UTF8",
          "--locale=C"
        ], { timeoutMs: 120_000 });
      } finally {
        await rm(passwordFile, { force: true });
      }
    }

    if (!markerExists) {
      const marker = await open(initializationMarker, "wx", 0o600);
      try { await marker.writeFile(POSTGRES_MAJOR, "utf8"); await marker.sync(); }
      finally { await marker.close(); }
    }

    if (!serverRunning) {
      port = await allocatePort();
      if (!Number.isInteger(port) || port < 1024 || port > 65535) {
        throw new Error("DESKTOP_DATABASE_INVALID_LOOPBACK_PORT");
      }
      startedHere = true;
      await run(binaries.pg_ctl, [
        "-D", databaseRoot,
        "-l", logFile,
        "-o", "-h " + LOOPBACK + " -p " + port + " -c listen_addresses=" + LOOPBACK + " -c password_encryption=scram-sha-256",
        "-w", "-t", "60", "start"
      ], { timeoutMs: 75_000 });
      ownsCluster = true;
    }

    await ensureLocalDatabase({ applicationRoot, port, adminPassword: databaseAdminPassword, applicationPassword: databasePassword });

    return Object.freeze({
      port,
      databaseUrl: connectionUrl(port, databasePassword),
      databaseDirectory: databaseRoot,
      async stop() {
        await stop();
      }
    });
  } catch (error) {
    if (ownsCluster || startedHere) {
      try { await stop(); } catch (stopError) {
        throw new AggregateError([error, stopError], "DESKTOP_DATABASE_STARTUP_AND_CLEANUP_FAILED");
      }
    }
    throw error;
  } finally {
    await rm(passwordFile, { force: true });
  }
}
