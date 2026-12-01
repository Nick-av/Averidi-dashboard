import { createServer } from "node:net";
import path from "node:path";
import { prepareDesktopDataDirectories } from "../storage/local-data-directory.mjs";
import { startDashboardServer, validateDesktopServerEnvironment } from "../runtime/dashboard-server.mjs";
import { startDashboardWorker } from "../runtime/dashboard-worker.mjs";

async function reservePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("DESKTOP_SHELL_PORT_ALLOCATION_FAILED");
  const port = address.port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

function validateConfiguration({ userDataPath, applicationRoot, nodeExecutable, databaseUrl, sessionSecret, releaseMode }) {
  for (const [value, code] of [
    [userDataPath, "DESKTOP_SHELL_USER_DATA_PATH_REQUIRED"],
    [applicationRoot, "DESKTOP_SHELL_APPLICATION_ROOT_REQUIRED"],
    [nodeExecutable, "DESKTOP_SHELL_NODE_EXECUTABLE_REQUIRED"]
  ]) {
    if (typeof value !== "string" || !path.isAbsolute(value)) throw new Error(code);
  }
  if (typeof databaseUrl !== "string" || typeof sessionSecret !== "string" || sessionSecret.length < 32) {
    throw new Error("DESKTOP_SHELL_LOCAL_CREDENTIALS_REQUIRED");
  }
  if (!["OFF", "BETA", "GENERAL"].includes(releaseMode)) throw new Error("DESKTOP_SHELL_RELEASE_MODE_REQUIRED");
  validateDesktopServerEnvironment({
    DASHBOARD_DATABASE_URL: databaseUrl,
    DASHBOARD_STORAGE_BACKEND: "local",
    DASHBOARD_STORAGE_ROOT: path.join(path.resolve(userDataPath), "data", "storage")
  });
}

/**
 * Starts the existing Dashboard worker and Next.js server for the Electron shell.
 * Database lifecycle and persistent local key provisioning are intentionally injected
 * by later desktop infrastructure; no hosted credentials are inferred or reused.
 */
export async function startDesktopApplication({
  userDataPath,
  applicationRoot,
  nodeExecutable,
  databaseUrl,
  sessionSecret,
  releaseMode,
  startWorker = startDashboardWorker,
  startServer = startDashboardServer,
  prepareDataDirectories = prepareDesktopDataDirectories,
  allocatePort = reservePort
}) {
  validateConfiguration({ userDataPath, applicationRoot, nodeExecutable, databaseUrl, sessionSecret, releaseMode });
  const directories = await prepareDataDirectories(userDataPath);
  const [workerHealthPort, webPort] = await Promise.all([allocatePort(), allocatePort()]);
  if (workerHealthPort === webPort) throw new Error("DESKTOP_SHELL_PORT_COLLISION");

  const publicOrigin = `https://127.0.0.1:${webPort}`;
  const env = {
    PATH: process.env.PATH ?? "",
    ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
    ...(process.env.WINDIR ? { WINDIR: process.env.WINDIR } : {}),
    NODE_ENV: "production",
    DASHBOARD_DATABASE_URL: databaseUrl,
    DASHBOARD_SESSION_SECRET: sessionSecret,
    DASHBOARD_STORAGE_BACKEND: "local",
    DASHBOARD_STORAGE_ROOT: directories.storageRoot,
    DASHBOARD_WORKER_ENABLED: "true",
    DASHBOARD_PUBLIC_ORIGIN: publicOrigin,
    DASHBOARD_RELEASE_MODE: releaseMode,
    DASHBOARD_BILLING_ENABLED: "false",
    DASHBOARD_BILLING_SELF_SERVICE_ENABLED: "false"
  };

  let worker;
  let server;
  let stopped = false;
  try {
    worker = await startWorker({
      nodeExecutable,
      applicationRoot,
      env,
      healthPort: workerHealthPort
    });
    server = await startServer({
      nodeExecutable,
      applicationRoot,
      env,
      port: webPort
    });
  } catch (error) {
    try { await worker?.stop(); } catch {}
    throw error;
  }

  return Object.freeze({
    applicationOrigin: "averidi://app/dashboard/app/",
    backendOrigin: publicOrigin,
    directories,
    ports: Object.freeze({ workerHealthPort, webPort }),
    async stop() {
      if (stopped) return;
      stopped = true;
      const errors = [];
      for (const service of [worker, server]) {
        try { await service?.stop(); } catch { errors.push("DESKTOP_SHELL_SERVICE_STOP_FAILED"); }
      }
      if (errors.length) throw new Error(errors[0]);
    }
  });
}
