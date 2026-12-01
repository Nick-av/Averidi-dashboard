import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, lstat, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { prepareDesktopDataDirectories } from "../local-data-directory.mjs";
import { assertPrivateWindowsStorageAclExport, verifyPrivateWindowsStorageDirectory } from "../../../src/server/windows-storage-acl.mjs";


test("parses UTF-16LE icacls exports and rejects broad or inherited access", () => {
  const userSid = "S-1-5-21-111111111-222222222-333333333-1001";
  const allowed = `D:PAI(A;OICI;FA;;;${userSid})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`;
  const exportBuffer = Buffer.from(`AveridiData\r\n${allowed}\r\n`, "utf16le");
  assert.doesNotThrow(() => assertPrivateWindowsStorageAclExport(exportBuffer, userSid));
  const drivePathExport = Buffer.from(`D:\\runner\\data\\r\\nD:PAI(A;OICI;FA;;;${userSid})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)\\r\\n`, "utf16le");
  assert.doesNotThrow(() => assertPrivateWindowsStorageAclExport(drivePathExport, userSid));
  const localAdministratorSid = "S-1-5-21-111111111-222222222-333333333-500";
  const administratorExport = Buffer.from(`D:PAI(A;OICI;FA;;;LA)(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`, "utf16le");
  assert.doesNotThrow(() => assertPrivateWindowsStorageAclExport(administratorExport, localAdministratorSid));
  const broadGrant = Buffer.from(`AveridiData ${allowed.replace(")", ")(A;OICI;FA;;;S-1-5-32-545)")}`, "utf16le");
  assert.throws(() => assertPrivateWindowsStorageAclExport(broadGrant, userSid),
    /DASHBOARD_STORAGE_WINDOWS_ACL_ENTRY_COUNT_INVALID/);
  const inherited = Buffer.from(allowed.replace("D:PAI", "D:AI"), "utf16le");
  assert.throws(() => assertPrivateWindowsStorageAclExport(inherited, userSid),
    /DASHBOARD_STORAGE_WINDOWS_DACL_INHERITANCE_ENABLED/);
});

test("creates private per-user database and Dashboard storage directories", async () => {
  const parent = await mkdtemp(path.join(tmpdir(), "averidi-desktop-storage-"));
  const userData = path.join(parent, "Averidi Dashboard");
  try {
    const result = await prepareDesktopDataDirectories(userData);
    assert.equal(result.appDataRoot, await realpath(userData));
    assert.equal(result.dataRoot, path.join(result.appDataRoot, "data"));
    assert.equal(result.databaseRoot, path.join(result.appDataRoot, "data", "database"));
    assert.equal(result.storageRoot, path.join(result.appDataRoot, "data", "storage"));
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
      assert.doesNotThrow(() => verifyPrivateWindowsStorageDirectory(result.dataRoot));
      assert.doesNotThrow(() => verifyPrivateWindowsStorageDirectory(result.databaseRoot));
      assert.doesNotThrow(() => verifyPrivateWindowsStorageDirectory(result.storageRoot));
      execFileSync("icacls.exe", [result.dataRoot, "/grant", "*S-1-5-32-545:(OI)(CI)F"], {
        encoding: "utf8", windowsHide: true, shell: false
      });
      assert.throws(() => verifyPrivateWindowsStorageDirectory(result.dataRoot));
      await prepareDesktopDataDirectories(userData);
      assert.doesNotThrow(() => verifyPrivateWindowsStorageDirectory(result.dataRoot));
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
    if (process.platform === "win32") assert.doesNotThrow(() => verifyPrivateWindowsStorageDirectory(directories.storageRoot));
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
