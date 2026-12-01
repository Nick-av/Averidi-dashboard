import { execFileSync } from "node:child_process";
import { chmod, lstat, mkdir, realpath } from "node:fs/promises";
import path from "node:path";
import { verifyPrivateWindowsStorageDirectory } from "../../src/server/windows-storage-acl.mjs";

const WINDOWS_SYSTEM_SID = "*S-1-5-18";
const WINDOWS_ADMINISTRATORS_SID = "*S-1-5-32-544";

function isWithin(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === "" || (relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative));
}

function windowsCurrentUserSid() {
  const output = execFileSync("whoami.exe", ["/user", "/fo", "csv", "/nh"], {
    encoding: "utf8",
    windowsHide: true,
    shell: false,
    timeout: 5000
  });
  const sid = output.match(/S-1-(?:\d+-){1,14}\d+/)?.[0];
  if (!sid) throw new Error("DESKTOP_STORAGE_WINDOWS_USER_SID_UNAVAILABLE");
  return "*" + sid;
}

function restrictWindowsDirectory(directory, userSid) {
  const grants = [
    userSid + ":(OI)(CI)F",
    WINDOWS_SYSTEM_SID + ":(OI)(CI)F",
    WINDOWS_ADMINISTRATORS_SID + ":(OI)(CI)F"
  ];
  // Remove any pre-existing explicit grants before applying the allowlist.
  execFileSync("icacls.exe", [directory, "/reset"], {
    encoding: "utf8", windowsHide: true, shell: false, timeout: 10000
  });
  execFileSync("icacls.exe", [directory, "/inheritance:r", "/grant:r", ...grants], {
    encoding: "utf8",
    windowsHide: true,
    shell: false,
    timeout: 15000
  });
  verifyPrivateWindowsStorageDirectory(directory, userSid.replace(/^\*/, ""));
}

async function ensurePrivateDirectory(directory, { windowsUserSid } = {}) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error("DESKTOP_STORAGE_DIRECTORY_NOT_REGULAR");
  }
  if (process.platform === "win32") {
    restrictWindowsDirectory(directory, windowsUserSid);
  } else {
    await chmod(directory, 0o700);
    const secured = await lstat(directory);
    if ((secured.mode & 0o077) !== 0) throw new Error("DESKTOP_STORAGE_POSIX_PERMISSIONS_FAILED");
    if (typeof process.getuid === "function" && secured.uid !== process.getuid()) {
      throw new Error("DESKTOP_STORAGE_DIRECTORY_OWNER_MISMATCH");
    }
  }
  const canonical = await realpath(directory);
  if (canonical !== directory) throw new Error("DESKTOP_STORAGE_DIRECTORY_SYMLINK");
  return canonical;
}

/**
 * Creates the desktop-only data layout below Electron's per-user userData path.
 * The caller supplies app.getPath("userData") from the trusted main process.
 * No directory is created in the install bundle, repository, website or temp root.
 */
export async function prepareDesktopDataDirectories(userDataPath) {
  if (typeof userDataPath !== "string" || !path.isAbsolute(userDataPath) ||
      path.resolve(userDataPath) === path.parse(path.resolve(userDataPath)).root) {
    throw new Error("DESKTOP_STORAGE_INVALID_USER_DATA_PATH");
  }

  const appDataRoot = path.resolve(userDataPath);
  await mkdir(appDataRoot, { recursive: true, mode: 0o700 });
  const appStat = await lstat(appDataRoot);
  if (!appStat.isDirectory() || appStat.isSymbolicLink()) {
    throw new Error("DESKTOP_STORAGE_USER_DATA_ROOT_NOT_REGULAR");
  }
  // macOS may expose an ancestor through a system alias (for example /var -> /private/var).
  // Reject a symlink at the userData leaf, but use its canonical absolute path for all children.
  const canonicalAppRoot = await realpath(appDataRoot);

  const windowsUserSid = process.platform === "win32" ? windowsCurrentUserSid() : undefined;
  const dataRoot = await ensurePrivateDirectory(path.join(canonicalAppRoot, "data"), { windowsUserSid });
  const databaseRoot = await ensurePrivateDirectory(path.join(dataRoot, "database"), { windowsUserSid });
  const storageRoot = await ensurePrivateDirectory(path.join(dataRoot, "storage"), { windowsUserSid });

  for (const directory of [databaseRoot, storageRoot]) {
    if (!isWithin(dataRoot, directory)) throw new Error("DESKTOP_STORAGE_PATH_ESCAPES_DATA_ROOT");
  }

  return Object.freeze({
    appDataRoot: canonicalAppRoot,
    dataRoot,
    databaseRoot,
    storageRoot,
    environment: Object.freeze({
      DASHBOARD_STORAGE_BACKEND: "local",
      DASHBOARD_STORAGE_ROOT: storageRoot
    })
  });
}
