import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { mkdtemp, mkdir, open, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { resolveLocalPostgresBinaries, runLocalDatabaseCommand } from "../../database/local-postgres.mjs";
import { prepareDesktopDataDirectories } from "../../storage/local-data-directory.mjs";
import { createDesktopBackup, createDesktopBackupKey, restoreDesktopBackup } from "../recovery.mjs";

function platformDirectory() {
  if (process.platform === "win32" && process.arch === "x64") return "windows-x64";
  if (process.platform === "darwin" && process.arch === "x64") return "darwin-x64";
  if (process.platform === "darwin" && process.arch === "arm64") return "darwin-arm64";
  throw new Error("DESKTOP_BACKUP_TEST_UNSUPPORTED_PLATFORM");
}
async function allocatePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const port = address.port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}
function command(executable, args, env = {}, timeoutMs = 120000) {
  const directory = path.dirname(executable);
  const libraryDirectory = path.resolve(directory, "..", "lib");
  const pathValue = [directory, libraryDirectory, process.env.PATH].filter(Boolean).join(path.delimiter);
  const extra = { PATH: pathValue, ...env };
  if (process.platform === "darwin") extra.DYLD_LIBRARY_PATH = libraryDirectory;
  return runLocalDatabaseCommand(executable, args, { env: extra, timeoutMs });
}

test("PostgreSQL backup and recovery round-trip a real database and local storage", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "averidi-backup-integration-"));
  const directories = await prepareDesktopDataDirectories(path.join(root, "user-data"));
  const platform = platformDirectory();
  const serverBin = path.resolve(import.meta.dirname, "../../app/node_modules/@embedded-postgres",
    platform, "native", "bin");
  const backupBin = path.resolve(import.meta.dirname, "../tools", platform, "bin");
  const binaries = await resolveLocalPostgresBinaries({
    binaryDirectory: serverBin,
    backupBinaryDirectory: backupBin
  });
  const logDirectory = path.join(directories.dataRoot, "logs");
  await mkdir(logDirectory, { mode: 0o700 });
  const port = await allocatePort();
  const adminPassword = "AveridiAdminPassword123";
  const appPassword = "AveridiAppPassword123";
  const adminUrl = "postgresql://averidi_admin:" + adminPassword + "@127.0.0.1:" + port + "/postgres";
  const databaseUrl = "postgresql://averidi_dashboard:" + appPassword + "@127.0.0.1:" + port + "/averidi_dashboard_local";
  const passwordFile = path.join(directories.dataRoot, ".initdb-password");
  let serverStarted = false;
  t.after(async () => {
    if (serverStarted) {
      await runLocalDatabaseCommand(binaries.pg_ctl,
        ["-D", directories.databaseRoot, "-m", "fast", "-w", "-t", "30", "stop"],
        { timeoutMs: 40000, allowFailure: true, captureOutput: false }).catch(() => {});
    }
    await rm(root, { recursive: true, force: true });
  });

  const passwordHandle = await open(passwordFile, "wx", 0o600);
  try { await passwordHandle.writeFile(adminPassword + "\n", "utf8"); await passwordHandle.sync(); }
  finally { await passwordHandle.close(); }
  await runLocalDatabaseCommand(binaries.initdb, [
    "--pgdata=" + directories.databaseRoot,
    "--username=averidi_admin",
    "--pwfile=" + passwordFile,
    "--auth-host=scram-sha-256",
    "--auth-local=scram-sha-256",
    "--encoding=UTF8",
    "--locale=C"
  ], { timeoutMs: 120000, captureOutput: false });
  await rm(passwordFile, { force: true });
  await runLocalDatabaseCommand(binaries.pg_ctl, [
    "-D", directories.databaseRoot,
    "-l", path.join(logDirectory, "postgresql.log"),
    "-o", "-h 127.0.0.1 -p " + port + " -c listen_addresses=127.0.0.1 -c password_encryption=scram-sha-256",
    "-w", "-t", "60", "start"
  ], { timeoutMs: 75000, captureOutput: false });
  serverStarted = true;

  await command(binaries.psql, [
    "--no-psqlrc", "--set", "ON_ERROR_STOP=1", "--dbname", adminUrl,
    "--command", "CREATE ROLE averidi_dashboard LOGIN PASSWORD '" + appPassword +
      "' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;"
  ], { PGPASSWORD: adminPassword });
  await command(binaries.psql, [
    "--no-psqlrc", "--set", "ON_ERROR_STOP=1", "--dbname", adminUrl,
    "--command", "CREATE DATABASE averidi_dashboard_local OWNER averidi_dashboard TEMPLATE template0 ENCODING 'UTF8';"
  ], { PGPASSWORD: adminPassword });
  await command(binaries.psql, [
    "--no-psqlrc", "--set", "ON_ERROR_STOP=1", "--dbname", databaseUrl,
    "--command", "CREATE TABLE backup_probe (id integer PRIMARY KEY, payload text NOT NULL); INSERT INTO backup_probe VALUES (1, 'original database data');"
  ], { PGPASSWORD: appPassword });

  const objectDirectory = path.join(directories.storageRoot, "uploads", "workspace-integration");
  await mkdir(objectDirectory, { recursive: true, mode: 0o700 });
  const objectPath = path.join(objectDirectory, "document.txt");
  await writeFile(objectPath, "original storage data", { mode: 0o600 });
  const backupRoot = path.join(root, "external-backups");
  await mkdir(backupRoot, { mode: 0o700 });
  const destination = path.join(backupRoot, "Averidi-Backup-Integration");
  const key = createDesktopBackupKey();
  const backup = await createDesktopBackup({
    destination,
    storageRoot: directories.storageRoot,
    temporaryRoot: directories.dataRoot,
    databaseUrl,
    pgDump: binaries.pg_dump,
    key
  });
  assert.equal(backup.status, "COMPLETE");
  assert.equal(backup.storageObjects, 1);

  await command(binaries.psql, [
    "--no-psqlrc", "--set", "ON_ERROR_STOP=1", "--dbname", databaseUrl,
    "--command", "UPDATE backup_probe SET payload = 'changed database data' WHERE id = 1;"
  ], { PGPASSWORD: appPassword });
  await writeFile(objectPath, "changed storage data");

  const restored = await restoreDesktopBackup({
    directory: destination,
    storageRoot: directories.storageRoot,
    databaseUrl,
    databaseAdminUrl: adminUrl,
    pgRestore: binaries.pg_restore,
    psql: binaries.psql,
    key
  });
  assert.equal(restored.status, "RESTORED");
  const restoredRows = await command(binaries.psql, [
    "--no-psqlrc", "--tuples-only", "--no-align", "--dbname", databaseUrl,
    "--command", "SELECT payload FROM backup_probe WHERE id = 1;"
  ], { PGPASSWORD: appPassword });
  assert.equal(restoredRows.stdout.trim(), "original database data");
  assert.equal(await readFile(objectPath, "utf8"), "original storage data");

  const previousDatabaseUrl = new URL(databaseUrl);
  previousDatabaseUrl.pathname = "/" + restored.previousDatabase;
  const previousRows = await command(binaries.psql, [
    "--no-psqlrc", "--tuples-only", "--no-align", "--dbname", previousDatabaseUrl.toString(),
    "--command", "SELECT payload FROM backup_probe WHERE id = 1;"
  ], { PGPASSWORD: appPassword });
  assert.equal(previousRows.stdout.trim(), "changed database data");
  assert.equal(await readFile(path.join(restored.previousStorage, "uploads", "workspace-integration", "document.txt"), "utf8"),
    "changed storage data");
});
