import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { startManagedService } from "./service-supervisor.mjs";
import { validateDesktopServerEnvironment } from "./dashboard-server.mjs";

export function validateDesktopWorkerEnvironment(env) {
  validateDesktopServerEnvironment(env);
  if (env.DASHBOARD_WORKER_ENABLED !== "true") {
    throw new Error("DESKTOP_RUNTIME_LOCAL_WORKER_MUST_BE_ENABLED");
  }
}

export async function startDashboardWorker({
  nodeExecutable,
  applicationRoot,
  env,
  healthPort,
  startupTimeoutMs = 90_000,
  stopTimeoutMs = 15_000,
  signal
}) {
  if (typeof nodeExecutable !== "string" || !path.isAbsolute(nodeExecutable) ||
      typeof applicationRoot !== "string" || !path.isAbsolute(applicationRoot) ||
      !Number.isInteger(healthPort) || healthPort < 1024 || healthPort > 65535 ||
      !env || typeof env !== "object" || Array.isArray(env)) {
    throw new Error("DESKTOP_RUNTIME_INVALID_WORKER_CONFIGURATION");
  }
  validateDesktopWorkerEnvironment(env);
  let version;
  try {
    version = execFileSync(nodeExecutable, ["--version"], {
      encoding: "utf8", timeout: 5000, windowsHide: true, shell: false,
      env: { PATH: process.env.PATH ?? "", ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}) }
    }).trim();
  } catch {
    throw new Error("DESKTOP_RUNTIME_NODE_EXECUTABLE_UNAVAILABLE");
  }
  if (!/^v22\./.test(version)) throw new Error("DESKTOP_RUNTIME_REQUIRES_NODE_22");

  const root = await realpath(applicationRoot);
  const tsxCli = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
  const entry = path.join(root, "desktop", "runtime", "worker-entry.mjs");
  for (const [candidate, errorCode] of [[tsxCli, "DESKTOP_RUNTIME_TSX_NOT_FOUND"], [entry, "DESKTOP_RUNTIME_WORKER_ENTRY_NOT_FOUND"]]) {
    const info = await lstat(candidate).catch(() => null);
    if (!info?.isFile() || info.isSymbolicLink()) throw new Error(errorCode);
    const resolved = await realpath(candidate);
    if (!resolved.startsWith(root + path.sep)) throw new Error("DESKTOP_RUNTIME_WORKER_ENTRY_OUTSIDE_APPLICATION");
  }

  return startManagedService({
    name: "dashboard-worker",
    command: nodeExecutable,
    args: [tsxCli, entry],
    cwd: root,
    env: {
      ...env,
      NODE_ENV: "production",
      DASHBOARD_WORKER_ENABLED: "true",
      DASHBOARD_WORKER_HEALTH_PORT: String(healthPort)
    },
    healthUrl: `http://127.0.0.1:${healthPort}/health`,
    startupTimeoutMs,
    stopTimeoutMs
  }, { signal });
}
