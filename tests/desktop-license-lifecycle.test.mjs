import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {desktopLicenseNotificationSchedule, desktopLicenseRetryAt, DESKTOP_LICENSE_GRACE_MS} from "../desktop/licensing/lifecycle.mjs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("schedules the four expiry notices at 7 days, 3 days, 24 hours and expiry", () => {
  const issued = new Date("2026-12-01T00:00:00.000Z");
  const expiry = new Date("2026-12-20T00:00:00.000Z");
  const schedule = desktopLicenseNotificationSchedule(expiry, issued);
  assert.deepEqual(schedule.map(item => item.event), ["EXPIRY_7_DAYS", "EXPIRY_3_DAYS", "EXPIRY_24_HOURS", "EXPIRED"]);
  assert.deepEqual(schedule.map(item => item.scheduledAt.toISOString()), [
    "2026-12-13T00:00:00.000Z", "2026-12-17T00:00:00.000Z",
    "2026-12-19T00:00:00.000Z", "2026-12-20T00:00:00.000Z"
  ]);
  assert.equal(DESKTOP_LICENSE_GRACE_MS, 259200000);
});

test("does not back-send reminder dates already passed when the licence is issued", () => {
  const schedule = desktopLicenseNotificationSchedule("2026-12-05T00:00:00.000Z", "2026-12-03T00:00:00.000Z");
  assert.deepEqual(schedule.map(item => item.event), ["EXPIRY_3_DAYS", "EXPIRY_24_HOURS", "EXPIRED"]);
  assert.deepEqual(desktopLicenseNotificationSchedule(null), []);
});

test("notification retries use bounded exponential backoff", () => {
  const now = new Date("2026-12-01T00:00:00.000Z");
  assert.equal(desktopLicenseRetryAt(now, 1).getTime() - now.getTime(), 30000);
  assert.equal(desktopLicenseRetryAt(now, 2).getTime() - now.getTime(), 60000);
  assert.equal(desktopLicenseRetryAt(now, 10).getTime() - now.getTime(), 21600000);
  assert.throws(() => desktopLicenseRetryAt(now, 0), /DESKTOP_LICENSE_RETRY_INVALID/);
});

test("licence registration requires verified customer identity and durable notification delivery", () => {
  const issuer = read("../desktop/licensing/issue-license.mjs");
  const worker = read("../src/worker/desktop-license-notifications.ts");
  const service = read("../src/worker/service.ts");
  assert.match(issuer, /--customer-email/);
  assert.match(issuer, /emailVerifiedAt:\s*\{not:\s*null\}/);
  assert.match(issuer, /dashboardDesktopLicenseNotification\.createMany/);
  assert.match(issuer, /status:\s*"SUPERSEDED"/);
  assert.match(worker, /Idempotency-Key/);
  assert.match(worker, /MAX_ATTEMPTS/);
  assert.match(worker, /leaseUntil/);
  assert.match(worker, /support@averidi\.com/);
  assert.match(service, /dispatchDueDesktopLicenseNotifications/);
});
