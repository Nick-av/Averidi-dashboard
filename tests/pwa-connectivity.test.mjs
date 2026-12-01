import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
const connectivity=await readFile(new URL("../src/components/pwa/PwaConnectivityStatus.tsx",import.meta.url),"utf8");
const transport=await readFile(new URL("../src/lib/dashboard-authenticated-fetch.ts",import.meta.url),"utf8");
const layout=await readFile(new URL("../src/app/layout.tsx",import.meta.url),"utf8");
const offline=await readFile(new URL("../public/dashboard/app/offline.html",import.meta.url),"utf8");
const worker=await readFile(new URL("../public/dashboard/app/sw.js",import.meta.url),"utf8");
test("PWA distinguishes offline devices from an unavailable hosted service",()=>{
 assert.match(connectivity,/window\.addEventListener\("offline"/);
 assert.match(connectivity,/window\.addEventListener\("online"/);
 assert.match(connectivity,/navigator\.onLine/);
 assert.ok(connectivity.includes("/dashboard/app/api/health/ready"));
 assert.match(connectivity,/credentials:"omit"/);
 assert.match(connectivity,/cache:"no-store"/);
 assert.match(connectivity,/response\.ok\?"connected":"unavailable"/);
 assert.match(connectivity,/Averidi Dashboard is temporarily unavailable/);
});
test("interrupted requests are communicated without replaying unsafe operations",()=>{
 assert.match(transport,/averidi:request-interrupted/);
 assert.match(transport,/reportInterruptedRequest\(\)/);
 assert.match(transport,/const retryable=method==="GET"\|\|method==="HEAD"\|\|\(method==="POST"&&isDatasetPreview\)/);
 assert.match(transport,/throw error/);
 assert.match(connectivity,/The operation may not have completed/);
 assert.match(connectivity,/Check its result before trying again/);
});
test("connectivity checks recover on visibility and clean up listeners",()=>{
 assert.match(connectivity,/visibilitychange/);
 assert.match(connectivity,/CHECK_INTERVAL_MS/);
 assert.match(connectivity,/removeEventListener/);
 assert.match(connectivity,/clearInterval/);
});
test("connectivity status is mounted once in the existing application shell",()=>{
 assert.match(layout,/import PwaConnectivityStatus from ["']\.\.\/components\/pwa\/PwaConnectivityStatus["']/);
 assert.equal((layout.match(/<PwaConnectivityStatus\s*\/>/g)||[]).length,1);
});
test("offline fallback remains generic and worker does not cache APIs or queue mutations",()=>{
 assert.match(offline,/needs a connection to load your account and workspace data/i);
 assert.match(offline,/No changes or background operations have been saved or queued/i);
 assert.match(worker,/All APIs, authenticated\/dynamic documents, customer data and mutations/);
 assert.doesNotMatch(worker,/BackgroundSync|sync\.register|indexedDB|localStorage|sessionStorage/);
});
