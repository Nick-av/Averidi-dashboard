import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const SYSTEM_SID = "S-1-5-18";
const ADMINISTRATORS_SID = "S-1-5-32-544";

function currentUserSid() {
  const output = execFileSync("whoami.exe", ["/user", "/fo", "csv", "/nh"], {
    encoding: "utf8", windowsHide: true, shell: false, timeout: 5000
  });
  const sid = output.match(/S-1-(?:\d+-){1,14}\d+/)?.[0];
  if (!sid) throw new Error("DASHBOARD_STORAGE_WINDOWS_USER_SID_UNAVAILABLE");
  return sid;
}

/**
 * Verify the actual NTFS DACL using icacls' SID-based SDDL export.
 * Exactly three protected explicit FullControl allow ACEs are permitted:
 * current user, Local System and built-in Administrators.
 */
export async function verifyPrivateWindowsStorageDirectory(directory, userSid = currentUserSid()) {
  if (process.platform !== "win32") throw new Error("WINDOWS_STORAGE_ACL_CHECK_ON_NON_WINDOWS");
  const expected = [userSid, SYSTEM_SID, ADMINISTRATORS_SID];
  const temporaryRoot = await mkdtemp(path.join(tmpdir(), "averidi-storage-acl-"));
  const aclFile = path.join(temporaryRoot, "directory.acl");
  try {
    execFileSync("icacls.exe", [directory, "/save", aclFile], {
      encoding: "utf8", windowsHide: true, shell: false, timeout: 10000
    });
    const exported = await readFile(aclFile, "utf8");
    const lines = exported.split(/\r?\n/).filter(line => line.trim());
    if (lines.length !== 1) throw new Error("DASHBOARD_STORAGE_WINDOWS_ACL_EXPORT_INVALID");
    const daclStart = lines[0].indexOf(" D:");
    if (daclStart < 0) throw new Error("DASHBOARD_STORAGE_WINDOWS_ACL_EXPORT_INVALID");
    const sddl = lines[0].slice(daclStart + 1);
    if (!/^D:P(?:AI)?/.test(sddl)) throw new Error("DASHBOARD_STORAGE_WINDOWS_DACL_INHERITANCE_ENABLED");
    const aces = [...sddl.matchAll(/\(([^;]+);([^;]*);([^;]*);([^;]*);([^;]*);([^)]+)\)/g)];
    if (aces.length !== 3) throw new Error("DASHBOARD_STORAGE_WINDOWS_ACL_ENTRY_COUNT_INVALID");
    const seen = [];
    for (const ace of aces) {
      const [, type, flags, rights, objectType, inheritedObjectType, sid] = ace;
      if (type !== "A" || flags !== "OICI" || rights !== "FA" ||
          objectType !== "" || inheritedObjectType !== "" || !expected.includes(sid) || seen.includes(sid)) {
        throw new Error("DASHBOARD_STORAGE_WINDOWS_ACL_NOT_PRIVATE");
      }
      seen.push(sid);
    }
    if (expected.some(sid => !seen.includes(sid))) {
      throw new Error("DASHBOARD_STORAGE_WINDOWS_ACL_PRINCIPAL_MISSING");
    }
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
}
