import { createServer } from "node:http";
import process from "node:process";
import { serveDashboardWorker } from "../../src/worker/service.ts";
import { dashboardDb } from "../../src/server/db.ts";

const port = Number(process.env.DASHBOARD_WORKER_HEALTH_PORT);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error("DESKTOP_WORKER_INVALID_HEALTH_PORT");
}
if (process.env.DASHBOARD_WORKER_ENABLED !== "true") {
  throw new Error("DESKTOP_WORKER_MUST_BE_ENABLED");
}

const controller = new AbortController();
let ready = false;
let stopping = false;
const server = createServer((request, response) => {
  if (request.method !== "GET" || request.url !== "/health") {
    response.writeHead(404, { "cache-control": "no-store" });
    response.end();
    return;
  }
  response.writeHead(ready && !stopping ? 200 : 503, {
    "content-type": "application/json",
    "cache-control": "no-store",
    "connection": "close"
  });
  response.end(JSON.stringify({ ready: ready && !stopping }));
});
server.on("clientError", (_error, socket) => socket.destroy());

function shutdown() {
  if (stopping) return;
  stopping = true;
  ready = false;
  controller.abort();
  server.close();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(port, "127.0.0.1", resolve);
});

try {
  await serveDashboardWorker(controller.signal, () => { ready = true; });
} catch {
  process.exitCode = 1;
  console.error("DESKTOP_WORKER_STOPPED_AFTER_INFRASTRUCTURE_FAILURE");
} finally {
  shutdown();
  await new Promise(resolve => {
    if (!server.listening) return resolve();
    server.close(resolve);
  });
  await dashboardDb.$disconnect();
}
