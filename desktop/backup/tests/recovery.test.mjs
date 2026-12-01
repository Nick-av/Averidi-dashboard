import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  createDesktopBackup,
  createDesktopBackupKey,
  inspectDesktopBackup,
  restoreDesktopBackup
} from "../recovery.mjs";
import { prepareDesktopDataDirectories } from "../../storage/local-data-directory.mjs";

const appUrl = "postgresql://averidi_dashboard:app-password@127.0.0.1:54321/averidi_dashboard_local?schema=public";
const adminUrl = "postgresql://averidi_admin:admin-password@127.0.0.1:54321/postgres?schema=public";

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "averidi-desktop-backup-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directories = await prepareDesktopDataDirectories(path.join(root, "user-data"));
  const storageRoot = directories.storageRoot;
  const backupRoot = path.join(root, "backups");
  await mkdir(backupRoot, { mode: 0o700 });
  await mkdir(path.join(storageRoot, "uploads", "workspace-1"), { recursive: true, mode: 0o700 });
  await writeFile(path.join(storageRoot, "uploads", "workspace-1", "source.bin"), Buffer.from("customer-upload"), { mode: 0o600 });
  return { root, directories, storageRoot, backupRoot, key: createDesktopBackupKey() };
}
async function makeBackup(values) {
  const destination = path.join(values.backupRoot, "Averidi-Backup-Test");
  const runCommand = async (executable, args) => {
    assert.equal(executable, "/postgres/pg_dump");
    const file = args[args.indexOf("--file") + 1];
    await writeFile(file, Buffer.from("postgres-custom-format-fixture"), { mode: 0o600 });
  };
  const result = await createDesktopBackup({
    destination, storageRoot: values.storageRoot, temporaryRoot: values.directories.dataRoot, databaseUrl: appUrl,
    pgDump: "/postgres/pg_dump", key: values.key, runCommand,
    now: new Date("2026-12-01T00:00:00.000Z")
  });
  return { destination, result };
}

test("creates a portable encrypted backup containing the local database and storage files", async t => {
  const values = await fixture(t);
  const { destination, result } = await makeBackup(values);
  assert.equal(result.status, "COMPLETE");
  assert.equal(result.storageObjects, 1);
  assert.equal((await readdir(destination)).includes("database.dump.enc"), true);
  assert.equal((await readdir(destination)).includes("manifest.enc"), true);
  const details = await inspectDesktopBackup({ directory: destination, key: values.key });
  assert.equal(details.postgresMajor, "18");
  assert.equal(details.storageObjects, 1);
  assert.equal(details.databaseBytes, String(Buffer.byteLength("postgres-custom-format-fixture")));
  await assert.rejects(() => inspectDesktopBackup({ directory: destination, key: createDesktopBackupKey() }),
    /DESKTOP_BACKUP_CORRUPT/);
});

test("restores database and storage together and retains the previous local storage for rollback", async t => {
  const values = await fixture(t);
  const { destination } = await makeBackup(values);
  await writeFile(path.join(values.storageRoot, "uploads", "workspace-1", "source.bin"), "newer-local-data");
  const commands = [];
  const runCommand = async (executable, args) => {
    commands.push({ executable, args });
    if (executable === "/postgres/pg_restore") {
      assert.equal(args.includes("--exit-on-error"), true);
      assert.equal(args.at(-1).endsWith(".dump"), true);
    }
  };
  const result = await restoreDesktopBackup({
    directory: destination, storageRoot: values.storageRoot, temporaryRoot: values.directories.dataRoot, databaseUrl: appUrl,
    databaseAdminUrl: adminUrl, pgRestore: "/postgres/pg_restore", psql: "/postgres/psql",
    key: values.key, runCommand
  });
  assert.equal(result.status, "RESTORED");
  assert.equal(await readFile(path.join(values.storageRoot, "uploads", "workspace-1", "source.bin"), "utf8"), "customer-upload");
  assert.equal(await readFile(path.join(result.previousStorage, "uploads", "workspace-1", "source.bin"), "utf8"), "newer-local-data");
  assert.equal(commands.filter(command => command.executable === "/postgres/pg_restore").length, 1);
  assert.equal(commands.filter(command => command.executable === "/postgres/psql").length, 3);
  assert.ok(commands.some(command => command.args.at(-1).includes("RENAME TO")));
  assert.ok(result.previousDatabase.startsWith("averidi_dashboard_local_previous_"));
});

test("rejects a tampered encrypted backup before attempting any restore command", async t => {
  const values = await fixture(t);
  const { destination } = await makeBackup(values);
  const file = path.join(destination, "manifest.enc");
  const bytes = await readFile(file);
  bytes[bytes.length - 1] ^= 0xff;
  await writeFile(file, bytes);
  let invoked = false;
  await assert.rejects(() => restoreDesktopBackup({
    directory: destination, storageRoot: values.storageRoot, databaseUrl: appUrl,
    databaseAdminUrl: adminUrl, pgRestore: "/postgres/pg_restore", psql: "/postgres/psql",
    key: values.key, runCommand: async () => { invoked = true; }
  }), /DESKTOP_BACKUP_CORRUPT/);
  assert.equal(invoked, false);
});

test("rejects a non-local database URL and a non-empty backup destination", async t => {
  const values = await fixture(t);
  await assert.rejects(() => createDesktopBackup({
    destination: path.join(values.backupRoot, "bad"),
    storageRoot: values.storageRoot,
    databaseUrl: "postgresql://user:pass@example.com/db",
    pgDump: "/postgres/pg_dump", key: values.key
  }), /DESKTOP_BACKUP_DATABASE_URL_INVALID/);
  const destination = path.join(values.backupRoot, "occupied");
  await mkdir(destination);
  await writeFile(path.join(destination, "keep.txt"), "keep");
  await assert.rejects(() => createDesktopBackup({
    destination, storageRoot: values.storageRoot, temporaryRoot: values.directories.dataRoot, databaseUrl: appUrl,
    pgDump: "/postgres/pg_dump", key: values.key
  }), /DESKTOP_BACKUP_DESTINATION_NOT_EMPTY/);
  assert.equal(await readFile(path.join(destination, "keep.txt"), "utf8"), "keep");
});

test("restores the previous database and storage if the database switch fails", async t => {
  const values = await fixture(t);
  const { destination } = await makeBackup(values);
  await writeFile(path.join(values.storageRoot, "uploads", "workspace-1", "source.bin"), "keep-current-data");
  let psqlCalls = 0;
  const runCommand = async executable => {
    if (executable === "/postgres/psql") {
      psqlCalls += 1;
      if (psqlCalls === 3) throw new Error("simulated database rename failure");
    }
  };
  await assert.rejects(() => restoreDesktopBackup({
    directory: destination, storageRoot: values.storageRoot, databaseUrl: appUrl,
    databaseAdminUrl: adminUrl, pgRestore: "/postgres/pg_restore", psql: "/postgres/psql",
    key: values.key, runCommand
  }), /simulated database rename failure/);
  assert.equal(await readFile(path.join(values.storageRoot, "uploads", "workspace-1", "source.bin"), "utf8"), "keep-current-data");
  assert.equal(psqlCalls, 5);
  assert.equal((await readdir(path.dirname(values.storageRoot))).some(name => name.startsWith("storage.previous-")), false);
});

test("inspects an encrypted backup from read-only external media without changing it", async t => {
  const values = await fixture(t);
  const { destination } = await makeBackup(values);
  const manifestPath = path.join(destination, "manifest.enc");
  if (process.platform !== "win32") {
    const { chmod } = await import("node:fs/promises");
    await chmod(destination, 0o500);
    await chmod(manifestPath, 0o400);
  }
  try {
    const details = await inspectDesktopBackup({
      directory: destination, key: values.key, temporaryParent: values.root
    });
    assert.equal(details.storageObjects, 1);
    if (process.platform !== "win32") {
      const { stat } = await import("node:fs/promises");
      assert.equal((await stat(destination)).mode & 0o777, 0o500);
      assert.equal((await stat(manifestPath)).mode & 0o777, 0o400);
    }
  } finally {
    if (process.platform !== "win32") {
      const { chmod } = await import("node:fs/promises");
      await chmod(manifestPath, 0o600);
      await chmod(destination, 0o700);
    }
  }
});
