import { evaluateDesktopLicense, readDesktopLicenseSync } from "../../desktop/licensing/license.mjs";

export function desktopLicenseStatus(env: NodeJS.ProcessEnv = process.env) {
  if (env.DASHBOARD_DESKTOP_MODE !== "true") return { status: "NOT_DESKTOP", license: null };
  let token: string | null;
  try { token = env.DASHBOARD_DESKTOP_LICENSE_PATH ? readDesktopLicenseSync(env.DASHBOARD_DESKTOP_LICENSE_PATH) : null; }
  catch { return { status: "INVALID_LICENSE_FILE", license: null }; }
  return evaluateDesktopLicense(token, {
    installationId: env.DASHBOARD_DESKTOP_INSTALLATION_ID,
    publicKey: env.AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY
  });
}
