#!/usr/bin/env node
import { readFile, open, rename, rm, mkdir } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { signDesktopLicensePayload } from "./license.mjs";
import { desktopLicenseNotificationSchedule } from "./lifecycle.mjs";

function args(argv) {
  const result = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    if (!["--payload", "--private-key", "--output", "--customer-email"].includes(key) || !argv[i + 1] || result[key]) {
      throw new Error("Usage: node issue-license.mjs --payload payload.json --private-key private.pem --output license.lic --customer-email verified-account@example.com");
    }
    result[key] = argv[i + 1];
  }
  if (Object.keys(result).length !== 4) throw new Error("DESKTOP_LICENSE_ISSUER_ARGUMENTS_INVALID");
  return result;
}

const options = args(process.argv.slice(2));
const email = options["--customer-email"].trim().toLowerCase();
if (!/^[^\\s<>@]+@[^\\s<>@]+\\.[^\\s<>@]+$/.test(email)) throw new Error("DESKTOP_LICENSE_CUSTOMER_EMAIL_INVALID");
const databaseUrl = process.env.DASHBOARD_DATABASE_URL;
if (!databaseUrl) throw new Error("DESKTOP_LICENSE_REGISTRY_DATABASE_REQUIRED");
const database = new URL(databaseUrl);
if (!["postgres:", "postgresql:"].includes(database.protocol) || !database.hostname) {
  throw new Error("DESKTOP_LICENSE_REGISTRY_DATABASE_INVALID");
}

const payloadPath = path.resolve(options["--payload"]);
const privateKeyPath = path.resolve(options["--private-key"]);
const outputPath = path.resolve(options["--output"]);
const [payloadText, privateKey] = await Promise.all([
  readFile(payloadPath, "utf8"),
  readFile(privateKeyPath, "utf8")
]);
const payload = JSON.parse(payloadText);
const token = signDesktopLicensePayload(payload, privateKey);
const schedule = desktopLicenseNotificationSchedule(payload.expiresAt, new Date());
const directory = path.dirname(outputPath);
await mkdir(directory, { recursive: true, mode: 0o700 });
const temporary = outputPath + ".tmp-" + process.pid;
const handle = await open(temporary, "wx", 0o600);
try {
  await handle.writeFile(token + "\n", "utf8");
  await handle.sync();
} finally {
  await handle.close();
}

const db = new PrismaClient({datasources: {db: {url: databaseUrl}}});
let registration;
try {
  registration = await db.$transaction(async tx => {
    const user = await tx.dashboardUser.findFirst({
      where: {email, emailVerifiedAt: {not: null}, erasureRequestedAt: null},
      select: {id: true, email: true}
    });
    if (!user) throw new Error("DESKTOP_LICENSE_VERIFIED_CUSTOMER_REQUIRED");
    await tx.dashboardDesktopLicense.updateMany({
      where: {installationId: payload.installationId, status: "ACTIVE"},
      data: {status: "SUPERSEDED"}
    });
    await tx.dashboardDesktopLicenseNotification.updateMany({
      where: {license: {installationId: payload.installationId, status: "SUPERSEDED"}, status: "PENDING"},
      data: {status: "CANCELLED", lastErrorCode: "LICENSE_SUPERSEDED"}
    });
    const record = await tx.dashboardDesktopLicense.create({
      data: {
        licenseId: payload.licenseId,
        installationId: payload.installationId,
        userId: user.id,
        customerEmail: user.email,
        planCode: payload.planCode,
        issuedAt: new Date(payload.issuedAt),
        expiresAt: payload.expiresAt ? new Date(payload.expiresAt) : null,
        offlineUntil: payload.offlineUntil ? new Date(payload.offlineUntil) : null
      },
      select: {id: true}
    });
    if (schedule.length) {
      await tx.dashboardDesktopLicenseNotification.createMany({
        data: schedule.map(item => ({
          licenseRecordId: record.id,
          event: item.event,
          scheduledAt: item.scheduledAt,
          nextAttemptAt: item.scheduledAt
        }))
      });
    }
    return record;
  });
  try {
    await rename(temporary, outputPath);
  } catch (error) {
    await db.dashboardDesktopLicense.updateMany({
      where: {id: registration.id, status: "ACTIVE"},
      data: {status: "REVOKED"}
    });
    throw error;
  }
} catch (error) {
  await rm(temporary, {force: true});
  throw error;
} finally {
  await db.$disconnect();
}
console.log("Signed Averidi Desktop licence registered for the verified customer and written:", outputPath);
