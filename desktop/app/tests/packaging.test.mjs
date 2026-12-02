import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile, lstat } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { generateDesktopIcons } from "../generate-icons.mjs";
import { prepareDesktopReleaseResources } from "../prepare-release.mjs";

test("desktop brand icon generator uses the supplied production app icon and emits valid Windows ICO and macOS ICNS containers", async () => {
  const generator = await readFile(new URL("../generate-icons.mjs", import.meta.url), "utf8");
  assert.match(generator, /public\/brand\/android-chrome-512x512\.png/);
  assert.doesNotMatch(generator, /averidi-pwa-icon\.svg/);
  const root = await mkdtemp(path.join(os.tmpdir(), "averidi-icons-"));
  try {
    const result = await generateDesktopIcons({ outputDirectory: root });
    const ico = await readFile(path.join(root, result.windows));
    const icns = await readFile(path.join(root, result.mac));
    const png = await readFile(path.join(root, "averidi-dashboard.png"));
    assert.equal(ico.readUInt16LE(0), 0);
    assert.equal(ico.readUInt16LE(2), 1);
    assert.equal(ico.readUInt16LE(4), 4);
    assert.equal(ico.readUInt8(6), 16);
    assert.equal(ico.readUInt8(6 + 3 * 16), 0);
    assert.equal(icns.toString("ascii", 0, 4), "icns");
    assert.equal(icns.readUInt32BE(4), icns.length);
    assert.ok(icns.includes(Buffer.from("ic10")));
    assert.equal(png.toString("hex", 0, 8), "89504e470d0a1a0a");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("desktop release staging bundles the built Dashboard, local services and matching Node runtime without environment files", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "averidi-release-source-"));
  const output = path.join(root, "staged");
  const executable = process.execPath;
  const files = [
    ".next/BUILD_ID",
    "node_modules/next/dist/bin/next",
    "node_modules/tsx/dist/cli.mjs",
    "prisma/schema.prisma",
    "desktop/runtime/worker-entry.mjs",
    "src/server/db.ts",
    "scripts/migrate-database.mjs",
    "contracts/openapi.json",
    "public/logo.svg",
    "desktop/runtime/dashboard-server.mjs",
    "desktop/storage/local-data-directory.mjs",
    "desktop/database/local-postgres.mjs",
    "desktop/backup/recovery.mjs",
    "desktop/licensing/license.mjs",
    "package.json",
    "prisma.config.ts",
    "next.config.ts",
    "tsconfig.json",
    "next-env.d.ts",
    ".env",
    "src/.env.local"
  ];
  try {
    for (const relative of files) {
      const target = path.join(root, relative);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, relative === "package.json" ? JSON.stringify({ version: "0.1.0" }) : relative);
    }
    const result = await prepareDesktopReleaseResources({
      root, output, executable, platform: "win32", arch: "x64", nodeVersion: "22.22.0"
    });
    assert.equal(result.platform, "win32");
    assert.equal(result.architecture, "x64");
    for (const relative of files.filter(file => !file.startsWith(".env") && !file.includes("/.env"))) {
      await lstat(path.join(output, "dashboard", relative));
    }
    await assert.rejects(() => lstat(path.join(output, "dashboard", ".env")));
    await assert.rejects(() => lstat(path.join(output, "dashboard", "src", ".env.local")));
    const stagedNodeVersion = execFileSync(path.join(output, "node", "node.exe"), ["--version"], { encoding: "utf8" }).trim();
    assert.match(stagedNodeVersion, /^v22\./);
    const manifest = JSON.parse(await readFile(path.join(output, "desktop-runtime-manifest.json"), "utf8"));
    assert.equal(manifest.environmentFilesExcluded, true);
    assert.equal(manifest.architecture, "x64");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("desktop release staging rejects unsupported platforms and missing production builds", async () => {
  await assert.rejects(
    () => prepareDesktopReleaseResources({ platform: "linux", arch: "x64", nodeVersion: "22.22.0" }),
    /DESKTOP_PACKAGE_UNSUPPORTED_PLATFORM/
  );
  const root = await mkdtemp(path.join(os.tmpdir(), "averidi-release-incomplete-"));
  try {
    await writeFile(path.join(root, "package.json"), JSON.stringify({ version: "0.1.0" }));
    await assert.rejects(
      () => prepareDesktopReleaseResources({
        root, output: path.join(root, "out"), executable: process.execPath,
        platform: "darwin", arch: "arm64", nodeVersion: "22.22.0"
      }),
      /DESKTOP_PACKAGE_NEXT_BUILD_MISSING/
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
