# Security and access controls — implementation-plan item 11

**Repository:** `Nick-av/Averidi-dashboard`  
**Branch:** `app-creation`  
**Scope:** authentication, browser sessions, workspace authorization, customer isolation, administrative access and browser security headers.

## 1. Implementation decision

The current application already contains dedicated Dashboard authentication, session, workspace authorization, tenant-bound data access, administrative-token verification and HTTP security controls. Item 11 therefore reuses and verifies those boundaries rather than introducing another authentication provider, permission framework, tenant layer or admin login.

This item adds a focused regression test for the existing global security-header policy and records the security contract and the evidence required for hosted staging. No existing application source, Prisma schema, dependencies, product permissions, account workflows or customer behaviour are changed.

A source review and repository test inventory are not equivalent to a live penetration test or proof of the deployed host configuration. Those runtime checks remain part of hosted staging and acceptance.

## 2. Authentication boundary

### 2.1 Dashboard-owned identity

- Browser identity is authenticated through the Dashboard's own password and persisted-session records.
- `src/server/auth-boundary.ts` accepts only the Dashboard session cookie. It does not accept an Authorization bearer token, a request-supplied profile or an external website session as a substitute.
- A present but malformed or duplicated Dashboard cookie is rejected; it does not trigger bearer-token fallback.
- `src/server/workspace-access.ts` resolves the verified identity to a Dashboard user record and rejects users with an account-erasure request in progress.
- The application uses the standalone Dashboard database connection through `src/server/db.ts`; the database URL is validated by `src/server/data-boundary.ts`.

### 2.2 Password and account credentials

The local credential implementation in `src/server/local-credentials.ts` uses Node.js scrypt with the current parameters `N=131072, r=8, p=1`, a random salt and a 64-byte derived key. Passwords are length-bounded; successful logins upgrade the earlier supported scrypt format. Account signup, verification, password login and password reset use the existing email-verification and credential-token workflows.

### 2.3 Signed, persisted browser sessions

`src/server/browser-session.ts` provides the current browser-session contract:

- HS256-signed JWT with fixed issuer `averidi-dashboard` and audience `averidi-dashboard-browser`.
- Required claims include issuer, audience, subject, issued-at, expiry and unique session ID (`jti`).
- Maximum token age and expiry are 30 minutes.
- A configured session secret must contain at least 32 bytes; `DASHBOARD_SESSION_VERSION` supports invalidating earlier session generations.
- Every token is checked against its Dashboard user and persisted `DashboardSession` record, including owner, expiry and revocation state.
- Individual revocation, logout-all, atomic one-time rotation and expired/revoked-session cleanup are implemented.
- A database/session-service failure is not silently converted into an invalid-credentials result.

The browser cookie is `__Secure-averidi-dashboard`, configured as Secure, HttpOnly, SameSite=Lax, host-only (no Domain attribute), scoped to `/dashboard/app`, with a 30-minute maximum age. Duplicate, malformed and oversized cookie values are rejected.

## 3. Request and browser boundary

`src/proxy.ts` applies the release gate and request protection at the HTTP boundary. For unsafe requests carrying the Dashboard session cookie, it requires the configured Dashboard origin and rejects cross-site requests. Missing or invalid production origin configuration fails closed. The individual credential and mutation routes also perform their own origin validation where required.

The request-rate limiter uses an atomic PostgreSQL upsert, so the budget is shared across web processes rather than being a per-process in-memory counter. The current defaults are 600 API requests/minute and 30 authentication requests/minute. Login/signup additionally use the existing identifier-aware credential limiter. Forwarded client-IP headers are not trusted unless an operator explicitly configures a named header and confirms the trusted proxy overwrites it. Rate-limit configuration or store failures do not silently disable request protection.

Health/readiness, logout and other explicitly public/recovery routes have intentional exceptions in the proxy policy; those endpoints retain their own route-level checks where applicable. Do not broaden proxy exceptions without reviewing the route's authorization boundary.

## 4. Workspace permissions and customer isolation

### 4.1 Verified actor and role checks

Workspace authorization receives a verified server-side actor, not a role or user ID supplied by request JSON. `requireWorkspaceRole` reads the actor's current membership from the Dashboard database before authorizing an operation.

The existing role hierarchy is:

| Required capability | Roles that satisfy it |
|---|---|
| OWNER | OWNER |
| ADMINISTRATOR | OWNER, ADMINISTRATOR |
| EDITOR | OWNER, ADMINISTRATOR, EDITOR |
| VIEWER | OWNER, ADMINISTRATOR, EDITOR, VIEWER |

The workspace service enforces role-specific operations. Custom roles are Owner-managed, validated against the member's base-role permission ceiling, scoped to their workspace and audited. Membership role changes and removals use serializable transactions and protect the last workspace Owner. Invitation tokens are random, stored as hashes, expire, are single-use, and are accepted only by the intended verified email address.

### 4.2 Tenant and product boundaries

- Dashboard data access uses the standalone Dashboard Prisma client and dedicated Dashboard database URL.
- The database-name guard rejects known website/Analyst/shared database names. It is a fail-closed configuration guard, not a substitute for provisioning a physically separate database, separate credentials and network controls.
- `scripts/check-isolation.mjs` scans Dashboard source, scripts, tests, migrations and dependency declarations for cross-product imports and project-boundary escapes. Its own output explicitly does not certify deployment or runtime isolation.
- Workspace integration tests exercise separate users/workspaces, cross-workspace membership and invitation denial, single-use invitations, and last-Owner protection.
- Hosted database provisioning and the restricted runtime-role test are separately documented under item 9. The runtime-role test must be executed against the actual staged runtime identity; source code cannot prove the privileges of a future database account.

## 5. Administrative access

Administrative access is deliberately separate from customer browser authentication and workspace roles.

- `src/server/admin-access.ts` accepts only a Bearer token and delegates verification to `src/server/admin-bridge.ts`. Customer cookies, workspace roles, request headers and unsigned claims do not grant administrative access.
- The bridge validates signed JWTs against a configured remote JWKS, with an explicit issuer and audience, required claims, a five-minute maximum token age and an allowlist of asymmetric signing algorithms (RS256, ES256 and PS256).
- The claim schema and explicit permission set distinguish `dashboard:read` from `dashboard:manage`; manage grants read, but read does not grant manage.
- The bridge remains disabled unless the external-integration contract and the explicit external-integration and admin-bridge environment flags are enabled. The production configuration prepared in item 8 keeps these flags disabled.

**Important boundary:** the verifier and denial behaviour exist in development. No live Averidi website-to-Dashboard admin bridge, issuer, JWKS endpoint, signing key or production permission grant is provisioned or certified by this item. Do not enable the bridge until its independent issuer, key rotation, audience, operator identity lifecycle, least-privilege grants and audit requirements have been reviewed and tested.

## 6. Security headers

`next.config.ts` disables the Next.js powered-by header and applies `dashboardSecurityHeaders` globally through the shared header policy in `src/server/security-headers.ts`.

The current policy emits:

| Header | Current value / purpose |
|---|---|
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | Disables camera, microphone and geolocation |
| `X-Permitted-Cross-Domain-Policies` | `none` |
| `Strict-Transport-Security` | Production only: `max-age=31536000` |

HSTS intentionally omits `includeSubDomains` and `preload` because other Averidi services have separate deployment ownership. Local HTTP/development origins do not receive HSTS.

The policy currently does not emit a Content-Security-Policy header. A CSP should not be added as a guess: first inventory the actual scripts, styles, fonts, image sources, API endpoints, workers and any required embedded content, then introduce a report-only policy and test the application before enforcing it. The absence of CSP is a remaining hardening consideration, not something this item claims has been solved.

An additive regression test, `tests/security-headers.test.ts`, checks the global route matcher, required header values, production-only HSTS behaviour, and the Next.js configuration wiring.

## 7. Existing regression coverage

The following test files and commands already exist in the branch and are the relevant verification set:

| Area | Existing coverage |
|---|---|
| Cookie parsing and attributes | `npm run test:session-cookie` |
| No bearer fallback for browser identity | `npm run test:auth-boundary` |
| Session signing, expiry and generation | `npm run test:browser-session` |
| Individual revocation | `npm run test:auth-integration` |
| Rotation, logout-all, cleanup and password hashing | `npm run test:auth-lifecycle` |
| Signup, verification, login, workspace creation and recovery | `npm run test:account-onboarding` |
| Same-origin protection on workspace/invitation writes | `npm run test:workspace-origin` |
| Workspace membership, invitations, cross-workspace denial and last Owner | `npm run test:workspace-integration` |
| Admin denial and customer-token separation | `npm run test:admin-access` |
| Admin permission hierarchy | `npm run test:admin-permissions` |
| Admin bridge disabled/unsigned-token denial | `npm run test:admin-bridge` |
| Admin audit persistence | `npm run test:admin-audit` |
| Runtime DB role privileges | `npm run test:database-runtime-role` |
| Source-level product boundary | `npm run check:isolation` |

The new header regression test can be run directly with:

```sh
node --import tsx --test tests/security-headers.test.ts
```

The existing aggregate `verify:authentication` and `verify:ecosystem` scripts cover substantial portions of this set. **Do not use `verify:item11` as the security gate:** the current package script with that name runs worker configuration/retry tests, and `verify:item11:integration` runs worker database tests. Those are worker-related scripts, not implementation-plan item 11.

## 8. Verification and hosted-staging requirements

**Completed in development source:** authentication and persisted browser sessions, cookie protections, origin checks, request-rate limiting, workspace-role authorization, workspace-level permission ceilings, tenant-bound data access, separate administrative-token verification, disabled-by-default admin bridge, global security headers, and relevant regression-test coverage have been inspected. A focused additive security-header test has been added.

**Not executed as part of this item:** no Node test suite, database integration test, browser test, build, live proxy check or penetration test was run in this environment. GitHub source inspection and committed test files are not evidence that those commands passed.

Before hosted customer activation, run the relevant existing verification commands against the isolated staging database and release artifact. In staging, additionally verify:

1. The runtime uses the intended dedicated Dashboard database and restricted runtime role; execute the runtime-role test using that exact identity.
2. Signup, verification, login, refresh/rotation, logout, logout-all, expiry and revocation behave correctly through the real HTTPS reverse proxy.
3. Every protected workspace API denies anonymous users, wrong-workspace users and insufficient roles; verify Owner/Administrator/Editor/Viewer operations and invitation boundaries.
4. The actual public responses contain the expected headers, with HSTS only on HTTPS production-equivalent responses.
5. The proxy overwrites any configured trusted client-IP header; otherwise leave forwarded-IP trust disabled.
6. The admin bridge remains disabled unless separately approved and configured. If later enabled, test valid, expired, wrong-issuer, wrong-audience, wrong-key, revoked/rotated-key and insufficient-permission tokens.
7. Logs and error responses do not expose passwords, session tokens, cookies, authorization headers, invitation/reset tokens, private customer payloads or secret configuration.

Record staging results against the exact release commit. Any newly discovered need to modify an existing application file must be presented as a separate exact-file change proposal and approved before editing.

## 9. Change and deployment boundary

This item adds only:
- `tests/security-headers.test.ts` — additive regression coverage.
- `docs/security-and-access-controls.md` — this implementation and verification record.

No existing application file, schema, dependency, customer workflow, KPI calculation, subscription entitlement, role definition or production resource is modified. No production credentials are created, no admin bridge is enabled, and no service is deployed or restarted.
