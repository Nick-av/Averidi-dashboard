# Hosted application architecture

**Implementation-plan item:** 7 — finalize hosted application architecture  
**Repository:** `Nick-av/Averidi-dashboard`  
**Branch:** `app-creation`  
**Scope:** architecture decision record based on the current application source and the Item 2–6 audit, functionality, dependency, change-control and development-infrastructure records.

## 1. Architecture decision

The hosted product will run as an independent Dashboard application on Averidi-managed Linux infrastructure. Customers will access it at:

`https://www.averidi.com/dashboard/app`

The existing Next.js application remains the web application and server-side application layer. It will run behind an HTTPS reverse proxy that routes the `/dashboard/app` path to the Dashboard's loopback-only application listener. The website domain is the customer-facing entry point; the Dashboard remains a separate application, runtime, database identity, storage namespace and release unit. The website's own application runtime, database, storage and authentication are not dependencies of Dashboard operation.

The web application and background worker are separate Node.js processes built from and launched out of the same verified release. They use the same dedicated Dashboard PostgreSQL database and the same Dashboard storage resource. The web process handles browser requests and request-facing application services. The worker performs durable asynchronous jobs and scheduled work. PostgreSQL is the shared durable coordination and application-state layer.

This records the target hosted architecture. It does not provision production infrastructure, configure the website reverse proxy, select a hosting vendor, enable customer access, or deploy a release. Those are later implementation-plan items.

## 2. Component and connection diagram

```text
Customer browser
    |
    | HTTPS: https://www.averidi.com/dashboard/app
    v
Averidi edge / HTTPS reverse proxy
    |
    | Preserve /dashboard/app path and forward to loopback listener
    v
Dashboard Next.js application process (Node 22, Linux)
    |  - App Router pages and route handlers
    |  - HTTP release gate, origin/CSRF checks and request rate limits
    |  - Dashboard application services
    |  - Browser authentication and workspace authorization
    |
    +---------------------> Dedicated Dashboard PostgreSQL database
    |                         - users and persisted sessions
    |                         - organizations, workspaces and memberships
    |                         - datasets, versions and analysis
    |                         - dashboards, views and reports
    |                         - jobs, schedules and worker heartbeats
    |                         - subscriptions, entitlements and audit state
    |
    +---------------------> Dedicated private Dashboard storage
    |                         - source uploads and immutable versions
    |                         - processed data and snapshots
    |                         - reports, exports and temporary artifacts
    |
    +---------------------> Explicitly configured external providers
                              - email delivery
                              - billing providers
                              - data connectors
                              Only when separately configured and enabled

Dashboard release host / process supervisor
    |
    +---- Dashboard Next.js process
    |
    +---- Dashboard background-worker process
              |
              +------------> Same Dashboard PostgreSQL database
              |                - claims durable jobs and schedules
              |                - records leases, progress and outcomes
              |                - publishes results transactionally
              |
              +------------> Same Dashboard storage resource
                               - reads source objects
                               - writes processed/report artifacts
```

The release host currently starts the worker and web server as separate child processes from the same release directory. The web server binds to `127.0.0.1`; it is not intended to be exposed directly to the public network. The host checks the combined readiness endpoint and requires database, worker and storage checks to pass before considering the release ready.

## 3. Component responsibilities

### 3.1 Customer access and reverse proxy

**Customer URL:** `https://www.averidi.com/dashboard/app`

- `next.config.ts` defines `basePath: "/dashboard/app"` and documents the canonical www.averidi.com path.
- The HTTPS reverse proxy is the public entry point. It terminates or forwards HTTPS and routes the Dashboard path to the private loopback listener on the Dashboard host.
- The proxy must preserve the `/dashboard/app` prefix expected by Next.js, use the correct public host and HTTPS origin, and avoid exposing the internal application port.
- The configured `DASHBOARD_PUBLIC_URL` and `DASHBOARD_PUBLIC_ORIGIN` must match the actual HTTPS public origin. Cookie-authenticated mutations are checked against the configured Dashboard origin.
- The website's reverse-proxy/routing configuration is not in this repository and is explicitly marked in `next.config.ts` as a separately approved change. It is therefore an external prerequisite, not something this architecture record claims is already implemented.

The application server must not trust arbitrary forwarded client-IP headers. If the deployment needs proxy-derived IP rate limiting, the proxy must overwrite the specifically configured trusted header and the Dashboard setting must be explicitly enabled; otherwise the existing default unattributed network bucket remains in effect.

### 3.2 Application server

**Responsibility:** serve the existing Dashboard UI, API routes and server-side product services.

- Runtime: Linux and Node.js 22, matching `scripts/dashboard-release.mjs` and the release builder.
- Framework: the existing Next.js App Router application, launched with `next start`.
- Listener: loopback-only `127.0.0.1:<configured-port>`, behind the public reverse proxy.
- URL prefix: `/dashboard/app`.
- The application process owns request handling, release gating, same-origin protection, rate limiting, request validation, authentication/session verification, workspace authorization and calls into the existing domain services.
- The application uses the Dashboard Prisma client and Dashboard storage abstraction. It does not connect to the website or Analyst database or import their application runtimes.

The application server is not a static frontend-only host. Authenticated requests and server-side business workflows require the server runtime and its configured database and storage connections.

### 3.3 Dedicated PostgreSQL database

**Responsibility:** authoritative durable relational state for the hosted Dashboard.

- The application uses the existing Prisma schema in `prisma/schema.prisma` through `DASHBOARD_DATABASE_URL`.
- The database is Dashboard-only and must be distinct from the Averidi website and Analyst databases. It must have its own database name, credentials, access policy and backup/recovery identity.
- Both the web process and worker connect to this same Dashboard database using the restricted, non-owner runtime role.
- A separate migration-owner credential is used only for controlled schema migrations and grants. It must not be present in the web or worker runtime environment.
- A separate read-only backup identity is used for database backups where configured. Backup credentials and encryption keys are not application runtime credentials.
- PostgreSQL stores account and session records, organizations/workspaces/memberships, source and dataset metadata, analysis, dashboards/views, job and schedule state, billing/entitlement records, audit records and references/checksums for stored artifacts.
- The database is the coordination point for durable jobs, worker leases, schedules, idempotency, publication receipts and shared request-rate limits.

The current data-boundary code rejects non-PostgreSQL URLs and known shared/other-product database names. Its comments correctly note that name checks alone do not prove isolation: provisioning must create a genuinely separate Dashboard database and dedicated credentials. The code does not require a physically separate PostgreSQL server; a dedicated database on a suitably isolated managed PostgreSQL service satisfies the logical boundary.

### 3.4 Customer-data storage

**Responsibility:** persist file bytes and generated artifacts outside the relational database.

The existing storage abstraction supports two Dashboard-owned backends:

1. Private local filesystem storage rooted at `DASHBOARD_STORAGE_ROOT`.
2. Private S3-compatible object storage configured with the `DASHBOARD_OBJECT_*` settings.

Both web and worker processes must resolve the same logical storage namespace and have only the access required for their operations. For local storage, this means a durable private location accessible to both processes; it must not be inside an ephemeral release directory. For object storage, it means a dedicated bucket and Dashboard-only credentials.

The application stores metadata, canonical keys, sizes and checksums in PostgreSQL; the actual file bytes remain in the private storage resource. Workspace-scoped keys and authorization checks govern access. Storage is not a public static directory and must not be shared with website or Analyst uploads.

The code supports both backends, so Item 7 fixes the storage responsibility and connection contract but does not falsely claim that a production provider or bucket has already been selected or provisioned. The production backend and its durable/shared access details must be fixed in Item 8 before deployment.

### 3.5 Background worker

**Responsibility:** execute durable asynchronous and scheduled operations outside the browser request lifecycle.

- The worker is a separate Node.js process launched from the same verified release as the web application.
- It uses the same Dashboard PostgreSQL runtime identity and the same Dashboard storage resource as the web process.
- It claims durable jobs from PostgreSQL, uses database-backed leases and bounded retries, checks cancellation/deadlines, records progress and publishes results with transactional completion receipts.
- It dispatches due dashboard/report schedules and performs the worker-owned maintenance tasks implemented in the current code.
- It sends a versioned heartbeat to PostgreSQL. Readiness requires a fresh, non-stopping worker heartbeat with the required capabilities.
- The current release host starts and supervises the worker separately from the web process and stops both during a release transition. A worker process failure makes the hosted release degraded/not ready; it must not be silently treated as successful background processing.

The worker does not own a second database or separate copy of customer files. It shares the Dashboard persistence and storage boundaries. It does not run inside the Next.js request process.

### 3.6 Authentication and customer authorization

**Responsibility:** establish Dashboard identity and enforce account/workspace access.

- Dashboard owns its customer identity and authentication records. The existing local account flows include registration, email verification, password login and password recovery.
- Successful browser authentication issues a signed, short-lived Dashboard session token. The corresponding session is persisted in the Dashboard PostgreSQL database so it can be checked for expiry and revocation.
- The browser session is verified by the Next.js server. The server resolves the actor against Dashboard user records and checks workspace membership/role before protected workspace operations.
- Workspace authorization is based on Dashboard-owned membership and role records, not on a client-supplied actor or workspace claim.
- The Dashboard cookie and configured public origin are scoped to the Dashboard application. Cookie-authenticated unsafe requests must pass the existing same-origin check.
- Website SSO, shared website identity, or an external central identity bridge is not assumed by this hosted architecture. Such integration requires a separate approved project and must not bypass Dashboard authorization.

Authentication state is stored in PostgreSQL; the signed cookie alone is not sufficient to keep a session valid because the persisted session row is checked for revocation and expiry.

## 4. Runtime connections and trust boundaries

| Connection | Purpose | Required boundary |
|---|---|---|
| Browser → HTTPS reverse proxy | Customer entry to the canonical Dashboard URL | HTTPS; only public entry point |
| Reverse proxy → Next.js listener | Forward Dashboard requests | Private loopback/upstream; preserve base path and public-origin semantics |
| Next.js → PostgreSQL | Authentication, authorization, product state, jobs and rate limits | Dedicated Dashboard database; restricted runtime role |
| Worker → PostgreSQL | Durable job claims, schedules, heartbeats and results | Same dedicated database; restricted runtime role |
| Next.js → storage | Upload, read and publish customer artifacts | Private Dashboard storage; workspace authorization |
| Worker → storage | Process source data and publish artifacts | Same storage namespace and scoped access |
| Migration operator → PostgreSQL | Schema deployment and grants | Separate owner credential; never exposed to app/worker |
| Backup process → PostgreSQL/storage | Coordinated encrypted backup and restore | Separate backup identity, keys and recovery destination |
| App/worker → external providers | Email, billing and connector operations | Dedicated Dashboard credentials; explicitly configured and enabled |

## 5. Release and readiness ownership

The existing release tooling provides the hosted process lifecycle:

1. Build a sealed release from committed source using Node 22 on Linux.
2. Validate the release artifact and private runtime configuration.
3. Run database, storage and release preflight checks.
4. Start the worker process and wait for its readiness signal.
5. Start the Next.js server on the loopback listener.
6. Probe `/dashboard/app/api/health/ready` until the application reports database, worker and storage readiness on consecutive checks.
7. Keep web and worker processes tied to the same release revision. Stop them during controlled release transitions; preserve the existing migration preflight and rollback restrictions.

The release host validates the public HTTPS URL/origin, Dashboard database URL, storage backend configuration, session secret, email settings and release flags. It removes migration-owner credentials from the application runtime environment. The current release validator intentionally keeps cross-product integrations, the admin bridge, billing and data connectors disabled in its default production policy; their activation requires their own approved preparation and acceptance.

## 6. Operational implications

- **Availability:** web readiness depends on PostgreSQL, worker heartbeat and storage availability. A web process alone is not a healthy hosted service.
- **Durability:** database and storage must be backed up as a coordinated pair. A database backup without the referenced file objects is not a complete customer-data recovery point.
- **Scaling:** multiple web processes can share PostgreSQL and storage; multiple worker processes can safely share the durable queue through PostgreSQL leases. Any multi-host deployment must ensure the same private storage namespace is consistently accessible to web and worker processes.
- **Isolation:** the Dashboard database, storage resource, credentials, secrets and release lifecycle remain independent from the Averidi website and Analyst application.
- **Customer access:** the public domain path depends on reverse-proxy routing outside this repository. Until that routing and HTTPS configuration are provisioned and tested, the canonical customer URL is an architecture target, not a verified live endpoint.
- **Secrets:** runtime, migration, backup, email, billing and connector credentials have separate purposes and must not be copied between applications or process roles.
- **Business behaviour:** this architecture reuses the existing product services. It does not introduce a second KPI engine, alter calculations, change subscription rules or move customer workflows into the website.

## 7. Boundaries and work intentionally deferred

This item does not:
- Modify existing application source, Prisma schema, dependencies, build scripts or product behaviour.
- Provision a production PostgreSQL service, storage bucket/filesystem, secrets manager, reverse proxy, domain or HTTPS certificate.
- Select a cloud vendor, host size, database service tier, object-storage vendor, network topology or capacity/SLA values not established by the repository.
- Enable billing, data connectors, website SSO, the central admin bridge or general customer release.
- Run production migrations, start production services or deploy anything.
- Implement PWA or offline desktop capabilities.

These belong to later plan items, particularly Item 8 (production configuration), Item 9 (database and storage preparation), Items 10–14 (worker, security, billing, operations and hosted acceptance), and the later PWA/desktop stages.

## 8. Source evidence reviewed

The decisions above are grounded in the current `app-creation` source and the preceding implementation records:

- `next.config.ts` — canonical base path and explicit external reverse-proxy boundary.
- `package.json`, `scripts/dashboard-release.mjs`, `scripts/releases/build.mjs` — Next.js runtime, Linux/Node 22 release build.
- `scripts/releases/host.mjs` — separate web/worker process lifecycle, private listener, readiness and release transitions.
- `src/proxy.ts`, `src/server/release-gate.ts`, `src/server/request-origin.ts`, `src/server/rate-limit.ts` — HTTP boundary and request protections.
- `prisma/schema.prisma`, `src/server/data-boundary.ts`, `src/server/db.ts` — PostgreSQL-only Dashboard persistence boundary.
- `src/server/browser-session.ts`, `src/server/workspace-access.ts` — signed persisted sessions and database-backed workspace authorization.
- `src/server/storage.ts`, `src/server/object-storage.ts` — private local and S3-compatible storage backends.
- `src/worker/service.ts`, `src/worker/run-once.ts`, `src/worker/settings.ts` — independent durable worker and database-backed job execution.
- `docs/dedicated-database.md`, `docs/dedicated-storage.md`, `docs/independent-worker.md`, `docs/backup-recovery.md` — existing database, storage, worker and recovery contracts.
- `docs/existing-functionality-map.md`, `docs/delivery-method-dependency-map.md`, `docs/change-control-rules.md` — product invariants, delivery dependencies and change-control constraints.

## 9. Item 7 completion assessment

The hosted architecture now has defined component responsibilities, runtime roles, shared persistence/storage connections, authentication boundaries, customer access path, release lifecycle and readiness dependencies.

**Architecture decision complete at source/documentation level.** Production infrastructure is not provisioned or verified by this record. Item 8 must configure the actual production environment against these boundaries, and Items 9–14 must establish and accept the live-like hosted environment before the hosted application is considered production-ready.
