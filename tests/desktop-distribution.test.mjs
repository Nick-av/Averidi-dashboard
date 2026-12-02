import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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
  assert.match(page, /SHA256SUMS\.txt/);
});

test("official installer asset names are stable and architecture-specific", async () => {
  const config = await read("desktop/app/electron-builder.config.cjs");
  assert.match(config, /artifactName: "Averidi-Dashboard-Windows-\$\{arch\}\.\$\{ext\}"/);
  assert.match(config, /artifactName: "Averidi-Dashboard-macOS-\$\{arch\}\.\$\{ext\}"/);
});

test("signed release workflow verifies all platform installers before publishing a GitHub Release", async () => {
  const workflow = await read(".github/workflows/desktop-release-build.yml");
  const assetAssembler = await read("scripts/desktop-release-assets.mjs");
  const assetAssembler = await read("scripts/desktop-release-assets.mjs");
  assert.match(workflow, /AVERIDI_DESKTOP_RELEASE_BUILD: "true"/);
  assert.match(workflow, /Verify Windows Authenticode signatures/);
  assert.match(workflow, /Verify macOS signatures and notarization ticket/);
  assert.match(workflow, /publish-release:/);
  assert.match(workflow, /needs: signed-installer/);
  assert.match(workflow, /contents: write/);
  assert.match(workflow, /actions\/download-artifact@v7/);
  assert.match(workflow, /desktop-release-assets\.mjs/);
  assert.match(workflow, /releases\\/latest\\/download/);
  for (const asset of [
    "Averidi-Dashboard-Windows-x64.exe",
    "Averidi-Dashboard-macOS-arm64.dmg",
    "Averidi-Dashboard-macOS-x64.dmg",
    "Averidi-Dashboard-macOS-arm64.zip",
    "Averidi-Dashboard-macOS-x64.zip"
  ]) assert.ok(assetAssembler.includes(asset), asset);
  assert.match(assetAssembler, /SHA256SUMS\.txt/);
  assert.match(assetAssembler, /latest-mac\.yml/);
  assert.match(workflow, /gh release create/);
  assert.match(workflow, /refs\/heads\/main/);
  assert.doesNotMatch(workflow, /refs\/heads\/app-creation/);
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
