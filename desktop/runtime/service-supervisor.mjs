import { spawn } from "node:child_process";
import { isAbsolute } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]", "::1", "localhost"]);

function validateServiceOptions(options) {
  if (!options || typeof options !== "object") throw new TypeError("DESKTOP_RUNTIME_INVALID_OPTIONS");
  if (typeof options.name !== "string" || !/^[a-z][a-z0-9-]{1,39}$/.test(options.name)) throw new Error("DESKTOP_RUNTIME_INVALID_SERVICE_NAME");
  if (typeof options.command !== "string" || !isAbsolute(options.command) || typeof options.cwd !== "string" || !isAbsolute(options.cwd) ||
      !Array.isArray(options.args) || options.args.some(value => typeof value !== "string") ||
      !options.env || typeof options.env !== "object" || Array.isArray(options.env)) {
    throw new Error("DESKTOP_RUNTIME_INVALID_PROCESS_CONFIGURATION");
  }
  if (typeof options.healthUrl !== "string") throw new Error("DESKTOP_RUNTIME_HEALTH_URL_REQUIRED");
  const health = new URL(options.healthUrl);
  if (health.protocol !== "http:" || !LOOPBACK_HOSTS.has(health.hostname) || health.username || health.password || health.search || health.hash) {
    throw new Error("DESKTOP_RUNTIME_HEALTH_CHECK_MUST_USE_LOOPBACK_HTTP");
  }
  const startupTimeoutMs = options.startupTimeoutMs ?? 60_000;
  const stopTimeoutMs = options.stopTimeoutMs ?? 10_000;
  if (!Number.isInteger(startupTimeoutMs) || startupTimeoutMs < 1000 || startupTimeoutMs > 300_000 ||
      !Number.isInteger(stopTimeoutMs) || stopTimeoutMs < 1000 || stopTimeoutMs > 60_000) throw new Error("DESKTOP_RUNTIME_INVALID_TIMEOUT");
  for (const [key, value] of Object.entries(options.env)) {
    if (!/^[A-Z_][A-Z0-9_]*$/.test(key) || typeof value !== "string" || value.includes("\0") ||
        ["NODE_OPTIONS", "NODE_PATH", "ELECTRON_RUN_AS_NODE", "LD_PRELOAD", "DYLD_INSERT_LIBRARIES"].includes(key)) {
      throw new Error("DESKTOP_RUNTIME_INVALID_ENVIRONMENT");
    }
  }
  return { ...options, health, startupTimeoutMs, stopTimeoutMs };
}

function drain(stream) {
  if (!stream) return;
  stream.on("data", () => {});
  stream.on("error", () => {});
}

/** Starts one trusted local service without a shell and waits for loopback readiness. */
export async function startManagedService(options, { signal } = {}) {
  const config = validateServiceOptions(options);
  signal?.throwIfAborted();
  const child = spawn(config.command, config.args, {
    cwd: config.cwd, env: { ...config.env }, shell: false, windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"]
  });
  drain(child.stdout);
  drain(child.stderr);

  let exitInfo;
  let resolveExit;
  const exited = new Promise(resolve => { resolveExit = resolve; });
  child.once("error", error => { exitInfo = { code: null, signal: null, error }; resolveExit(exitInfo); });
  child.once("exit", (code, childSignal) => { exitInfo = { code, signal: childSignal ?? null }; resolveExit(exitInfo); });
  const waitForSpawn = new Promise((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", reject);
  });

  const terminate = async () => {
    if (exitInfo || child.exitCode !== null || child.signalCode !== null) return;
    child.kill("SIGTERM");
    const stopped = await Promise.race([exited.then(() => true), delay(config.stopTimeoutMs).then(() => false)]);
    if (!stopped && !exitInfo) {
      child.kill("SIGKILL");
      await Promise.race([exited, delay(5000)]);
    }
  };
  const onAbort = () => { void terminate(); };
  signal?.addEventListener("abort", onAbort, { once: true });
  let ready = false;

  try {
    await waitForSpawn;
    const deadline = Date.now() + config.startupTimeoutMs;
    let lastError;
    while (Date.now() < deadline) {
      signal?.throwIfAborted();
      if (exitInfo) throw new Error("DESKTOP_RUNTIME_SERVICE_EXITED_BEFORE_READY");
      try {
        const response = await fetch(config.health, { method: "GET", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(1500) });
        if (response.ok) {
          ready = true;
          const stop = async () => {
            signal?.removeEventListener("abort", onAbort);
            await terminate();
          };
          void exited.then(() => signal?.removeEventListener("abort", onAbort));
          return { name: config.name, pid: child.pid, exited, stop };
        }
        lastError = new Error("DESKTOP_RUNTIME_SERVICE_NOT_READY");
      } catch (error) { lastError = error; }
      await Promise.race([delay(250), exited]);
      if (exitInfo) throw new Error("DESKTOP_RUNTIME_SERVICE_EXITED_BEFORE_READY");
    }
    throw new Error(lastError?.message === "DESKTOP_RUNTIME_SERVICE_NOT_READY"
      ? "DESKTOP_RUNTIME_SERVICE_READINESS_FAILED" : "DESKTOP_RUNTIME_SERVICE_STARTUP_TIMEOUT");
  } catch (error) {
    await terminate();
    throw error;
  } finally {
    if (!ready) signal?.removeEventListener("abort", onAbort);
  }
}
