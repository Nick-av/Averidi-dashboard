import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { tmpdir } from "node:os";
import { createDesktopProtocolHandler } from "../protocol-proxy.mjs";
import { startDesktopApplication } from "../orchestrator.mjs";

const databaseUrl = "postgresql://desktop_user:local-password@127.0.0.1:5432/averidi_dashboard_local";
const userDataPath = path.join(tmpdir(), "averidi-desktop-user-data");
const applicationRoot = path.join(tmpdir(), "averidi-dashboard-runtime");
const nodeExecutable = path.join(tmpdir(), process.platform === "win32" ? "node.exe" : "node");

test("desktop protocol only forwards the fixed application host to loopback", async () => {
  let captured;
  const handler = createDesktopProtocolHandler({
    port: 38123,
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return new Response("ok", { status: 200, headers: { "content-type": "text/plain" } });
    }
  });
  const response = await handler(new Request("averidi://app/dashboard/app/api/health/ready", {
    headers: { origin: "averidi://app", "sec-fetch-site": "same-origin" }
  }));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "ok");
  assert.equal(captured.url, "http://127.0.0.1:38123/dashboard/app/api/health/ready");
  assert.equal(captured.options.headers.get("origin"), "https://127.0.0.1:38123");
  assert.equal(captured.options.headers.get("sec-fetch-site"), "same-origin");
  assert.equal(captured.options.headers.get("x-forwarded-proto"), "https");
});

test("desktop protocol rejects foreign hosts, credentials and unsupported methods", async () => {
  const handler = createDesktopProtocolHandler({ port: 38123, fetchImpl: async () => new Response("unexpected") });
  const request = url => ({ url, method: "GET", headers: new Headers(), body: null });
  assert.equal((await handler(request("averidi://evil/dashboard/app"))).status, 404);
  assert.equal((await handler(request("averidi://user:pass@app/dashboard/app"))).status, 404);
  assert.equal((await handler({ ...request("averidi://app/dashboard/app"), method: "TRACE" })).status, 405);
});

test("desktop protocol rewrites only same-backend redirects and preserves Set-Cookie", async () => {
  const handler = createDesktopProtocolHandler({
    port: 38123,
    fetchImpl: async () => new Response(null, {
      status: 302,
      headers: {
        location: "http://127.0.0.1:38123/dashboard/app/login",
        "set-cookie": "__Secure-averidi-dashboard=session; Secure; HttpOnly; Path=/dashboard/app; SameSite=Lax"
      }
    })
  });
  const response = await handler(new Request("averidi://app/dashboard/app/"));
  assert.equal(response.headers.get("location"), "averidi://app/dashboard/app/login");
  assert.match(response.headers.get("set-cookie") ?? "", /HttpOnly/);
});

test("desktop protocol refuses redirects to external hosts", async () => {
  const handler = createDesktopProtocolHandler({
    port: 38123,
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: "https://example.com/login" } })
  });
  const response = await handler(new Request("averidi://app/dashboard/app/login"));
  assert.equal(response.status, 403);
  assert.match(await response.text(), /External navigation is not available/);
});

test("desktop startup requires loopback PostgreSQL, local credentials and explicit release policy", async () => {
  const common = {
    userDataPath,
    applicationRoot,
    nodeExecutable,
    databaseUrl,
    sessionSecret: "x".repeat(48),
    releaseMode: "GENERAL",
    prepareDataDirectories: async () => ({ storageRoot: path.join(userDataPath, "data", "storage") }),
    allocatePort: (() => { let n = 39000; return async () => ++n; })(),
    startWorker: async () => ({ stop: async () => {} }),
    startServer: async () => ({ stop: async () => {} })
  };
  await assert.doesNotReject(() => startDesktopApplication(common));
  await assert.rejects(() => startDesktopApplication({ ...common, databaseUrl: "postgresql://u:p@database.example:5432/app" }),
    /DESKTOP_RUNTIME_LOCAL_DATABASE_REQUIRED/);
  await assert.rejects(() => startDesktopApplication({ ...common, releaseMode: undefined }),
    /DESKTOP_SHELL_RELEASE_MODE_REQUIRED/);
});

test("desktop startup starts worker before web server and stops services in reverse startup order", async () => {
  const events = [];
  const common = {
    userDataPath: "/tmp/averidi-user",
    applicationRoot: "/tmp/averidi-app",
    nodeExecutable: "/tmp/node",
    databaseUrl,
    sessionSecret: "x".repeat(48),
    releaseMode: "GENERAL",
    prepareDataDirectories: async () => ({ storageRoot: "/tmp/averidi-user/data/storage" }),
    allocatePort: (() => { let n = 39100; return async () => ++n; })(),
    startWorker: async options => { events.push(["worker", options.env.DASHBOARD_WORKER_ENABLED]); return { stop: async () => events.push("stop-worker") }; },
    startServer: async options => { events.push(["server", options.env.DASHBOARD_PUBLIC_ORIGIN]); return { stop: async () => events.push("stop-server") }; }
  };
  const runtime = await startDesktopApplication(common);
  assert.deepEqual(events.map(x => Array.isArray(x) ? x[0] : x), ["worker", "server"]);
  assert.equal(runtime.applicationOrigin, "averidi://app/dashboard/app/");
  await runtime.stop();
  await runtime.stop();
  assert.deepEqual(events.slice(-2), ["stop-server", "stop-worker"]);
});

test("desktop startup stops an already-started worker if web server readiness fails", async () => {
  let workerStopped = false;
  await assert.rejects(() => startDesktopApplication({
    userDataPath: "/tmp/averidi-user",
    applicationRoot: "/tmp/averidi-app",
    nodeExecutable: "/tmp/node",
    databaseUrl,
    sessionSecret: "x".repeat(48),
    releaseMode: "GENERAL",
    prepareDataDirectories: async () => ({ storageRoot: "/tmp/averidi-user/data/storage" }),
    allocatePort: (() => { let n = 39200; return async () => ++n; })(),
    startWorker: async () => ({ stop: async () => { workerStopped = true; } }),
    startServer: async () => { throw new Error("server not ready"); }
  }));
  assert.equal(workerStopped, true);
});
