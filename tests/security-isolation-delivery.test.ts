import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path: string) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("hosted authentication and workspace authorization enforce customer boundaries", async () => {
  const [auth, sessions, access, tenant, runtimeRole] = await Promise.all([
    read("src/server/auth-boundary.ts"),
    read("src/server/session-cookie.ts"),
    read("src/server/workspace-access.ts"),
    read("tests/tenant-isolation.test.ts"),
    read("tests/database-runtime-role.test.ts")
  ]);

  assert.match(auth, /extractDashboardSessionCookie/);
  assert.match(auth, /verifyDashboardBrowserSession/);
  assert.doesNotMatch(auth, /headers\.get\(["']authorization/i);
  assert.match(sessions, /httpOnly:\s*true/);
  assert.match(sessions, /secure:\s*true/);
  assert.match(sessions, /sameSite:\s*"lax"/);
  assert.match(sessions, /path:\s*"\/dashboard\/app"/);
  assert.match(access, /dashboardMembership\.findUnique/);
  assert.match(access, /roleAllows\(membership\.role, required\)/);
  assert.match(tenant, /cross-tenant access/);
  assert.match(tenant, /status,403/);
  assert.match(tenant, /readWorkspaceObject/);
  assert.match(tenant, /usableConnectorCredential/);
  assert.match(tenant, /dashboardCredentialReference/);
  assert.match(runtimeRole, /rolsuper/);
  assert.match(runtimeRole, /has_schema_privilege/);
});

test("PWA preserves hosted authentication and never caches private data or API responses", async () => {
  const [worker, workerTests, connectivity, browser] = await Promise.all([
    read("public/dashboard/app/sw.js"),
    read("tests/pwa-service-worker.test.mjs"),
    read("tests/pwa-connectivity.test.mjs"),
    read("tests/browser/authentication.test.ts")
  ]);

  assert.match(worker, /request\.method !== "GET"/);
  assert.match(worker, /credentials:\s*"omit"/);
  assert.match(worker, /All APIs, authenticated\/dynamic documents, customer data and mutations/);
  assert.doesNotMatch(worker, /BackgroundSync|sync\.register|indexedDB|localStorage|sessionStorage/);
  assert.match(workerTests, /API and mutation requests are not intercepted or queued/);
  assert.match(connectivity, /credentials:"omit"/);
  assert.match(browser, /PWA cache must not contain authentication or other API responses/);
  assert.match(browser, /bearer tokens must not authenticate a PWA session/);
  assert.match(browser, /expired database session must be rejected inside the PWA/);
  assert.match(browser, /isolated\.request\.get\(base\+'\/api\/auth\/me'\)/);
});

test("offline desktop protects its local data, credentials, renderer and protocol boundary", async () => {
  const [directories, secrets, storageTests, main, protocol, shellTests, acl] = await Promise.all([
    read("desktop/storage/local-data-directory.mjs"),
    read("desktop/app/local-secrets.mjs"),
    read("desktop/storage/tests/local-data-directory.test.mjs"),
    read("desktop/app/main.cjs"),
    read("desktop/app/protocol-proxy.mjs"),
    read("desktop/app/tests/shell.test.mjs"),
    read("src/server/windows-storage-acl.mjs")
  ]);

  assert.match(directories, /chmod\(directory, 0o700\)/);
  assert.match(directories, /isSymbolicLink\(\)/);
  assert.match(directories, /verifyPrivateWindowsStorageDirectory/);
  assert.match(storageTests, /process\.platform !== "win32"/);
  assert.match(storageTests, /process\.platform === "win32"/);
  assert.match(acl, /DASHBOARD_STORAGE_WINDOWS_ACL_NOT_PRIVATE/);

  assert.match(secrets, /safeStorage\.isEncryptionAvailable\(\)/);
  assert.match(secrets, /DESKTOP_SECRETS_OS_ENCRYPTION_UNAVAILABLE/);
  assert.match(secrets, /DESKTOP_SECRETS_MISSING_FOR_EXISTING_DATABASE/);
  assert.match(secrets, /DESKTOP_SECRETS_FILE_PERMISSIONS_INVALID/);

  assert.match(main, /nodeIntegration:\s*false/);
  assert.match(main, /contextIsolation:\s*true/);
  assert.match(main, /sandbox:\s*true/);
  assert.match(main, /webSecurity:\s*true/);
  assert.match(main, /setWindowOpenHandler\(\(\) => \(\{ action: 'deny' \}\)\)/);
  assert.match(main, /setPermissionRequestHandler\([^]*?callback\(false\)/);
  assert.match(protocol, /127\.0\.0\.1/);
  assert.match(protocol, /source\.hostname !== APP_HOST/);
  assert.match(protocol, /credentials:\s*"omit"/);
  assert.match(protocol, /cache:\s*"no-store"/);
  assert.match(shellTests, /desktop protocol rejects foreign hosts credentials and unsupported methods/);
});

test("desktop licence is signed, installation-bound and verifiable without a network dependency", async () => {
  const [license, tests, workflow] = await Promise.all([
    read("desktop/licensing/license.mjs"),
    read("desktop/licensing/tests/license.test.mjs"),
    read(".github/workflows/desktop-security.yml")
  ]);

  assert.match(license, /verify\(null, parsed\.signedBytes, publicKey, parsed\.signature\)/);
  assert.match(license, /LICENSE_FOR_DIFFERENT_INSTALLATION/);
  assert.match(license, /OFFLINE_GRACE/);
  assert.match(license, /readDesktopLicenseSync/);
  assert.match(tests, /validates signed installation-bound licenses while offline/);
  assert.match(tests, /rejects altered payloads, bad signatures and unsupported claims/);
  assert.match(workflow, /windows-latest/);
  assert.match(workflow, /macos-15/);
  assert.match(workflow, /macos-15-intel/);
  assert.match(workflow, /npm test/);
  assert.match(workflow, /local storage permission and isolation tests/);
});
