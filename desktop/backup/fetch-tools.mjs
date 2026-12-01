import { createHash } from "node:crypto";
import { cp, lstat, mkdir, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const VERSION = "18.7.0";
const POSTGRES_VERSION = "18.7";
const root = fileURLToPath(new URL("./", import.meta.url));
const assets = {
  "darwin-arm64": {
    target: "aarch64-apple-darwin",
    sha256: "86456c0ed99d2466524eaa074db6580cf7d748b91042e252c83eaca9a9d216e7"
  },
  "darwin-x64": {
    target: "x86_64-apple-darwin",
    sha256: "9cd649259d6bf4af60a235e772c83853df215b63f4c1967c2eed7f9376aefb89"
  },
  "windows-x64": {
    target: "x86_64-pc-windows-msvc",
    sha256: "6e054adb854dbed1f78f9933a1c65737d85a47d2446ce0e9b5f055fb3794fe5c"
  }
};
function platformKey() {
  if (process.platform === "win32" && process.arch === "x64") return "windows-x64";
  if (process.platform === "darwin" && process.arch === "x64") return "darwin-x64";
  if (process.platform === "darwin" && process.arch === "arm64") return "darwin-arm64";
  throw new Error("DESKTOP_BACKUP_TOOLS_UNSUPPORTED_PLATFORM");
}
async function findBin(directory) {
  const ownBin = path.join(directory, "bin");
  const executableNames = process.platform === "win32"
    ? ["pg_dump.exe", "pg_restore.exe", "psql.exe"]
    : ["pg_dump", "pg_restore", "psql"];
  if (await Promise.all(executableNames.map(name =>
    lstat(path.join(ownBin, name)).then(info => info.isFile()).catch(() => false)
  )).then(values => values.every(Boolean))) return directory;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const candidate = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      const bin = path.join(candidate, "bin");
      const names = process.platform === "win32"
        ? ["pg_dump.exe", "pg_restore.exe", "psql.exe"]
        : ["pg_dump", "pg_restore", "psql"];
      if (await Promise.all(names.map(name => lstat(path.join(bin, name)).then(info => info.isFile()).catch(() => false))).then(values => values.every(Boolean))) {
        return candidate;
      }
      const nested = await findBin(candidate);
      if (nested) return nested;
    }
  }
  return null;
}
function versionOf(executable) {
  const result = spawnSync(executable, ["--version"], { encoding: "utf8", windowsHide: true, shell: false, timeout: 10000 });
  if (result.error || result.status !== 0 || !new RegExp("\\b" + POSTGRES_VERSION.replaceAll(".", "\\.") + "(?:\\.0)?\\b").test(result.stdout)) {
    throw new Error("DESKTOP_BACKUP_TOOL_VERSION_INVALID");
  }
}
async function main() {
  const key = platformKey(), asset = assets[key];
  const name = "postgresql-" + VERSION + "-" + asset.target + ".tar.gz";
  const target = path.join(root, "tools", key);
  const existingBin = path.join(target, "bin");
  const extension = process.platform === "win32" ? ".exe" : "";
  try {
    for (const executable of ["pg_dump", "pg_restore", "psql"]) {
      const file = path.join(existingBin, executable + extension);
      const info = await lstat(file);
      if (!info.isFile() || info.isSymbolicLink()) throw new Error("DESKTOP_BACKUP_TOOLS_INCOMPLETE");
      versionOf(file);
    }
    console.log(JSON.stringify({ platform: key, version: VERSION, directory: target, reused: true }));
    return;
  } catch {
    await rm(target, { recursive: true, force: true });
  }
  const url = "https://github.com/theseus-rs/postgresql-binaries/releases/download/" + VERSION + "/" + name;
  const response = await fetch(url);
  if (!response.ok) throw new Error("DESKTOP_BACKUP_TOOLS_DOWNLOAD_FAILED");
  const archive = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(archive).digest("hex") !== asset.sha256) {
    throw new Error("DESKTOP_BACKUP_TOOLS_CHECKSUM_MISMATCH");
  }
  const temporary = await mkdtemp(path.join(tmpdir(), "averidi-pg-tools-"));
  const archivePath = path.join(temporary, name);
  const extraction = path.join(temporary, "extracted");
  try {
    await (await import("node:fs/promises")).writeFile(archivePath, archive, { mode: 0o600 });
    await mkdir(extraction);
    const tarExecutable = process.platform === "win32"
    ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe")
    : "tar";
  const extracted = spawnSync(tarExecutable, ["-xzf", archivePath, "-C", extraction], {
      encoding: "utf8", windowsHide: true, shell: false, timeout: 120000
    });
    if (extracted.error || extracted.status !== 0) throw new Error("DESKTOP_BACKUP_TOOLS_EXTRACTION_FAILED");
    const sourceRoot = await findBin(extraction);
    if (!sourceRoot) throw new Error("DESKTOP_BACKUP_TOOLS_INCOMPLETE");
    const binaryDirectory = path.join(sourceRoot, "bin");
    const extension = process.platform === "win32" ? ".exe" : "";
    for (const executable of ["pg_dump", "pg_restore", "psql"]) {
      const file = path.join(binaryDirectory, executable + extension);
      const info = await lstat(file);
      if (!info.isFile() || info.isSymbolicLink()) throw new Error("DESKTOP_BACKUP_TOOLS_INCOMPLETE");
      versionOf(file);
    }
    await rm(target, { recursive: true, force: true });
    await mkdir(path.dirname(target), { recursive: true });
    await cp(sourceRoot, target, { recursive: true, dereference: true });
    console.log(JSON.stringify({ platform: key, version: VERSION, directory: target }));
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
main().catch(error => {
  console.error(error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : "DESKTOP_BACKUP_TOOLS_INSTALL_FAILED");
  process.exitCode = 1;
});
