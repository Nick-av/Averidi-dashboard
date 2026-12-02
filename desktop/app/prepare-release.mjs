import { cp, lstat, mkdir, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(appDirectory, "../..");
const resourcesDirectory = path.join(appDirectory, "release-resources");
const dashboardDirectory = path.join(resourcesDirectory, "dashboard");
const nodeDirectory = path.join(resourcesDirectory, "node");

const runtimePaths = [
  "src",
  "scripts",
  "prisma",
  "contracts",
  "public",
  "desktop/runtime",
  "desktop/storage",
  "desktop/database",
  "desktop/backup",
  "desktop/licensing",
  "node_modules",
  ".next",
  "package.json",
  "prisma.config.ts",
  "next.config.ts",
  "tsconfig.json",
  "next-env.d.ts"
];

function requireNode22() {
  if (!/^22\./.test(process.versions.node)) throw new Error("DESKTOP_PACKAGE_REQUIRES_NODE_22");
  if (process.platform !== "win32" && process.platform !== "darwin") throw new Error("DESKTOP_PACKAGE_UNSUPPORTED_PLATFORM");
  if ((process.platform === "win32" && process.arch !== "x64") ||
      (process.platform === "darwin" && !["x64", "arm64"].includes(process.arch))) {
    throw new Error("DESKTOP_PACKAGE_UNSUPPORTED_ARCHITECTURE");
  }
}

async function requireFile(file, code) {
  const info = await lstat(file).catch(() => null);
  if (!info?.isFile() || info.isSymbolicLink()) throw new Error(code);
}

export async function prepareDesktopReleaseResources({
  root = repositoryRoot,
  output = resourcesDirectory,
  executable = process.execPath,
  platform = process.platform,
  arch = process.arch,
  nodeVersion = process.versions.node
} = {}) {
  if (!/^22\./.test(nodeVersion)) throw new Error("DESKTOP_PACKAGE_REQUIRES_NODE_22");
  if (!((platform === "win32" && arch === "x64") ||
      (platform === "darwin" && ["x64", "arm64"].includes(arch)))) {
    throw new Error("DESKTOP_PACKAGE_UNSUPPORTED_PLATFORM");
  }
  const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  const applicationVersion = process.env.AVERIDI_DESKTOP_VERSION || packageJson.version;
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(applicationVersion)) throw new Error("DESKTOP_PACKAGE_VERSION_INVALID");
  const resolvedExecutable = await realpath(executable);
  const buildDirectory = path.join(root, ".next");
  await requireFile(path.join(buildDirectory, "BUILD_ID"), "DESKTOP_PACKAGE_NEXT_BUILD_MISSING");
  await requireFile(path.join(root, "node_modules", "next", "dist", "bin", "next"), "DESKTOP_PACKAGE_NEXT_RUNTIME_MISSING");
  await requireFile(path.join(root, "node_modules", "tsx", "dist", "cli.mjs"), "DESKTOP_PACKAGE_TSX_RUNTIME_MISSING");
  await requireFile(path.join(root, "prisma", "schema.prisma"), "DESKTOP_PACKAGE_PRISMA_SCHEMA_MISSING");
  await requireFile(path.join(root, "prisma.config.ts"), "DESKTOP_PACKAGE_PRISMA_CONFIG_MISSING");
  await requireFile(path.join(root, "desktop", "runtime", "worker-entry.mjs"), "DESKTOP_PACKAGE_WORKER_ENTRY_MISSING");
  await requireFile(resolvedExecutable, "DESKTOP_PACKAGE_NODE_EXECUTABLE_MISSING");

  await rm(output, { recursive: true, force: true });
  await mkdir(path.join(output, "dashboard"), { recursive: true });
  await mkdir(path.join(output, "node", platform === "win32" ? "" : "bin"), { recursive: true });
  for (const relative of runtimePaths) {
    const source = path.join(root, relative);
    const info = await lstat(source).catch(() => null);
    if (!info) throw new Error("DESKTOP_PACKAGE_RUNTIME_INPUT_MISSING");
    await cp(source, path.join(output, "dashboard", relative), {
      recursive: true,
      dereference: true,
      filter: (sourcePath) => {
        const name = path.basename(sourcePath);
        const cacheDirectory = path.join(root, ".next", "cache");
        return !/^\.env(?:\.|$)/.test(name) && name !== ".git" && name !== ".local" && name !== ".bin" &&
          sourcePath !== cacheDirectory && !sourcePath.startsWith(cacheDirectory + path.sep);
      }
    });
  }
  const nodeTarget = path.join(output, "node", platform === "win32" ? "node.exe" : "bin/node");
  await cp(resolvedExecutable, nodeTarget);
  const nodeHome = platform === "win32" ? path.dirname(resolvedExecutable) : path.dirname(path.dirname(resolvedExecutable));
  if (platform === "darwin") {
    const nodeLibraries = path.join(nodeHome, "lib");
    const libraryInfo = await lstat(nodeLibraries).catch(() => null);
    if (libraryInfo?.isDirectory() && !libraryInfo.isSymbolicLink()) {
      await cp(nodeLibraries, path.join(output, "node", "lib"), {
        recursive: true,
        dereference: true,
        filter: sourcePath => !sourcePath.split(path.sep).includes("node_modules")
      });
    }
    const { chmod } = await import("node:fs/promises");
    await chmod(nodeTarget, 0o755);
  } else {
    for (const entry of await readdir(nodeHome, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.toLowerCase().endsWith(".dll")) {
        await cp(path.join(nodeHome, entry.name), path.join(output, "node", entry.name));
      }
    }
  }
  const nodeVersionCheck = spawnSync(nodeTarget, ["--version"], {
    encoding: "utf8", windowsHide: true, shell: false, timeout: 10000
  });
  if (nodeVersionCheck.error || nodeVersionCheck.status !== 0 ||
      !/^v22\./.test(nodeVersionCheck.stdout.trim())) {
    throw new Error("DESKTOP_PACKAGE_NODE_RUNTIME_NOT_SELF_CONTAINED");
  }
  const manifest = {
    product: "Averidi Dashboard",
    runtime: "Node.js 22",
    platform,
    architecture: arch,
    applicationVersion,
    packagedPaths: runtimePaths,
    environmentFilesExcluded: true
  };
  await writeFile(path.join(output, "desktop-runtime-manifest.json"), JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
  await requireFile(path.join(output, "dashboard", ".next", "BUILD_ID"), "DESKTOP_PACKAGE_NEXT_BUILD_COPY_FAILED");
  await requireFile(nodeTarget, "DESKTOP_PACKAGE_NODE_COPY_FAILED");
  return { output, nodeTarget, applicationVersion, platform, architecture: arch };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  requireNode22();
  prepareDesktopReleaseResources().then(result => console.log(JSON.stringify(result))).catch(error => {
    console.error(error?.message || "DESKTOP_PACKAGE_PREPARATION_FAILED");
    process.exitCode = 1;
  });
}
