import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadOrCreateDesktopSecrets } from "../local-secrets.mjs";

function fakeSafeStorage() {
  return {
    isEncryptionAvailable: () => true,
    encryptString: value => Buffer.from("encrypted:" + value, "utf8"),
    decryptString: value => {
      const text = Buffer.from(value).toString("utf8");
      if (!text.startsWith("encrypted:")) throw new Error("invalid ciphertext");
      return text.slice("encrypted:".length);
    }
  };
}

test("creates and reloads OS-encrypted database and session credentials", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "averidi-desktop-secrets-"));
  const dataRoot = path.join(root, "data");
  const databaseDirectory = path.join(dataRoot, "database");
  await mkdir(databaseDirectory, { recursive: true });
  try {
    const safeStorage = fakeSafeStorage();
    const first = await loadOrCreateDesktopSecrets({ dataRoot, databaseDirectory, safeStorage });
    assert.match(first.databaseAdminPassword, /^[A-Za-z0-9_-]{48,}$/);
    assert.match(first.databasePassword, /^[A-Za-z0-9_-]{48,}$/);
    assert.notEqual(first.databaseAdminPassword, first.databasePassword);
    assert.ok(first.sessionSecret.length >= 48);
    const stored = await readFile(path.join(dataRoot, "desktop-secrets.bin"));
    assert.equal(stored.subarray(0, 4).toString("ascii"), "AVD2");
    assert.equal(stored.includes(Buffer.from(first.databaseAdminPassword)), false);
    assert.equal(stored.includes(Buffer.from(first.databasePassword)), false);
    assert.equal(stored.includes(Buffer.from(first.sessionSecret)), false);
    const second = await loadOrCreateDesktopSecrets({ dataRoot, databaseDirectory, safeStorage });
    assert.deepEqual(second, first);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("migrates the previous encrypted credential format to separate database roles", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "averidi-desktop-secrets-"));
  const dataRoot = path.join(root, "data");
  const databaseDirectory = path.join(dataRoot, "database");
  await mkdir(databaseDirectory, { recursive: true });
  const safeStorage = fakeSafeStorage();
  const previous = { databasePassword: "p".repeat(48), sessionSecret: "s".repeat(48) };
  const encrypted = Buffer.concat([Buffer.from("AVD1"), safeStorage.encryptString(JSON.stringify(previous))]);
  await writeFile(path.join(dataRoot, "desktop-secrets.bin"), encrypted, { mode: 0o600 });
  try {
    const migrated = await loadOrCreateDesktopSecrets({ dataRoot, databaseDirectory, safeStorage });
    assert.equal(migrated.databaseAdminPassword, previous.databasePassword);
    assert.notEqual(migrated.databasePassword, previous.databasePassword);
    assert.equal(migrated.sessionSecret, previous.sessionSecret);
    const saved = await readFile(path.join(dataRoot, "desktop-secrets.bin"));
    assert.equal(saved.subarray(0, 4).toString("ascii"), "AVD2");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test("does not silently replace missing credentials for an existing PostgreSQL cluster", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "averidi-desktop-secrets-"));
  const dataRoot = path.join(root, "data");
  const databaseDirectory = path.join(dataRoot, "database");
  await mkdir(databaseDirectory, { recursive: true });
  await writeFile(path.join(databaseDirectory, "PG_VERSION"), "18\n");
  try {
    await assert.rejects(() => loadOrCreateDesktopSecrets({
      dataRoot, databaseDirectory, safeStorage: fakeSafeStorage()
    }), /DESKTOP_SECRETS_MISSING_FOR_EXISTING_DATABASE/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("does not recreate a database whose initialization marker survives a missing cluster", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "averidi-desktop-secrets-"));
  const dataRoot = path.join(root, "data");
  const databaseDirectory = path.join(dataRoot, "database");
  await mkdir(databaseDirectory, { recursive: true });
  await writeFile(path.join(dataRoot, ".postgresql-18-initialized"), "18");
  try {
    await assert.rejects(() => loadOrCreateDesktopSecrets({
      dataRoot, databaseDirectory, safeStorage: fakeSafeStorage()
    }), /DESKTOP_SECRETS_MISSING_FOR_EXISTING_DATABASE/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test("fails closed when OS-backed encryption is unavailable", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "averidi-desktop-secrets-"));
  try {
    await assert.rejects(() => loadOrCreateDesktopSecrets({
      dataRoot: root,
      databaseDirectory: path.join(root, "database"),
      safeStorage: { ...fakeSafeStorage(), isEncryptionAvailable: () => false }
    }), /DESKTOP_SECRETS_OS_ENCRYPTION_UNAVAILABLE/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
