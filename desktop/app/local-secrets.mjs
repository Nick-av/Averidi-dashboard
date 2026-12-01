import { randomBytes, randomUUID } from "node:crypto";
import { open, lstat, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";

const FILE_MAGIC_V1 = Buffer.from("AVD1", "ascii");
const FILE_MAGIC_V2 = Buffer.from("AVD2", "ascii");
const FILE_MAGIC = Buffer.from("AVD3", "ascii");

function validPassword(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{48,}$/.test(value);
}
function validInstallationId(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function validSecrets(value) {
  return value && typeof value === "object" &&
    validPassword(value.databaseAdminPassword) &&
    validPassword(value.databasePassword) &&
    typeof value.sessionSecret === "string" && value.sessionSecret.length >= 48 &&
    validInstallationId(value.installationId);
}
function validVersionTwoSecrets(value) {
  return value && typeof value === "object" &&
    validPassword(value.databaseAdminPassword) &&
    validPassword(value.databasePassword) &&
    typeof value.sessionSecret === "string" && value.sessionSecret.length >= 48;
}
function validVersionOneSecrets(value) {
  return value && typeof value === "object" &&
    validPassword(value.databasePassword) &&
    typeof value.sessionSecret === "string" && value.sessionSecret.length >= 48;
}
async function writeEncryptedSecrets(file, secrets, safeStorage) {
  const encrypted = Buffer.concat([FILE_MAGIC, safeStorage.encryptString(JSON.stringify(secrets))]);
  const temporary = file + ".tmp-" + randomBytes(12).toString("hex");
  const handle = await open(temporary, "wx", 0o600);
  try {
    await handle.writeFile(encrypted);
    await handle.sync();
  } finally { await handle.close(); }
  try { await rename(temporary, file); }
  catch (error) { await rm(temporary, { force: true }); throw error; }
  const saved = await lstat(file);
  if (process.platform !== "win32" && (saved.mode & 0o077) !== 0) {
    throw new Error("DESKTOP_SECRETS_FILE_PERMISSIONS_INVALID");
  }
}

/** Store credentials and a stable installation identity encrypted by OS-backed Electron safeStorage. */
export async function loadOrCreateDesktopSecrets({
  dataRoot, databaseDirectory, safeStorage,
  randomSecret = () => randomBytes(48).toString("base64url"),
  createInstallationId = randomUUID
}) {
  if (typeof dataRoot !== "string" || !path.isAbsolute(dataRoot) ||
      typeof databaseDirectory !== "string" || !path.isAbsolute(databaseDirectory) ||
      !safeStorage || typeof safeStorage.isEncryptionAvailable !== "function" ||
      typeof safeStorage.encryptString !== "function" || typeof safeStorage.decryptString !== "function") {
    throw new Error("DESKTOP_SECRETS_INVALID_CONFIGURATION");
  }
  if (!safeStorage.isEncryptionAvailable()) throw new Error("DESKTOP_SECRETS_OS_ENCRYPTION_UNAVAILABLE");
  const file = path.join(dataRoot, "desktop-secrets.bin");
  const existing = await lstat(file).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (existing) {
    if (!existing.isFile() || existing.isSymbolicLink()) throw new Error("DESKTOP_SECRETS_FILE_NOT_REGULAR");
    if (process.platform !== "win32" && (existing.mode & 0o077) !== 0) {
      throw new Error("DESKTOP_SECRETS_FILE_PERMISSIONS_INVALID");
    }
    const encrypted = await readFile(file);
    let version;
    if (encrypted.subarray(0, FILE_MAGIC.length).equals(FILE_MAGIC)) version = 3;
    else if (encrypted.subarray(0, FILE_MAGIC_V2.length).equals(FILE_MAGIC_V2)) version = 2;
    else if (encrypted.subarray(0, FILE_MAGIC_V1.length).equals(FILE_MAGIC_V1)) version = 1;
    else throw new Error("DESKTOP_SECRETS_FILE_FORMAT_INVALID");
    let decoded;
    try { decoded = JSON.parse(safeStorage.decryptString(encrypted.subarray(4))); }
    catch { throw new Error("DESKTOP_SECRETS_DECRYPTION_FAILED"); }
    if (version === 3) {
      if (!validSecrets(decoded)) throw new Error("DESKTOP_SECRETS_CONTENT_INVALID");
      return Object.freeze({ ...decoded });
    }
    let migrated;
    if (version === 2) {
      if (!validVersionTwoSecrets(decoded)) throw new Error("DESKTOP_SECRETS_CONTENT_INVALID");
      migrated = { ...decoded, installationId: createInstallationId() };
    } else {
      if (!validVersionOneSecrets(decoded)) throw new Error("DESKTOP_SECRETS_CONTENT_INVALID");
      migrated = {
        databaseAdminPassword: decoded.databasePassword,
        databasePassword: randomSecret(),
        sessionSecret: decoded.sessionSecret,
        installationId: createInstallationId()
      };
    }
    if (!validSecrets(migrated)) throw new Error("DESKTOP_SECRETS_GENERATION_FAILED");
    await writeEncryptedSecrets(file, migrated, safeStorage);
    return Object.freeze(migrated);
  }

  const clusterVersion = path.join(databaseDirectory, "PG_VERSION");
  const initializationMarker = path.join(dataRoot, ".postgresql-18-initialized");
  const existingCluster = await lstat(clusterVersion).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  const existingMarker = await lstat(initializationMarker).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (existingCluster || existingMarker) throw new Error("DESKTOP_SECRETS_MISSING_FOR_EXISTING_DATABASE");

  const secrets = {
    databaseAdminPassword: randomSecret(),
    databasePassword: randomSecret(),
    sessionSecret: randomSecret(),
    installationId: createInstallationId()
  };
  if (!validSecrets(secrets) || secrets.databaseAdminPassword === secrets.databasePassword) {
    throw new Error("DESKTOP_SECRETS_GENERATION_FAILED");
  }
  await writeEncryptedSecrets(file, secrets, safeStorage);
  return Object.freeze(secrets);
}
