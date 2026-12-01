import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, lstat, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { prepareDesktopDataDirectories } from "../local-data-directory.mjs";

test("creates private per-user database and Dashboard storage directories", async () => {
  const parent = await mkdtemp(path.join(tmpdir(), "averidi-desktop-storage-"));
  const userData = path.join(parent, "Averidi Dashboard");
  try {
    const result = await prepareDesktopDataDirectories(userData);
    assert.equal(result.appDataRoot, await realpath(userData));
    assert.equal(result.dataRoot, path.join(userData, "data"));
    assert.equal(result.databaseRoot, path.join(userData, "data", "database"));
    assert.equal(result.storageRoot, path.join(userData, "data", "storage"));
    assert.deepEqual(result.environment, {
      DASHBOARD_STORAGE_BACKEND: "local",
      DASHBOARD_STORAGE_ROOT: result.storageRoot
    });
    for (const directory of [result.dataRoot, result.databaseRoot, result.storageRoot]) {
      const stat = await lstat(directory);
      assert.ok(stat.isDirectory());
      assert.equal(stat.isSymbolicLink(), false);
      if (process.platform !== "win32") assert.equal(stat.mode & 0o077, 0);
    }
    if (process.platform === "win32") {
      const { execFileSync } = await import("node:child_process");
      const acl = execFileSync("icacls.exe", [result.dataRoot], { encoding: "utf8", windowsHide: true, shell: false });
      assert.match(acl, /S-1-5-18/);
      assert.match(acl, /S-1-5-32-544/);
    }
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test("existing Dashboard storage implementation writes, reads and refuses replacement locally", async () => {
  const parent = await mkdtemp(path.join(tmpdir(), "averidi-desktop-storage-"));
  const previousRoot = process.env.DASHBOARD_STORAGE_ROOT;
  const previousBackend = process.env.DASHBOARD_STORAGE_BACKEND;
  try {
    const directories = await prepareDesktopDataDirectories(path.join(parent, "Averidi Dashboard"));
    process.env.DASHBOARD_STORAGE_ROOT = directories.storageRoot;
    process.env.DASHBOARD_STORAGE_BACKEND = "local";
    const storage = await import("../../../src/server/storage.ts");
    const key = storage.dashboardStorageKey("desktop_workspace", "dataset_1", "version_1");
    const original = Buffer.from("id,amount\n001,125\n");
    await storage.writeDashboardObject(key, original);
    assert.deepEqual(await storage.readDashboardObject(key), original);
    await assert.rejects(
      () => storage.writeDashboardObject(key, Buffer.from("replacement")),
      error => error?.code === "EEXIST"
    );
    assert.deepEqual(await storage.readDashboardObject(key), original);
    assert.ok((await readFile(storage.dashboardStoragePath(key))).equals(original));
  } finally {
    if (previousRoot === undefined) delete process.env.DASHBOARD_STORAGE_ROOT;
    else process.env.DASHBOARD_STORAGE_ROOT = previousRoot;
    if (previousBackend === undefined) delete process.env.DASHBOARD_STORAGE_BACKEND;
    else process.env.DASHBOARD_STORAGE_BACKEND = previousBackend;
    await rm(parent, { recursive: true, force: true });
  }
});
