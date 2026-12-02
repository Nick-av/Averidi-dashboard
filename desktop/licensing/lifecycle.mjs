const DAY = 86400000;
export const DESKTOP_LICENSE_GRACE_MS = 3 * DAY;
export const DESKTOP_LICENSE_REMINDERS = Object.freeze([
  { event: "EXPIRY_7_DAYS", offsetMs: 7 * DAY },
  { event: "EXPIRY_3_DAYS", offsetMs: 3 * DAY },
  { event: "EXPIRY_24_HOURS", offsetMs: DAY },
  { event: "EXPIRED", offsetMs: 0 }
]);
export function desktopLicenseNotificationSchedule(expiresAt, issuedAt = new Date()) {
  if (expiresAt === null || expiresAt === undefined) return [];
  const expiry = expiresAt instanceof Date ? expiresAt.getTime() : Date.parse(expiresAt);
  const issued = issuedAt instanceof Date ? issuedAt.getTime() : Date.parse(issuedAt);
  if (!Number.isFinite(expiry) || !Number.isFinite(issued) || expiry <= issued) throw new Error("DESKTOP_LICENSE_EXPIRY_INVALID");
  return DESKTOP_LICENSE_REMINDERS
    .map(item => ({ event: item.event, scheduledAt: new Date(expiry - item.offsetMs) }))
    .filter(item => item.scheduledAt.getTime() > issued);
}
export function desktopLicenseRetryAt(now, attempt) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime()) || !Number.isInteger(attempt) || attempt < 1) {
    throw new Error("DESKTOP_LICENSE_RETRY_INVALID");
  }
  return new Date(now.getTime() + Math.min(21600000, 30000 * (2 ** Math.min(attempt - 1, 10))));
}
