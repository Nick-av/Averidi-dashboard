import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (file) => readFile(new URL("../" + file, import.meta.url), "utf8");

test("hosted Dashboard and PWA stay confined to the /dashboard/app route", async () => {
  const [nextConfig, manifest, registration, worker] = await Promise.all([
    read("next.config.ts"),
    read("src/app/manifest.ts"),
    read("src/components/pwa/PwaServiceWorkerRegistration.tsx"),
    read("public/dashboard/app/sw.js")
  ]);

  assert.match(nextConfig, /basePath:\s*["']\/dashboard\/app["']/);
  assert.match(manifest, /start_url:\s*["']\.\/["']/);
  assert.match(manifest, /scope:\s*["']\.\/["']/);
  assert.match(registration, /\.register\(["']\/dashboard\/app\/sw\.js["']/);
  assert.match(registration, /scope:\s*["']\/dashboard\/app\/["']/);
  assert.match(worker, /const APP_SCOPE = ["']\/dashboard\/app\/["']/);
  assert.match(worker, /if \(!isAllowlistedStaticAsset\(request, url\)\) return;/);
  assert.match(worker, /All APIs, authenticated\/dynamic documents, customer data and mutations\s+remain network-only/);
});

test("Dashboard service worker caches only same-origin immutable static assets", async () => {
  const worker = await read("public/dashboard/app/sw.js");
  assert.match(worker, /url\.origin === self\.location\.origin/);
  assert.match(worker, /url\.pathname\.startsWith\(APP_SCOPE \+ "_next\/static\/"\)/);
  assert.match(worker, /credentials: "omit"/);
  assert.doesNotMatch(worker, /new URL\(["']\/["'],\s*self\.location\.origin\)/);
});
