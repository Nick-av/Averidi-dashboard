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
      socket.destroy();
      if (error) reject(error);
      else resolve();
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
      error => error instanceof Error && error.message !== "OFFLINE_NETWORK_PROBE_TIMEOUT"
        ? true
        : error instanceof Error && error.message === "OFFLINE_NETWORK_PROBE_TIMEOUT"
    );
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
