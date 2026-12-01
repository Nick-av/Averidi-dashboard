import { NextResponse } from "next/server";
import { activateDesktopLicense } from "../../../../../desktop/licensing/license.mjs";
import { dashboardSameOrigin } from "../../../../server/request-origin";
import { desktopLicenseStatus } from "../../../../server/desktop-license";
import { getAuthenticatedDashboardActor } from "../../../../server/auth-boundary";
import { dashboardTrialForActor } from "../../../../features/subscriptions/entitlements";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  if (process.env.DASHBOARD_DESKTOP_MODE !== "true") {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404, headers });
  }
  const licence = desktopLicenseStatus();
  let trial: Awaited<ReturnType<typeof dashboardTrialForActor>> = null;
  if (licence.status === "NOT_ACTIVATED") {
    const actor = await getAuthenticatedDashboardActor(request);
    if (actor) trial = await dashboardTrialForActor(actor);
  }
  return NextResponse.json({
    ...licence,
    ...(trial ? { trial, status: trial.active ? "TRIAL" : "TRIAL_EXPIRED" } : {}),
    installationId: process.env.DASHBOARD_DESKTOP_INSTALLATION_ID ?? null
  }, { headers });
}

export async function POST(request: Request) {
  if (process.env.DASHBOARD_DESKTOP_MODE !== "true") {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404, headers });
  }
  try {
    if (!dashboardSameOrigin(request)) {
      return NextResponse.json({ error: "INVALID_ORIGIN" }, { status: 403, headers });
    }
  } catch {
    return NextResponse.json({ error: "ORIGIN_VALIDATION_UNAVAILABLE" }, { status: 503, headers });
  }
  if (!process.env.DASHBOARD_DESKTOP_LICENSE_PATH ||
      !process.env.DASHBOARD_DESKTOP_INSTALLATION_ID ||
      !process.env.AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY) {
    return NextResponse.json({ error: "LICENSE_VERIFICATION_NOT_CONFIGURED" }, { status: 503, headers });
  }
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 32 * 1024) {
      return NextResponse.json({ error: "INVALID_INPUT" }, { status: 413, headers });
    }
    const body = JSON.parse(raw) as { token?: unknown };
    if (!body || typeof body.token !== "string") {
      return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400, headers });
    }
    const result = await activateDesktopLicense({
      token: body.token,
      filePath: process.env.DASHBOARD_DESKTOP_LICENSE_PATH,
      installationId: process.env.DASHBOARD_DESKTOP_INSTALLATION_ID,
      publicKey: process.env.AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY
    });
    return NextResponse.json({ ok: true, ...result }, { headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const code = message.startsWith("DESKTOP_LICENSE_") ? message : "DESKTOP_LICENSE_INVALID_LICENSE";
    const status = code === "DESKTOP_LICENSE_LICENSE_VERIFICATION_NOT_CONFIGURED" ? 503 : 400;
    return NextResponse.json({ error: code }, { status, headers });
  }
}
