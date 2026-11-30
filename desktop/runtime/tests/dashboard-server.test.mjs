import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { startDashboardServer } from "../dashboard-server.mjs";

test("launches the existing Next.js CLI under Node 22 on loopback and waits for readiness", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "averidi-dashboard-runtime-"));
  try {
    const cli = path.join(root, "node_modules", "next", "dist", "bin", "next");
    await mkdir(path.dirname(cli), { recursive: true });
    await writeFile(cli, [
      "const http=require('node:http');",
      "const args=process.argv.slice(2);",
      "if(args[0]!=='start'||!args.includes('--hostname')||args[args.indexOf('--hostname')+1]!=='127.0.0.1')process.exit(11);",
      "const port=Number(process.env.PORT);",
      "const server=http.createServer((req,res)=>{res.writeHead(req.url==='/dashboard/app/api/health/ready'?200:404);res.end('ready');});",
      "server.listen(port,'127.0.0.1');",
      "process.on('SIGTERM',()=>server.close(()=>process.exit(0)));"
    ].join(""));
    const handle = await startDashboardServer({
      nodeExecutable: process.execPath,
      applicationRoot: root,
      port: 39175,
      env: { PATH: process.env.PATH ?? "", DASHBOARD_WORKER_ENABLED: "false" }
    });
    assert.equal(handle.name, "dashboard-web");
    assert.ok(Number.isInteger(handle.pid));
    await handle.stop();
    const result = await handle.exited;
    if (process.platform === "win32") assert.equal(result.signal, "SIGTERM");
    else assert.equal(result.code, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects a non-Node-22 runtime before launching the app", async () => {
  await assert.rejects(startDashboardServer({
    nodeExecutable: process.execPath,
    applicationRoot: process.cwd(),
    port: 39176,
    env: { PATH: process.env.PATH ?? "" }
  }), /DESKTOP_RUNTIME_REQUIRES_NODE_22/);
});

test("refuses a missing Next.js server entry point", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "averidi-dashboard-runtime-"));
  try {
    await assert.rejects(startDashboardServer({
      nodeExecutable: process.execPath,
      applicationRoot: root,
      port: 39177,
      env: { PATH: process.env.PATH ?? "" }
    }), /DESKTOP_RUNTIME_NEXT_SERVER_NOT_FOUND/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
