import { execFileSync } from "node:child_process";
import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import { startManagedService } from "./service-supervisor.mjs";

function runtimeEnvironment() {
  return {
    PATH: process.env.PATH ?? "",
    ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
    ...(process.env.WINDIR ? { WINDIR: process.env.WINDIR } : {})
  };
}

export async function startDashboardServer({
  nodeExecutable,
  applicationRoot,
  port,
  env,
  startupTimeoutMs = 90_000,
  stopTimeoutMs = 10_000,
  signal
}) {
  if (typeof nodeExecutable !== "string" || !path.isAbsolute(nodeExecutable) ||
      typeof applicationRoot !== "string" || !path.isAbsolute(applicationRoot) ||
      !Number.isInteger(port) || port < 1024 || port > 65535 ||
      !env || typeof env !== "object" || Array.isArray(env)) {
    throw new Error("DESKTOP_RUNTIME_INVALID_DASHBOARD_SERVER_CONFIGURATION");
  }

  let version;
  try {
    version = execFileSync(nodeExecutable, ["--version"], {
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
      shell: false,
      env: runtimeEnvironment()
    }).trim();
  } catch {
    throw new Error("DESKTOP_RUNTIME_NODE_EXECUTABLE_UNAVAILABLE");
  }
  if (!/^v22\./.test(version)) throw new Error("DESKTOP_RUNTIME_REQUIRES_NODE_22");

  const root = await realpath(applicationRoot);
  const nextCli = path.join(root, "node_modules", "next", "dist", "bin", "next");
  const cliStat = await lstat(nextCli).catch(() => null);
  if (!cliStat?.isFile() || cliStat.isSymbolicLink()) throw new Error("DESKTOP_RUNTIME_NEXT_SERVER_NOT_FOUND");
  const resolvedCli = await realpath(nextCli);
  if (!resolvedCli.startsWith(root + path.sep)) throw new Error("DESKTOP_RUNTIME_NEXT_SERVER_OUTSIDE_APPLICATION");

  return startManagedService({
    name: "dashboard-web",
    command: nodeExecutable,
    args: [resolvedCli, "start", "--hostname", "127.0.0.1", "--port", String(port)],
    cwd: root,
    env: {
      ...env,
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",
      PORT: String(port)
    },
    healthUrl: `http://127.0.0.1:${port}/dashboard/app/api/health/ready`,
    startupTimeoutMs,
    stopTimeoutMs
  }, { signal });
}
