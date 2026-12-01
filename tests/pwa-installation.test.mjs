import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const component = await readFile(new URL("../src/components/pwa/PwaInstallationExperience.tsx", import.meta.url), "utf8");
const layout = await readFile(new URL("../src/app/layout.tsx", import.meta.url), "utf8");
const manifest = await readFile(new URL("../src/app/manifest.ts", import.meta.url), "utf8");

test("installation experience is mounted in the existing application shell", () => {
  assert.match(layout, /PwaInstallationExperience/);
  assert.match(manifest, /display:\s*"standalone"/);
  assert.match(manifest, /start_url:\s*"\.\/"/);
  assert.match(manifest, /scope:\s*"\.\/"/);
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
