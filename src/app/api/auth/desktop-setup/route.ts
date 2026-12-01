import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { dashboardDb } from "../../../../server/db";
import { dashboardSameOrigin } from "../../../../server/request-origin";
import { hashPassword, newToken, normalizeEmail, rateLimit, tokenHash, validEmail, validPassword } from "../../../../server/local-credentials";
import { issueDashboardBrowserSession } from "../../../../server/browser-session";
import { DASHBOARD_SESSION_COOKIE, dashboardSessionCookieOptions } from "../../../../server/session-cookie";

const headers = { "Cache-Control": "private, no-store" };
const SETUP_LOCK = "averidi-desktop-initial-account";

function desktopModeEnabled() {
  return process.env.DASHBOARD_DESKTOP_MODE === "true";
}

export async function GET() {
  if (!desktopModeEnabled()) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404, headers });
  try {
    const count = await dashboardDb.dashboardUser.count();
    return NextResponse.json({ desktopMode: true, setupRequired: count === 0 }, { headers });
  } catch {
    return NextResponse.json({ error: "LOCAL_AUTH_UNAVAILABLE" }, { status: 503, headers });
  }
}

/**
 * The first desktop account is created locally, without email delivery or an
 * external identity provider. A transaction-scoped advisory lock makes the
 * one-time owner bootstrap safe against simultaneous first-run requests.
 */
export async function POST(request: Request) {
  if (!desktopModeEnabled()) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404, headers });
  if (!dashboardSameOrigin(request)) return NextResponse.json({ error: "INVALID_ORIGIN" }, { status: 403, headers });

  let body: unknown;
  try {
    const declaredLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLength) && declaredLength > 4096) {
      return NextResponse.json({ error: "INVALID_INPUT" }, { status: 413, headers });
    }
    const reader = request.body?.getReader();
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > 4096) {
          await reader.cancel();
          return NextResponse.json({ error: "INVALID_INPUT" }, { status: 413, headers });
        }
        chunks.push(Buffer.from(value));
      }
    }
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400, headers });
  }

  const input = body as { name?: unknown; email?: unknown; password?: unknown };
  const name = typeof input?.name === "string" ? input.name.trim() : "";
  const email = normalizeEmail(input?.email);
  const password = input?.password;
  if (name.length < 2 || name.length > 100 || !validEmail(email) || !validPassword(password)) {
    return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400, headers });
  }

  try {
    if (!await rateLimit(request, "desktop-initial-account", email, 5)) {
      return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429, headers });
    }
    const passwordHash = await hashPassword(password);
    const recoveryCode = newToken();
    const id = randomUUID();
    const createdAt = new Date();
    const user = await dashboardDb.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${SETUP_LOCK}))::text`;
      if (await tx.dashboardUser.count() !== 0) return null;
      return tx.dashboardUser.create({
        data: {
          id,
          externalSubject: "dashboard-local|" + id,
          email,
          displayName: name,
          passwordHash,
          emailVerifiedAt: createdAt,
          credentialTokens: { create: { kind: "RESET", tokenHash: tokenHash(recoveryCode), expiresAt: new Date("9999-12-31T23:59:59.999Z") } }
        },
        select: { id: true }
      });
    });
    if (!user) return NextResponse.json({ error: "DESKTOP_ALREADY_INITIALIZED" }, { status: 409, headers });

    const token = await issueDashboardBrowserSession({
      userId: user.id,
      issuer: "dashboard-local",
      subject: user.id
    });
    const response = NextResponse.json({
      ok: true,
      userId: user.id,
      recoveryCode,
      redirect: "/dashboard/app/workspaces"
    }, { status: 201, headers });
    response.cookies.set(DASHBOARD_SESSION_COOKIE, token, dashboardSessionCookieOptions());
    return response;
  } catch {
    return NextResponse.json({ error: "LOCAL_ACCOUNT_SETUP_UNAVAILABLE" }, { status: 503, headers });
  }
}
