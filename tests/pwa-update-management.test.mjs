import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const worker = await readFile(new URL("../public/dashboard/app/sw.js", import.meta.url), "utf8");
const registration = await readFile(new URL("../src/components/pwa/PwaServiceWorkerRegistration.tsx", import.meta.url), "utf8");
const layout = await readFile(new URL("../src/app/layout.tsx", import.meta.url), "utf8");

test("service worker accepts only an explicit activation message", () => {
  assert.match(worker, /event\.data\?\.type === "AVERIDI_SKIP_WAITING"/);
  assert.match(worker, /self\.skipWaiting\(\)/);
});

test("registration detects waiting workers and checks for updates safely", () => {
  assert.match(registration, /addEventListener\("updatefound"/);
  assert.match(registration, /registrationRef\.current\?\.waiting/);
  assert.match(registration, /registration\.update\(\)/);
  assert.match(registration, /UPDATE_CHECK_INTERVAL_MS/);
  assert.match(registration, /visibilitychange/);
  assert.match(registration, /updateViaCache:\s*"none"/);
});

test("a waiting update is activated only after the user chooses Update now", () => {
  assert.match(registration, /onClick=\{applyUpdate\}/);
  assert.match(registration, /waiting\.postMessage\(\{ type: "AVERIDI_SKIP_WAITING" \}\)/);
  assert.match(registration, /Update now/);
  assert.match(registration, /Later/);
  assert.ok(registration.includes("window.confirm("));
  assert.match(registration, /updateActivated/);
  assert.match(registration, /Reload now/);
  assert.match(registration, /reloadAfterControllerChange\.current = true/);
});

test("the existing application shell keeps its single registration component", () => {
  assert.match(layout, /PwaServiceWorkerRegistration/);
  assert.equal((layout.match(/PwaServiceWorkerRegistration/g) || []).length, 2);
});
