import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const SYSTEM_SID = "S-1-5-18";
const ADMINISTRATORS_SID = "S-1-5-32-544";

/**
 * Parse the UTF-16LE SDDL export format produced by icacls /save.
 * Windows writes the path and DACL record as text; the DACL can be on the
 * same line as the path or on its own line depending on the Windows build.
 */
export function assertPrivateWindowsStorageAclExport(exportBuffer, userSid) {
  if (!Buffer.isBuffer(exportBuffer) || typeof userSid !== "string" ||
      !/^S-1-(?:\d+-){1,14}\d+$/.test(userSid)) {
    throw new Error("DASHBOARD_STORAGE_WINDOWS_ACL_EXPORT_INVALID");
  }
  const text = exportBuffer.toString("utf16le").replace(/^\uFEFF/, "");
  const daclRecords = text.split(/\r?\n/)
    .map(line => {
      const index = line.indexOf("D:");
      return index < 0 ? "" : line.slice(index).trim();
    })
    .filter(Boolean);
  if (daclRecords.length !== 1) {
    throw new Error("DASHBOARD_STORAGE_WINDOWS_ACL_EXPORT_INVALID");
  }
  const sddl = daclRecords[0];
  if (!/^D:P(?:AI)?/.test(sddl)) {
    throw new Error("DASHBOARD_STORAGE_WINDOWS_DACL_INHERITANCE_ENABLED");
  }

  const expected = [userSid, SYSTEM_SID, ADMINISTRATORS_SID];
  const aces = [...sddl.matchAll(/\(([^;]+);([^;]*);([^;]*);([^;]*);([^;]*);([^)]+)\)/g)];
  if (aces.length !== 3) throw new Error("DASHBOARD_STORAGE_WINDOWS_ACL_ENTRY_COUNT_INVALID");
  const seen = [];
  for (const ace of aces) {
    const [, type, flags, rights, objectType, inheritedObjectType, rawSid] = ace;
    const sid = rawSid === "SY" ? SYSTEM_SID : rawSid === "BA" ? ADMINISTRATORS_SID :
      rawSid === "LA" && userSid.endsWith("-500") ? userSid : rawSid;
    if (type !== "A" || flags !== "OICI" || rights !== "FA" ||
        objectType !== "" || inheritedObjectType !== "" || !expected.includes(sid) || seen.includes(sid)) {
      throw new Error("DASHBOARD_STORAGE_WINDOWS_ACL_NOT_PRIVATE: " + sddl);
    }
    seen.push(sid);
  }
  if (expected.some(sid => !seen.includes(sid))) {
    throw new Error("DASHBOARD_STORAGE_WINDOWS_ACL_PRINCIPAL_MISSING");
  }
}

/**
 * Verify the actual NTFS DACL using icacls' SID-based SDDL export.
 * Exactly three protected explicit FullControl allow ACEs are permitted:
 * current user, Local System and built-in Administrators.
 */
export function verifyPrivateWindowsStorageDirectory(directory, userSid) {
  if (process.platform !== "win32") throw new Error("WINDOWS_STORAGE_ACL_CHECK_ON_NON_WINDOWS");
  let sid = userSid;
  if (sid === undefined) {
    const output = execFileSync("whoami.exe", ["/user", "/fo", "csv", "/nh"], {
      encoding: "utf8", windowsHide: true, shell: false, timeout: 5000
    });
    sid = output.match(/S-1-(?:\d+-){1,14}\d+/)?.[0];
  }
  if (!sid || !/^S-1-(?:\d+-){1,14}\d+$/.test(sid)) {
    throw new Error("DASHBOARD_STORAGE_WINDOWS_USER_SID_UNAVAILABLE");
  }
  const temporaryRoot = mkdtempSync(path.join(tmpdir(), "averidi-storage-acl-"));
  const aclFile = path.join(temporaryRoot, "directory.acl");
  try {
    execFileSync("icacls.exe", [directory, "/save", aclFile], {
      encoding: "utf8", windowsHide: true, shell: false, timeout: 10000
    });
    assertPrivateWindowsStorageAclExport(readFileSync(aclFile), sid);
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
}
