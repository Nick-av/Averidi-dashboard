import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const worker = await readFile(new URL("../public/dashboard/app/sw.js", import.meta.url), "utf8");
const registration = await readFile(new URL("../src/components/pwa/PwaServiceWorkerRegistration.tsx", import.meta.url), "utf8");
const layout = await readFile(new URL("../src/app/layout.tsx", import.meta.url), "utf8");
const offline = await readFile(new URL("../public/dashboard/app/offline.html", import.meta.url), "utf8");

test("worker is registered only inside the Dashboard base path", () => {
  assert.match(registration, /register\("\/dashboard\/app\/sw\.js"/);
  assert.match(registration, /scope:\s*"\/dashboard\/app\/"/);
  assert.match(registration, /updateViaCache:\s*"none"/);
  assert.match(layout, /PwaServiceWorkerRegistration/);
  assert.match(worker, /const APP_SCOPE = "\/dashboard\/app\/"/);
});

test("only public immutable Next.js static assets are eligible for caching", () => {
  assert.match(worker, /url\.pathname\.startsWith\(APP_SCOPE \+ "_next\/static\/"\)/);
  assert.match(worker, /request\.destination/);
  assert.match(worker, /credentials:\s*"omit"/);
  assert.match(worker, /\bpublic\b/);
  assert.match(worker, /\bimmutable\b/);
  assert.match(worker, /set-cookie/);
  assert.match(worker, /MAX_STATIC_ENTRIES/);
});

test("navigation responses are never cached and offline fallback is generic", () => {
  assert.match(worker, /return await fetch\(request\)/);
  const navigationHandler = worker.slice(worker.indexOf("if (isDashboardNavigation"), worker.indexOf("if (!isAllowlistedStaticAsset"));
  assert.doesNotMatch(navigationHandler, /cache\.put/);
  assert.match(worker, /cache\.match\(OFFLINE_URL\)/);
  assert.match(offline, /needs a connection to load your account and workspace data/i);
  assert.match(offline, /No changes or background operations have been saved or queued/i);
});

test("API and mutation requests are not intercepted or queued", () => {
  assert.match(worker, /if \(request\.method !== "GET"\) return/);
  assert.match(worker, /All APIs, authenticated\/dynamic documents, customer data and mutations/);
  assert.doesNotMatch(worker, /postMessage\(|BackgroundSync|sync\.register|indexedDB|localStorage|sessionStorage/);
});
