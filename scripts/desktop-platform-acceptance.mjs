import { access, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";

const args = new Map();
for (let index = 2; index < process.argv.length; index += 2) {
  const key = process.argv[index];
  if (!key?.startsWith("--") || !process.argv[index + 1]) {
    throw new Error("DESKTOP_ACCEPTANCE_ARGUMENTS_INVALID");
  }
  args.set(key.slice(2), process.argv[index + 1]);
}

const executableArgument = args.get("executable");
const userDataParentArgument = args.get("user-data-parent");
const executable = executableArgument ? path.resolve(executableArgument) : "";
const userDataParent = userDataParentArgument ? path.resolve(userDataParentArgument) : "";\nconst userDataDirectory = userDataParent ? path.join(userDataParent, "averidi-desktop-acceptance-user-data") : "";
const mode = args.get("mode");
const markerName = "number-38-acceptance-marker.txt";
const markerContents = "Averidi Dashboard customer-local data survives application upgrades and uninstall.\n";

if (!executable || !userDataParent || !["create", "verify"].includes(mode)) {
  throw new Error("DESKTOP_ACCEPTANCE_ARGUMENTS_REQUIRED");
}
await access(executable);
await mkdir(userDataDirectory, { recursive: true });

async function findDatabaseVersion(directory, depth = 0) {
  if (depth > 9) return null;
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (entry.isFile() && entry.name === "PG_VERSION") return path.join(directory, entry.name);
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const found = await findDatabaseVersion(path.join(directory, entry.name), depth + 1);
    if (found) return found;
  }
  return null;
}

const child = spawn(executable, ["--user-data-dir=" + userDataDirectory], {
  cwd: path.dirname(executable),
  env: process.env,
  stdio: ["ignore", "pipe", "pipe"],
  detached: process.platform === "darwin",
  windowsHide: true
});
let childOutput = "";\nfor (const stream of [child.stdout, child.stderr]) stream?.on("data", chunk => { childOutput = (childOutput + chunk.toString("utf8")).slice(-16_000); });\nconst exited = new Promise(resolve => child.once("exit", (code, signal) => resolve({ code, signal })));\nconst spawnFailure = new Promise((_, reject) => child.once("error", reject));
let stopped = false;

async function stopApplication() {
  if (stopped) return;
  stopped = true;
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  } else {
    try { process.kill(-child.pid, "SIGTERM"); } catch {}
    const result = await Promise.race([
      exited,
      new Promise(resolve => setTimeout(() => resolve(null), 10_000))
    ]);
    if (!result) {
      try { process.kill(-child.pid, "SIGKILL"); } catch {}
    }
  }
  await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 5_000))]);
}

try {
  if (!child.pid) throw new Error("DESKTOP_ACCEPTANCE_APPLICATION_DID_NOT_START");\n  await Promise.race([spawnFailure, Promise.resolve()]);
  const deadline = Date.now() + 180_000;
  let databaseVersionFile = null;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error("DESKTOP_ACCEPTANCE_APPLICATION_EXITED_BEFORE_DATABASE_READY");
    }
    databaseVersionFile = await findDatabaseVersion(userDataDirectory);
    if (databaseVersionFile) break;
    await new Promise(resolve => setTimeout(resolve, 1_000));
  }
  if (!databaseVersionFile) throw new Error("DESKTOP_ACCEPTANCE_LOCAL_DATABASE_NOT_INITIALIZED: " + (childOutput || "No application stdout/stderr was emitted."));
  const databaseVersion = (await readFile(databaseVersionFile, "utf8")).trim();
  if (databaseVersion !== "18") throw new Error("DESKTOP_ACCEPTANCE_POSTGRES_VERSION_UNEXPECTED");

  const dataRoot = path.dirname(path.dirname(databaseVersionFile));
  const markerPath = path.join(dataRoot, markerName);
  if (mode === "create") {
    await writeFile(markerPath, markerContents, { flag: "wx", mode: 0o600 });
  } else {
    const marker = await readFile(markerPath, "utf8").catch(() => "");
    if (marker !== markerContents) throw new Error("DESKTOP_ACCEPTANCE_CUSTOMER_DATA_NOT_PRESERVED");
  }

  await new Promise(resolve => setTimeout(resolve, 5_000));
  if (child.exitCode !== null || child.signalCode !== null) {
    throw new Error("DESKTOP_ACCEPTANCE_APPLICATION_EXITED_AFTER_DATABASE_INITIALIZATION");
  }
  console.log(JSON.stringify({
    status: "PASS",
    platform: process.platform,
    architecture: process.arch,
    postgresMajor: databaseVersion,
    marker: mode,
    userData: dataRoot
  }));
} finally {
  await stopApplication();
}
