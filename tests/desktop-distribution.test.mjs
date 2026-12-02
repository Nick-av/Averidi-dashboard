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
  assert.match(builder, /Identifier=com\\.averidi\\.dashboard\\.desktop/);
  assert.match(builder, /pack:release/);
  assert.match(builder, /APPLE_API_KEY_ID/);
  assert.match(builder, /APPLE_API_ISSUER/);
  assert.match(builder, /Get-AuthenticodeSignature/);
  assert.match(builder, /codesign/);
  assert.match(builder, /spctl/);
  assert.match(builder, /stapler/);
  assert.match(builder, /downloads\.averidi\.com/);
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
  assert.ok(publisher.indexOf('upload("latest-mac.yml")') < publisher.indexOf('upload("latest.yml")'));
  assert.match(operations, /GitHub is used for source control only/);
  assert.match(operations, /downloads\.averidi\.com/);
  assert.doesNotMatch(publisher, /gh release create|github\.com\/.*releases/);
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
