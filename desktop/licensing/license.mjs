import { sign, verify, randomUUID } from "node:crypto";
import { open, lstat, readFile, rename, rm, mkdir } from "node:fs/promises";
import { lstatSync, readFileSync } from "node:fs";
import path from "node:path";

const PREFIX = "AVDL1";
const PRODUCT = "averidi-dashboard-desktop";
const PLAN_CODE = /^[A-Z][A-Z0-9_]{1,39}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_LICENSE_BYTES = 32 * 1024;

function validDate(value, nullable = false) {
  if (nullable && value === null) return true;
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/.exec(value);
  if (!match) return false;
  const [, y, mo, d, h, mi, s, fraction = ""] = match;
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s), Number(fraction.padEnd(3, "0") || "0")));
  return date.getUTCFullYear() === Number(y) && date.getUTCMonth() === Number(mo) - 1 &&
    date.getUTCDate() === Number(d) && date.getUTCHours() === Number(h) &&
    date.getUTCMinutes() === Number(mi) && date.getUTCSeconds() === Number(s);
}

function validPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  const keys = ["version", "licenseId", "product", "installationId", "planCode", "issuedAt", "notBefore", "expiresAt", "offlineUntil", "entitlements"];
  if (Object.keys(payload).sort().join("|") !== keys.sort().join("|")) return false;
  if (payload.version !== 1 || !UUID.test(payload.licenseId) || payload.product !== PRODUCT ||
      !UUID.test(payload.installationId) || !PLAN_CODE.test(payload.planCode) ||
      !validDate(payload.issuedAt) || !validDate(payload.notBefore) ||
      !validDate(payload.expiresAt, true) || !validDate(payload.offlineUntil, true)) return false;
  if (payload.expiresAt === null && payload.offlineUntil !== null) return false;
  if (Date.parse(payload.notBefore) < Date.parse(payload.issuedAt)) return false;
  if (payload.expiresAt !== null && Date.parse(payload.expiresAt) <= Date.parse(payload.notBefore)) return false;
  if (payload.expiresAt !== null &&
      Date.parse(payload.offlineUntil) !== Date.parse(payload.expiresAt) + 259200000) return false;
  const entitlements = payload.entitlements;
  if (!entitlements || typeof entitlements !== "object" || Array.isArray(entitlements) ||
      entitlements.dashboardAccess !== true) return false;
  if (Object.keys(entitlements).some(key => !["dashboardAccess", "quotas"].includes(key)) || !Object.hasOwn(entitlements, "quotas")) return false;
  const quotaKeys = ["seats", "datasets", "dashboards", "connectors", "reports", "schedules", "customMetrics", "relationships", "alerts", "targets", "teams", "customRoles", "shares", "storedBytes"];
  if (entitlements.quotas !== undefined) {
    if (!entitlements.quotas || typeof entitlements.quotas !== "object" || Array.isArray(entitlements.quotas)) return false;
    for (const [key, limit] of Object.entries(entitlements.quotas)) {
      if (!quotaKeys.includes(key) || !(limit === null || (Number.isSafeInteger(limit) && limit >= 0))) return false;
    }
  }
  return true;
}

function parseToken(token) {
  if (typeof token !== "string" || Buffer.byteLength(token, "utf8") > MAX_LICENSE_BYTES) return null;
  const parts = token.trim().split(".");
  if (parts.length !== 3 || parts[0] !== PREFIX ||
      !/^[A-Za-z0-9_-]+$/.test(parts[1]) || !/^[A-Za-z0-9_-]+$/.test(parts[2])) return null;
  try {
    const payloadBytes = Buffer.from(parts[1], "base64url");
    const signature = Buffer.from(parts[2], "base64url");
    if (!payloadBytes.length || signature.length !== 64 ||
        payloadBytes.toString("base64url") !== parts[1] ||
        signature.toString("base64url") !== parts[2]) return null;
    const payload = JSON.parse(payloadBytes.toString("utf8"));
    if (!validPayload(payload)) return null;
    return { payload, signedBytes: Buffer.from(PREFIX + "." + parts[1]), signature };
  } catch { return null; }
}

export function signDesktopLicensePayload(payload, privateKey) {
  if (!validPayload(payload)) throw new Error("DESKTOP_LICENSE_PAYLOAD_INVALID");
  if (typeof privateKey !== "string" && !privateKey) throw new Error("DESKTOP_LICENSE_SIGNING_KEY_REQUIRED");
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signedBytes = Buffer.from(PREFIX + "." + encoded);
  const signature = sign(null, signedBytes, privateKey).toString("base64url");
  return PREFIX + "." + encoded + "." + signature;
}

export function createDesktopLicensePayload({
  installationId, planCode, issuedAt = new Date(), notBefore = issuedAt,
  expiresAt = null, offlineUntil, entitlements,
  licenseId = randomUUID()
}) {
  const iso = value => value === null ? null : (value instanceof Date ? value : new Date(value)).toISOString();
  return {
    version: 1,
    licenseId,
    product: PRODUCT,
    installationId,
    planCode,
    issuedAt: iso(issuedAt),
    notBefore: iso(notBefore),
    expiresAt: iso(expiresAt),
    offlineUntil: offlineUntil === undefined ? (expiresAt === null ? null : new Date(Date.parse(iso(expiresAt)) + 259200000).toISOString()) : iso(offlineUntil),
    entitlements
  };
}

export function evaluateDesktopLicense(token, {
  installationId, publicKey, now = new Date(), clockSkewMs = 5 * 60_000
}) {
  if (!token) return { status: "NOT_ACTIVATED", license: null };
  if (!UUID.test(installationId ?? "") || !publicKey) return { status: "LICENSE_VERIFICATION_NOT_CONFIGURED", license: null };
  const parsed = parseToken(token);
  if (!parsed) return { status: "INVALID_LICENSE", license: null };
  try {
    if (!verify(null, parsed.signedBytes, publicKey, parsed.signature)) return { status: "INVALID_LICENSE", license: null };
  } catch { return { status: "INVALID_LICENSE", license: null }; }
  const p = parsed.payload;
  if (p.installationId !== installationId) return { status: "LICENSE_FOR_DIFFERENT_INSTALLATION", license: null };
  const current = now instanceof Date ? now.getTime() : Date.parse(now);
  if (!Number.isFinite(current) || Date.parse(p.issuedAt) > current + clockSkewMs) return { status: "INVALID_LICENSE_TIME", license: null };
  if (Date.parse(p.notBefore) > current + clockSkewMs) return { status: "NOT_YET_VALID", license: null };
  const summary = {
    licenseId: p.licenseId,
    planCode: p.planCode,
    issuedAt: p.issuedAt,
    expiresAt: p.expiresAt,
    offlineUntil: p.offlineUntil,
    entitlements: p.entitlements
  };
  if (p.expiresAt !== null && current >= Date.parse(p.expiresAt)) {
    if (p.offlineUntil !== null && Date.parse(p.offlineUntil) > Date.parse(p.expiresAt) && current <= Date.parse(p.offlineUntil)) return { status: "OFFLINE_GRACE", license: summary };
    return { status: "EXPIRED", license: summary };
  }
  return { status: "ACTIVE", license: summary };
}

export function readDesktopLicenseSync(filePath) {
  if (typeof filePath !== "string" || !path.isAbsolute(filePath)) throw new Error("DESKTOP_LICENSE_PATH_INVALID");
  let info;
  try { info = lstatSync(filePath); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
  if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_LICENSE_BYTES) throw new Error("DESKTOP_LICENSE_FILE_INVALID");
  return readFileSync(filePath, "utf8").trim();
}

export async function readDesktopLicense(filePath) {
  if (typeof filePath !== "string" || !path.isAbsolute(filePath)) throw new Error("DESKTOP_LICENSE_PATH_INVALID");
  const info = await lstat(filePath).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!info) return null;
  if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_LICENSE_BYTES) throw new Error("DESKTOP_LICENSE_FILE_INVALID");
  return (await readFile(filePath, "utf8")).trim();
}

export async function activateDesktopLicense({ token, filePath, installationId, publicKey, now = new Date() }) {
  const result = evaluateDesktopLicense(token, { installationId, publicKey, now });
  if (!["ACTIVE", "OFFLINE_GRACE"].includes(result.status)) throw new Error("DESKTOP_LICENSE_" + result.status);
  if (typeof filePath !== "string" || !path.isAbsolute(filePath)) throw new Error("DESKTOP_LICENSE_PATH_INVALID");
  const directory = path.dirname(filePath);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const current = await lstat(filePath).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (current && (!current.isFile() || current.isSymbolicLink())) throw new Error("DESKTOP_LICENSE_FILE_INVALID");
  const temporary = filePath + ".tmp-" + randomUUID();
  const handle = await open(temporary, "wx", 0o600);
  try {
    await handle.writeFile(token.trim() + "\n", "utf8");
    await handle.sync();
  } finally { await handle.close(); }
  try { await rename(temporary, filePath); }
  catch (error) { await rm(temporary, { force: true }); throw error; }
  const saved = await lstat(filePath);
  if (process.platform !== "win32" && (saved.mode & 0o077) !== 0) throw new Error("DESKTOP_LICENSE_FILE_PERMISSIONS_INVALID");
  return result;
}

export { PRODUCT as DESKTOP_LICENSE_PRODUCT };
