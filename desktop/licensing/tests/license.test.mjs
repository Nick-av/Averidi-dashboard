import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import {
  activateDesktopLicense, createDesktopLicensePayload, evaluateDesktopLicense, readDesktopLicense, signDesktopLicensePayload
} from "../license.mjs";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const installationId = randomUUID();
const now = new Date("2026-12-01T00:00:00.000Z");
function issue(overrides = {}) {
  const payload = createDesktopLicensePayload({
    installationId, planCode: "BASIC",
    issuedAt: new Date("2026-11-01T00:00:00.000Z"),
    notBefore: new Date("2026-11-01T00:00:00.000Z"),
    expiresAt: new Date("2026-12-31T00:00:00.000Z"),
    offlineUntil: new Date("2027-01-03T00:00:00.000Z"),
    entitlements: { dashboardAccess: true, quotas: {} },
    ...overrides
  });
  return signDesktopLicensePayload(payload, privateKey);
}

test("validates signed installation-bound licenses while offline", () => {
  const token = issue();
  assert.equal(evaluateDesktopLicense(token, { installationId, publicKey, now }).status, "ACTIVE");
  assert.equal(evaluateDesktopLicense(token, { installationId: randomUUID(), publicKey, now }).status, "LICENSE_FOR_DIFFERENT_INSTALLATION");
  assert.equal(evaluateDesktopLicense(token, { installationId, publicKey, now: new Date("2026-12-31T00:00:00Z") }).status, "OFFLINE_GRACE");
  assert.equal(evaluateDesktopLicense(token, { installationId, publicKey, now: new Date("2027-01-02T23:59:59.999Z") }).status, "OFFLINE_GRACE");
  assert.equal(evaluateDesktopLicense(token, { installationId, publicKey, now: new Date("2027-01-03T00:00:00.000Z") }).status, "EXPIRED");
});

test("rejects altered payloads, bad signatures and unsupported claims", () => {
  const token = issue();
  const parts = token.split(".");
  parts[1] = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(parts[1], "base64url")), planCode: "ENTERPRISE" })).toString("base64url");
  assert.equal(evaluateDesktopLicense(parts.join("."), { installationId, publicKey, now }).status, "INVALID_LICENSE");
  assert.equal(evaluateDesktopLicense(issue(), { installationId, publicKey: "not a key", now }).status, "INVALID_LICENSE");
  const invalid = createDesktopLicensePayload({ installationId, planCode: "BASIC", expiresAt: new Date("2026-12-31"), offlineUntil: new Date("2026-12-01"), entitlements: { dashboardAccess: true, quotas: {} } });
  assert.throws(() => signDesktopLicensePayload(invalid, privateKey), /DESKTOP_LICENSE_PAYLOAD_INVALID/);
});

test("supports a perpetual offline license without an arbitrary online check-in deadline", () => {
  const token = signDesktopLicensePayload(createDesktopLicensePayload({
    installationId, planCode: "BASIC", issuedAt: now, notBefore: now, expiresAt: null, offlineUntil: null, entitlements: { dashboardAccess: true, quotas: {} }
  }), privateKey);
  assert.equal(evaluateDesktopLicense(token, { installationId, publicKey, now: new Date("2036-12-01T00:00:00Z") }).status, "ACTIVE");
});

test("activates atomically and reloads a signed license from local storage", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "averidi-license-"));
  const filePath = path.join(root, "licensing", "activation.lic");
  const token = issue();
  try {
    const activated = await activateDesktopLicense({ token, filePath, installationId, publicKey, now });
    assert.equal(activated.status, "ACTIVE");
    assert.equal(await readDesktopLicense(filePath), token);
    const saved = await readFile(filePath);
    assert.equal(saved.includes(Buffer.from(token)), true);
    assert.equal(evaluateDesktopLicense(await readDesktopLicense(filePath), { installationId, publicKey, now }).status, "ACTIVE");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("does not activate a license for another installation or an expired license", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "averidi-license-"));
  const filePath = path.join(root, "activation.lic");
  try {
    await assert.rejects(() => activateDesktopLicense({
      token: issue({ installationId: randomUUID() }), filePath, installationId, publicKey, now
    }), /DESKTOP_LICENSE_LICENSE_FOR_DIFFERENT_INSTALLATION/);
    await assert.rejects(() => activateDesktopLicense({
      token: issue({ expiresAt: new Date("2026-11-27T00:00:00Z"), offlineUntil: new Date("2026-11-30T00:00:00Z") }),
      filePath, installationId, publicKey, now
    }), /DESKTOP_LICENSE_EXPIRED/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("defaults expiring licences to an exact 72-hour offline grace and rejects longer overrides", () => { const payload = createDesktopLicensePayload({ installationId, planCode: "BASIC", issuedAt: now, notBefore: now, expiresAt: new Date("2026-12-31T00:00:00.000Z"), entitlements: { dashboardAccess: true, quotas: {} } }); assert.equal(payload.offlineUntil, "2027-01-03T00:00:00.000Z"); assert.throws(() => signDesktopLicensePayload({ ...payload, offlineUntil: "2027-01-04T00:00:00.000Z" }, privateKey), /DESKTOP_LICENSE_PAYLOAD_INVALID/); });
