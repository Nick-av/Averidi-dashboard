# Delivery-method dependency map

**Implementation-plan item:** 4 — identify delivery-method dependencies.  
**Repository:** `Nick-av/Averidi-dashboard`  
**Branch reviewed:** `app-creation`  
**Purpose:** record, from the current source, which existing application capabilities each delivery method can reuse, which runtime services they depend on, and which delivery-specific infrastructure is absent or not yet established.

## 1. Scope and decision boundary

Averidi Dashboard is one existing product with three intended delivery methods:

1. Hosted web application on Averidi infrastructure.
2. Installable PWA that remains connected to Averidi's hosted services.
3. Offline desktop application for Windows and macOS, operating on customer-local business data without an internet connection.

This item is an architecture/dependency map, not implementation of those delivery methods. It does not add a PWA, desktop shell, local database, sync engine, installer, or deployment. It does not change application code, product behaviour, KPI logic, database schema, dependencies, configuration, or production systems.

The product behaviour that must remain shared is defined in `docs/existing-functionality-map.md`: ingestion and interpretation, customer confirmations, analysis and KPI calculations, dashboard generation and editing, reporting, permissions, tenant isolation, billing and entitlements. Delivery infrastructure must not fork or redefine those rules.

## 2. Existing runtime architecture evidenced in source

The inspected source establishes this dependency chain:

```text
Browser / HTTP client
        |
        v
Next.js application (App Router, route handlers, server runtime)
        |
        +---- proxy.ts: release gate, same-origin checks, request rate limiting
        |
        +---- Dashboard authentication and workspace authorization
        |       |
        |       +---- signed browser JWT
        |       +---- persisted Dashboard session / user / membership records
        |
        +---- existing ingestion, interpretation, analysis and dashboard services
        |       |
        |       +---- Dashboard PostgreSQL database (Prisma)
        |       +---- Dashboard storage (private local filesystem OR S3-compatible object storage)
        |       +---- separate background worker process
        |
        +---- billing, subscriptions, quotas, connectors, reports and monitoring
                |
                +---- PostgreSQL state and worker
                +---- provider APIs / email / object storage when configured
```

This is a source-level dependency diagram. It does not assert that every external provider is configured or that any live deployment has passed acceptance.

### 2.1 Application and server runtime

- `package.json` defines a Next.js application with `next dev`, `next build`, and `next start`; the build generates the Prisma client before building Next.js.
- `next.config.ts` sets the application base path to `/dashboard/app`, applies Dashboard security headers, and configures server-external packages.
- `src/proxy.ts` applies the release gate, origin/CSRF checks for cookie-authenticated mutations, and database-backed request-rate limiting.
- The app therefore is not just a static browser bundle: its route handlers, server services, authentication, authorization, release gate and database access require a server-side runtime.

**Consequence:** the hosted version and online PWA can use the existing Next.js server application. A desktop wrapper around the browser UI alone would not make the product locally executable or offline-capable.

### 2.2 Database and tenant state

- `prisma/schema.prisma` declares a PostgreSQL datasource using `DASHBOARD_DATABASE_URL`.
- `src/server/data-boundary.ts` explicitly rejects non-PostgreSQL URLs and requires a dedicated Dashboard database identity.
- `src/server/db.ts` constructs the shared Prisma client from that validated URL.
- User identities, workspaces, memberships, sessions, datasets, analysis, views, jobs, subscriptions, billing, quotas, audit and connector records are represented in the Dashboard database.
- `src/server/browser-session.ts` verifies the signed browser token, resolves the actor from Dashboard user records, and checks the persisted session row for revocation and expiry.
- `src/server/workspace-access.ts` resolves users and workspace roles through Dashboard database records.
- `src/server/rate-limit.ts` uses an atomic PostgreSQL upsert for request budgets shared across web processes.

**Consequence:** the existing runtime requires a reachable PostgreSQL database for normal authenticated operation. The schema and data-boundary do not currently provide a local SQLite/embedded-database mode. Merely changing an environment variable cannot turn the existing Prisma schema and SQL-specific services into an offline local database implementation.

### 2.3 File and object storage

- `src/server/storage.ts` exposes Dashboard-owned storage keys and supports a private local filesystem backend or the object backend.
- Local filesystem storage is rooted at `DASHBOARD_STORAGE_ROOT`, with directory, permissions, symlink, path-containment and immutable-write checks.
- `src/server/object-storage.ts` implements authenticated S3-compatible object requests using dedicated endpoint, bucket, region and credentials.
- Storage keys and database records are workspace/dataset/version scoped; the storage service is called by the existing server-side application.

**Consequence:** the current local filesystem backend means local to the server process, not local to a customer's computer. For the hosted/PWA versions it remains server-side storage. Offline desktop needs a customer-local storage implementation and a defined local data lifecycle; it cannot assume that the current server path is available on the customer's device.

### 2.4 Background processing

- `src/worker/service.ts` runs a separate worker service. It dispatches due schedules, processes account-erasure work, performs cleanup and monitoring, and repeatedly invokes the job runner.
- `src/worker/run-once.ts` recovers expired jobs, claims a leased job, checks subscription/trial entitlement, reports progress, invokes the existing job processor, and records completion or failure.
- The worker uses the same `dashboardDb` PostgreSQL client and the existing feature services.
- `scripts/releases/worker.mjs` is the release worker entry point.

**Consequence:** analysis, refresh, reports and other durable background tasks are not currently a self-contained browser-only feature. The hosted/PWA versions need the existing independently managed worker and database. Offline desktop needs a local execution mechanism for the relevant work, including durable local jobs, cancellation/retry/recovery and consistency with the existing processors. The present worker is not evidence of a customer-local offline worker.

### 2.5 Existing release/runtime packaging

- `scripts/releases/build.mjs` builds a sealed release from committed source, requires Node 22, performs dependency installation/security and isolation checks, generates Prisma and builds Next.js.
- `scripts/dashboard-release.mjs` explicitly requires Linux and Node 22.
- `scripts/releases/artifact.mjs` records release platform and architecture and validates them when verifying a release.
- `scripts/releases/host.mjs` validates server runtime configuration and manages activation/rollback of hosted releases.
- The release tooling requires a production database URL, storage configuration, public URL/origin, session secret, email configuration and other server settings.

**Consequence:** this is a Linux/Node hosted release mechanism, not a Windows/macOS desktop installer or local desktop updater. Its existing integrity, verification and rollback concepts may inform a future desktop release system, but its current output is not a desktop package.

## 3. Delivery-method dependency matrix

| Dependency | Hosted web application | Installable PWA | Offline desktop |
|---|---|---|---|
| Existing dashboard UI and product workflows | Reuse | Reuse through hosted app | Reuse where technically possible; no product fork |
| Next.js server routes and server services | Run on Averidi servers | Continue to run on Averidi servers | Not satisfied by a thin wrapper; needs a local runtime or explicit client/server boundary |
| PostgreSQL / Prisma | Central Dashboard PostgreSQL | Same central Dashboard PostgreSQL | Local database/runtime capability absent; existing schema requires PostgreSQL |
| User/session/workspace authorization | Existing central identity and DB-backed sessions | Same hosted identity/session services | Offline identity/session and authorization behaviour not established |
| Dataset and artifact storage | Server-local or configured S3-compatible storage | Same hosted storage | Customer-local storage absent; encryption, backup and recovery design required |
| Background jobs and schedules | Existing separate worker | Existing separate worker | Local worker/job execution absent; offline scheduling and restart recovery need design |
| KPI and dashboard engines | Existing services | Same hosted services | Existing engines are a reuse candidate, but their DB, storage, worker and runtime dependencies must be separated before local execution |
| Connectors and external APIs | Online, when configured and consented | Online, when configured and consented | Cannot run external calls while offline; local data work must not depend on them; reconnect behaviour needs explicit design |
| Billing/subscription/quotas | Existing central billing/entitlement services | Same hosted services | Online validation can support licensing, but offline grace/expiry policy and local enforcement are not established |
| Updates and rollback | Existing server release host | Browser/PWA assets update from hosted origin; policy not implemented here | Signed Windows/macOS package, updater, version compatibility and rollback absent |
| Installation | Server deployment and web access | Browser installability not established | Windows/macOS installers absent |
| Offline capability | Not required for customer operation | Not a full offline mode; online services remain authoritative | Required target, not implemented or verified |

## 4. Hosted application: dependencies and remaining preparation

### Existing reusable foundation

- Next.js application and App Router routes.
- Dedicated Dashboard PostgreSQL/Prisma schema and data boundary.
- Dashboard-owned authentication, sessions, workspace membership and permissions.
- Existing local/object storage abstraction.
- Separate durable worker and job lifecycle.
- Existing billing, quotas, connectors, reporting, monitoring and release controls.
- Sealed Linux/Node 22 release build, host activation and rollback tooling.

### Runtime dependencies

- Supported Linux host and Node 22 runtime for the existing release scripts.
- Dedicated PostgreSQL database and appropriately restricted runtime credentials.
- Private Dashboard storage root or configured S3-compatible object store.
- Separate worker process with the same intended database and storage configuration.
- HTTPS public origin, session secrets, email sender/provider and explicitly configured release mode.
- Reverse proxy/web routing for the configured `/dashboard/app` base path. The Next.js config comments explicitly leave website routing/proxy approval outside this repository.

### Boundary

The hosted delivery method is the closest to the existing architecture. Its remaining work is deployment-environment preparation and acceptance, not a replacement of the dashboard engines. The current source does not prove a live production host is configured or that release acceptance has passed.

## 5. PWA: additional dependencies beyond the hosted application

A PWA is an installable web experience, not a separately hosted copy of the backend and not the offline desktop application.

### Reuse

- The existing Next.js UI and server routes.
- The same central PostgreSQL, authentication, storage, worker, billing, connector and entitlement services.
- The same customer data and saved dashboards; no second customer data store is needed for ordinary online PWA use.

### Additional PWA infrastructure not established in the inspected source

- A web app manifest with correct name, icons, display mode, start URL and scope consistent with `/dashboard/app`.
- A service worker and controlled registration/update lifecycle.
- Installability assets and browser-specific install experience.
- Explicit caching policy for versioned static assets and the application shell.
- Network-first/online handling for authenticated dynamic pages and API operations.
- Safe offline fallback behaviour that does not pretend unavailable server operations succeeded.
- Update/version compatibility and stale-cache recovery tests.

No manifest or service-worker implementation was identified in the inspected conventional locations (`public/manifest.json`, `public/manifest.webmanifest`, `src/app/manifest.ts`, `src/app/sw.ts`). This is an inspection finding, not a claim that every possible filename/location in the repository was exhaustively searched.

### Security boundary

Do not cache authenticated API responses, customer datasets, exports, session-bearing responses or other private workspace data in a generic service-worker cache. Do not place session secrets or provider credentials in browser storage. PWA offline support, if added, must be limited to explicitly safe static resources and a truthful offline fallback. The authoritative customer data and business operations remain hosted.

## 6. Offline desktop: additional dependencies beyond a PWA

A desktop application that must process customer business data offline needs a local application runtime, not merely an installed browser shortcut.

### Existing reusable candidates

- Dashboard presentation and UI components, subject to a defined local/remote boundary.
- Existing ingestion, profiling, interpretation, metric and dashboard domain logic where those modules are genuinely runtime-independent.
- Existing validation rules, KPI definitions and governed dashboard contracts.
- Existing permission and entitlement concepts, subject to a secure local identity/licensing design.
- Existing release integrity concepts (sealed artifacts, digest verification and rollback), adapted to desktop packaging.

These are candidates for reuse, not proof that the current application can already run offline. A module that imports the server database, filesystem, Next.js request context, worker infrastructure or remote services cannot be treated as a standalone local engine without inspection and an explicit boundary.

### Missing or incompatible dependencies established by source

1. **Desktop shell and native packaging:** no Windows/macOS shell or installer was established by the inspected package scripts or release entry points. The existing release script expressly rejects non-Linux hosts.
2. **Local database:** Prisma datasource is PostgreSQL-only and `requireDashboardDatabaseUrl` rejects SQLite and other providers. A local database choice therefore requires a deliberate schema/runtime compatibility design, not just a different connection string.
3. **Local authentication and authorization:** the current session verifier resolves the actor and persisted session through the central Dashboard PostgreSQL database. Offline identity, local device binding, secure local session storage and revocation/reconciliation rules are not implemented.
4. **Local storage:** current filesystem storage is a server-configured root, and object storage is remote S3-compatible storage. A desktop installation needs a customer-local private data root, access controls, encryption/key management, backup/restore and safe deletion/retention behaviour.
5. **Local background processing:** the worker service relies on the central database, durable job records, leases, subscriptions and shared worker state. A local job store and local worker lifecycle are not present.
6. **Offline licensing and entitlements:** current subscription and trial checks query central subscription/workspace records. A device licence, signed entitlement cache, offline grace period, expiry behaviour, renewal and revocation policy are not established.
7. **Reconnect and synchronization:** no general local-to-cloud sync protocol, ownership model, conflict policy, version reconciliation, resumable transfer or idempotent upload protocol for locally created offline work was established in the inspected files.
8. **Desktop updates and recovery:** Windows/macOS signing, installer channels, updater, migration sequencing, rollback and recovery are absent from the Linux server release tooling.
9. **External services:** provider connectors, email, billing and other network-dependent features cannot be assumed to work while disconnected. The offline product must clearly separate local analysis from operations that require a network.

### Important database/runtime implication

The current PostgreSQL dependency is architectural, not incidental: it appears in the Prisma schema, database boundary, shared database client, browser-session checks, authorization, rate limiting and worker/job services. The existing SQL and database functions also need review before any alternative local database is selected.

Therefore, the offline desktop cannot be delivered safely by changing only the storage path, adding an Electron/Tauri wrapper, or setting a different database URL. The local runtime/database/authentication/job/storage boundaries must first be designed so existing product logic can be reused without duplicating or changing KPI/business rules.

## 7. Shared infrastructure versus delivery-specific infrastructure

### Shared product/domain layer — preserve one implementation

- Data contracts and ingestion rules.
- Data interpretation, customer confirmations and metric definitions.
- Analysis and dashboard-generation rules.
- Dashboard view models and governed visualization contracts.
- Report definitions and output semantics.
- Workspace/role/permission and subscription entitlement rules.
- Tenant ownership and audit semantics.

Where these modules currently depend on server-only facilities, the dependency should be isolated at the boundary; do not copy the business logic into a second implementation.

### Delivery/runtime adapters — separate where execution differs

- Hosted server runtime and deployment configuration.
- PWA manifest, service worker, installability and browser cache policy.
- Desktop shell, local database adapter, local storage, local authentication/licensing, local worker, sync, installers and updater.

This separation allows the same product rules to be used by each delivery method while the environment-specific adapters handle where data and execution live.

## 8. Dependencies and sequence for later implementation

The dependency order follows the current architecture and avoids building a desktop UI before its local execution foundation exists:

1. **Hosted readiness:** validate the existing Node 22/Linux release, dedicated PostgreSQL, storage, web process, worker, reverse proxy/base path, HTTPS, secrets, backups, health/readiness, activation and rollback in a non-production acceptance environment.
2. **PWA:** add manifest/installability and service-worker infrastructure against the hosted application; define safe static caching and offline fallback; verify update behaviour and ensure private API/data is never incorrectly cached.
3. **Desktop architecture decision:** before coding, choose and validate the desktop shell, local database strategy compatible with the existing PostgreSQL/Prisma/SQL usage, local storage format, local worker model, offline auth/licensing and synchronization boundaries.
4. **Desktop implementation:** build adapters and package the existing product logic; do not fork the KPI engine or customer workflows.
5. **Cross-delivery regression:** run the same product acceptance cases against hosted, PWA and desktop modes, plus delivery-specific offline, reconnect, security, update, installation and recovery tests.
6. **Production deployment:** only after all development and acceptance work is complete and the user explicitly authorizes it.

Google Workspace/Drive and Microsoft 365/OneDrive/SharePoint integrations remain separate subsequent scope, not a prerequisite for this dependency map.

## 9. Existing source evidence inspected

The dependency findings above are grounded in these files on `app-creation`:

| File | Evidence used |
|---|---|
| `package.json` | Next.js commands, Prisma build, worker entry points and existing test scripts |
| `next.config.ts` | Next.js server configuration, `/dashboard/app` base path and security headers |
| `prisma/schema.prisma` | PostgreSQL datasource and Dashboard-owned domain/session/job records |
| `src/server/data-boundary.ts` | PostgreSQL-only database guard and storage-root guard |
| `src/server/db.ts` | Central Prisma client |
| `src/server/browser-session.ts` | Signed token plus database-backed persisted sessions and revocation |
| `src/server/workspace-access.ts` | Database-backed identity and workspace authorization |
| `src/server/rate-limit.ts` | PostgreSQL-backed shared rate limiting |
| `src/server/storage.ts` | Server-local filesystem and object-backend storage abstraction |
| `src/server/object-storage.ts` | S3-compatible remote object storage |
| `src/worker/service.ts` | Separate worker process and recurring maintenance/schedule execution |
| `src/worker/run-once.ts` | Durable database job claim, lease, entitlement, processing and completion |
| `src/proxy.ts` | Server request boundary, release gate, origin checks and rate limits |
| `src/server/release-gate.ts` | Server-controlled OFF/BETA/GENERAL release modes |
| `scripts/releases/build.mjs` | Sealed Node 22 application build |
| `scripts/dashboard-release.mjs` | Linux + Node 22 release host restriction |
| `scripts/releases/artifact.mjs` | Platform-specific sealed artifact and integrity verification |
| `scripts/releases/host.mjs` | Hosted runtime configuration, activation and rollback |
| `scripts/releases/worker.mjs` | Hosted release worker entry point |
| `docs/existing-functionality-map.md` | Existing customer functionality and invariants to preserve |

## 10. Completion status and limitations

**Item 4 deliverable:** this dependency map.

**Code changes:** none. This item required architecture/dependency identification; adding runtime code before the dependency boundaries are agreed would be premature and would risk changing the existing product.

**Verification performed:** source files listed in Section 9 were fetched from the `app-creation` branch and inspected. The map distinguishes direct source evidence from capabilities not established in the inspected paths.

**Not performed:** no application build, database migration, test suite, browser acceptance, installer build or production operation was run. This is a source-backed architecture assessment, not runtime certification. The repository was accessed through GitHub; uncommitted changes on any separate local machine cannot be observed through that access.

**Next boundary:** later implementation items may build the hosted/PWA/desktop delivery infrastructure using this map. Any proposed modification to an existing application file must first identify the exact dependency, smallest necessary change, affected workflows and regression tests, and obtain the user's approval. No production deployment is authorized by this item.
