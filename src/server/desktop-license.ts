import { evaluateDesktopLicense, readDesktopLicenseSync } from "../../desktop/licensing/license.mjs";
import { verifyAndAdvanceLicenseClock } from "../../desktop/licensing/clock.mjs";

export function desktopLicenseStatus(env: NodeJS.ProcessEnv = process.env) {
  if (env.DASHBOARD_DESKTOP_MODE !== "true") return { status: "NOT_DESKTOP", license: null };
  let token: string | null;
  try { token = env.DASHBOARD_DESKTOP_LICENSE_PATH ? readDesktopLicenseSync(env.DASHBOARD_DESKTOP_LICENSE_PATH) : null; }
  catch { return { status: "INVALID_LICENSE_FILE", license: null }; }
  const result = evaluateDesktopLicense(token, {
    installationId: env.DASHBOARD_DESKTOP_INSTALLATION_ID,
    publicKey: env.AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY
  });
  if (!token || !["ACTIVE", "OFFLINE_GRACE", "EXPIRED"].includes(result.status)) return result;
  const clock = verifyAndAdvanceLicenseClock({
    filePath: env.DASHBOARD_DESKTOP_LICENSE_CLOCK_PATH ?? "",
    secret: env.DASHBOARD_SESSION_SECRET ?? ""
  });
  return clock.status === "OK" ? result : { status: clock.status, license: result.license };
}
