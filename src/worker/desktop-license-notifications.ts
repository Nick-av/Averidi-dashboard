import {dashboardDb} from "../server/db";
import {desktopLicenseRetryAt} from "../../desktop/licensing/lifecycle.mjs";

const MAX_ATTEMPTS = 10;
const LEASE_MS = 300000;
const configured = () => Boolean(
  process.env.DASHBOARD_EMAIL_API_KEY?.trim() &&
  process.env.DASHBOARD_EMAIL_FROM?.trim() &&
  process.env.DASHBOARD_PUBLIC_URL?.trim()
);

function senderConfiguration() {
  const apiKey = process.env.DASHBOARD_EMAIL_API_KEY?.trim();
  const from = process.env.DASHBOARD_EMAIL_FROM?.trim();
  const publicUrl = process.env.DASHBOARD_PUBLIC_URL?.trim();
  if (!apiKey || !from || !publicUrl) throw new Error("DESKTOP_LICENSE_EMAIL_NOT_CONFIGURED");
  const origin = new URL(publicUrl);
  if (origin.protocol !== "https:" || origin.username || origin.password ||
      origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("DESKTOP_LICENSE_EMAIL_CONFIGURATION_INVALID");
  }
  if (!/^([^<>]+<)?[^\\s<>@]+@[^\\s<>@]+\\.[^\\s<>@]+>?$/.test(from)) {
    throw new Error("DESKTOP_LICENSE_EMAIL_CONFIGURATION_INVALID");
  }
  return {apiKey, from};
}

function notificationMessage(event: string, planCode: string, expiresAt: Date, offlineUntil: Date) {
  const expiry = expiresAt.toISOString();
  const graceEnd = offlineUntil.toISOString();
  const when = event === "EXPIRY_7_DAYS" ? "in 7 days" :
    event === "EXPIRY_3_DAYS" ? "in 3 days" :
    event === "EXPIRY_24_HOURS" ? "in 24 hours" : "today";
  const expired = event === "EXPIRED";
  return {
    subject: expired ? "Your Averidi Desktop licence has expired" : "Your Averidi Desktop licence expires " + when,
    text: [
      "Your Averidi Dashboard Desktop " + planCode + " licence " + (expired ? "has expired." : "expires " + when + "."),
      "",
      "Licence expiry (UTC): " + expiry,
      "Offline grace ends (UTC): " + graceEnd,
      "",
      "The desktop application remains available offline for exactly three days after expiry. After that grace period, licensed access ends until you activate a renewed licence.",
      "",
      "To arrange renewal, contact support@averidi.com.",
      "",
      "Averidi Dashboard Support"
    ].join("\\n")
  };
}

export async function dispatchDueDesktopLicenseNotifications(now = new Date(), limit = 50) {
  if (!configured()) return 0;
  if (!(now instanceof Date) || !Number.isFinite(now.getTime()) ||
      !Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw new Error("DESKTOP_LICENSE_DISPATCH_ARGUMENTS_INVALID");
  }
  const config = senderConfiguration();
  const due = await dashboardDb.dashboardDesktopLicenseNotification.findMany({
    where: {
      OR: [
        {status: "PENDING", nextAttemptAt: {lte: now}},
        {status: "SENDING", leaseUntil: {lte: now}}
      ],
      license: {
        status: "ACTIVE",
        user: {emailVerifiedAt: {not: null}, erasureRequestedAt: null}
      }
    },
    orderBy: [{nextAttemptAt: "asc"}, {id: "asc"}],
    take: limit,
    select: {id: true, attempts: true}
  });
  let delivered = 0;
  for (const candidate of due) {
    const claimed = await dashboardDb.dashboardDesktopLicenseNotification.updateMany({
      where: {
        id: candidate.id,
        OR: [
          {status: "PENDING", nextAttemptAt: {lte: now}},
          {status: "SENDING", leaseUntil: {lte: now}}
        ],
        license: {status: "ACTIVE"}
      },
      data: {
        status: "SENDING",
        leaseUntil: new Date(now.getTime() + LEASE_MS),
        attempts: {increment: 1}
      }
    });
    if (claimed.count !== 1) continue;
    const item = await dashboardDb.dashboardDesktopLicenseNotification.findUnique({
      where: {id: candidate.id},
      include: {
        license: {
          include: {user: {select: {email: true, emailVerifiedAt: true, erasureRequestedAt: true}}}
        }
      }
    });
    if (!item || item.license.status !== "ACTIVE" ||
        !item.license.user.emailVerifiedAt || item.license.user.erasureRequestedAt ||
        !item.license.expiresAt || !item.license.offlineUntil) {
      await dashboardDb.dashboardDesktopLicenseNotification.updateMany({
        where: {id: candidate.id, status: "SENDING"},
        data: {status: "CANCELLED", leaseUntil: null, lastErrorCode: "LICENSE_OR_RECIPIENT_UNAVAILABLE"}
      });
      continue;
    }
    const message = notificationMessage(item.event, item.license.planCode, item.license.expiresAt, item.license.offlineUntil);
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + config.apiKey,
          "Content-Type": "application/json",
          "Idempotency-Key": "desktop-license-" + item.id
        },
        body: JSON.stringify({from: config.from, to: [item.license.user.email], ...message}),
        signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error("EMAIL_PROVIDER_REJECTED");
      const completed = await dashboardDb.dashboardDesktopLicenseNotification.updateMany({
        where: {id: item.id, status: "SENDING"},
        data: {status: "SENT", sentAt: new Date(), leaseUntil: null, lastErrorCode: null}
      });
      if (completed.count === 1) delivered++;
    } catch {
      const attempt = candidate.attempts + 1;
      await dashboardDb.dashboardDesktopLicenseNotification.updateMany({
        where: {id: item.id, status: "SENDING"},
        data: {
          status: attempt >= MAX_ATTEMPTS ? "FAILED" : "PENDING",
          nextAttemptAt: desktopLicenseRetryAt(now, attempt),
          leaseUntil: null,
          lastErrorCode: "EMAIL_DELIVERY_FAILED"
        }
      });
    }
  }
  return delivered;
}
