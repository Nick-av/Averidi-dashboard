import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {dashboardDb} from "../src/server/db";
import {dispatchDueDesktopLicenseNotifications} from "../src/worker/desktop-license-notifications";

test("desktop licence notification outbox delivers once, retries failures and claims concurrently", async () => {
  const originalFetch = globalThis.fetch;
  const now = new Date(Date.now() - 1000);
  const user = await dashboardDb.dashboardUser.create({
    data: {
      externalSubject: "desktop-license-registry:" + randomUUID(),
      email: "desktop-license-" + randomUUID() + "@example.test",
      emailVerifiedAt: new Date()
    }
  });
  let licenseRecordId: string | undefined;
  try {
    const expiresAt = new Date(now.getTime() + 86400000);
    const offlineUntil = new Date(expiresAt.getTime() + 259200000);
    const license = await dashboardDb.dashboardDesktopLicense.create({
      data: {
        licenseId: randomUUID(),
        installationId: randomUUID(),
        userId: user.id,
        customerEmail: user.email!,
        planCode: "BASIC",
        issuedAt: new Date(now.getTime() - 86400000),
        expiresAt,
        offlineUntil
      }
    });
    licenseRecordId = license.id;
    await dashboardDb.dashboardDesktopLicenseNotification.createMany({
      data: ["EXPIRY_7_DAYS", "EXPIRY_3_DAYS", "EXPIRY_24_HOURS"].map((event, index) => {
        const scheduledAt = new Date(index === 2 ? now.getTime() + 60000 : now.getTime() - (3 - index) * 1000);
        return {licenseRecordId: license.id, event, scheduledAt, nextAttemptAt: scheduledAt};
      })
    });

    process.env.DASHBOARD_EMAIL_API_KEY = "re_test_desktop_license";
    process.env.DASHBOARD_EMAIL_FROM = "Averidi Dashboard <support@averidi.com>";
    process.env.DASHBOARD_PUBLIC_URL = "https://app.averidi.com";

    let requests = 0;
    globalThis.fetch = async (_input, init) => {
      requests++;
      assert.equal((init?.headers as Record<string, string>)["Idempotency-Key"]?.startsWith("desktop-license-"), true);
      return new Response("{}", {status: 200});
    };
    assert.equal(await dispatchDueDesktopLicenseNotifications(now, 1), 1);
    const first = await dashboardDb.dashboardDesktopLicenseNotification.findFirstOrThrow({
      where: {licenseRecordId: license.id, event: "EXPIRY_7_DAYS"}
    });
    assert.equal(first.status, "SENT");
    assert.equal(first.attempts, 1);
    assert.equal(requests, 1);

    globalThis.fetch = async () => new Response("provider unavailable", {status: 503});
    assert.equal(await dispatchDueDesktopLicenseNotifications(now, 1), 0);
    const retry = await dashboardDb.dashboardDesktopLicenseNotification.findFirstOrThrow({
      where: {licenseRecordId: license.id, event: "EXPIRY_3_DAYS"}
    });
    assert.equal(retry.status, "PENDING");
    assert.equal(retry.attempts, 1);
    assert.equal(retry.lastErrorCode, "EMAIL_DELIVERY_FAILED");
    assert.equal(retry.nextAttemptAt.getTime(), now.getTime() + 30000);

    globalThis.fetch = async () => new Response("{}", {status: 200});
    assert.equal(await dispatchDueDesktopLicenseNotifications(retry.nextAttemptAt, 1), 1);
    const retried = await dashboardDb.dashboardDesktopLicenseNotification.findUniqueOrThrow({where: {id: retry.id}});
    assert.equal(retried.status, "SENT");
    assert.equal(retried.attempts, 2);

    let concurrentRequests = 0;
    globalThis.fetch = async () => {
      concurrentRequests++;
      return new Response("{}", {status: 200});
    };
    const results = await Promise.all([
      dispatchDueDesktopLicenseNotifications(new Date(now.getTime() + 60000), 1),
      dispatchDueDesktopLicenseNotifications(new Date(now.getTime() + 60000), 1)
    ]);
    assert.equal(results.reduce((sum, value) => sum + value, 0), 1);
    assert.equal(concurrentRequests, 1);
    const concurrent = await dashboardDb.dashboardDesktopLicenseNotification.findFirstOrThrow({
      where: {licenseRecordId: license.id, event: "EXPIRY_24_HOURS"}
    });
    assert.equal(concurrent.status, "SENT");
  } finally {
    globalThis.fetch = originalFetch;
    if (licenseRecordId) await dashboardDb.dashboardDesktopLicense.deleteMany({where: {id: licenseRecordId}});
    await dashboardDb.dashboardUser.delete({where: {id: user.id}});
    await dashboardDb.$disconnect();
  }
});
