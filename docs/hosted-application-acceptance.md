# Hosted application acceptance — implementation-plan item 14

**Repository:** `Nick-av/Averidi-dashboard`  
**Branch:** `app-creation`  
**Plan item:** 14 — Hosted application acceptance testing  
**Acceptance target:** the hosted Dashboard in an isolated staging environment, reached through its HTTPS customer URL and running the approved hosted release artifact.

## 1. Current result

**Status: PREPARED — HOSTED ACCEPTANCE EXECUTION BLOCKED.**

The repository contains substantial automated acceptance coverage for authentication, workspaces, dashboard authoring, uploads, reporting, background processing, billing fixtures, release integrity and readiness. Those tests run against disposable local/test infrastructure. They are not evidence that the deployed hosted environment works.

The preceding hosted preparation records explicitly leave the real hosting environment unprovisioned. No staging URL, hosted PostgreSQL instance, Cloudflare R2 bucket/credentials, hosted worker, production-like email configuration, monitoring destination or deployed staging release has been supplied or verified in this item. The current branch also has no reported CI status checks for its latest commit.

Consequently, it would be false to mark the plan's completion criterion—existing functionality passing acceptance tests **in the hosted environment**—as satisfied. This record establishes the exact acceptance procedure and evidence requirements without pretending a live environment was tested.

## 2. Scope and preservation boundary

This acceptance stage verifies the existing hosted product. It does not implement new customer functionality or alter the product.

The test target must be the hosted release artifact produced from the reviewed `app-creation` commit, served through the intended reverse proxy and canonical Dashboard path:

- Public origin: the configured HTTPS staging origin.
- Application path: `/dashboard/app`.
- Health endpoint: `/dashboard/app/api/health`.
- Readiness endpoint: `/dashboard/app/api/health/ready`.

The staging environment must be isolated from production accounts, databases, storage buckets, email recipients, payment accounts and secrets. Use disposable test identities and synthetic business data only.

No production deployment, production data migration, live customer purchase, PWA implementation or desktop implementation is part of item 14.

## 3. Existing automated coverage and its limits

The following commands and tests already exist in the repository. They should be used as the pre-hosted regression gate; do not create duplicate test frameworks.

| Area | Existing source / command | What it proves | What it does not prove |
|---|---|---|---|
| Complete regression | `npm run verify:complete` | The repository's configured isolated database, regression, browser, build, accessibility and recovery stages pass together | A real hosted deployment, public DNS/TLS, reverse proxy, R2 account, email delivery or hosted operator setup |
| Development acceptance wrapper | `npm run verify:development-infrastructure` | Provisions a disposable PostgreSQL 17 test database (or accepts an explicitly validated isolated test database) and runs complete verification | Hosted infrastructure acceptance; it is not a staging deployment |
| Authentication browser | `npm run test:auth-browser` | Chromium login, scoped session cookie, session refresh/rotation, logout and revocation against a local test app | Hosted DNS/proxy, real email delivery or production identity traffic |
| Workspace and BI browser | `npm run test:bi-browser` | Local production-build browser flows including workspace pages, dashboard/report workflows, worker readiness, accessibility and related fixtures | Real hosted customer accounts, live object storage or real provider operations |
| Upload HTTP | `npm run test:upload-http` | HTTP upload behavior and worker processing against an isolated test database and local storage | Cloudflare R2 behavior or hosted reverse-proxy limits |
| Billing browser | `npm run verify:customer-billing` | Customer billing browser flow using a local Stripe-compatible fixture, plus associated billing tests | Real Stripe/PayPal sandbox accounts, real webhooks or billing activation in the hosted supervisor |
| Subscription rules | `npm run verify:subscriptions` | Existing plan, entitlement, billing and subscription lifecycle tests | Hosted payment provider configuration or live payment settlement |
| Release and readiness | `npm run verify:releases`, `npm run test:health-readiness` | Release artifact/configuration and readiness behavior in test fixtures | The actual staging server, proxy, DNS, TLS, runtime roles or running hosted services |

The complete verification runner uses a disposable `dashboard_test` database, local storage, disabled billing and integrations, and starts local web/worker/browser fixtures. The browser fixtures seed synthetic records and, where applicable, substitute a local provider fixture. This is valuable regression coverage but must not be reported as hosted acceptance.

The existing GitHub Actions verification workflow runs against its own PostgreSQL 17 service and local browser fixtures. It is not configured as a hosted staging deployment or end-to-end test against the hosted public origin.

## 4. Staging entry gate

Do not start customer acceptance until every prerequisite below is evidenced.

### 4.1 Release and network

- [ ] A staging release artifact is built from the exact reviewed commit; its version, source revision and artifact digest are recorded.
- [ ] The artifact passes the existing release inventory/integrity verification.
- [ ] Staging is reached over valid HTTPS through the intended reverse proxy.
- [ ] The proxy preserves `/dashboard/app`, rejects unintended redirects and forwards the trusted client-IP header only if it overwrites that header.
- [ ] The Next.js listener is private/loopback-only; the hosted release supervisor owns the web and worker lifecycle.
- [ ] The staging public origin and application URL match the private runtime configuration.
- [ ] Release mode is explicitly configured for the isolated staging test workspace(s), using the existing allowlist mechanism where BETA mode is used. Do not open the release to general users merely to run acceptance.

### 4.2 Persistence and processing

- [ ] A dedicated staging Dashboard PostgreSQL database is used; it is not the website, Analyst, development or production database.
- [ ] The application uses the restricted runtime database role; migration credentials are separate and unavailable to the running web/worker processes.
- [ ] The dedicated Dashboard storage backend is configured. If Cloudflare R2 is selected, use a private Dashboard bucket separate from the website bucket and bucket-scoped credentials.
- [ ] Storage write/read/immutability/cleanup checks pass against the actual staging provider.
- [ ] The separately supervised worker is running and has a fresh compatible heartbeat.
- [ ] Readiness returns HTTP 200 and reports database, storage and worker checks healthy.
- [ ] A staging backup completes to a protected destination and its restore procedure has an isolated target.

### 4.3 Authentication, email and operations

- [ ] Staging has distinct session and provider secrets; no production secrets are copied into test configuration.
- [ ] The staging email provider key and verified sender are configured separately from production.
- [ ] Verification and password-reset emails can be delivered to controlled test mailboxes.
- [ ] Monitoring and alert delivery are installed for staging; an alert can be observed at its configured test destination.
- [ ] Logs are available to the operator without exposing passwords, session tokens, database URLs, payment secrets, uploaded records or full verification/reset URLs.
- [ ] A named operator is available to stop the test if data isolation, access control or service health fails.

### 4.4 Billing gate — known blocker

The current release supervisor deliberately rejects `DASHBOARD_BILLING_ENABLED=true` and `DASHBOARD_BILLING_SELF_SERVICE_ENABLED=true` through its release configuration validator. The current hosted production-preparation configuration therefore keeps both disabled.

The repository's local customer-billing browser test uses a synthetic local Stripe fixture; it does not bypass or validate the hosted release supervisor. The existing PayPal tests likewise do not establish real hosted PayPal acceptance.

Do not bypass the release validator, alter flags manually, or claim hosted billing acceptance. To test provider checkout/webhooks in hosted staging, a separately reviewed and approved change must first define a safe staging-only activation contract and regression tests while preserving disabled-by-default and production safety. Then configure dedicated Stripe and PayPal sandbox credentials, sandbox plans/products and webhook endpoints in staging. Never use live payment credentials for acceptance.

Until that approved staging activation exists, billing-related hosted checks are limited to verifying that billing remains safely disabled and that the customer UI does not falsely imply purchases are available. The billing part of item 14 remains outstanding.

## 5. Hosted customer acceptance scenarios

Execute each scenario in a real browser against the staging HTTPS URL. Record the exact release digest, test identity, workspace and result. Do not use real customer accounts.

### A. Registration, email and login

- [ ] Register a new test account with a controlled mailbox.
- [ ] Confirm the verification email arrives and its link uses the staging HTTPS origin and correct `/dashboard/app` path.
- [ ] Verify the account successfully; confirm expired, malformed and reused verification tokens are rejected.
- [ ] Sign in with the verified account; confirm the user reaches the workspace selection/entry experience.
- [ ] Confirm the session cookie is Secure, HttpOnly, SameSite=Lax, host-only and scoped to `/dashboard/app`; it must not be sent to the website root.
- [ ] Confirm invalid credentials do not authenticate and responses do not reveal whether an unrelated account exists.
- [ ] Refresh the session and verify rotation/revocation semantics.
- [ ] Sign out; confirm the session no longer authorizes protected routes.
- [ ] Request a password reset, complete it once, and confirm expired/reused reset tokens fail and prior sessions are revoked.
- [ ] Confirm no secret, token, password or full reset URL appears in logs.

### B. Workspaces, teams, members and isolation

- [ ] Create a workspace using a disposable account.
- [ ] Rename it and confirm the change persists after reload and a fresh login.
- [ ] Create a team and verify it is associated with the intended workspace.
- [ ] Invite a second controlled test identity with a specified role; accept the invitation using the correct account.
- [ ] Verify Owner, Administrator, Editor and Viewer permissions against the existing role policy. Do not infer permissions from UI visibility alone; attempt the corresponding protected API operations.
- [ ] Verify a user without membership cannot read or mutate workspace data.
- [ ] Create a second unrelated workspace/account and verify that workspace names, teams, source records, files, dashboards, reports and jobs are not exposed across workspace boundaries.
- [ ] Verify that an Editor/Viewer cannot perform owner-only administration or billing actions.
- [ ] Verify last-owner protection and invitation expiry/revocation where applicable.

### C. Upload and data preparation

- [ ] Upload representative synthetic CSV, JSON and XLSX files through the hosted customer interface.
- [ ] Confirm accepted uploads are stored in the dedicated staging storage provider, associated with the correct workspace and available after a fresh session.
- [ ] Confirm the application validates file type, size, columns, rows and malformed input using the existing validation rules.
- [ ] Confirm invalid or oversized uploads fail safely without partial customer-visible records or leaked storage paths.
- [ ] Confirm a user from another workspace cannot read, download, replace or delete the uploaded objects.
- [ ] Confirm upload processing and any asynchronous work complete through the hosted worker.
- [ ] Verify the staging R2/object-storage probe against the actual configured bucket if object storage is used; local filesystem tests are not a substitute.

### D. Dashboard generation and KPI correctness

- [ ] Prepare a known synthetic dataset with independently calculated expected values.
- [ ] Generate the appropriate dashboard through the hosted UI.
- [ ] Compare KPI values, date/currency treatment, aggregation grain, ratios and displayed totals against the known expected results.
- [ ] Confirm invalid, missing or non-finite source values are not silently converted into fabricated zeroes or misleading ratios.
- [ ] Confirm source lineage and mapping/confirmation state remain visible where the existing workflow requires them.
- [ ] Reload and sign back in; confirm the saved dashboard and its source associations persist.
- [ ] Repeat with a second workspace and confirm no source or result crosses the workspace boundary.
- [ ] Confirm the Trial one-dashboard rule is enforced only at the final generation step: a Trial workspace can upload and prepare data for a second dashboard, but cannot generate it without the required upgrade. Do not block upload or preparation.
- [ ] Confirm the existing Basic plan limits and entitlements are enforced server-side when the staging plan fixtures are available.

### E. Dashboard editing and reporting

- [ ] Open a generated dashboard and edit supported titles, layout, widgets, filters and other existing authoring options.
- [ ] Confirm autosave or explicit save reports success only after persistence.
- [ ] Reload the page and confirm edits remain.
- [ ] Confirm invalid edits are rejected without corrupting the saved dashboard.
- [ ] Generate an existing report/export and verify the downloaded file opens and contains the expected data.
- [ ] Confirm report generation/scheduling jobs complete through the hosted worker and appear in the correct workspace.
- [ ] Verify a different workspace cannot view or download the report.

### F. Background jobs, failure handling and operations

- [ ] Confirm the web and worker processes are both supervised by the release manager and the readiness endpoint reports healthy dependencies.
- [ ] Trigger representative asynchronous work and confirm it reaches a terminal successful state.
- [ ] In the isolated staging environment, stop the worker and verify readiness becomes unhealthy; restart it and verify readiness recovers.
- [ ] In a controlled staging-only test, interrupt a job and verify lease recovery/retry does not publish duplicate results.
- [ ] Verify a database or storage failure is surfaced as unhealthy readiness and a monitor incident, not reported as a successful customer operation.
- [ ] Confirm monitor alert delivery and recovery notification at the configured test sink.
- [ ] Confirm backup completion includes both database and storage; perform a restore drill into an isolated recovery target and verify representative records/files.
- [ ] Confirm no staging failure test can affect production services or production data.

### G. Billing and plan-related customer experience

- [ ] With current release settings, confirm billing is explicitly unavailable/disabled and the UI does not offer a successful checkout path.
- [ ] Confirm the disabled billing state does not grant paid entitlements or bypass Trial restrictions.
- [ ] Once the separate approved staging billing activation is implemented, repeat checkout, cancellation, renewal, payment failure, webhook replay/idempotency, invoice, refund/reversal and entitlement checks against dedicated Stripe and PayPal sandbox accounts.
- [ ] Confirm provider mode, amounts, currency, interval and plan mapping match the existing catalogue; Trial remains Dashboard-owned and is not a provider trial cycle.
- [ ] Confirm no live customer payment or production subscription is created.

### H. Other existing workflows

- [ ] Verify existing navigation, account settings, support/reporting pages and any other enabled customer workflows included in the existing functionality map.
- [ ] Verify disabled connectors/integrations are visibly unavailable and cannot be activated through direct API calls while their release flags remain disabled.
- [ ] Verify application errors, unavailable dependencies and interrupted requests are presented clearly without leaking internal details.
- [ ] Verify the browser console and server logs contain no uncaught errors or secret/customer-data leakage during the acceptance run.

## 6. Evidence and pass/fail rules

For every test run, retain a private evidence record containing:

- Environment label and staging origin (no credentials).
- Git commit SHA, release version and artifact digest.
- Test date/time and operator.
- Browser and operating system versions.
- Scenario ID, result (`PASS`, `FAIL`, `BLOCKED`, `NOT RUN`), observed outcome and sanitized evidence reference.
- Test workspace/account aliases (not passwords or personal data).
- Relevant request/correlation IDs and sanitized logs.
- For data/KPI scenarios, the synthetic input fixture identifier and expected-versus-actual comparison.
- For storage, database, worker, monitoring and recovery scenarios, the corresponding provider/service evidence without secrets.

A scenario passes only when its expected behavior is observed on the hosted staging URL and persistence/authorization is independently checked. A unit test, local browser fixture, successful build, healthy local test server, GitHub CI run or source-code inspection cannot be substituted for hosted evidence.

A critical security, tenant-isolation, data-loss, incorrect-KPI, authentication, upload or billing-entitlement failure blocks acceptance. Do not waive it by marking the test flaky or by disabling the affected existing functionality.

## 7. Commands for the pre-hosted regression gate

Run these from the repository's supported Node 22 environment with the documented disposable PostgreSQL 17 test database and required local browser dependencies. They must never be pointed at a production database.

```bash
npm ci
npm run verify:complete
npm run verify:releases
npm run verify:authentication
npm run verify:upload-release
npm run verify:workspace-ui
npm run verify:customer-billing
npm run verify:subscriptions
```

These commands are a regression/preflight gate, not hosted acceptance. Some verification commands perform migrations or write fixtures; use only the isolated test database and disposable local storage prescribed by their scripts. Review each command's environment requirements before running it.

After pre-hosted regression passes, execute the hosted scenarios above against the separately provisioned staging environment and retain the evidence record. Do not run destructive failure, restore, deletion or payment scenarios against production.

## 8. Item 14 completion decision

Item 14 is complete only when:

1. The isolated hosted staging environment satisfies the entry gate.
2. The hosted customer workflows in sections 5A–5H have been executed with evidence.
3. All required scenarios pass, with no unresolved critical/high security, isolation, data-integrity, KPI, authentication, upload or entitlement failures.
4. Billing is either accepted in the separately approved Stripe/PayPal sandbox staging configuration or is explicitly retained as an outstanding blocker; the full plan's billing acceptance criterion cannot be claimed complete while it is disabled.
5. The release digest and test evidence are reviewed and recorded.

**Current disposition:** acceptance procedure documented; hosted execution not run; billing staging activation not approved; item 14 is not yet complete. No application source, schema, dependency, customer workflow, KPI calculation, permission, subscription rule, production configuration or production resource was changed by this record.
