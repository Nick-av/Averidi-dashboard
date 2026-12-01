import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { dashboardDb } from "../../../../server/db";
import { dashboardSameOrigin } from "../../../../server/request-origin";
import { hashPassword, normalizeEmail, newToken, rateLimit, tokenHash, validEmail, validPassword } from "../../../../server/local-credentials";
import { hashInvitationToken } from "../../../../features/workspaces/invitations";
import { assertDashboardAdmission } from "../../../../features/administration/configuration";
import { setAuditActor } from "../../../../features/audit/context";
import { issueDashboardBrowserSession } from "../../../../server/browser-session";
import { DASHBOARD_SESSION_COOKIE, dashboardSessionCookieOptions } from "../../../../server/session-cookie";

const headers = { "Cache-Control": "private, no-store" };
const DESKTOP_REGISTER_LOCK = "averidi-desktop-invitation-registration";

export async function POST(request: Request) {
  if (process.env.DASHBOARD_DESKTOP_MODE !== "true") {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404, headers });
  }
  if (!dashboardSameOrigin(request)) {
    return NextResponse.json({ error: "INVALID_ORIGIN" }, { status: 403, headers });
  }

  let input: unknown;
  try {
    const declaredLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLength) && declaredLength > 8192) {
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
        if (totalBytes > 8192) {
          await reader.cancel();
          return NextResponse.json({ error: "INVALID_INPUT" }, { status: 413, headers });
        }
        chunks.push(Buffer.from(value));
      }
    }
    input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400, headers });
  }

  const body = input as { name?: unknown; email?: unknown; password?: unknown; invitationToken?: unknown };
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const email = normalizeEmail(body?.email);
  const password = body?.password;
  const invitationToken = body?.invitationToken;
  if (name.length < 2 || name.length > 100 || !validEmail(email) ||
      !validPassword(password) || typeof invitationToken !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(invitationToken)) {
    return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400, headers });
  }

  try {
    if (!await rateLimit(request, "desktop-register", email, 5)) {
      return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429, headers });
    }
    const passwordHash = await hashPassword(password);
    const recoveryCode = newToken();
    const id = randomUUID();
    const now = new Date();
    const user = await dashboardDb.$transaction(async tx => {
      await assertDashboardAdmission(tx, "WORKSPACE_INVITATIONS_ENABLED");
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${DESKTOP_REGISTER_LOCK}), hashtext(${email}))`;
      const invitation = await tx.dashboardWorkspaceInvitation.findUnique({
        where: { tokenHash: hashInvitationToken(invitationToken) }
      });
      if (!invitation || invitation.revokedAt || invitation.acceptedAt ||
          invitation.expiresAt <= now || normalizeEmail(invitation.invitedEmail) !== email) {
        return { error: "INVALID_INVITATION" as const };
      }
      if (await tx.dashboardUser.findUnique({ where: { email }, select: { id: true } })) {
        return { error: "ACCOUNT_EXISTS" as const };
      }
      const created = await tx.dashboardUser.create({
        data: {
          id,
          externalSubject: "dashboard-local|" + id,
          email,
          displayName: name,
          passwordHash,
          emailVerifiedAt: now,
          credentialTokens: { create: { kind: "RESET", tokenHash: tokenHash(recoveryCode), expiresAt: new Date("9999-12-31T23:59:59.999Z") } }
        },
        select: { id: true }
      });
      await setAuditActor(tx, { userId: created.id, issuer: "dashboard-local", subject: created.id }, "APPLICATION");
      const claimed = await tx.dashboardWorkspaceInvitation.updateMany({
        where: { id: invitation.id, revokedAt: null, acceptedAt: null, expiresAt: { gt: now } },
        data: { acceptedAt: now, acceptedById: created.id }
      });
      if (claimed.count !== 1) throw new Error("DESKTOP_INVITATION_CLAIM_RACE");
      await tx.dashboardMembership.create({
        data: { userId: created.id, workspaceId: invitation.workspaceId, role: invitation.role }
      });
      return { user: created, workspaceId: invitation.workspaceId };
    });
    if ("error" in user) {
      const status = user.error === "ACCOUNT_EXISTS" ? 409 : 400;
      return NextResponse.json({ error: user.error }, { status, headers });
    }

    const actor = { userId: user.user.id, issuer: "dashboard-local", subject: user.user.id };
    const session = await issueDashboardBrowserSession(actor);
    const response = NextResponse.json({
      ok: true,
      userId: user.user.id,
      workspaceId: user.workspaceId,
      recoveryCode,
      redirect: "/dashboard/app/workspaces/" + encodeURIComponent(user.workspaceId) + "/overview"
    }, { status: 201, headers });
    response.cookies.set(DASHBOARD_SESSION_COOKIE, session, dashboardSessionCookieOptions());
    return response;
  } catch {
    return NextResponse.json({ error: "LOCAL_ACCOUNT_REGISTRATION_UNAVAILABLE" }, { status: 503, headers });
  }
}
