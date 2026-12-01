import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { startDashboardWorker, validateDesktopWorkerEnvironment } from "../dashboard-worker.mjs";

const databaseUrl = "postgresql://desktop_user:local-password@127.0.0.1:5432/averidi_dashboard_desktop";
function workerEnv(overrides = {}) {
  return {
    PATH: process.env.PATH ?? "",
    DASHBOARD_DATABASE_URL: databaseUrl,
    DASHBOARD_STORAGE_BACKEND: "local",
    DASHBOARD_STORAGE_ROOT: path.join(tmpdir(), "averidi-dashboard-local-storage"),
    DASHBOARD_WORKER_ENABLED: "true",
    ...overrides
  };
}

test("requires a dedicated local database, local storage and enabled worker", () => {
  assert.doesNotThrow(() => validateDesktopWorkerEnvironment(workerEnv()));
  assert.throws(() => validateDesktopWorkerEnvironment(workerEnv({ DASHBOARD_WORKER_ENABLED: "false" })),
    /DESKTOP_RUNTIME_LOCAL_WORKER_MUST_BE_ENABLED/);
  assert.throws(() => validateDesktopWorkerEnvironment(workerEnv({
    DASHBOARD_DATABASE_URL: "postgresql://user:pass@database.example:5432/averidi_dashboard_desktop"
  })), /DESKTOP_RUNTIME_LOCAL_DATABASE_REQUIRED/);
  assert.throws(() => validateDesktopWorkerEnvironment(workerEnv({ DASHBOARD_STORAGE_BACKEND: "s3" })),
    /DESKTOP_RUNTIME_LOCAL_STORAGE_REQUIRED/);
});

test("rejects an invalid health port and missing worker runtime files", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "averidi-worker-runtime-"));
  try {
    await assert.rejects(startDashboardWorker({
      nodeExecutable: process.execPath, applicationRoot: root, env: workerEnv(), healthPort: 0
    }), /DESKTOP_RUNTIME_INVALID_WORKER_CONFIGURATION/);
    await assert.rejects(startDashboardWorker({
      nodeExecutable: process.execPath, applicationRoot: root, env: workerEnv(), healthPort: 39181
    }), /DESKTOP_RUNTIME_TSX_NOT_FOUND/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("launches the worker entry with the isolated runtime and detects early process exit", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "averidi-worker-runtime-"));
  try {
    const cli = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
    const entry = path.join(root, "desktop", "runtime", "worker-entry.mjs");
    await mkdir(path.dirname(cli), { recursive: true });
    await mkdir(path.dirname(entry), { recursive: true });
    await writeFile(entry, "// fixture entry point");
    await writeFile(cli, "process.exit(17);");
    await assert.rejects(startDashboardWorker({
      nodeExecutable: process.execPath,
      applicationRoot: root,
      env: workerEnv(),
      healthPort: 39182,
      startupTimeoutMs: 10_000,
      stopTimeoutMs: 2000
    }), /DESKTOP_RUNTIME_SERVICE_EXITED_BEFORE_READY/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
