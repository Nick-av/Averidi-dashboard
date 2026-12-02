import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { prepareDesktopReleaseAssets } from "../scripts/desktop-release-assets.mjs";
import updateFeed from "../desktop/app/update-feed.cjs";
const { desktopChannelConfig } = updateFeed;
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("public installation page distinguishes hosted access, PWA installation and offline desktop installers", async () => {
  const page = await read("src/app/download/page.tsx");
  assert.match(page, /https:\/\/www\.averidi\.com\/dashboard\/app\//);
  assert.match(page, /Install the browser app \(PWA\)/);
  assert.match(page, /There is no separate PWA installer/);
  assert.match(page, /Workspace data and Dashboard operations require an internet connection/);
  assert.match(page, /Download the offline desktop application/);
  assert.match(page, /Averidi-Dashboard-Windows-x64\.exe/);
  assert.match(page, /Averidi-Dashboard-macOS-arm64\.dmg/);
  assert.match(page, /Averidi-Dashboard-macOS-x64\.dmg/);
  assert.match(page, /downloads\.averidi\.com\/desktop/);
  assert.match(page, /SHA256SUMS\.txt/);
});

test("official installer asset names are stable and architecture-specific", async () => {
  const config = await read("desktop/app/electron-builder.config.cjs");
  assert.match(config, /artifactName: "Averidi-Dashboard-Windows-\$\{arch\}\.\$\{ext\}"/);
  assert.match(config, /artifactName: "Averidi-Dashboard-macOS-\$\{arch\}\.\$\{ext\}"/);
});

test("Averidi native release builder requires platform signing and verifies signed outputs", async () => {
  const builder = await read("scripts/desktop-build-averidi.mjs");
  const packageJson = JSON.parse(await read("package.json"));
  const desktopPackageJson = JSON.parse(await read("desktop/app/package.json"));
  assert.equal(packageJson.scripts["desktop:build:release"], "node scripts/desktop-build-averidi.mjs");
  assert.match(desktopPackageJson.scripts["pack:release"], /electron-builder .*--publish always/);
  assert.equal(desktopPackageJson.author, "Averidi");
  assert.match(builder, /\["run","pack:release"\]/);
  assert.match(builder, /WIN_CSC_LINK/);
  assert.match(builder, /WIN_CSC_KEY_PASSWORD/);
  assert.match(builder, /AVERIDI_WINDOWS_PUBLISHER_NAME/);
  assert.match(builder, /CSC_LINK/);
  assert.match(builder, /CSC_KEY_PASSWORD/);
  assert.match(builder, /AVERIDI_APPLE_TEAM_ID/);
  assert.match(builder, /desktopChannelAppId\(channel\)/);
  assert.match(builder, /pack:release/);
  assert.match(builder, /AVERIDI_APPLE_TEAM_ID/);
  assert.match(builder, /desktopChannelAppId\(channel\)/);
  assert.match(builder, /pack:release/);
  assert.match(builder, /APPLE_API_KEY_ID/);
  assert.match(builder, /APPLE_API_ISSUER/);
  assert.match(builder, /Get-AuthenticodeSignature/);
  assert.match(builder, /codesign/);
  assert.match(builder, /spctl/);
  assert.match(builder, /stapler/);
  assert.match(builder, /validateDesktopChannelFeedUrl/);
  assert.equal(desktopChannelConfig("production").updateUrl, "https://downloads.averidi.com/desktop");
  assert.equal(desktopChannelConfig("preview").updateUrl, "https://downloads.averidi.com/desktop/preview");
  assert.equal(desktopChannelConfig("development").updateUrl, "https://downloads.averidi.com/desktop/development");
  const shell = await read("desktop/app/main.cjs");
  const proxy = await read("desktop/app/protocol-proxy.mjs");
  assert.match(shell, /desktopChannelFromVersion/);
  assert.match(shell, /app\.setPath\('userData'/);
  assert.match(proxy, /scheme = "averidi"/);
});

test("Averidi release assembly and publishing validate assets before exposing update manifests", async () => {
  const assembler = await read("scripts/desktop-release-assets.mjs");
  const publisher = await read("scripts/desktop-publish-averidi.mjs");
  const operations = await read("desktop/RELEASE_OPERATIONS.md");
  const packageJson = JSON.parse(await read("package.json"));
  assert.equal(packageJson.scripts["desktop:assemble-release"], "node scripts/desktop-release-assets.mjs");
  assert.equal(packageJson.scripts["desktop:publish:averidi"], "node scripts/desktop-publish-averidi.mjs");
  for (const asset of [
    "Averidi-Dashboard-Windows-x64.exe",
    "Averidi-Dashboard-macOS-arm64.dmg",
    "Averidi-Dashboard-macOS-x64.dmg",
    "Averidi-Dashboard-macOS-arm64.zip",
    "Averidi-Dashboard-macOS-x64.zip"
  ]) {
    assert.ok(assembler.includes(asset), asset);
    assert.ok(publisher.includes(asset), asset);
  }
  assert.match(assembler, /SHA256SUMS\.txt/);
  assert.match(assembler, /latest-mac\.yml/);
  assert.match(publisher, /AVERIDI_DESKTOP_STORAGE_BUCKET/);
  assert.match(publisher, /AVERIDI_DESKTOP_STORAGE_ENDPOINT/);
  assert.match(publisher, /createHash\("sha256"\)/);
  assert.match(publisher, /method: "HEAD"/);
  assert.match(publisher, /uploaded-and-publicly-verified/);
  assert.match(publisher, /AVERIDI_DESKTOP_PUBLISH_UNEXPECTED_ASSET/);
  assert.match(publisher, /no-cache, no-store, must-revalidate/);
  assert.match(publisher, /PUBLIC_ASSET_SIZE_MISMATCH/);
  assert.match(publisher, /AVERIDI_DESKTOP_PUBLISH_UNEXPECTED_ASSET/);
  assert.match(publisher, /no-cache, no-store, must-revalidate/);
  assert.match(publisher, /PUBLIC_ASSET_SIZE_MISMATCH/);
  assert.ok(publisher.indexOf('upload("latest-mac.yml")') < publisher.indexOf('upload("latest.yml")'));
  assert.match(operations, /GitHub is used for source control only/);
  assert.match(operations, /downloads\.averidi\.com/);
  assert.doesNotMatch(publisher, /gh release create|github\.com\/.*releases/);
});

test("manual hosted and desktop release workflows are restricted to the reviewed application branch", async () => {
  const hosted = await read(".github/workflows/release-artifact.yml");
  const desktop = await read(".github/workflows/desktop-release.yml");
  assert.match(hosted, /refs\/heads\/dashboard_apps/);
  assert.match(desktop, /refs\/heads\/dashboard_apps/);
  assert.equal((desktop.match(/Require the reviewed application source branch/g) || []).length, 2);
});

test("GitHub-hosted desktop release publishing is not part of the Averidi release path", async () => {
  await assert.rejects(read(".github/workflows/desktop-release-build.yml"), { code: "ENOENT" });
});

test("sign-in and registration pages expose the installation and download page", async () => {
  const login = await read("src/app/login/page.tsx");
  const signup = await read("src/app/signup/page.tsx");
  assert.match(login, /href="\/download">Install or download Averidi Dashboard/);
  assert.match(signup, /href="\/download">Install or download Averidi Dashboard/);
});

test("development startup prints the existing signup link plus sign-in and install/download links", async () => {
  const startup = await read("scripts/averidi-start.mjs");
  assert.match(startup, /Averidi Dashboard: \$\{origin\}\/dashboard\/app\/signup/);
  assert.match(startup, /Dashboard sign-in: \$\{origin\}\/dashboard\/app\/login/);
  assert.match(startup, /Install \/ download: \$\{origin\}\/dashboard\/app\/download/);
});

test("release assembler merges Windows and both macOS architecture feeds into a checksum-verified Averidi package set", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "averidi-desktop-assets-"));
  const input = path.join(tempRoot, "input");
  const output = path.join(tempRoot, "output");
  const version = "1.2.3";
  const digest = (value) => createHash("sha512").update(value).digest("base64");
  const metadata = (name) => [
    "version: " + version,
    "files:",
    "  - url: " + name,
    "    sha512: " + digest(name),
    "path: " + name,
    "sha512: " + digest(name),
    "releaseDate: 2026-12-02T00:00:00.000Z",
    ""
  ].join("\n");
  const put = async (directory, name, value) => {
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, name), value);
  };
  try {
    const windows = path.join(input, "windows");
    const arm = path.join(input, "macos-arm64");
    const intel = path.join(input, "macos-x64");
    await put(windows, "Averidi-Dashboard-Windows-x64.exe", "windows-installer");
    await put(windows, "latest.yml", metadata("Averidi-Dashboard-Windows-x64.exe"));
    await put(arm, "Averidi-Dashboard-macOS-arm64.dmg", "arm-disk-image");
    await put(arm, "Averidi-Dashboard-macOS-arm64.zip", "arm-update-archive");
    await put(arm, "latest-mac.yml", metadata("Averidi-Dashboard-macOS-arm64.zip"));
    await put(intel, "Averidi-Dashboard-macOS-x64.dmg", "intel-disk-image");
    await put(intel, "Averidi-Dashboard-macOS-x64.zip", "intel-update-archive");
    await put(intel, "latest-mac.yml", metadata("Averidi-Dashboard-macOS-x64.zip"));

    const result = await prepareDesktopReleaseAssets({ inputDirectory: input, outputDirectory: output, version });
    assert.equal(result.version, version);
    const names = await readdir(output);
    for (const name of [
      "Averidi-Dashboard-Windows-x64.exe",
      "Averidi-Dashboard-macOS-arm64.dmg",
      "Averidi-Dashboard-macOS-x64.dmg",
      "Averidi-Dashboard-macOS-arm64.zip",
      "Averidi-Dashboard-macOS-x64.zip",
      "latest.yml",
      "latest-mac.yml",
      "SHA256SUMS.txt"
    ]) assert.ok(names.includes(name), name);
    const macFeed = await readFile(path.join(output, "latest-mac.yml"), "utf8");
    assert.match(macFeed, /Averidi-Dashboard-macOS-arm64\.zip/);
    assert.match(macFeed, /Averidi-Dashboard-macOS-x64\.zip/);
    const checksums = await readFile(path.join(output, "SHA256SUMS.txt"), "utf8");
    assert.match(checksums, /Averidi-Dashboard-Windows-x64\.exe/);
    assert.match(checksums, /latest-mac\.yml/);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});
