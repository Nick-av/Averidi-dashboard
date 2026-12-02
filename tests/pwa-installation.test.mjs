import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const component = await readFile(new URL("../src/components/pwa/PwaInstallationExperience.tsx", import.meta.url), "utf8");
const layout = await readFile(new URL("../src/app/layout.tsx", import.meta.url), "utf8");
const manifest = await readFile(new URL("../src/app/manifest.ts", import.meta.url), "utf8");
const brandDirectory = new URL("../public/brand/", import.meta.url);

test("installation experience is mounted in the existing application shell", () => {
  assert.match(layout, /PwaInstallationExperience/);
  assert.match(manifest, /display:\s*"standalone"/);
  assert.match(manifest, /start_url:\s*"\.\/"/);
  assert.match(manifest, /scope:\s*"\.\/"/);
});

test("PWA manifest uses the supplied production PNG icons at install sizes", async () => {
  assert.match(manifest, /brand\/android-chrome-192x192\.png/);
  assert.match(manifest, /sizes:\s*"192x192"/);
  assert.match(manifest, /brand\/android-chrome-512x512\.png/);
  assert.match(manifest, /sizes:\s*"512x512"/);
  assert.doesNotMatch(manifest, /averidi-pwa-icon\.svg/);
  for (const [name, signature] of [
    ["android-chrome-192x192.png", "89504e470d0a1a0a"],
    ["android-chrome-512x512.png", "89504e470d0a1a0a"],
  ]) {
    const bytes = await readFile(new URL(name, brandDirectory));
    assert.equal(bytes.toString("hex", 0, 8), signature);
  }
});

test("browser and Apple touch icons use the supplied favicon set under the Dashboard base path", async () => {
  for (const name of ["favicon.ico", "favicon-16x16.png", "favicon-32x32.png", "apple-touch-icon.png"]) {
    assert.ok(layout.includes("/dashboard/app/brand/" + name), name + " is referenced by app metadata");
    const bytes = await readFile(new URL(name, brandDirectory));
    if (name.endsWith(".ico")) {
      assert.equal(bytes.readUInt16LE(0), 0);
      assert.equal(bytes.readUInt16LE(2), 1);
    } else {
      assert.equal(bytes.toString("hex", 0, 8), "89504e470d0a1a0a");
    }
  }
});

test("Chromium native installation events are handled without forcing a prompt", () => {
  assert.match(component, /beforeinstallprompt/);
  assert.match(component, /event\.preventDefault\(\)/);
  assert.match(component, /installPrompt\.prompt\(\)/);
  assert.match(component, /installPrompt\.userChoice/);
  assert.match(component, /appinstalled/);
});

test("Safari desktop and iOS receive platform-specific manual instructions", () => {
  assert.match(component, /safari-macos/);
  assert.match(component, /safari-ios/);
  assert.match(component, /Add to Dock/);
  assert.match(component, /Add to Home Screen/);
  assert.match(component, /if \(isIOS\) setPlatform\("safari-ios"\)/);
});

test("installed mode suppresses the installation suggestion", () => {
  assert.match(component, /display-mode: standalone/);
  assert.match(component, /\(navigator as Navigator & \{ standalone\?: boolean \}\)\.standalone === true/);
  assert.match(component, /if \(!platform \|\| installed \|\| dismissed\) return null/);
});

test("installation UI explains that hosted services still require connectivity", () => {
  assert.match(component, /internet connection is required/i);
  assert.doesNotMatch(component, /localStorage|sessionStorage|indexedDB/);
});
