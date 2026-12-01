import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { verifyAndAdvanceLicenseClock } from "../clock.mjs";

test("persists authenticated time and detects system-clock rollback", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "averidi-license-clock-"));
  const filePath = path.join(root, "clock.json");
  const secret = "session-secret-for-clock-authentication-".repeat(2);
  try {
    assert.equal(verifyAndAdvanceLicenseClock({ filePath, secret, now: new Date("2026-12-01T00:00:00Z") }).status, "OK");
    assert.equal(verifyAndAdvanceLicenseClock({ filePath, secret, now: new Date("2026-12-02T00:00:00Z") }).status, "OK");
    assert.equal(verifyAndAdvanceLicenseClock({ filePath, secret, now: new Date("2026-12-01T00:00:00Z") }).status, "CLOCK_ROLLBACK");
    const saved = JSON.parse(await readFile(filePath, "utf8"));
    assert.equal(saved.lastObservedAt, "2026-12-02T00:00:00.000Z");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("rejects a modified or unauthenticated clock ledger", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "averidi-license-clock-"));
  const filePath = path.join(root, "clock.json");
  const secret = "session-secret-for-clock-authentication-".repeat(2);
  try {
    verifyAndAdvanceLicenseClock({ filePath, secret, now: new Date("2026-12-01T00:00:00Z") });
    const state = JSON.parse(await readFile(filePath, "utf8"));
    state.lastObservedAt = "2026-12-05T00:00:00.000Z";
    await writeFile(filePath, JSON.stringify(state), { mode: 0o600 });
    assert.equal(verifyAndAdvanceLicenseClock({ filePath, secret, now: new Date("2026-12-05T00:00:00Z") }).status, "CLOCK_STATE_INVALID");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("fails closed when clock authentication material is unavailable", () => {
  assert.equal(verifyAndAdvanceLicenseClock({ filePath: "/tmp/clock.json", secret: "" }).status, "CLOCK_STATE_UNAVAILABLE");
});
