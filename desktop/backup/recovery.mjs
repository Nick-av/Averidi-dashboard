import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { chmod, lstat, mkdir, open, readdir, readFile, realpath, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { createReadStream, createWriteStream } from "node:fs";

const MAGIC = Buffer.from("AVDB1", "ascii");
const AAD = Buffer.from("averidi-desktop-backup-v1");
const DATABASE_NAME = "averidi_dashboard_local";
const APPLICATION_USER = "averidi_dashboard";
const ADMIN_DATABASE = "postgres";
const MAX_MANIFEST = 32 * 1024 * 1024;
const MAX_OBJECTS = 200000;

const fail = (condition, code) => { if (!condition) throw new Error(code); };
const digest = value => createHash("sha256").update(value).digest("hex");
export function deriveDesktopBackupKey(sessionSecret) {
  fail(typeof sessionSecret === "string" && sessionSecret.length >= 48, "DESKTOP_BACKUP_KEY_INVALID");
  return Buffer.from(hkdfSync("sha256", Buffer.from(sessionSecret), AAD, Buffer.from("backup-encryption"), 32));
}
function keyBytes(value) {
  fail(Buffer.isBuffer(value) && value.length === 32, "DESKTOP_BACKUP_KEY_INVALID");
  return value;
}
function safeName(value) {
  fail(typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value), "DESKTOP_BACKUP_PATH_INVALID");
  return value;
}
async function privateDirectory(directory, create = false) {
  fail(typeof directory === "string" && path.isAbsolute(directory) && path.resolve(directory) === directory &&
    directory !== path.parse(directory).root, "DESKTOP_BACKUP_PATH_INVALID");
  if (create) await mkdir(directory, { recursive: true, mode: 0o700 });
  const info = await lstat(directory);
  fail(info.isDirectory() && !info.isSymbolicLink() && await realpath(directory) === directory, "DESKTOP_BACKUP_PATH_INVALID");
  if (process.platform !== "win32") {
    await chmod(directory, 0o700);
    const secured = await lstat(directory);
    fail((secured.mode & 0o077) === 0 && (typeof process.getuid !== "function" || secured.uid === process.getuid()), "DESKTOP_BACKUP_PERMISSIONS_INVALID");
  }
  return directory;
}
async function writePrivate(file, bytes) {
  const handle = await open(file, "wx", 0o600);
  try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
}
async function readPrivate(file, maxBytes) {
  const info = await lstat(file);
  fail(info.isFile() && !info.isSymbolicLink() && info.size <= maxBytes && await realpath(file) === file, "DESKTOP_BACKUP_FILE_INVALID");
  if (process.platform !== "win32") fail((info.mode & 0o077) === 0, "DESKTOP_BACKUP_PERMISSIONS_INVALID");
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const current = await handle.stat();
    fail(current.dev === info.dev && current.ino === info.ino, "DESKTOP_BACKUP_FILE_INVALID");
    return await handle.readFile();
  } finally { await handle.close(); }
}
function encrypt(bytes, secret, aad) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret, nonce);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([MAGIC, nonce, cipher.getAuthTag(), encrypted]);
}
function decrypt(bytes, secret, aad) {
  fail(bytes.length >= 33 && bytes.subarray(0, 5).equals(MAGIC), "DESKTOP_BACKUP_CORRUPT");
  const decipher = createDecipheriv("aes-256-gcm", secret, bytes.subarray(5, 17));
  decipher.setAAD(aad);
  decipher.setAuthTag(bytes.subarray(17, 33));
  try { return Buffer.concat([decipher.update(bytes.subarray(33)), decipher.final()]); }
  catch { throw new Error("DESKTOP_BACKUP_CORRUPT"); }
}
function run(executable, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], ...options });
    let stderr = "";
    child.stderr.on("data", chunk => { stderr = (stderr + chunk.toString("utf8")).slice(-8000); });
    child.once("error", () => reject(new Error("DESKTOP_BACKUP_PROCESS_START_FAILED")));
    child.once("close", code => code === 0 ? resolve() : reject(new Error("DESKTOP_BACKUP_PROCESS_FAILED: " + stderr.slice(-1000))));
  });
}
function databaseUrlParts(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("DESKTOP_BACKUP_DATABASE_URL_INVALID"); }
  fail(["postgres:", "postgresql:"].includes(url.protocol) && url.hostname === "127.0.0.1" &&
    decodeURIComponent(url.pathname.slice(1)) === DATABASE_NAME && url.username === APPLICATION_USER &&
    !!url.password && !url.hash, "DESKTOP_BACKUP_DATABASE_URL_INVALID");
  return url;
}
function adminUrl(value, database = ADMIN_DATABASE) {
  const url = new URL(value);
  url.username = "averidi_admin";
  url.pathname = "/" + database;
  return url.toString();
}
async function listFiles(root, directory = root) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    const info = await lstat(full);
    fail(!info.isSymbolicLink(), "DESKTOP_BACKUP_STORAGE_SYMLINK");
    if (entry.isDirectory()) result.push(...await listFiles(root, full));
    else {
      fail(info.isFile(), "DESKTOP_BACKUP_STORAGE_ENTRY_INVALID");
      const relative = path.relative(root, full).split(path.sep).join("/");
      fail(relative && !relative.split("/").some(part => !part || part === "." || part === ".."), "DESKTOP_BACKUP_STORAGE_PATH_INVALID");
      result.push({ full, relative, size: String(info.size) });
    }
  }
  return result;
}
async function copyEncryptedStorage(storageRoot, backupDirectory, secret) {
  const root = await privateDirectory(storageRoot);
  const files = await listFiles(root);
  fail(files.length <= MAX_OBJECTS, "DESKTOP_BACKUP_STORAGE_LIMIT");
  const entries = [];
  let total = 0n;
  for (const file of files) {
    const bytes = await readPrivate(file.full, 50 * 1024 * 1024);
    total += BigInt(bytes.length);
    fail(total <= 50n * 1024n * 1024n * 1024n, "DESKTOP_BACKUP_STORAGE_LIMIT");
    const checksum = digest(bytes);
    const name = digest(Buffer.from(file.relative)) + ".enc";
    const sealed = encrypt(bytes, secret, Buffer.concat([AAD, Buffer.from(file.relative)]));
    await writePrivate(path.join(backupDirectory, name), sealed);
    entries.push({ path: file.relative, file: name, size: String(bytes.length), sha256: checksum, encryptedSha256: digest(sealed) });
  }
  return { entries, bytes: String(total) };
}
function validateManifest(value) {
  fail(value && value.version === 1 && value.product === "Averidi Dashboard Desktop" &&
    typeof value.createdAt === "string" && Number.isFinite(Date.parse(value.createdAt)) &&
    value.database?.file === "database.dump.enc" && /^[a-f0-9]{64}$/.test(value.database.sha256) &&
    Array.isArray(value.storage) && value.storage.length <= MAX_OBJECTS, "DESKTOP_BACKUP_MANIFEST_INVALID");
  const seen = new Set();
  for (const item of value.storage) {
    fail(item && typeof item.path === "string" && item.path.length <= 1024 &&
      !path.posix.isAbsolute(item.path) && !item.path.split("/").some(part => !part || part === "." || part === "..") &&
      item.file === digest(Buffer.from(item.path)) + ".enc" && /^d+$/.test(item.size) &&
      /^[a-f0-9]{64}$/.test(item.sha256) && /^[a-f0-9]{64}$/.test(item.encryptedSha256) &&
      !seen.has(item.path), "DESKTOP_BACKUP_MANIFEST_INVALID");
    seen.add(item.path);
  }
}
export async function createDesktopBackup({ destination, storageRoot, databaseUrl, pgDump, key, now = new Date() }) {
  const secret = keyBytes(key), db = databaseUrlParts(databaseUrl);
  fail(typeof pgDump === "string" && path.isAbsolute(pgDump), "DESKTOP_BACKUP_POSTGRES_TOOL_MISSING");
  const target = await privateDirectory(destination, true);
  fail((await readdir(target)).length === 0, "DESKTOP_BACKUP_DESTINATION_NOT_EMPTY");
  const temporaryDump = path.join(target, ".database-" + randomUUID() + ".dump");
  const encryptedDump = path.join(target, "database.dump.enc");
  let complete = false;
  try {
    await run(pgDump, ["--format=custom", "--no-owner", "--no-privileges", "--dbname", db.toString()], {
      env: { ...process.env, PGPASSWORD: decodeURIComponent(db.password) }
    });
    // pg_dump writes its archive to stdout only when --file is omitted.
    const dump = await new Promise((resolve, reject) => {
      const child = spawn(pgDump, ["--format=custom", "--no-owner", "--no-privileges", "--dbname", db.toString()], {
        shell: false, windowsHide: true, env: { ...process.env, PGPASSWORD: decodeURIComponent(db.password) },
        stdio: ["ignore", "pipe", "pipe"]
      });
      const chunks = []; let size = 0; let stderr = "";
      child.stdout.on("data", chunk => { size += chunk.length; fail(size <= 10 * 1024 * 1024 * 1024, "DESKTOP_BACKUP_DATABASE_LIMIT"); chunks.push(chunk); });
      child.stderr.on("data", chunk => { stderr = (stderr + chunk.toString("utf8")).slice(-4000); });
      child.once("error", () => reject(new Error("DESKTOP_BACKUP_PROCESS_START_FAILED")));
      child.once("close", code => code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error("DESKTOP_BACKUP_DATABASE_DUMP_FAILED: " + stderr)));
    });
    await writePrivate(temporaryDump, dump);
    const encrypted = encrypt(dump, secret, Buffer.concat([AAD, Buffer.from("database")]));
    await writePrivate(encryptedDump, encrypted);
    const storage = await copyEncryptedStorage(storageRoot, target, secret);
    const manifest = {
      version: 1, product: "Averidi Dashboard Desktop", createdAt: now.toISOString(),
      postgresMajor: "18",
      database: { file: "database.dump.enc", size: String(dump.length), sha256: digest(dump), encryptedSha256: digest(encrypted) },
      storage: storage.entries, storageBytes: storage.bytes
    };
    const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n");
    await writePrivate(path.join(target, "manifest.enc"), encrypt(manifestBytes, secret, Buffer.concat([AAD, Buffer.from("manifest")])));
    complete = true;
    return { status: "COMPLETE", createdAt: manifest.createdAt, databaseBytes: manifest.database.size, storageObjects: storage.entries.length, storageBytes: storage.bytes };
  } finally {
    await rm(temporaryDump, { force: true });
    if (!complete) await rm(target, { recursive: true, force: true });
  }
}
async function validateBackupDirectory(directory, secret) {
  const root = await privateDirectory(directory);
  const manifestRaw = decrypt(await readPrivate(path.join(root, "manifest.enc"), MAX_MANIFEST + 64), secret, Buffer.concat([AAD, Buffer.from("manifest")]));
  let manifest;
  try { manifest = JSON.parse(manifestRaw.toString("utf8")); } catch { throw new Error("DESKTOP_BACKUP_MANIFEST_INVALID"); }
  validateManifest(manifest);
  const encryptedDatabase = await readPrivate(path.join(root, manifest.database.file), 10 * 1024 * 1024 * 1024);
  fail(digest(encryptedDatabase) === manifest.database.encryptedSha256, "DESKTOP_BACKUP_CORRUPT");
  const database = decrypt(encryptedDatabase, secret, Buffer.concat([AAD, Buffer.from("database")]));
  fail(String(database.length) === manifest.database.size && digest(database) === manifest.database.sha256, "DESKTOP_BACKUP_CORRUPT");
  const storage = [];
  for (const item of manifest.storage) {
    const sealed = await readPrivate(path.join(root, item.file), 50 * 1024 * 1024 + 64);
    fail(digest(sealed) === item.encryptedSha256, "DESKTOP_BACKUP_CORRUPT");
    const bytes = decrypt(sealed, secret, Buffer.concat([AAD, Buffer.from(item.path)]));
    fail(String(bytes.length) === item.size && digest(bytes) === item.sha256, "DESKTOP_BACKUP_CORRUPT");
    storage.push({ path: item.path, bytes });
  }
  return { manifest, database, storage };
}
export async function inspectDesktopBackup({ directory, key }) {
  const result = await validateBackupDirectory(directory, keyBytes(key));
  return { createdAt: result.manifest.createdAt, databaseBytes: result.manifest.database.size,
    storageObjects: result.storage.length, storageBytes: result.manifest.storageBytes, postgresMajor: result.manifest.postgresMajor };
}
export async function restoreDesktopBackup({ directory, storageRoot, databaseUrl, databaseAdminUrl, pgRestore, psql, key }) {
  const secret = keyBytes(key), targetUrl = databaseUrlParts(databaseUrl);
  fail(typeof pgRestore === "string" && path.isAbsolute(pgRestore) && typeof psql === "string" && path.isAbsolute(psql),
    "DESKTOP_BACKUP_POSTGRES_TOOL_MISSING");
  const { manifest, database, storage } = await validateBackupDirectory(directory, secret);
  fail(manifest.postgresMajor === "18", "DESKTOP_BACKUP_POSTGRES_VERSION_MISMATCH");
  const activeStorage = await privateDirectory(storageRoot);
  const stage = path.join(path.dirname(activeStorage), ".restore-" + randomUUID());
  const oldStorage = path.join(path.dirname(activeStorage), ".pre-restore-" + randomUUID());
  const restoreDb = "averidi_restore_" + randomUUID().replaceAll("-", "").slice(0, 20);
  const admin = new URL(databaseAdminUrl);
  fail(admin.hostname === "127.0.0.1" && admin.protocol.startsWith("postgres"), "DESKTOP_BACKUP_DATABASE_URL_INVALID");
  let databaseCreated = false, storageMoved = false, stageMoved = false;
  try {
    await mkdir(stage, { recursive: false, mode: 0o700 });
    for (const item of storage) {
      const destination = path.join(stage, ...item.path.split("/"));
      fail(destination.startsWith(stage + path.sep), "DESKTOP_BACKUP_STORAGE_PATH_INVALID");
      await mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
      await writePrivate(destination, item.bytes);
    }
    const dumpPath = path.join(stage, ".restore.dump");
    await writePrivate(dumpPath, database);
    const adminEnv = { ...process.env, PGPASSWORD: decodeURIComponent(admin.password) };
    const databaseName = decodeURIComponent(targetUrl.pathname.slice(1));
    await run(psql, ["--no-psqlrc", "--set", "ON_ERROR_STOP=1", "--dbname", adminUrl(admin.toString()),
      "--command", 'CREATE DATABASE "' + restoreDb + '" OWNER "' + APPLICATION_USER + '" TEMPLATE template0 ENCODING \'UTF8\'']);
    databaseCreated = true;
    const restoreUrl = new URL(targetUrl); restoreUrl.pathname = "/" + restoreDb;
    await run(pgRestore, ["--exit-on-error", "--no-owner", "--no-privileges", "--dbname", restoreUrl.toString(), dumpPath], {
      env: { ...adminEnv, PGPASSWORD: decodeURIComponent(admin.password) }
    });
    await rm(dumpPath, { force: true });
    await rename(activeStorage, oldStorage); storageMoved = true;
    await rename(stage, activeStorage); stageMoved = true;
    const swap = 'ALTER DATABASE "' + databaseName + '" RENAME TO "' + databaseName + '_previous"; ALTER DATABASE "' +
      restoreDb + '" RENAME TO "' + databaseName + '";';
    await run(psql, ["--no-psqlrc", "--set", "ON_ERROR_STOP=1", "--dbname", adminUrl(admin.toString()), "--command", swap], {
      env: adminEnv
    });
    databaseCreated = false;
    return { status: "RESTORED", createdAt: manifest.createdAt, retainedPreviousStorage: oldStorage,
      retainedPreviousDatabase: databaseName + "_previous" };
  } catch (error) {
    if (stageMoved) {
      await rm(activeStorage, { recursive: true, force: true }).catch(() => {});
      if (storageMoved) await rename(oldStorage, activeStorage).catch(() => {});
    } else if (storageMoved) await rename(oldStorage, activeStorage).catch(() => {});
    if (databaseCreated) {
      await run(psql, ["--no-psqlrc", "--set", "ON_ERROR_STOP=1", "--dbname", adminUrl(admin.toString()),
        "--command", 'DROP DATABASE IF EXISTS "' + restoreDb + '" WITH (FORCE)'], { env: { ...process.env, PGPASSWORD: decodeURIComponent(admin.password) } }).catch(() => {});
    }
    throw error;
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
