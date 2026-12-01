import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes, X509Certificate, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import http from "node:http";
import https from "node:https";
import { chromium, type Browser, type BrowserContext } from "playwright";
import { dashboardDb as db } from "../../src/server/db";
import { issueDashboardBrowserSession } from "../../src/server/browser-session";
import { createActorWorkspace } from "../../src/features/workspaces/service";
import { DASHBOARD_SESSION_COOKIE } from "../../src/server/session-cookie";

const database = new URL(process.env.DASHBOARD_DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(database.hostname) ||
    decodeURIComponent(database.pathname) !== "/dashboard_test") {
  throw Error("Desktop authentication acceptance requires disposable loopback dashboard_test.");
}
function listen(server: http.Server | https.Server) {
  return new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port));
  });
}
async function freePort() {
  const server = http.createServer();
  const port = await listen(server);
  await new Promise<void>(resolve => server.close(() => resolve()));
  return port;
}
async function ready(port: number) {
  for (let i = 0; i < 150; i++) {
    try { if ((await fetch("http://127.0.0.1:" + port + "/dashboard/app/api/health")).ok) return; }
    catch {}
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw Error("Desktop authentication fixture application did not start.");
}

test("desktop first-run account setup, local sign-in, session security and workspace isolation", { timeout: 120000 }, async () => {
  const id = randomUUID();
  const email = "desktop-" + id + "@example.test";
  const password = "Local-desktop-test-password-123";
  const secret = randomBytes(48).toString("hex");
  const contexts: BrowserContext[] = [];
  const children: ReturnType<typeof spawn>[] = [];
  let browser: Browser | undefined;
  let proxy: https.Server | undefined;
  let app: ReturnType<typeof spawn> | undefined;
  let userId: string | undefined;
  let outsiderId: string | undefined;
  let invitedUserId: string | undefined;
  let recoveryCode = "";
  let workspaceId: string | undefined;
  const cert = await readFile(process.env.DASHBOARD_TEST_TLS_CERT!);
  const key = await readFile(process.env.DASHBOARD_TEST_TLS_KEY!);
  const appPort = await freePort();

  try {
    assert.equal(await db.dashboardUser.count(), 0, "desktop bootstrap test requires an empty disposable user database");
    proxy = https.createServer({ cert, key }, (request, response) => {
      const upstream = http.request({
        hostname: "127.0.0.1", port: appPort, path: request.url,
        method: request.method, headers: request.headers
      }, reply => {
        response.writeHead(reply.statusCode ?? 502, reply.headers);
        reply.pipe(response);
      });
      upstream.on("error", () => { response.writeHead(502); response.end(); });
      request.pipe(upstream);
    });
    const tlsPort = await listen(proxy);
    const origin = "https://localhost:" + tlsPort;
    const base = origin + "/dashboard/app";
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      CHECKPOINT_DISABLE: "1",
      NEXT_TELEMETRY_DISABLED: "1",
      DASHBOARD_PUBLIC_ORIGIN: origin,
      DASHBOARD_SESSION_SECRET: secret,
      DASHBOARD_SESSION_VERSION: "desktop-auth-test",
      DASHBOARD_DESKTOP_MODE: "true",
      DASHBOARD_WORKER_ENABLED: "false",
      DASHBOARD_EXTERNAL_INTEGRATIONS_ENABLED: "false",
      DASHBOARD_RELEASE_MODE: "GENERAL",
      DASHBOARD_BETA_WORKSPACE_IDS: ""
    };
    delete env.DASHBOARD_MIGRATION_DATABASE_URL;
    app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(appPort)], {
      env, stdio: ["ignore", "pipe", "pipe"]
    });
    children.push(app);
    app.stdout?.resume();
    app.stderr?.resume();
    await ready(appPort);

    const spki = createHash("sha256")
      .update(new X509Certificate(cert).publicKey.export({ type: "spki", format: "der" }))
      .digest("base64");
    browser = await chromium.launch({
      headless: true,
      ...(process.env.DASHBOARD_BROWSER_EXECUTABLE ? { executablePath: process.env.DASHBOARD_BROWSER_EXECUTABLE } : {}),
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--ignore-certificate-errors-spki-list=" + spki]
    });
    const context = await browser.newContext({ ignoreHTTPSErrors: false });
    contexts.push(context);
    const page = await context.newPage();
    page.setDefaultTimeout(20000);

    await page.goto(base + "/login");
    await page.getByRole("heading", { name: "Sign in to Averidi Dashboard" }).waitFor();
    await page.getByRole("link", { name: "Set up this computer for offline use" }).waitFor();
    const before = await context.request.get(base + "/api/auth/desktop-setup");
    assert.equal(before.status(), 200);
    assert.deepEqual(await before.json(), { desktopMode: true, setupRequired: true });
    const oversized = await context.request.post(base + "/api/auth/desktop-setup", {
      headers: { origin },
      data: { name: "x".repeat(5000), email: "oversized-" + id + "@example.test", password }
    });
    assert.equal(oversized.status(), 413, "first-run setup must reject oversized request bodies");
    assert.deepEqual(await (await context.request.get(base + "/api/auth/desktop-setup")).json(), { desktopMode: true, setupRequired: true });

    await page.getByRole("link", { name: "Set up this computer for offline use" }).click();
    await page.getByRole("heading", { name: "Set up Averidi Dashboard on this computer" }).waitFor();
    await page.getByLabel("Your name").fill("Desktop Local Owner");
    await page.getByLabel("Email address (local sign-in ID)").fill(email);
    await page.getByLabel("Password (12–128 characters)").fill(password);
    await page.getByRole("button", { name: "Create local account" }).click();
    await page.getByRole("heading", { name: "Save your recovery code" }).waitFor();
    recoveryCode = (await page.locator("pre").innerText()).trim();
    assert.match(recoveryCode, /^[a-f0-9]{64}$/);
    await page.getByRole("button", { name: "Continue to Averidi Dashboard" }).click();
    await page.waitForURL(base + "/workspaces");

    const user = await db.dashboardUser.findUnique({
      where: { email },
      select: { id: true, externalSubject: true, displayName: true, passwordHash: true, emailVerifiedAt: true }
    });
    assert.ok(user);
    userId = user.id;
    assert.equal(user.externalSubject, "dashboard-local|" + user.id);
    assert.equal(user.displayName, "Desktop Local Owner");
    assert.match(user.passwordHash ?? "", /^scrypt\$131072\$8\$1\$/);
    assert.notEqual(user.passwordHash, password);
    assert.ok(user.emailVerifiedAt, "local first-run account must not depend on email delivery");
    assert.equal((await context.request.get(base + "/api/auth/me")).status(), 200);

    const cookie = (await context.cookies()).find(item => item.name === DASHBOARD_SESSION_COOKIE);
    assert.ok(cookie);
    assert.ok(cookie.httpOnly && cookie.secure);
    assert.equal(cookie.path, "/dashboard/app");
    assert.equal(cookie.sameSite, "Lax");
    assert.equal(cookie.domain, "localhost");

    const workspaces = await context.request.get(base + "/api/workspaces");
    assert.equal(workspaces.status(), 200, "local account must use the existing authenticated workspace boundary");
    assert.deepEqual((await workspaces.json()).workspaces, []);

    const createdWorkspace = await createActorWorkspace({
      userId: user.id, issuer: "dashboard-local", subject: user.id
    }, { name: "Desktop local owner workspace" });
    assert.equal(createdWorkspace.ok, true);
    if (!createdWorkspace.ok) throw Error("Could not create the local owner workspace.");
    workspaceId = createdWorkspace.workspace.id;
    const ownerMembership = await db.dashboardMembership.findFirst({
      where: { workspaceId, userId: user.id },
      select: { role: true }
    });
    assert.equal(ownerMembership?.role, "OWNER");
    const ownerWorkspaceList = await context.request.get(base + "/api/workspaces");
    assert.equal(ownerWorkspaceList.status(), 200);
    assert.ok((await ownerWorkspaceList.json()).workspaces.some((item: { workspace: { id: string } }) => item.workspace.id === workspaceId));

    const after = await context.request.get(base + "/api/auth/desktop-setup");
    assert.deepEqual(await after.json(), { desktopMode: true, setupRequired: false });
    await page.goto(base + "/login");
    await page.getByRole("heading", { name: "Sign in to Averidi Dashboard" }).waitFor();
    await page.getByRole("link", { name: "Set up this computer for offline use" }).waitFor({ state: "detached" });
    await page.getByRole("link", { name: "Recover local account" }).waitFor();
    await page.getByRole("link", { name: "Join a workspace" }).waitFor();

    const invitedEmail = "invited-" + id + "@example.test";
    await page.goto(base + "/workspaces/" + workspaceId + "/members");
    await page.getByRole("heading", { name: "Workspace members and invitations" }).waitFor();
    await page.getByLabel("Email address").fill(invitedEmail);
    await page.getByLabel("Role").selectOption("EDITOR");
    await page.getByRole("button", { name: "Send invitation" }).click();
    await page.getByText("Local invitation created.", { exact: false }).waitFor();
    const invitationHref = await page.getByRole("link").filter({ hasText: "/desktop-register?" }).getAttribute("href");
    assert.ok(invitationHref?.startsWith("/dashboard/app/desktop-register?"));
    const invitedContext = await browser.newContext({ ignoreHTTPSErrors: false });
    contexts.push(invitedContext);
    const invitedPage = await invitedContext.newPage();
    await invitedPage.goto(origin + invitationHref);
    await invitedPage.getByRole("heading", { name: "Create your local Averidi account" }).waitFor();
    await invitedPage.getByLabel("Name").fill("Invited Desktop Editor");
    await invitedPage.getByLabel("Invitation email").fill(invitedEmail);
    await invitedPage.getByLabel("Password (12–128 characters)").fill(password);
    await invitedPage.getByRole("button", { name: "Create account and join workspace" }).click();
    await invitedPage.getByRole("heading", { name: "Save your account recovery code" }).waitFor();
    const invitedRecoveryCode = (await invitedPage.locator("pre").innerText()).trim();
    assert.match(invitedRecoveryCode, /^[a-f0-9]{64}$/);
    await invitedPage.getByRole("button", { name: "Continue to Averidi Dashboard" }).click();
    await invitedPage.waitForURL(base + "/workspaces/" + workspaceId + "/overview");
    const invitedUser = await db.dashboardUser.findUnique({ where: { email: invitedEmail }, select: { id: true, passwordHash: true } });
    assert.ok(invitedUser);
    invitedUserId = invitedUser.id;
    assert.match(invitedUser.passwordHash ?? "", /^scrypt\$131072\$8\$1\$/);
    const invitedMembership = await db.dashboardMembership.findUnique({
      where: { userId_workspaceId: { userId: invitedUser.id, workspaceId } },
      select: { role: true }
    });
    assert.equal(invitedMembership?.role, "EDITOR");
    const invitedWorkspaceList = await invitedContext.request.get(base + "/api/workspaces");
    assert.equal(invitedWorkspaceList.status(), 200);
    assert.ok((await invitedWorkspaceList.json()).workspaces.some((item: { workspace: { id: string } }) => item.workspace.id === workspaceId));
    assert.equal((await invitedContext.request.post(base + "/api/auth/logout", { headers: { origin } })).status(), 200);
    assert.equal((await invitedContext.request.get(base + "/api/auth/me")).status(), 401);

    const secondSetup = await context.request.post(base + "/api/auth/desktop-setup", {
      headers: { origin },
      data: { name: "Second User", email: "second-" + id + "@example.test", password }
    });
    assert.equal(secondSetup.status(), 409, "only the first local account may be bootstrapped");
    assert.equal(await db.dashboardUser.count(), 2, "bootstrap remains one-time while invited local users can register");

    const isolated = await browser.newContext({ ignoreHTTPSErrors: false });
    contexts.push(isolated);
    assert.equal((await isolated.request.get(base + "/api/auth/me")).status(), 401);
    assert.equal((await isolated.request.get(base + "/api/auth/me", {
      headers: { authorization: "Bearer forged" }
    })).status(), 401, "bearer tokens must never authenticate local desktop users");

    const outsiderUserId = randomUUID();
    const outsider = await db.dashboardUser.create({
      data: {
        id: outsiderUserId,
        externalSubject: "dashboard-local|" + outsiderUserId,
        email: "outsider-" + id + "@example.test",
        emailVerifiedAt: new Date()
      },
      select: { id: true }
    });
    outsiderId = outsider.id;
    const outsiderToken = await issueDashboardBrowserSession({
      userId: outsider.id, issuer: "dashboard-local", subject: outsider.id
    });
    await isolated.addCookies([{
      name: DASHBOARD_SESSION_COOKIE,
      value: outsiderToken,
      domain: "localhost",
      path: "/dashboard/app",
      httpOnly: true,
      secure: true,
      sameSite: "Lax"
    }]);
    assert.equal((await isolated.request.get(base + "/api/auth/me")).status(), 200);
    const outsiderWorkspaces = await isolated.request.get(base + "/api/workspaces");
    assert.equal(outsiderWorkspaces.status(), 200);
    assert.equal((await outsiderWorkspaces.json()).workspaces.some((item: { workspace: { id: string } }) => item.workspace.id === workspaceId), false);
    assert.equal((await isolated.request.patch(base + "/api/workspaces/" + workspaceId, {
      headers: { origin },
      data: { name: "Unauthorized workspace rename" }
    })).status(), 403, "a different local account must not mutate another user's workspace");
    assert.equal((await context.request.post(base + "/api/auth/desktop-setup", {
      headers: { origin: "https://untrusted.example" },
      data: { name: "Attacker", email: "attacker-" + id + "@example.test", password }
    })).status(), 403, "desktop account setup must enforce the existing same-origin boundary");

    assert.equal((await context.request.post(base + "/api/auth/logout", { headers: { origin } })).status(), 200);
    assert.equal((await context.request.get(base + "/api/auth/me")).status(), 401);
    await page.goto(base + "/login");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(base + "/workspaces");
    assert.equal((await context.request.get(base + "/api/auth/me")).status(), 200);
    await page.reload();
    await page.waitForURL(base + "/workspaces");
    assert.equal((await context.request.get(base + "/api/auth/me")).status(), 200, "local session must persist across app reloads");
    assert.equal((await context.request.post(base + "/api/auth/logout-all", { headers: { origin } })).status(), 200);
    assert.equal((await context.request.get(base + "/api/auth/me")).status(), 401);
    await page.goto(base + "/desktop-recovery");
    await page.getByRole("heading", { name: "Recover local account" }).waitFor();
    await page.getByLabel("Recovery code").fill(recoveryCode);
    const recoveredPassword = "Recovered-local-password-456";
    await page.getByLabel("New password").fill(recoveredPassword);
    await page.getByRole("button", { name: "Reset password" }).click();
    await page.getByText("Password changed and all previous sessions have been revoked.", { exact: false }).waitFor();
    const replacementCode = (await page.locator("pre").innerText()).trim();
    assert.match(replacementCode, /^[a-f0-9]{64}$/);
    assert.notEqual(replacementCode, recoveryCode);
    assert.equal((await context.request.post(base + "/api/auth/desktop-recovery", {
      headers: { origin }, data: { recoveryCode, password }
    })).status(), 400, "a consumed recovery code must not be reusable");
    await page.goto(base + "/desktop-recovery");
    await page.getByLabel("Recovery code").fill(replacementCode);
    const recoveredPasswordAgain = "Recovered-local-password-789";
    await page.getByLabel("New password").fill(recoveredPasswordAgain);
    await page.getByRole("button", { name: "Reset password" }).click();
    await page.getByText("Password changed and all previous sessions have been revoked.", { exact: false }).waitFor();
    const nextRecoveryCode = (await page.locator("pre").innerText()).trim();
    assert.match(nextRecoveryCode, /^[a-f0-9]{64}$/);
    await page.goto(base + "/login");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(recoveredPasswordAgain);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(base + "/workspaces");
    assert.equal((await context.request.get(base + "/api/auth/me")).status(), 200);

    console.log("PASS: offline owner bootstrap, invited multi-user registration, local password hashing, workspace role assignment, one-time recovery, secure sessions, cross-account isolation, same-origin protection, bearer rejection, reload persistence and logout-all.");
  } finally {
    if (browser) await browser.close();
    for (const child of children.reverse()) if (child.exitCode === null) {
      child.kill("SIGTERM");
      await Promise.race([
        new Promise(resolve => child.once("exit", resolve)),
        new Promise(resolve => setTimeout(resolve, 3000))
      ]);
      if (child.exitCode === null) child.kill("SIGKILL");
    }
    const activeProxy = proxy;
    if (activeProxy) {
      activeProxy.closeAllConnections();
      await new Promise<void>(resolve => activeProxy.close(() => resolve()));
    }
    if (workspaceId) await db.dashboardWorkspace.deleteMany({ where: { id: workspaceId } });
    if (userId || outsiderId || invitedUserId) await db.dashboardUser.deleteMany({ where: { id: { in: [userId, outsiderId, invitedUserId].filter((value): value is string => Boolean(value)) } } });
    await db.$disconnect();
  }
});
