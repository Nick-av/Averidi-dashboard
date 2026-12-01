# Roadmap item 41 — Security and isolation verification

**Repository:** `Nick-av/Averidi-dashboard`  
**Branch:** `app-creation`  
**Scope:** hosted web, installable PWA and offline desktop security boundaries.

## Acceptance objective

Verify customer data isolation, access permissions, storage security, authentication and licensing across all three delivery methods. The acceptance gate is no critical security or data-isolation issue remaining in the tested development environments.

This is a verification stage. It does not redesign authentication, introduce a second identity system, change workspace roles or entitlements, modify dashboard business logic, or deploy production.

## Security verification matrix

| Control | Hosted web | PWA | Offline desktop |
|---|---|---|---|
| Authentication | Dashboard-owned persisted sessions, signed cookies, expiry, revocation and no bearer fallback | Same hosted authentication/API; browser isolation, session rotation, expiry, logout and CSRF checks | Local first-run account setup, local sign-in, recovery and workspace authorization |
| Customer isolation | Cross-user/workspace route, relational record, dataset version, report, job, connector credential and object-storage denial | Same hosted authorization boundary; API responses and mutations are not cached or queued by the service worker | Separate per-user local database/storage directories and local workspace permissions |
| Storage protection | Workspace-bound object keys and access checks; restricted PostgreSQL runtime role | Customer data and API responses excluded from service-worker cache | Private OS data directories, POSIX permissions, Windows DACL verification, encrypted OS-backed secrets |
| Platform boundary | HTTPS origin checks, security headers and disabled-by-default admin bridge | Scoped service worker, network-only authenticated APIs, no offline mutation replay | Sandboxed Electron renderer, fixed loopback protocol proxy, denied external navigation and permissions |
| Licensing and updates | Existing hosted plan/entitlement enforcement remains in the existing server | Uses hosted account and subscription services | Signed installation-bound licence, offline expiry/grace checks, verified updates and backup/recovery tests |

## Executable coverage

The additive `tests/security-isolation-delivery.test.ts` contract test ties the three delivery models to the existing implementation and security regressions. It checks that the expected authentication, tenant, PWA cache, desktop local-storage, renderer, protocol and licence controls remain present.

The new `verify:security-isolation` command runs:
- Cookie, session, authentication-boundary, origin, security-header and production-configuration tests.
- Source/product-boundary checks and the database runtime-role privilege test.
- Cross-tenant access denial and workspace/admin permission integration tests.
- PWA service-worker and connectivity tests plus real browser authentication/session tests.
- Desktop-mode local account, session and workspace-isolation browser acceptance.
- Storage, object-storage and storage-lifecycle tests.

The new `.github/workflows/security-isolation.yml` runs the hosted/PWA suite against an isolated PostgreSQL 17 database and builds the application before browser acceptance. It separately runs the desktop security and native storage-permission suites on Windows x64, macOS Apple Silicon and macOS Intel. Security reports are retained as workflow artifacts where produced.

## Evidence and limitations

A passing source-contract test is not a penetration test and does not prove production infrastructure is correctly provisioned. The automated suite does not by itself certify:
- Physical separation of production databases, storage, backup media, networks or operating-system accounts.
- Production secret custody/rotation, production signing certificates, a live licence issuer or a live update-feed trust chain.
- The actual production reverse proxy, its trusted-header configuration, or public-domain HTTPS responses.
- MFA/operator identity lifecycle or a live privileged-access review.
- Absence of every vulnerability or every critical issue.

The existing security threat model retains these as operational/live-acceptance risks. In particular, the current security-header policy does not claim an enforced Content-Security-Policy; introducing one requires a separate source inventory and compatibility testing.

Item 41 is not marked accepted until the hosted/PWA job and all three native desktop jobs pass for the committed revision, their reports are reviewed, and no critical security or isolation failure remains. Any newly discovered need to modify an existing application-functionality file must be raised with its exact path, dependency and impact for approval before editing.

## Change boundary

Changes for this item are limited to additive security tests, verification scripts, CI workflow and this verification record. No dashboard engine, KPI calculation, customer-facing workflow, role definition, subscription entitlement, database schema or production resource is changed. No production deployment is performed.
