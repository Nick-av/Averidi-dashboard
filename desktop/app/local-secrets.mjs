import { randomBytes } from "node:crypto";
import { open, lstat, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";

const FILE_MAGIC_V1 = Buffer.from("AVD1", "ascii");
const FILE_MAGIC = Buffer.from("AVD2", "ascii");

function validPassword(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{48,}$/.test(value);
}

function validSecrets(value) {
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
  } finally {
    await handle.close();
  }
  try {
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  const saved = await lstat(file);
  if (process.platform !== "win32" && (saved.mode & 0o077) !== 0) {
    throw new Error("DESKTOP_SECRETS_FILE_PERMISSIONS_INVALID");
  }
}

/**
 * Store desktop-only credentials encrypted by Electron safeStorage
 * (Windows DPAPI / macOS Keychain). Never fall back to plaintext storage.
 */
export async function loadOrCreateDesktopSecrets({
  dataRoot,
  databaseDirectory,
  safeStorage,
  randomSecret = () => randomBytes(48).toString("base64url")
}) {
  if (typeof dataRoot !== "string" || !path.isAbsolute(dataRoot) ||
      typeof databaseDirectory !== "string" || !path.isAbsolute(databaseDirectory) ||
      !safeStorage || typeof safeStorage.isEncryptionAvailable !== "function" ||
      typeof safeStorage.encryptString !== "function" || typeof safeStorage.decryptString !== "function") {
    throw new Error("DESKTOP_SECRETS_INVALID_CONFIGURATION");
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("DESKTOP_SECRETS_OS_ENCRYPTION_UNAVAILABLE");
  }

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
    if (encrypted.subarray(0, FILE_MAGIC.length).equals(FILE_MAGIC)) version = 2;
    else if (encrypted.subarray(0, FILE_MAGIC_V1.length).equals(FILE_MAGIC_V1)) version = 1;
    else throw new Error("DESKTOP_SECRETS_FILE_FORMAT_INVALID");
    let decoded;
    try {
      decoded = JSON.parse(safeStorage.decryptString(encrypted.subarray(FILE_MAGIC.length)));
    } catch {
      throw new Error("DESKTOP_SECRETS_DECRYPTION_FAILED");
    }
    if (version === 2) {
      if (!validSecrets(decoded)) throw new Error("DESKTOP_SECRETS_CONTENT_INVALID");
      return Object.freeze({ ...decoded });
    }
    if (!validVersionOneSecrets(decoded)) throw new Error("DESKTOP_SECRETS_CONTENT_INVALID");
    const migrated = {
      databaseAdminPassword: decoded.databasePassword,
      databasePassword: randomSecret(),
      sessionSecret: decoded.sessionSecret
    };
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
  if (existingCluster || existingMarker) {
    throw new Error("DESKTOP_SECRETS_MISSING_FOR_EXISTING_DATABASE");
  }

  const secrets = {
    databaseAdminPassword: randomSecret(),
    databasePassword: randomSecret(),
    sessionSecret: randomSecret()
  };
  if (!validSecrets(secrets) || secrets.databaseAdminPassword === secrets.databasePassword) {
    throw new Error("DESKTOP_SECRETS_GENERATION_FAILED");
  }
  await writeEncryptedSecrets(file, secrets, safeStorage);
  return Object.freeze(secrets);
}
