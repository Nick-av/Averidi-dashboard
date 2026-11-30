# Change-control rules for the three delivery methods

**Implementation-plan item:** 5 — Establish change-control rules  
**Repository:** `Nick-av/Averidi-dashboard`  
**Implementation branch:** `app-creation`  
**Reference documents:** `docs/existing-functionality-map.md` and `docs/delivery-method-dependency-map.md`

## 1. Purpose

Prepare the existing Averidi Dashboard for three delivery methods without rebuilding the product or silently changing its established functionality:

1. Hosted web application on Averidi infrastructure.
2. Installable PWA connected to Averidi's hosted services.
3. Offline desktop application for Windows and macOS, capable of processing customer business data locally without an internet connection.

The product already exists. This work adds delivery, runtime, packaging, security and operational infrastructure around it. It must not create three divergent dashboard products.

These rules apply to all subsequent work on the three delivery methods, including implementation, testing, packaging and release preparation.

## 2. Existing functionality is protected

The following are protected product behaviour and must remain unchanged unless the user explicitly approves a clearly described product change:

- Registration, login, account recovery, email verification and existing account lifecycle.
- Workspaces, organizations, teams, invitations, roles, permissions and tenant isolation.
- Data upload, ingestion, supported file handling, profiling, validation, interpretation, transformations and customer confirmations.
- Dataset relationships, row-grain rules, metric definitions and calculation semantics.
- Dashboard generation, templates, KPI calculations, layouts, widgets, filters, comparisons, drilldowns and editing.
- Reports, exports, sharing, scheduled jobs, monitoring, alerts and notifications.
- Subscription plans, trial behaviour, billing, payment processing, quotas, limits and entitlements.
- Existing connector behaviour, credential handling, refresh semantics and error handling.
- Audit records, data retention, account erasure, security controls and customer data ownership.

The authoritative detailed behaviour baseline remains `docs/existing-functionality-map.md`. The delivery dependency baseline remains `docs/delivery-method-dependency-map.md`. This document supplements those maps; it does not replace or reinterpret them.

## 3. Infrastructure changes versus product-functionality changes

Every proposed change must be classified before implementation.

| Change class | Meaning | Default treatment |
|---|---|---|
| Additive delivery infrastructure | New PWA manifest/service worker, desktop shell, installer, updater, local runtime adapter, deployment configuration or operational tooling | May be developed as a separate addition, with normal review and tests; must not alter existing product behaviour |
| Isolated infrastructure adaptation | A narrowly scoped change to an existing technical boundary so another delivery runtime can use it | Requires the pre-change explanation and explicit user approval described in Section 5 |
| Product behaviour change | Changes what a customer can do, sees, pays, accesses, generates or how data/KPIs/business rules behave | Out of scope; do not implement without a separate explicit request and approval |
| Removal/replacement/refactor | Deletes, replaces, renames or broadly restructures existing working functionality or services | Not permitted as a shortcut; requires a separate justification and explicit approval before any work |
| Environment-only configuration | Development/test environment variables, test database/storage setup or non-production deployment settings | May be added without changing production; document scope and ensure secrets are not committed |
| Production change | Live server, production database, DNS, live credentials, customer data or production deployment | Prohibited until all development and acceptance are complete and the user explicitly authorizes the final production step |

A change is not “infrastructure-only” merely because it is described as an adapter or refactor. Its actual effect on existing customer behaviour determines its classification.

## 4. Mandatory engineering rules

1. **Inspect before editing.** Read the target file and its callers, imports, shared services, database dependencies, tests and relevant documentation. Check the current branch and latest commit first.
2. **Preserve existing implementations.** If a capability already exists and meets the requirement, retain and reuse it. Do not create a duplicate implementation or replace a working implementation without evidence that replacement is necessary and approval.
3. **Minimum sufficient change.** Modify the smallest possible surface area. Prefer additive adapters and explicit boundaries over changing core product services.
4. **One source of product truth.** Do not fork KPI formulas, ingestion rules, validation, entitlements, permission semantics, report definitions or dashboard-generation logic between delivery methods.
5. **No silent fallback.** Do not silently switch databases, storage providers, authentication modes, licence states, connector behaviour or data locations when a service is unavailable.
6. **Fail safely.** Preserve tenant isolation, authorization, auditability, data integrity and customer privacy. An offline or reconnect state must not imply that an operation succeeded when it did not.
7. **No weakening security for convenience.** Do not expose server secrets to browsers or desktop clients, cache private customer data indiscriminately, bypass authorization, or weaken database/storage boundaries.
8. **No speculative architecture.** Do not choose a desktop database, synchronization model, shell or licensing policy until the relevant options and compatibility with the current code have been examined and tested.
9. **Tests are additive.** Extend existing tests and preserve existing acceptance coverage. Do not delete, skip, loosen or rewrite tests merely to make a change pass.
10. **Verify the whole affected path.** Run focused tests, type checks, schema validation/build checks and relevant regression tests. Report anything not run; never claim a test passed without its result.
11. **Keep development isolated.** Use development/test databases, storage and credentials. Never test destructive migrations or new delivery modes against production.
12. **Document the result.** Record files changed, reason, behaviour impact, tests and limitations. Keep implementation commits scoped and reviewable.

## 5. Approval required before modifying an existing application file

Before changing an existing application file, provide the user with a concise change proposal and wait for explicit approval.

The proposal must identify:

- **Exact file(s):** full repository paths, not broad folders.
- **Current implementation:** what the file does today, supported by inspection of the current branch.
- **Technical dependency:** the precise reason the new delivery method cannot be implemented safely without changing it.
- **Minimum proposed edit:** what exact boundary or behaviour would change; avoid vague promises such as “make it compatible”.
- **Existing behaviour at risk:** affected routes, workflows, data, sessions, billing, permissions, jobs, integrations or customer-visible behaviour.
- **Preservation strategy:** how existing hosted behaviour will remain unchanged and how the change is isolated from other delivery methods.
- **Regression tests:** existing tests to run and new tests needed to prove both old and new behaviour.
- **Rollback approach:** how to revert the technical adaptation without data loss or breaking existing hosted use.

Do not edit the existing file until the user explicitly approves that proposal. Silence, a general request to continue, or approval of a different item is not approval for a specific existing-file modification.

Approval is scoped to the files and change described. If inspection reveals a materially different change, stop and request approval again.

Adding a new, separate infrastructure file does not authorize modifying existing files that it imports or replaces. If integration requires an existing-file edit, the same approval process applies.

## 6. Existing-file impact register

This is a forward-looking register of likely touchpoints, based on the current source and Item 4 dependency map. It is **not permission to edit them**. A later task must re-fetch and inspect the current branch version and callers before proposing a change. Some work may be achievable without modifying a listed file; do not change a file just because it appears here.

| Existing file / area | Current responsibility evidenced in source | Why it may need an adaptation | Protected behaviour / approval concern |
|---|---|---|---|
| `next.config.ts` | Next.js base path, security headers and server build configuration | PWA manifest/service-worker scope or a future desktop runtime may require narrowly scoped framework/build configuration | Existing `/dashboard/app` routing, headers, upload limits and hosted build behaviour |
| `src/proxy.ts` | HTTP release gate, same-origin/CSRF boundary and request rate limiting | A delivery-specific request boundary may be needed for a local desktop runtime or PWA resources | Existing route access, mutation protection, release modes and rate limits |
| `src/server/data-boundary.ts` | Enforces dedicated PostgreSQL URL and storage-root boundaries | Offline desktop cannot use the current PostgreSQL-only guard unchanged if a different local database is eventually selected | Dedicated Dashboard DB isolation and fail-closed validation |
| `prisma/schema.prisma`, `src/server/db.ts` | PostgreSQL schema and central Prisma client | A local database/runtime strategy may require a separate schema/client or carefully designed adapter | All existing models, relations, migrations, SQL assumptions and hosted PostgreSQL behaviour |
| `src/server/browser-session.ts`, `src/server/session-cookie.ts` | Signed browser sessions, persisted session validation and cookie handling | Offline desktop needs an independently designed local session/device identity path | Existing login, expiry, revocation, cookie security and account lifecycle |
| `src/server/workspace-access.ts` | Resolves verified actors and database-backed workspace roles | A local authorization context may be needed while offline | Existing identity resolution, membership checks, roles and tenant isolation |
| `src/server/rate-limit.ts` | Shared PostgreSQL-backed request budgets | A local runtime may not have the hosted shared rate-limit store | Hosted abuse protection must remain intact; any local policy must not weaken it |
| `src/server/storage.ts`, `src/server/object-storage.ts` | Server filesystem and S3-compatible object storage | Desktop requires customer-local data and artifact storage | Workspace-scoped keys, path/symlink protections, private storage, object integrity and existing hosted storage |
| `src/worker/service.ts`, `src/worker/run-once.ts`, `src/worker/job-claim.ts` and worker processors | Central durable worker, leases, retries, entitlement checks and processing | Desktop needs local job execution and recovery if processing must continue offline | Existing job semantics, idempotency, cancellation, lease/recovery, subscription checks and hosted worker operation |
| `src/features/subscriptions/**`, `src/features/billing/**` | Existing plan, payment, subscription, quota and entitlement behaviour | A desktop client may need a secure licence-validation adapter and a defined offline policy | Do not alter prices, plans, trial rules, payment lifecycle, quota enforcement or entitlement decisions |
| `src/features/connectors/**` and connector OAuth/API routes | Provider authentication, credentials, imports and refresh | Desktop may need local OAuth callback/credential storage and explicit reconnect behaviour | Existing provider scopes, credential secrecy, refresh rules, customer consent and hosted connector flows |
| `scripts/releases/**`, `scripts/dashboard-release.mjs` | Sealed Linux/Node 22 server release, integrity verification, host activation and rollback | Windows/macOS desktop packaging, signing, updater and rollback are separate delivery needs | Do not weaken current artifact verification, release integrity, Linux hosting or rollback |
| `package.json` and lockfile | Existing scripts and dependency graph | A PWA or desktop build may require additional scripts/dependencies | Existing versions, reproducible installs, security audit and current build/test commands |

### New infrastructure expected to be additive where practical

Examples of likely new files or isolated modules (not a final architecture decision):

- PWA manifest, icons, service-worker implementation and PWA-specific tests.
- Desktop shell entry point, packaging configuration and installer/update metadata.
- Local runtime adapters for persistence, file storage, job execution and device licensing, after architecture decisions are approved.
- Delivery-specific configuration validation, health checks and acceptance tests.
- Documentation for installation, upgrades, recovery and support.

These examples do not authorize a particular framework, database, synchronization design or licensing policy. Those choices remain subject to code inspection and separate technical evaluation.

## 7. Preservation and regression acceptance gate

A delivery-method change is not complete merely because the new delivery mode starts. It must demonstrate that the existing hosted product still behaves as before.

For every approved change:

1. Capture the relevant pre-change behaviour using existing tests or a reproducible baseline.
2. Add focused tests for the new infrastructure boundary.
3. Re-run affected existing tests without weakening their assertions.
4. Verify authentication, workspace authorization, tenant isolation and audit behaviour where applicable.
5. Verify data ingestion, interpretation, calculations and generated dashboard outputs remain unchanged for the same input.
6. Verify subscription, billing, quotas and permission enforcement remain unchanged.
7. Verify storage integrity, job lifecycle and connector behaviour where affected.
8. Run the relevant typecheck, schema validation, build and broader regression suite.
9. Record the exact command and result for each check, including failures and checks not run.
10. Do not merge or mark the item complete while a material regression or unexplained failure remains.

For the PWA, additionally test installation, cache scope, stale asset recovery and offline messaging without exposing private data. For desktop, additionally test offline processing, local data protection, restart/recovery, reconnect, synchronization conflicts (if sync is in scope), licensing expiry and signed update/rollback behaviour.

## 8. Change and release workflow

Every implementation change must follow this sequence:

1. Confirm repository, branch, current commit and relevant working-tree status available to the developer.
2. Inspect existing implementation and determine whether the requested capability already exists.
3. Record the proposed files and classify each change using Section 3.
4. If an existing application file must change, submit the Section 5 proposal and wait for approval.
5. Implement the smallest approved change in the development environment.
6. Run focused tests and the required regression checks.
7. Review the final diff for unrelated changes, accidental deletions, weakened tests, secrets or generated artifacts.
8. Commit a narrowly scoped, reviewable change to `app-creation`; preserve the reference branch and do not update `main` as part of this work.
9. Report commit, files changed, tests and remaining limitations.
10. Keep production deployment as the final separate activity, after all three delivery methods are complete and accepted, and only with explicit user authorization.

## 9. Current implementation status

- The existing product functionality baseline is documented in `docs/existing-functionality-map.md`.
- The source-level runtime and delivery dependencies are documented in `docs/delivery-method-dependency-map.md`.
- This document now establishes the change classification, pre-approval procedure, likely existing-file impact register, preservation requirements and verification workflow.
- No existing application file has been modified as part of Item 5.
- No existing feature has been rewritten, removed, replaced or disabled.
- No database schema, dependency, environment configuration or production system has been changed.
- This item does not grant approval for any of the potential file modifications listed in Section 6.

**Completion boundary:** Item 5 establishes the rules to be followed by subsequent implementation items. Each later proposed existing-file change still requires its own specific explanation and explicit approval.