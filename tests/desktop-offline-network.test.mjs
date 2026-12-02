import { test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";

function connect(host, port, timeoutMs = 2500) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      if (error) {
        socket.destroy();
        reject(error);
      } else {
        // Gracefully close a successful loopback probe. Destroying immediately
        // after connect can reset the server-side socket and raise an unrelated
        // ECONNRESET in the offline-network acceptance process.
        socket.end();
        resolve();
      }
    };
    socket.setTimeout(timeoutMs, () => finish(new Error("OFFLINE_NETWORK_PROBE_TIMEOUT")));
    socket.once("connect", () => finish());
    socket.once("error", finish);
  });
}

test("desktop acceptance process has no internet egress but retains loopback networking", {
  timeout: 15_000
}, async () => {
  const server = net.createServer(socket => socket.end("loopback-ok"));
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await connect("127.0.0.1", address.port);
    await assert.rejects(
      connect("1.1.1.1", 443),
      error => error instanceof Error
    );
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
