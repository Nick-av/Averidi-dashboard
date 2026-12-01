import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { closeSync, fsyncSync, lstatSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

function signature(secret, timestamp) {
  return createHmac("sha256", secret).update("averidi-desktop-clock:v1:" + timestamp).digest("base64url");
}

function persist(filePath, secret, timestamp) {
  const temporary = filePath + ".tmp-" + randomUUID();
  const content = JSON.stringify({ version: 1, lastObservedAt: timestamp, signature: signature(secret, timestamp) }) + "\n";
  const fd = openSync(temporary, "wx", 0o600);
  try {
    writeFileSync(fd, content, "utf8");
    fsyncSync(fd);
  } finally { closeSync(fd); }
  try { renameSync(temporary, filePath); }
  catch (error) { rmSync(temporary, { force: true }); throw error; }
  const saved = lstatSync(filePath);
  if (!saved.isFile() || saved.isSymbolicLink() ||
      (process.platform !== "win32" && (saved.mode & 0o077) !== 0)) {
    throw new Error("DESKTOP_LICENSE_CLOCK_STATE_INVALID");
  }
}

/** Best-effort rollback detection, authenticated with the OS-encrypted local session secret. */
export function verifyAndAdvanceLicenseClock({ filePath, secret, now = new Date(), toleranceMs = 5 * 60_000 }) {
  if (typeof filePath !== "string" || !path.isAbsolute(filePath) ||
      typeof secret !== "string" || secret.length < 32) return { status: "CLOCK_STATE_UNAVAILABLE" };
  const current = now instanceof Date ? now.getTime() : Date.parse(now);
  if (!Number.isFinite(current)) return { status: "CLOCK_STATE_INVALID" };
  let existing;
  try { existing = lstatSync(filePath); }
  catch (error) {
    if (error.code !== "ENOENT") return { status: "CLOCK_STATE_INVALID" };
  }
  if (!existing) {
    try {
      persist(filePath, secret, new Date(current).toISOString());
      return { status: "OK" };
    } catch { return { status: "CLOCK_STATE_INVALID" }; }
  }
  if (!existing.isFile() || existing.isSymbolicLink() || existing.size > 4096) return { status: "CLOCK_STATE_INVALID" };
  let state;
  try { state = JSON.parse(readFileSync(filePath, "utf8")); }
  catch { return { status: "CLOCK_STATE_INVALID" }; }
  if (!state || Object.keys(state).sort().join("|") !== "lastObservedAt|signature|version" ||
      state.version !== 1 || typeof state.lastObservedAt !== "string" ||
      !Number.isFinite(Date.parse(state.lastObservedAt)) || typeof state.signature !== "string") {
    return { status: "CLOCK_STATE_INVALID" };
  }
  const expected = Buffer.from(signature(secret, state.lastObservedAt));
  const supplied = Buffer.from(state.signature);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return { status: "CLOCK_STATE_INVALID" };
  const lastObserved = Date.parse(state.lastObservedAt);
  if (current + toleranceMs < lastObserved) return { status: "CLOCK_ROLLBACK" };
  if (current > lastObserved) {
    try { persist(filePath, secret, new Date(current).toISOString()); }
    catch { return { status: "CLOCK_STATE_INVALID" }; }
  }
  return { status: "OK" };
}
