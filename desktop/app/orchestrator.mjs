import path from "node:path";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { loadOrCreateDesktopSecrets } from "./local-secrets.mjs";

async function loadDesktopRuntimeModules(runtimeResourceRoot) {
  const root = path.resolve(runtimeResourceRoot);
  const importModule = relative => import(pathToFileURL(path.join(root, relative)).href);
  const [storage, database, server, worker, backup] = await Promise.all([
    importModule("desktop/storage/local-data-directory.mjs"),
    importModule("desktop/database/local-postgres.mjs"),
    importModule("desktop/runtime/dashboard-server.mjs"),
    importModule("desktop/runtime/dashboard-worker.mjs"),
    importModule("desktop/backup/recovery.mjs")
  ]);
  return { ...storage, ...database, ...server, ...worker, ...backup };
}

async function reservePort() {
  const { createServer } = await import("node:net");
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

function validateConfiguration({ userDataPath, runtimeResourceRoot, applicationRoot, nodeExecutable, releaseMode, protocolScheme }) {
  for (const [value, code] of [
    [userDataPath, "DESKTOP_SHELL_USER_DATA_PATH_REQUIRED"],
    [runtimeResourceRoot, "DESKTOP_SHELL_RUNTIME_RESOURCE_ROOT_REQUIRED"],
    [applicationRoot, "DESKTOP_SHELL_APPLICATION_ROOT_REQUIRED"],
    [nodeExecutable, "DESKTOP_SHELL_NODE_EXECUTABLE_REQUIRED"]
  ]) {
    if (typeof value !== "string" || !path.isAbsolute(value)) throw new Error(code);
  }
  if (!["OFF", "BETA", "GENERAL"].includes(releaseMode)) throw new Error("DESKTOP_SHELL_RELEASE_MODE_REQUIRED");
  if (typeof protocolScheme !== "string" || !/^[a-z][a-z0-9+.-]*$/.test(protocolScheme)) throw new Error("DESKTOP_SHELL_PROTOCOL_SCHEME_REQUIRED");
}

const connectorProviders = [
  "GOOGLE_SHEETS", "SHOPIFY", "STRIPE", "QUICKBOOKS",
  "WOOCOMMERCE", "HUBSPOT", "SQUARE", "XERO"
];

function desktopConnectorEnvironment(source) {
  const names = [
    "DASHBOARD_DATA_CONNECTORS_ENABLED",
    "DASHBOARD_CONNECTOR_ENCRYPTION_KEY",
    "DASHBOARD_CONNECTOR_WOOCOMMERCE_ORIGINS",
    ...connectorProviders.flatMap(provider => [
      `DASHBOARD_CONNECTOR_${provider}_CLIENT_ID`,
      `DASHBOARD_CONNECTOR_${provider}_CLIENT_SECRET`
    ])
  ];
  return Object.fromEntries(names
    .filter(name => typeof source?.[name] === "string" && source[name].length > 0)
    .map(name => [name, source[name]]));
}

async function deployMigrations({ nodeExecutable, applicationRoot, env, runCommand }) {
  await runCommand(nodeExecutable, ["--import", "tsx", "scripts/migrate-database.mjs"], {
    cwd: applicationRoot,
    env,
    timeoutMs: 300_000
  });
}

/**
 * Starts the customer's local PostgreSQL cluster, applies the existing
 * migrations, then starts the unchanged worker and Next.js application.
 * Database credentials and the session secret are generated once and kept
 * encrypted by Electron safeStorage; no hosted database is accepted.
 */
export async function startDesktopApplication({
  userDataPath,
  runtimeResourceRoot,
  applicationRoot,
  nodeExecutable,
  binaryDirectory,
  backupBinaryDirectory,
  safeStorage,
  runtimeModules,
  releaseMode = "GENERAL",
  protocolScheme = "averidi",
  connectorEnvironment = process.env,
  licensePublicKey = process.env.AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY ?? "",
  startDatabase,
  loadSecrets = loadOrCreateDesktopSecrets,
  runMigrations = deployMigrations,
  startWorker,
  startServer,
  prepareDataDirectories,
  allocatePort = reservePort
}) {
  validateConfiguration({ userDataPath, runtimeResourceRoot, applicationRoot, nodeExecutable, releaseMode, protocolScheme });
  const modules = runtimeModules ?? await loadDesktopRuntimeModules(runtimeResourceRoot);
  const prepareDirectories = prepareDataDirectories ?? modules.prepareDesktopDataDirectories;
  const startLocalDatabase = startDatabase ?? modules.startLocalPostgres;
  const launchWorker = startWorker ?? modules.startDashboardWorker;
  const launchServer = startServer ?? modules.startDashboardServer;
  const runCommand = modules.runLocalDatabaseCommand;
  const postgresBinaries = modules.resolveLocalPostgresBinaries
    ? await modules.resolveLocalPostgresBinaries({ binaryDirectory, backupBinaryDirectory })
    : { pg_dump: path.join(applicationRoot, "pg_dump"), pg_restore: path.join(applicationRoot, "pg_restore"), psql: path.join(applicationRoot, "psql") };

  const directories = await prepareDirectories(userDataPath);
  const secrets = await loadSecrets({
    dataRoot: directories.dataRoot,
    databaseDirectory: directories.databaseRoot,
    safeStorage
  });
  if (!secrets || typeof secrets.databaseAdminPassword !== "string" ||
      typeof secrets.databasePassword !== "string" ||
      typeof secrets.sessionSecret !== "string" || secrets.sessionSecret.length < 48 ||
      typeof secrets.installationId !== "string") {
    throw new Error("DESKTOP_SHELL_LOCAL_SECRETS_INVALID");
  }

  const licenseDirectory = path.join(directories.dataRoot, "licensing");
  await mkdir(licenseDirectory, { recursive: true, mode: 0o700 });
  const licensePath = path.join(licenseDirectory, "activation.lic");

  let database;
  let worker;
  let server;
  let stopped = false;
  let shutdownComplete = false;
  const workerHealthPort = await allocatePort();
  const webPort = await allocatePort();
  if (workerHealthPort === webPort) throw new Error("DESKTOP_SHELL_PORT_COLLISION");
  const publicOrigin = "https://127.0.0.1:" + webPort;

  try {
    database = await startLocalDatabase({
      databaseDirectory: directories.databaseRoot,
      logDirectory: path.join(directories.dataRoot, "logs"),
      databaseAdminPassword: secrets.databaseAdminPassword,
      databasePassword: secrets.databasePassword,
      applicationRoot,
      binaryDirectory
    });
    modules.validateDesktopServerEnvironment({
      DASHBOARD_DATABASE_URL: database.databaseUrl,
      DASHBOARD_STORAGE_BACKEND: "local",
      DASHBOARD_STORAGE_ROOT: directories.storageRoot
    });

    const env = {
      PATH: process.env.PATH ?? "",
      ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
      ...(process.env.WINDIR ? { WINDIR: process.env.WINDIR } : {}),
      NODE_ENV: "production",
      DASHBOARD_DATABASE_URL: database.databaseUrl,
      DASHBOARD_MIGRATION_DATABASE_URL: database.databaseUrl,
      DASHBOARD_SESSION_SECRET: secrets.sessionSecret,
      DASHBOARD_STORAGE_BACKEND: "local",
      DASHBOARD_STORAGE_ROOT: directories.storageRoot,
      DASHBOARD_WORKER_ENABLED: "true",
      DASHBOARD_DESKTOP_MODE: "true",
      DASHBOARD_DESKTOP_INSTALLATION_ID: secrets.installationId,
      DASHBOARD_DESKTOP_LICENSE_PATH: licensePath,
      DASHBOARD_DESKTOP_LICENSE_CLOCK_PATH: path.join(licenseDirectory, "clock-state.json"),
      AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY: licensePublicKey,
      DASHBOARD_PUBLIC_ORIGIN: publicOrigin,
      DASHBOARD_RELEASE_MODE: releaseMode
    };

    await runMigrations({ nodeExecutable, applicationRoot, env, runCommand });
    Object.assign(env, desktopConnectorEnvironment(connectorEnvironment));
    const startServices = async () => {
      worker = await launchWorker({ nodeExecutable, applicationRoot, env, healthPort: workerHealthPort });
      try {
        server = await launchServer({ nodeExecutable, applicationRoot, env, port: webPort });
      } catch (error) {
        await worker?.stop().catch(() => {});
        worker = undefined;
        throw error;
      }
    };
    const stopServices = async () => {
      const errors = [];
      for (const service of [worker, server]) {
        try { await service?.stop(); } catch { errors.push("DESKTOP_SHELL_SERVICE_STOP_FAILED"); }
      }
      server = undefined; worker = undefined;
      if (errors.length) throw new Error(errors[0]);
    };
    await startServices();
    let maintenance = false;
    let unrecoverable = false;
    let maintenanceCompletion = Promise.resolve();
    const duringMaintenance = operation => {
      if (stopped || unrecoverable || maintenance) return Promise.reject(new Error("DESKTOP_BACKUP_OPERATION_UNAVAILABLE"));
      maintenance = true;
      const task = (async () => {
        let operationError;
        let servicesStopped = false;
        try {
          await stopServices();
          servicesStopped = true;
          return await operation();
        } catch (error) {
          operationError = error;
          if (error?.code === "DESKTOP_BACKUP_ROLLBACK_FAILED") unrecoverable = true;
          throw error;
        } finally {
          if (servicesStopped && !unrecoverable) {
            try { await startServices(); }
            catch (restartError) {
              stopped = true;
              if (operationError) throw new AggregateError([operationError, restartError], "DESKTOP_RECOVERY_AND_RESTART_FAILED");
              throw restartError;
            }
          } else {
            stopped = true;
          }
          maintenance = false;
        }
      })();
      maintenanceCompletion = task.catch(() => {});
      return task;
    };
    const adminUrl = new URL(database.databaseUrl);
    adminUrl.username = "averidi_admin";
    adminUrl.password = secrets.databaseAdminPassword;
    adminUrl.pathname = "/postgres";
    return Object.freeze({
      applicationOrigin: protocolScheme + "://app/dashboard/app/",
      backendOrigin: publicOrigin,
      directories,
      ports: Object.freeze({ workerHealthPort, webPort }),
      async createBackup(destination, backupKey) {
        return duringMaintenance(() => modules.createDesktopBackup({
          destination,
          storageRoot: directories.storageRoot,
          temporaryRoot: directories.dataRoot,
          databaseUrl: database.databaseUrl,
          pgDump: postgresBinaries.pg_dump,
          key: backupKey
        }));
      },
      async inspectBackup(directory, backupKey) {
        return modules.inspectDesktopBackup({ directory, key: backupKey, temporaryParent: directories.dataRoot });
      },
      async restoreBackup(directory, backupKey) {
        return duringMaintenance(() => modules.restoreDesktopBackup({
          directory,
          storageRoot: directories.storageRoot,
          databaseUrl: database.databaseUrl,
          databaseAdminUrl: adminUrl.toString(),
          pgRestore: postgresBinaries.pg_restore,
          psql: postgresBinaries.psql,
          key: backupKey
        }));
      },
      async stop() {
        if (shutdownComplete) return;
        await maintenanceCompletion;
        const errors = [];
        try { await stopServices(); } catch (error) { errors.push(error); }
        try { await database?.stop(); } catch (error) { errors.push(error); }
        stopped = true;
        shutdownComplete = true;
        if (errors.length) throw new AggregateError(errors, "DESKTOP_SHELL_SHUTDOWN_FAILED");
      }
    });
  } catch (error) {
    const cleanupErrors = [];
    for (const service of [server, worker, database]) {
      try { await service?.stop(); }
      catch { cleanupErrors.push("DESKTOP_SHELL_SERVICE_STOP_FAILED"); }
    }
    if (cleanupErrors.length) {
      throw new AggregateError([error, ...cleanupErrors.map(message => new Error(message))],
        "DESKTOP_SHELL_STARTUP_AND_CLEANUP_FAILED");
    }
    throw error;
  }
}
