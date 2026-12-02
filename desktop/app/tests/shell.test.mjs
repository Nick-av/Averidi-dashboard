import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { tmpdir } from "node:os";
import { createDesktopProtocolHandler } from "../protocol-proxy.mjs";
import { startDesktopApplication } from "../orchestrator.mjs";
import { validateDesktopServerEnvironment } from "../../runtime/dashboard-server.mjs";

const userDataPath = path.join(tmpdir(), "averidi-desktop-user-data");
const applicationRoot = path.join(tmpdir(), "averidi-dashboard-runtime");
const runtimeResourceRoot = path.join(tmpdir(), "averidi-desktop-resources");
const nodeExecutable = path.join(tmpdir(), process.platform === "win32" ? "node.exe" : "node");
const databaseUrl = "postgresql://averidi_dashboard:local-password-123456789012345678901234567890123456@127.0.0.1:5432/averidi_dashboard_local?schema=public";
const directories = {
  dataRoot: path.join(userDataPath, "data"),
  databaseRoot: path.join(userDataPath, "data", "database"),
  storageRoot: path.join(userDataPath, "data", "storage")
};

function createRuntimeModules(events = []) {
  return {
    prepareDesktopDataDirectories: async () => directories,
    startLocalPostgres: async () => ({
      databaseUrl,
      port: 54321,
      stop: async () => events.push("stop-database")
    }),
    runLocalDatabaseCommand: async () => ({ code: 0, stdout: "", stderr: "" }),
    validateDesktopServerEnvironment,
    startDashboardWorker: async () => ({
      stop: async () => events.push("stop-worker")
    }),
    startDashboardServer: async () => ({
      stop: async () => events.push("stop-server")
    })
  };
}

function commonOptions(overrides = {}) {
  let port = 39000;
  return {
    userDataPath,
    runtimeResourceRoot,
    applicationRoot,
    nodeExecutable,
    releaseMode: "GENERAL",
    runtimeModules: createRuntimeModules(),
    loadSecrets: async () => ({
      databaseAdminPassword: "a".repeat(48),
      databasePassword: "d".repeat(48),
      sessionSecret: "s".repeat(48),
      installationId: "d10d7a6e-8baf-4c4e-9c7f-6a4b9a5d0a21"
    }),
    runMigrations: async () => {},
    allocatePort: async () => ++port,
    ...overrides
  };
}

test("desktop protocol forwards only the fixed application host to loopback", async () => {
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

test("desktop protocol supports a separate preview scheme without accepting the production scheme", async () => {
  const handler = createDesktopProtocolHandler({
    port: 38123, scheme: "averidi-preview",
    fetchImpl: async () => new Response("preview", { status: 200 })
  });
  assert.equal((await handler(new Request("averidi-preview://app/dashboard/app/"))).status, 200);
  assert.equal((await handler(new Request("averidi://app/dashboard/app/"))).status, 404);
});

test("desktop protocol rejects foreign hosts credentials and unsupported methods", async () => {
  const handler = createDesktopProtocolHandler({ port: 38123, fetchImpl: async () => new Response("unexpected") });
  const request = url => ({ url, method: "GET", headers: new Headers(), body: null });
  assert.equal((await handler(request("averidi://evil/dashboard/app"))).status, 404);
  assert.equal((await handler(request("averidi://user:pass@app/dashboard/app"))).status, 404);
  assert.equal((await handler({ ...request("averidi://app/dashboard/app"), method: "TRACE" })).status, 405);
});

test("desktop protocol rewrites same-backend redirects and preserves session cookies", async () => {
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

test("desktop protocol forwards only the browser session cookie to the fixed local service", async () => {
  let captured;
  const cookie = "__Secure-averidi-dashboard=signed.local.session";
  const handler = createDesktopProtocolHandler({
    port: 38123,
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return new Response("ok", { status: 200 });
    }
  });
  const response = await handler(new Request("averidi://app/dashboard/app/api/auth/me", {
    headers: { cookie, origin: "averidi://app", "sec-fetch-site": "same-origin" }
  }));
  assert.equal(response.status, 200);
  assert.equal(captured.url, "http://127.0.0.1:38123/dashboard/app/api/auth/me");
  assert.equal(captured.options.headers.get("cookie"), cookie);
  assert.equal(captured.options.credentials, "omit");
  assert.equal(captured.options.redirect, "manual");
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

test("desktop startup rejects non-loopback databases and invalid release policies", async () => {
  const remoteModules = createRuntimeModules();
  remoteModules.startLocalPostgres = async () => ({
    databaseUrl: "postgresql://user:password@database.example:5432/averidi_dashboard_local",
    stop: async () => {}
  });
  await assert.rejects(() => startDesktopApplication(commonOptions({ runtimeModules: remoteModules })),
    /DESKTOP_RUNTIME_LOCAL_DATABASE_REQUIRED/);
  await assert.rejects(() => startDesktopApplication(commonOptions({ releaseMode: "UNKNOWN" })),
    /DESKTOP_SHELL_RELEASE_MODE_REQUIRED/);
});

test("desktop startup initializes local data and database, migrates, then starts worker and server", async () => {
  const events = [];
  const modules = createRuntimeModules(events);
  modules.prepareDesktopDataDirectories = async () => { events.push("directories"); return directories; };
  modules.startLocalPostgres = async options => {
    assert.equal(options.databaseDirectory, directories.databaseRoot);
    assert.equal(options.logDirectory, path.join(directories.dataRoot, "logs"));
    assert.equal(options.databaseAdminPassword, "a".repeat(48));
    assert.equal(options.databasePassword, "d".repeat(48));
    events.push("database");
    return { databaseUrl, port: 54321, stop: async () => events.push("stop-database") };
  };
  modules.startDashboardWorker = async ({ env }) => {
    assert.equal(env.DASHBOARD_WORKER_ENABLED, "true");
    assert.equal(env.DASHBOARD_DESKTOP_MODE, "true");
    assert.equal(env.DASHBOARD_DESKTOP_INSTALLATION_ID, "d10d7a6e-8baf-4c4e-9c7f-6a4b9a5d0a21");
    assert.equal(env.DASHBOARD_DESKTOP_LICENSE_PATH, path.join(directories.dataRoot, "licensing", "activation.lic"));
    assert.equal(env.DASHBOARD_DESKTOP_LICENSE_CLOCK_PATH, path.join(directories.dataRoot, "licensing", "clock-state.json"));
    assert.equal(env.DASHBOARD_STORAGE_BACKEND, "local");
    assert.equal(env.DASHBOARD_DATABASE_URL, databaseUrl);
    events.push("worker");
    return { stop: async () => events.push("stop-worker") };
  };
  modules.startDashboardServer = async ({ env }) => {
    assert.equal(env.DASHBOARD_PUBLIC_ORIGIN.startsWith("https://127.0.0.1:"), true);
    events.push("server");
    return { stop: async () => events.push("stop-server") };
  };
  const runtime = await startDesktopApplication(commonOptions({
    protocolScheme: "averidi-preview",
    runtimeModules: modules,
    runMigrations: async ({ env }) => {
      assert.equal(env.DASHBOARD_MIGRATION_DATABASE_URL, databaseUrl);
      events.push("migrations");
    }
  }));
  assert.deepEqual(events, ["directories", "database", "migrations", "worker", "server"]);
  assert.equal(runtime.applicationOrigin, "averidi-preview://app/dashboard/app/");
  await runtime.stop();
  await runtime.stop();
  assert.deepEqual(events.slice(-3), ["stop-worker", "stop-server", "stop-database"]);
});


test("desktop connector credentials reach local server and worker without entering migrations or unrelated environment", async () => {
  const connectorEnvironment = {
    DASHBOARD_DATA_CONNECTORS_ENABLED: "true",
    DASHBOARD_CONNECTOR_ENCRYPTION_KEY: "a".repeat(64),
    DASHBOARD_CONNECTOR_WOOCOMMERCE_ORIGINS: "https://store.example.com",
    DASHBOARD_CONNECTOR_WOOCOMMERCE_CLIENT_ID: "woocommerce-client-id",
    DASHBOARD_CONNECTOR_WOOCOMMERCE_CLIENT_SECRET: "woocommerce-client-secret",
    DASHBOARD_CONNECTOR_GOOGLE_SHEETS_CLIENT_ID: "google-client-id",
    DASHBOARD_CONNECTOR_GOOGLE_SHEETS_CLIENT_SECRET: "google-client-secret",
    DASHBOARD_CONNECTOR_SHOPIFY_CLIENT_ID: "shopify-client-id",
    DASHBOARD_CONNECTOR_SHOPIFY_CLIENT_SECRET: "shopify-client-secret",
    DASHBOARD_CONNECTOR_STRIPE_CLIENT_ID: "stripe-client-id",
    DASHBOARD_CONNECTOR_STRIPE_CLIENT_SECRET: "stripe-client-secret",
    DASHBOARD_CONNECTOR_QUICKBOOKS_CLIENT_ID: "quickbooks-client-id",
    DASHBOARD_CONNECTOR_QUICKBOOKS_CLIENT_SECRET: "quickbooks-client-secret",
    DASHBOARD_CONNECTOR_HUBSPOT_CLIENT_ID: "hubspot-client-id",
    DASHBOARD_CONNECTOR_HUBSPOT_CLIENT_SECRET: "hubspot-client-secret",
    DASHBOARD_CONNECTOR_SQUARE_CLIENT_ID: "square-client-id",
    DASHBOARD_CONNECTOR_SQUARE_CLIENT_SECRET: "square-client-secret",
    DASHBOARD_CONNECTOR_XERO_CLIENT_ID: "xero-client-id",
    DASHBOARD_CONNECTOR_XERO_CLIENT_SECRET: "xero-client-secret",
    UNRELATED_PARENT_SECRET: "must-not-be-forwarded"
  };
  const expectedConnectorEnvironment = { ...connectorEnvironment };
  delete expectedConnectorEnvironment.UNRELATED_PARENT_SECRET;
  const modules = createRuntimeModules();
  let workerEnvironment;
  let serverEnvironment;
  let migrationEnvironment;
  modules.startDashboardWorker = async ({ env }) => {
    workerEnvironment = { ...env };
    return { stop: async () => {} };
  };
  modules.startDashboardServer = async ({ env }) => {
    serverEnvironment = { ...env };
    return { stop: async () => {} };
  };
  const runtime = await startDesktopApplication(commonOptions({
    runtimeModules: modules,
    connectorEnvironment,
    runMigrations: async ({ env }) => { migrationEnvironment = { ...env }; }
  }));

  for (const runtimeEnvironment of [workerEnvironment, serverEnvironment]) {
    for (const [name, value] of Object.entries(expectedConnectorEnvironment)) {
      assert.equal(runtimeEnvironment[name], value, name);
    }
    assert.equal(runtimeEnvironment.UNRELATED_PARENT_SECRET, undefined);
    assert.equal(runtimeEnvironment.DASHBOARD_STORAGE_BACKEND, "local");
    assert.equal(runtimeEnvironment.DASHBOARD_DATABASE_URL, databaseUrl);
    assert.equal(runtimeEnvironment.DASHBOARD_WORKER_ENABLED, "true");
  }
  for (const name of Object.keys(expectedConnectorEnvironment)) {
    assert.equal(migrationEnvironment[name], undefined, name);
  }
  assert.equal(migrationEnvironment.UNRELATED_PARENT_SECRET, undefined);
  await runtime.stop();
});

test("desktop startup stops the local database if migrations fail", async () => {
  const events = [];
  const modules = createRuntimeModules(events);
  modules.startLocalPostgres = async () => ({
    databaseUrl,
    port: 54321,
    stop: async () => events.push("stop-database")
  });
  modules.startDashboardWorker = async () => {
    events.push("worker-started");
    return { stop: async () => events.push("stop-worker") };
  };
  await assert.rejects(() => startDesktopApplication(commonOptions({
    runtimeModules: modules,
    runMigrations: async () => { throw new Error("migration failure"); }
  })), /migration failure/);
  assert.deepEqual(events, ["stop-database"]);
});

test("desktop startup stops worker and database if web server readiness fails", async () => {
  const events = [];
  const modules = createRuntimeModules(events);
  modules.startLocalPostgres = async () => ({
    databaseUrl,
    port: 54321,
    stop: async () => events.push("stop-database")
  });
  modules.startDashboardWorker = async () => ({
    stop: async () => events.push("stop-worker")
  });
  modules.startDashboardServer = async () => { throw new Error("server not ready"); };
  await assert.rejects(() => startDesktopApplication(commonOptions({ runtimeModules: modules })),
    /server not ready/);
  assert.deepEqual(events, ["stop-worker", "stop-database"]);
});
