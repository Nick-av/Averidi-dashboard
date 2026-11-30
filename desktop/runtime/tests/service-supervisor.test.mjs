import test from "node:test";
import assert from "node:assert/strict";
import process from "node:process";
import { startManagedService } from "../service-supervisor.mjs";

const cwd = process.cwd();
const env = { PATH: process.env.PATH ?? "", SYSTEMROOT: process.env.SYSTEMROOT ?? "" };

function assertStopped(result) {
  if (process.platform === "win32") assert.equal(result.signal, "SIGTERM");
  else assert.equal(result.code, 0);
}

function serviceOptions(args, overrides = {}) {
  return {
    name: "test-server", command: process.execPath, args, cwd, env,
    healthUrl: "http://127.0.0.1:39173/health",
    startupTimeoutMs: 10_000, stopTimeoutMs: 2000, ...overrides
  };
}

test("starts a child, waits for loopback readiness and stops it", async () => {
  const script = [
    "const http=require('node:http');",
    "const server=http.createServer((req,res)=>{res.writeHead(req.url==='/health'?200:404);res.end('ok');});",
    "server.listen(39173,'127.0.0.1');",
    "process.on('SIGTERM',()=>server.close(()=>process.exit(0)));"
  ].join("");
  const handle = await startManagedService(serviceOptions(["-e", script]));
  assert.equal(handle.name, "test-server");
  assert.ok(Number.isInteger(handle.pid));
  await handle.stop();
  assertStopped(await handle.exited);
});

test("rejects health checks that could contact a non-local host", async () => {
  await assert.rejects(startManagedService(serviceOptions(["-e", "setTimeout(()=>{},10000)"], {
    healthUrl: "http://example.com/health"
  })), /DESKTOP_RUNTIME_HEALTH_CHECK_MUST_USE_LOOPBACK_HTTP/);
});

test("does not inherit the parent environment implicitly", async () => {
  const previous = process.env.DESKTOP_TEST_SECRET;
  process.env.DESKTOP_TEST_SECRET = "must-not-leak";
  try {
    await assert.rejects(
      startManagedService(serviceOptions(["-e", "if(!process.env.DESKTOP_TEST_SECRET)process.exit(9);setTimeout(()=>{},10000)"], {
        healthUrl: "http://127.0.0.1:1/health", startupTimeoutMs: 5000
      })),
      /DESKTOP_RUNTIME_SERVICE_EXITED_BEFORE_READY/
    );
  } finally {
    if (previous === undefined) delete process.env.DESKTOP_TEST_SECRET;
    else process.env.DESKTOP_TEST_SECRET = previous;
  }
});

test("fails promptly when a service exits before becoming ready", async () => {
  await assert.rejects(startManagedService(serviceOptions(["-e", "process.exit(7)"], {
    healthUrl: "http://127.0.0.1:1/health"
  })), /DESKTOP_RUNTIME_SERVICE_EXITED_BEFORE_READY/);
});

test("stops a ready service when its lifetime signal is aborted", async () => {
  const controller = new AbortController();
  const script = [
    "const http=require('node:http');",
    "const server=http.createServer((_req,res)=>{res.writeHead(200);res.end('ok');});",
    "server.listen(39174,'127.0.0.1');",
    "process.on('SIGTERM',()=>server.close(()=>process.exit(0)));"
  ].join("");
  const handle = await startManagedService(serviceOptions(["-e", script], {
    healthUrl: "http://127.0.0.1:39174/health"
  }), { signal: controller.signal });
  controller.abort();
  assertStopped(await handle.exited);
});

test("rejects runtime environment injection variables", async () => {
  await assert.rejects(
    startManagedService(serviceOptions(["-e", "process.exit(0)"], {
      env: { PATH: process.env.PATH ?? "", NODE_OPTIONS: "--require=untrusted.cjs" }
    })),
    /DESKTOP_RUNTIME_INVALID_ENVIRONMENT/
  );
});

test("requires absolute executable and working-directory paths", async () => {
  await assert.rejects(
    startManagedService(serviceOptions(["-e", "process.exit(0)"], { command: "node" })),
    /DESKTOP_RUNTIME_INVALID_PROCESS_CONFIGURATION/
  );
});
