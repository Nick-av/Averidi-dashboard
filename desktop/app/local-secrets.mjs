import { randomBytes } from "node:crypto";
import { open, lstat, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";

const FILE_MAGIC = Buffer.from("AVD1", "ascii");

function validSecrets(value) {
  return value && typeof value === "object" &&
    typeof value.databasePassword === "string" && /^[A-Za-z0-9_-]{48,}$/.test(value.databasePassword) &&
    typeof value.sessionSecret === "string" && value.sessionSecret.length >= 48;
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
    if (encrypted.length <= FILE_MAGIC.length || !encrypted.subarray(0, FILE_MAGIC.length).equals(FILE_MAGIC)) {
      throw new Error("DESKTOP_SECRETS_FILE_FORMAT_INVALID");
    }
    let secrets;
    try {
      secrets = JSON.parse(safeStorage.decryptString(encrypted.subarray(FILE_MAGIC.length)));
    } catch {
      throw new Error("DESKTOP_SECRETS_DECRYPTION_FAILED");
    }
    if (!validSecrets(secrets)) throw new Error("DESKTOP_SECRETS_CONTENT_INVALID");
    return Object.freeze({ ...secrets });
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
    databasePassword: randomSecret(),
    sessionSecret: randomSecret()
  };
  if (!validSecrets(secrets)) throw new Error("DESKTOP_SECRETS_GENERATION_FAILED");
  const encrypted = Buffer.concat([
    FILE_MAGIC,
    safeStorage.encryptString(JSON.stringify(secrets))
  ]);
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
  if (process.platform !== "win32") {
    const saved = await lstat(file);
    if ((saved.mode & 0o077) !== 0) throw new Error("DESKTOP_SECRETS_FILE_PERMISSIONS_INVALID");
  }
  return Object.freeze(secrets);
}
