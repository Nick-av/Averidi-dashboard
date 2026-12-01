import { NextResponse } from "next/server";
import { dashboardDb } from "../../../../server/db";
import { dashboardSameOrigin } from "../../../../server/request-origin";
import { hashPassword, newToken, rateLimit, tokenHash, validPassword } from "../../../../server/local-credentials";
import { setAuditActor } from "../../../../features/audit/context";

const headers = { "Cache-Control": "private, no-store" };
const RECOVERY_EXPIRY = new Date("9999-12-31T23:59:59.999Z");

export async function POST(request: Request) {
  if (process.env.DASHBOARD_DESKTOP_MODE !== "true") {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404, headers });
  }
  if (!dashboardSameOrigin(request)) {
    return NextResponse.json({ error: "INVALID_ORIGIN" }, { status: 403, headers });
  }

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

  const input = body as { recoveryCode?: unknown; password?: unknown };
  const recoveryCode = input?.recoveryCode;
  const password = input?.password;
  if (typeof recoveryCode !== "string" || !/^[a-f0-9]{64}$/.test(recoveryCode) || !validPassword(password)) {
    return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400, headers });
  }

  try {
    if (!await rateLimit(request, "desktop-recovery", tokenHash(recoveryCode), 5)) {
      return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429, headers });
    }
    const passwordHash = await hashPassword(password);
    const replacementCode = newToken();
    const now = new Date();
    const recovered = await dashboardDb.$transaction(async tx => {
      const record = await tx.dashboardCredentialToken.findUnique({
        where: { tokenHash: tokenHash(recoveryCode) }
      });
      if (!record || record.kind !== "RESET" || record.consumedAt || record.expiresAt <= now) return false;
      const user = await tx.dashboardUser.findUnique({
        where: { id: record.userId, erasureRequestedAt: null },
        select: { id: true }
      });
      if (!user) return false;
      await setAuditActor(tx, { userId: user.id, issuer: "dashboard-local", subject: user.id }, "APPLICATION");
      const claimed = await tx.dashboardCredentialToken.updateMany({
        where: { id: record.id, kind: "RESET", consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now }
      });
      if (claimed.count !== 1) return false;
      await tx.dashboardUser.update({
        where: { id: user.id },
        data: { passwordHash }
      });
      await tx.dashboardSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now }
      });
      await tx.dashboardCredentialToken.updateMany({
        where: { userId: user.id, kind: "RESET", consumedAt: null },
        data: { consumedAt: now }
      });
      await tx.dashboardCredentialToken.create({
        data: {
          userId: user.id,
          kind: "RESET",
          tokenHash: tokenHash(replacementCode),
          expiresAt: RECOVERY_EXPIRY
        }
      });
      return true;
    });
    if (!recovered) {
      return NextResponse.json({ error: "INVALID_OR_EXPIRED_RECOVERY_CODE" }, { status: 400, headers });
    }
    return NextResponse.json({ ok: true, recoveryCode: replacementCode }, { headers });
  } catch {
    return NextResponse.json({ error: "LOCAL_ACCOUNT_RECOVERY_UNAVAILABLE" }, { status: 503, headers });
  }
}
