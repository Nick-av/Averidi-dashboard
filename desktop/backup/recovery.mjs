import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { constants, createReadStream, createWriteStream } from "node:fs";
import { chmod, lstat, mkdir, open, readdir, realpath, rename, rm } from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { verifyPrivateWindowsStorageDirectory } from "../../src/server/windows-storage-acl.mjs";
import { prepareDesktopDataDirectories } from "../storage/local-data-directory.mjs";

const MAGIC = Buffer.from("AVDB1", "ascii");
const AAD = Buffer.from("averidi-desktop-backup-v1");
const DATABASE_NAME = "averidi_dashboard_local";
const APPLICATION_USER = "averidi_dashboard";
const MAX_MANIFEST = 256 * 1024 * 1024;
const fail = (ok, code) => { if (!ok) throw new Error(code); };
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const aad = value => Buffer.concat([AAD, Buffer.from(value)]);
const overlaps = (left, right) => left === right || left.startsWith(right + path.sep) || right.startsWith(left + path.sep);

export function createDesktopBackupKey() {
  return randomBytes(32);
}

function keyBytes(value) {
  fail(Buffer.isBuffer(value) && value.length === 32, "DESKTOP_BACKUP_KEY_INVALID");
  return value;
}

async function privateDirectory(directory, create = false, enforcePermissions = true) {
  fail(typeof directory === "string" && path.isAbsolute(directory) &&
    path.resolve(directory) === directory && directory !== path.parse(directory).root,
  "DESKTOP_BACKUP_PATH_INVALID");
  if (create) await mkdir(directory, { recursive: true, mode: 0o700 });
  const info = await lstat(directory);
  fail(info.isDirectory() && !info.isSymbolicLink(), "DESKTOP_BACKUP_PATH_INVALID");
  const canonical = await realpath(directory);
  if (enforcePermissions && process.platform !== "win32") {
    await chmod(directory, 0o700);
    const secured = await lstat(directory);
    fail((secured.mode & 0o077) === 0 &&
      (typeof process.getuid !== "function" || secured.uid === process.getuid()),
    "DESKTOP_BACKUP_PERMISSIONS_INVALID");
  }
  return canonical;
}

async function writePrivate(file, bytes) {
  const handle = await open(file, "wx", 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function readPrivate(file, limit, requirePrivate = true) {
  const info = await lstat(file);
  fail(info.isFile() && !info.isSymbolicLink() && info.size <= limit &&
    await realpath(file) === file, "DESKTOP_BACKUP_FILE_INVALID");
  if (requirePrivate && process.platform !== "win32") {
    fail((info.mode & 0o077) === 0, "DESKTOP_BACKUP_PERMISSIONS_INVALID");
  }
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const current = await handle.stat();
    fail(current.dev === info.dev && current.ino === info.ino, "DESKTOP_BACKUP_FILE_INVALID");
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

function run(executable, args, options = {}) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, ...(options.env ?? {}) };
    const executableDirectory = path.dirname(executable);
    const libraryDirectory = path.resolve(executableDirectory, "..", "lib");
    env.PATH = [executableDirectory, libraryDirectory, env.PATH].filter(Boolean).join(path.delimiter);
    if (process.platform === "darwin") {
      env.DYLD_LIBRARY_PATH = [libraryDirectory, env.DYLD_LIBRARY_PATH].filter(Boolean).join(path.delimiter);
    } else if (process.platform === "linux") {
      env.LD_LIBRARY_PATH = [libraryDirectory, env.LD_LIBRARY_PATH].filter(Boolean).join(path.delimiter);
    }
    const child = spawn(executable, args, {
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
      ...options,
      env
    });
    let stderr = "";
    child.stderr.on("data", chunk => { stderr = (stderr + chunk.toString("utf8")).slice(-4000); });
    child.once("error", () => reject(new Error("DESKTOP_BACKUP_PROCESS_START_FAILED")));
    child.once("close", code => code === 0
      ? resolve()
      : reject(new Error("DESKTOP_BACKUP_PROCESS_FAILED: " + stderr)));
  });
}

function databaseUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("DESKTOP_BACKUP_DATABASE_URL_INVALID"); }
  const schemas = url.searchParams.getAll("schema");
  fail(["postgres:", "postgresql:"].includes(url.protocol) &&
    url.hostname === "127.0.0.1" &&
    url.username === APPLICATION_USER &&
    decodeURIComponent(url.pathname.slice(1)) === DATABASE_NAME &&
    !!url.password && !url.hash &&
    [...url.searchParams.keys()].every(name => name === "schema") &&
    schemas.length <= 1 && (!schemas[0] || schemas[0] === "public"),
  "DESKTOP_BACKUP_DATABASE_URL_INVALID");
  url.search = "";
  return url;
}

function adminDatabaseUrl(value, database = "postgres") {
  const url = new URL(value);
  fail(["postgres:", "postgresql:"].includes(url.protocol) &&
    url.hostname === "127.0.0.1" && !!url.password,
  "DESKTOP_BACKUP_DATABASE_URL_INVALID");
  url.username = "averidi_admin";
  url.pathname = "/" + database;
  url.search = "";
  url.hash = "";
  return url;
}

async function encryptFile(source, target, secret, associatedData) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret, nonce);
  cipher.setAAD(associatedData);
  const temporary = target + ".cipher-" + randomUUID();
  const plainHash = createHash("sha256");
  const encryptedHash = createHash("sha256");
  let plainBytes = 0;
  let encryptedBytes = 0;
  const meter = new Transform({
    transform(chunk, encoding, callback) {
      plainBytes += chunk.length;
      plainHash.update(chunk);
      callback(null, chunk);
    }
  });
  const encryptedMeter = new Transform({
    transform(chunk, encoding, callback) {
      encryptedBytes += chunk.length;
      encryptedHash.update(chunk);
      callback(null, chunk);
    }
  });
  try {
    await pipeline(
      createReadStream(source),
      meter,
      cipher,
      encryptedMeter,
      createWriteStream(temporary, { flags: "wx", mode: 0o600 })
    );
    const handle = await open(target, "wx", 0o600);
    try {
      await handle.writeFile(Buffer.concat([MAGIC, nonce, cipher.getAuthTag()]));
      await handle.sync();
    } finally {
      await handle.close();
    }
    await pipeline(
      createReadStream(temporary),
      createWriteStream(target, { flags: "a", mode: 0o600 })
    );
    const outputHandle = await open(target, "r+");
    try { await outputHandle.sync(); } finally { await outputHandle.close(); }
    return {
      size: String(plainBytes),
      sha256: plainHash.digest("hex"),
      encryptedSha256: encryptedHash.digest("hex"),
      encryptedBytes: String(encryptedBytes)
    };
  } finally {
    await rm(temporary, { force: true });
  }
}

async function decryptFile(source, target, secret, associatedData, expected) {
  const info = await lstat(source);
  fail(info.isFile() && !info.isSymbolicLink() &&
    await realpath(source) === source && info.size >= 33,
  "DESKTOP_BACKUP_CORRUPT");
  const handle = await open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  let header;
  try {
    header = Buffer.alloc(33);
    const read = await handle.read(header, 0, 33, 0);
    fail(read.bytesRead === 33 && header.subarray(0, 5).equals(MAGIC), "DESKTOP_BACKUP_CORRUPT");
  } finally {
    await handle.close();
  }
  const decipher = createDecipheriv("aes-256-gcm", secret, header.subarray(5, 17));
  decipher.setAAD(associatedData);
  decipher.setAuthTag(header.subarray(17, 33));
  const plainHash = createHash("sha256");
  const encryptedHash = createHash("sha256");
  let plainBytes = 0;
  let encryptedBytes = 0;
  const encryptedMeter = new Transform({
    transform(chunk, encoding, callback) {
      encryptedBytes += chunk.length;
      encryptedHash.update(chunk);
      callback(null, chunk);
    }
  });
  const plainMeter = new Transform({
    transform(chunk, encoding, callback) {
      plainBytes += chunk.length;
      plainHash.update(chunk);
      callback(null, chunk);
    }
  });
  try {
    await pipeline(
      createReadStream(source, { start: 33 }),
      encryptedMeter,
      decipher,
      plainMeter,
      createWriteStream(target, { flags: "wx", mode: 0o600 })
    );
  } catch {
    await rm(target, { force: true });
    throw new Error("DESKTOP_BACKUP_CORRUPT");
  }
  const outputHandle = await open(target, "r+");
  try { await outputHandle.sync(); } finally { await outputHandle.close(); }
  const result = {
    size: String(plainBytes),
    sha256: plainHash.digest("hex"),
    encryptedSha256: encryptedHash.digest("hex"),
    encryptedBytes: String(encryptedBytes)
  };
  fail(Object.entries(expected).every(([name, value]) => result[name] === value),
    "DESKTOP_BACKUP_CORRUPT");
  return result;
}

async function storageFiles(root, current = root) {
  const found = [];
  for (const entry of await readdir(current, { withFileTypes: true })) {
    const full = path.join(current, entry.name);
    const info = await lstat(full);
    fail(!info.isSymbolicLink(), "DESKTOP_BACKUP_STORAGE_SYMLINK");
    if (info.isDirectory()) {
      found.push(...await storageFiles(root, full));
    } else {
      fail(info.isFile(), "DESKTOP_BACKUP_STORAGE_ENTRY_INVALID");
      const relative = path.relative(root, full).split(path.sep).join("/");
      fail(relative && !relative.split("/").some(part => !part || part === "." || part === ".."),
        "DESKTOP_BACKUP_STORAGE_PATH_INVALID");
      found.push({ full, relative });
    }
  }
  return found;
}

function validateManifest(value) {
  fail(value?.version === 1 &&
    value.product === "Averidi Dashboard Desktop" &&
    typeof value.createdAt === "string" &&
    Number.isFinite(Date.parse(value.createdAt)) &&
    value.postgresMajor === "18" &&
    value.database?.file === "database.dump.enc" &&
    /^\d+$/.test(value.database.size) &&
    /^[a-f0-9]{64}$/.test(value.database.sha256) &&
    /^[a-f0-9]{64}$/.test(value.database.encryptedSha256) &&
    /^\d+$/.test(value.database.encryptedBytes) &&
    Array.isArray(value.storage) &&
    Number.isSafeInteger(value.storage.length) &&
    /^\d+$/.test(value.storageBytes),
  "DESKTOP_BACKUP_MANIFEST_INVALID");
  const seen = new Set();
  for (const item of value.storage) {
    fail(typeof item.path === "string" &&
      item.path.length <= 1024 &&
      !path.posix.isAbsolute(item.path) &&
      !item.path.includes("\\") &&
      !item.path.includes(":") &&
      !item.path.split("/").some(part => !part || part === "." || part === "..") &&
      item.file === hash(Buffer.from(item.path)) + ".enc" &&
      /^\d+$/.test(item.size) &&
      /^[a-f0-9]{64}$/.test(item.sha256) &&
      /^[a-f0-9]{64}$/.test(item.encryptedSha256) &&
      /^\d+$/.test(item.encryptedBytes) &&
      !seen.has(item.path),
    "DESKTOP_BACKUP_MANIFEST_INVALID");
    seen.add(item.path);
  }
}

async function readManifest(directory, secret) {
  const raw = await readPrivate(path.join(directory, "manifest.enc"), MAX_MANIFEST + 64, false);
  fail(raw.subarray(0, 5).equals(MAGIC), "DESKTOP_BACKUP_CORRUPT");
  const nonce = raw.subarray(5, 17);
  const tag = raw.subarray(17, 33);
  const decipher = createDecipheriv("aes-256-gcm", secret, nonce);
  decipher.setAAD(aad("manifest"));
  decipher.setAuthTag(tag);
  let parsed;
  try {
    parsed = JSON.parse(Buffer.concat([
      decipher.update(raw.subarray(33)),
      decipher.final()
    ]).toString("utf8"));
  } catch {
    throw new Error("DESKTOP_BACKUP_CORRUPT");
  }
  validateManifest(parsed);
  return parsed;
}

export async function createDesktopBackup({
  destination, storageRoot, temporaryRoot, databaseUrl: sourceUrl, pgDump, key,
  now = new Date(), runCommand = run
}) {
  const secret = keyBytes(key);
  const db = databaseUrl(sourceUrl);
  const dbPassword = decodeURIComponent(db.password);
  db.password = "";
  fail(typeof pgDump === "string" && path.isAbsolute(pgDump), "DESKTOP_BACKUP_POSTGRES_TOOL_MISSING");
  const storageDirectory = await privateDirectory(storageRoot);
  const secureTemporaryRoot = await privateDirectory(temporaryRoot);
  const destinationParent = await realpath(path.dirname(path.resolve(destination)));
  const canonicalDestination = path.join(destinationParent, path.basename(path.resolve(destination)));
  fail(!overlaps(canonicalDestination, storageDirectory), "DESKTOP_BACKUP_DESTINATION_OVERLAPS_STORAGE");
  const target = await privateDirectory(destination, true, false);
  fail(!overlaps(target, storageDirectory), "DESKTOP_BACKUP_DESTINATION_OVERLAPS_STORAGE");
  fail((await readdir(target)).length === 0, "DESKTOP_BACKUP_DESTINATION_NOT_EMPTY");
  const temporaryDump = path.join(secureTemporaryRoot, ".averidi-database-" + randomUUID() + ".dump");
  let complete = false;
  try {
    await runCommand(pgDump, [
      "--format=custom", "--no-owner", "--no-privileges",
      "--file", temporaryDump, "--dbname", db.toString()
    ], {
      env: { ...process.env, PGPASSWORD: dbPassword }
    });
    const database = await encryptFile(
      temporaryDump, path.join(target, "database.dump.enc"), secret, aad("database")
    );
    await rm(temporaryDump, { force: true });
    if (process.platform === "win32") verifyPrivateWindowsStorageDirectory(storageDirectory);
    const files = await storageFiles(storageDirectory);
    const storage = [];
    let total = 0n;
    for (const file of files) {
      const name = hash(Buffer.from(file.relative)) + ".enc";
      const encrypted = await encryptFile(
        file.full, path.join(target, name), secret, aad(file.relative)
      );
      total += BigInt(encrypted.size);
      storage.push({ path: file.relative, file: name, ...encrypted });
    }
    const manifest = {
      version: 1,
      product: "Averidi Dashboard Desktop",
      createdAt: now.toISOString(),
      postgresMajor: "18",
      database: { file: "database.dump.enc", ...database },
      storage,
      storageBytes: String(total)
    };
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", secret, nonce);
    cipher.setAAD(aad("manifest"));
    const manifestBytes = Buffer.concat([
      cipher.update(Buffer.from(JSON.stringify(manifest))),
      cipher.final()
    ]);
    await writePrivate(
      path.join(target, "manifest.enc"),
      Buffer.concat([MAGIC, nonce, cipher.getAuthTag(), manifestBytes])
    );
    complete = true;
    return {
      status: "COMPLETE",
      createdAt: manifest.createdAt,
      databaseBytes: database.size,
      storageObjects: storage.length,
      storageBytes: String(total)
    };
  } finally {
    await rm(temporaryDump, { force: true });
    if (!complete) await rm(target, { recursive: true, force: true });
  }
}

async function validateBackup(directory, secret, temporaryDirectory, storageDestination) {
  const root = await privateDirectory(directory, false, false);
  const manifest = await readManifest(root, secret);
  const dumpPath = path.join(temporaryDirectory, "verified-" + randomUUID() + ".dump");
  await decryptFile(
    path.join(root, manifest.database.file),
    dumpPath,
    secret,
    aad("database"),
    {
      size: manifest.database.size,
      sha256: manifest.database.sha256,
      encryptedSha256: manifest.database.encryptedSha256,
      encryptedBytes: manifest.database.encryptedBytes
    }
  );
  const storageDirectory = storageDestination ?? path.join(temporaryDirectory, "storage-validated");
  await mkdir(storageDirectory, { recursive: false, mode: 0o700 }).catch(error => {
    if (error.code !== "EEXIST") throw error;
  });
  fail((await readdir(storageDirectory)).length === 0, "DESKTOP_BACKUP_RESTORE_STAGE_NOT_EMPTY");
  let total = 0n;
  for (const item of manifest.storage) {
    total += BigInt(item.size);
    const target = path.join(storageDirectory, ...item.path.split("/"));
    fail(target.startsWith(storageDirectory + path.sep), "DESKTOP_BACKUP_STORAGE_PATH_INVALID");
    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    await decryptFile(
      path.join(root, item.file),
      target,
      secret,
      aad(item.path),
      {
        size: item.size,
        sha256: item.sha256,
        encryptedSha256: item.encryptedSha256,
        encryptedBytes: item.encryptedBytes
      }
    );
  }
  fail(String(total) === manifest.storageBytes, "DESKTOP_BACKUP_MANIFEST_INVALID");
  return { root, manifest, dumpPath, storageDirectory };
}

export async function inspectDesktopBackup({ directory, key, temporaryParent }) {
  const secret = keyBytes(key);
  const parent = temporaryParent ? path.resolve(temporaryParent) : path.dirname(path.resolve(directory));
  const temp = path.join(parent, ".averidi-inspect-" + randomUUID());
  const directories = await prepareDesktopDataDirectories(temp);
  try {
    const result = await validateBackup(
      directory, secret, directories.dataRoot, directories.storageRoot
    );
    return {
      createdAt: result.manifest.createdAt,
      databaseBytes: result.manifest.database.size,
      storageObjects: result.manifest.storage.length,
      storageBytes: result.manifest.storageBytes,
      postgresMajor: result.manifest.postgresMajor
    };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export async function restoreDesktopBackup({
  directory, storageRoot, databaseUrl: targetUrlValue, databaseAdminUrl,
  pgRestore, psql, key, runCommand = run
}) {
  const secret = keyBytes(key);
  const targetUrl = databaseUrl(targetUrlValue);
  const targetPassword = decodeURIComponent(targetUrl.password);
  targetUrl.password = "";
  fail(typeof pgRestore === "string" && path.isAbsolute(pgRestore) &&
    typeof psql === "string" && path.isAbsolute(psql),
  "DESKTOP_BACKUP_POSTGRES_TOOL_MISSING");
  const parent = path.dirname(path.resolve(storageRoot));
  const temp = path.join(parent, ".averidi-recovery-" + randomUUID());
  const temporaryDirectories = await prepareDesktopDataDirectories(temp);
  const temporaryRoot = temporaryDirectories.dataRoot;
  let active;
  let previousStorage;
  let previousStorageMoved = false;
  let stagedStorage;
  let createdDatabase;
  let oldDatabaseRenamed;
  let newDatabaseRenamed;
  const admin = adminDatabaseUrl(databaseAdminUrl);
  const adminPassword = decodeURIComponent(admin.password);
  admin.password = "";
  const adminEnv = { ...process.env, PGPASSWORD: adminPassword };
  const databaseName = decodeURIComponent(targetUrl.pathname.slice(1));
  const previousName = (databaseName + "_previous_" + randomUUID().replaceAll("-", "").slice(0, 8)).slice(0, 63);
  const restoreName = "averidi_restore_" + randomUUID().replaceAll("-", "").slice(0, 20);
  try {
    const result = await validateBackup(
      directory, secret, temporaryRoot, temporaryDirectories.storageRoot
    );
    fail(result.manifest.postgresMajor === "18", "DESKTOP_BACKUP_POSTGRES_VERSION_MISMATCH");
    active = await privateDirectory(storageRoot);
    fail(!overlaps(result.root, active), "DESKTOP_BACKUP_SOURCE_OVERLAPS_STORAGE");
    if (process.platform === "win32") {
      verifyPrivateWindowsStorageDirectory(active);
      verifyPrivateWindowsStorageDirectory(result.storageDirectory);
    }
    await runCommand(psql, [
      "--no-psqlrc", "--set", "ON_ERROR_STOP=1", "--dbname", admin.toString(),
      "--command", 'CREATE DATABASE "' + restoreName + '" OWNER "' + APPLICATION_USER +
        '" TEMPLATE template0 ENCODING \'UTF8\''
    ], { env: adminEnv });
    createdDatabase = true;
    const restoreUrl = new URL(targetUrl);
    restoreUrl.pathname = "/" + restoreName;
    await runCommand(pgRestore, [
      "--exit-on-error", "--no-owner", "--no-privileges",
      "--dbname", restoreUrl.toString(), result.dumpPath
    ], {
      env: { ...process.env, PGPASSWORD: targetPassword }
    });
    previousStorage = active + ".previous-" + new Date().toISOString().replace(/[:.]/g, "-") +
      "-" + randomUUID();
    await rename(active, previousStorage);
    previousStorageMoved = true;
    await rename(result.storageDirectory, active);
    stagedStorage = active;
    await runCommand(psql, [
      "--no-psqlrc", "--set", "ON_ERROR_STOP=1", "--dbname", admin.toString(),
      "--command", 'ALTER DATABASE "' + databaseName + '" RENAME TO "' + previousName + '"'
    ], { env: adminEnv });
    oldDatabaseRenamed = true;
    await runCommand(psql, [
      "--no-psqlrc", "--set", "ON_ERROR_STOP=1", "--dbname", admin.toString(),
      "--command", 'ALTER DATABASE "' + restoreName + '" RENAME TO "' + databaseName + '"'
    ], { env: adminEnv });
    newDatabaseRenamed = true;
    createdDatabase = false;
    return {
      status: "RESTORED",
      createdAt: result.manifest.createdAt,
      previousDatabase: previousName,
      previousStorage
    };
  } catch (error) {
    const rollbackErrors = [];
    const attemptRollback = async operation => {
      try { await operation(); } catch (rollbackError) { rollbackErrors.push(rollbackError); }
    };
    if (newDatabaseRenamed) {
      await attemptRollback(() => runCommand(psql, [
        "--no-psqlrc", "--set", "ON_ERROR_STOP=1", "--dbname", admin.toString(),
        "--command", 'ALTER DATABASE "' + databaseName + '" RENAME TO "' + restoreName + '"'
      ], { env: adminEnv }));
    }
    if (oldDatabaseRenamed) {
      await attemptRollback(() => runCommand(psql, [
        "--no-psqlrc", "--set", "ON_ERROR_STOP=1", "--dbname", admin.toString(),
        "--command", 'ALTER DATABASE "' + previousName + '" RENAME TO "' + databaseName + '"'
      ], { env: adminEnv }));
    }
    if (stagedStorage) {
      await attemptRollback(() => rm(stagedStorage, { recursive: true, force: true }));
    }
    if (previousStorageMoved) {
      await attemptRollback(() => rename(previousStorage, active));
    }
    if (createdDatabase || newDatabaseRenamed) {
      await attemptRollback(() => runCommand(psql, [
        "--no-psqlrc", "--set", "ON_ERROR_STOP=1", "--dbname", admin.toString(),
        "--command", 'DROP DATABASE IF EXISTS "' + restoreName + '" WITH (FORCE)'
      ], { env: adminEnv }));
    }
    if (rollbackErrors.length) {
      const failure = new AggregateError([error, ...rollbackErrors], "DESKTOP_BACKUP_ROLLBACK_FAILED");
      failure.code = "DESKTOP_BACKUP_ROLLBACK_FAILED";
      throw failure;
    }
    throw error;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
