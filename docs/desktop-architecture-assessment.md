# Desktop architecture assessment — implementation-plan item 23

**Repository:** `Nick-av/Averidi-dashboard`  
**Branch:** `app-creation`  
**Assessed revision:** `792db23c82294eb7f38856c6704439a081be4db6`  
**Scope:** inspect the existing Next.js application, PostgreSQL/Prisma data model, authentication and sessions, worker processes, and server-side storage to identify what prevents the hosted application from operating independently on a customer's Windows or macOS computer.

## 1. Assessment result

The current Dashboard is an independently owned **server-side Next.js application**, not a self-contained desktop application. Its business and analytics engines are substantially reusable, but its application runtime is not currently independent of a network-accessible PostgreSQL service and a separately running worker process.

The principal blockers are:

1. The Prisma datasource and database boundary require PostgreSQL; there is no supported embedded/local database adapter.
2. The web application and worker both use the same database-backed application state, queue, leases, schedules, sessions and coordination mechanisms.
3. Customer file storage can use a local filesystem, but the current storage implementation has not been verified for Windows/macOS desktop data-directory semantics and still needs explicit local-path configuration.
4. Authentication and authorization depend on persistent Dashboard database records and a server-issued session secret. There is no desktop-specific local identity, credential/key lifecycle or licensing implementation.
5. The current production build and process supervision target a Node.js 22 Linux server. There is no Windows/macOS desktop shell, installer, signing, updater or desktop process lifecycle.
6. Several integrations intentionally make outbound network requests. Those capabilities cannot operate while disconnected unless separately adapted; the present product does not provide an offline integration runtime.
7. Native/runtime dependencies need per-platform packaging and verification. No Windows/macOS runtime artifact is present.

**Conclusion:** simply wrapping the existing hosted URL in a desktop window would not satisfy the offline desktop requirement. A desktop release must run the application server, data layer, storage and background processing locally, with a defined offline authentication model. This assessment does not select the desktop framework or local database; those are later items.

## 2. Existing application and runtime

### 2.1 Next.js application

Evidence inspected:

- `package.json`: Next.js application with `next dev`, `next build` and `next start` scripts; Node 22 is required by the release builder and the `.nvmrc` runtime pin.
- `next.config.ts`: `basePath: "/dashboard/app"`; the production URL and proxy contract are designed around the hosted Averidi domain.
- `src/app/api/**/route.ts`: server-side route handlers provide authentication, workspace operations, uploads, data processing requests, reports, billing and integration callbacks.
- `scripts/releases/build.mjs`: creates a verified server release for Node 22, builds Next.js and packages server assets; it does not produce a desktop application bundle.

The application is not a static-export frontend. Its routes import server-only modules and require a Node server, configured secrets, database and storage. A desktop distribution therefore needs a local server/runtime lifecycle in addition to a native shell. The existing App Router UI and server-side domain modules are candidates for reuse; the hosted listener and public-origin assumptions need an explicit local-origin arrangement.

### 2.2 Application process and dependencies

`src/server/db.ts` creates the shared Prisma client using `DASHBOARD_DATABASE_URL`. The client is imported by authentication, workspace authorization, request limits, data services and worker code. The app does not have a replaceable database interface today: application modules import the singleton `dashboardDb` directly.

`src/server/data-boundary.ts` explicitly rejects non-PostgreSQL connection URLs and shared/known other-product database names. This is an intentional isolation boundary, not a configuration setting that can be switched to SQLite.

## 3. PostgreSQL and Prisma dependency

### 3.1 Schema and migration footprint

At the assessed revision:

- `prisma/schema.prisma` declares `provider = "postgresql"`.
- The Prisma schema contains **72 models and 3 PostgreSQL enums**.
- The repository contains **47 ordered SQL migrations**.
- The schema uses PostgreSQL-specific or provider-specific types and features, including `JSONB`, `TEXT[]`, native enums, `DECIMAL` precision, `CHAR(3)`, and database-generated UTC timestamp expressions.
- Tenant boundaries rely on compound foreign keys, unique constraints and transactional updates across related records.

This is a mature relational data model, not a small local settings database. A desktop database change must preserve migration semantics, precision, uniqueness, foreign-key isolation and transactional publication. Copying only a subset of tables would not preserve the existing Dashboard workflows.

### 3.2 PostgreSQL-specific operations

Inspected runtime code includes:

- `src/worker/queue.ts`: `pg_advisory_xact_lock(hashtextextended(...))` for idempotent enqueue coordination.
- `src/server/local-credentials.ts`: PostgreSQL advisory transaction locking for request-rate counters.
- `src/worker/job-claim.ts`: raw PostgreSQL `FOR UPDATE SKIP LOCKED` job claims and atomic lease updates.
- Multiple Prisma transactions rely on database-level atomicity for session rotation, tenant-scoped writes, job publication and storage lifecycle operations.

These are not portable SQL abstractions. An embedded/local database must provide equivalent locking, concurrency, transactional guarantees and recovery behaviour, or the affected operations need carefully designed local equivalents. No such adapter currently exists.

### 3.3 Desktop impact

The current app cannot run with only a local folder and Node process. It requires a PostgreSQL service reachable through `DASHBOARD_DATABASE_URL`. PostgreSQL is used for customer identity, sessions, workspaces, datasets, semantic confirmations, dashboards, analysis, subscriptions, jobs, schedules, audit history, connector state and references to stored artifacts.

The local database technology and packaging method are intentionally deferred to Item 25. This assessment does not assume SQLite, embedded PostgreSQL or any other database will be suitable.

## 4. Authentication, sessions and authorization

Evidence inspected:

- `src/server/auth-boundary.ts`: request identity is verified from the Dashboard session cookie; no bearer-token fallback.
- `src/server/browser-session.ts`: signs HS256 sessions with `DASHBOARD_SESSION_SECRET`, persists each session in PostgreSQL, checks revocation/expiry and atomically rotates sessions.
- `src/server/session-cookie.ts`: uses a Secure, HttpOnly, SameSite=Lax cookie scoped to `/dashboard/app`.
- `src/server/local-credentials.ts`: local password hashes use Node's scrypt; verification and password-reset/verification token records still depend on the database.
- `src/server/workspace-access.ts`: resolves a verified actor from database records and checks workspace membership and role for protected operations.

The existing authentication code is Dashboard-owned and does not depend on the Averidi website's user database. However, it is still a hosted-style browser session architecture: the cookie, server signing secret, persisted session row and workspace membership must all be available to the local app.

There is no desktop-specific account bootstrap, local key protection, OS-user binding, local multi-user policy, offline licensing or recovery flow. These are separate design/implementation requirements; changing authentication in this assessment would be premature and could weaken the existing security boundary.

## 5. Background worker and processing

### 5.1 Existing worker architecture

The worker is already a separate Node.js process, which is a useful separation for desktop execution. Evidence inspected:

- `src/worker/service.ts`: long-running poll loop, maintenance tasks, schedule dispatch, session cleanup, heartbeat and graceful shutdown.
- `src/worker/run-once.ts`: job claim, deadline, cancellation, lease renewal, processing and durable completion.
- `src/worker/queue.ts`: durable enqueue, idempotency, schedules and report schedule dispatch.
- `src/worker/job-claim.ts`: PostgreSQL row locks, leases, retry/backoff and crash recovery.
- `src/worker/processors.ts`: registers the implemented job processors.
- `scripts/releases/worker.mjs`: release supervisor entry point for the separate worker process.

The worker is not an in-memory helper that can be omitted. It performs ingestion/profiling, validation, transformations, analysis, dashboard generation, source refresh, alert evaluation, report generation/delivery and data cleanup. Job state, retries, idempotency, cancellation and publication receipts are persisted in PostgreSQL.

### 5.2 Desktop impact

A desktop build must start, monitor and stop the local worker alongside the local web application. It must preserve the existing processing handlers and business rules while providing local durable queue/lease semantics. The current worker cannot start without the PostgreSQL-backed `dashboardDb`.

The hosted heartbeat/readiness contract is designed for a server-managed worker. A local desktop supervisor will need a local lifecycle and diagnostics contract; it must not accidentally require the hosted release supervisor or a remote worker heartbeat for ordinary offline use.

## 6. File storage and data processing

### 6.1 Storage abstraction

Evidence inspected:

- `src/server/storage.ts`: supports a private local filesystem backend and an S3-compatible object backend.
- `src/server/object-storage.ts`: signs HTTPS S3-compatible requests and uses immutable writes and bounded reads.
- `src/server/workspace-storage.ts`: authorizes workspace-scoped read/write operations before accessing objects.
- `src/engines/columnar/engine.ts`: creates private temporary directories, writes Parquet frames, uses DuckDB in-process, and stores immutable processed artifacts through the existing storage abstraction.
- `src/engines/ingestion/ingest.ts`: parses CSV and JSON data and XLSX workbooks using the Dashboard-owned ingestion code.

The local filesystem backend is a useful starting point for desktop storage. It already enforces a configured private root, validates workspace-scoped keys, avoids symlink traversal and uses immutable file writes. The object backend requires an HTTPS service and therefore is not an offline storage option.

### 6.2 Platform gaps to verify

The filesystem code uses Node filesystem APIs and POSIX-style permission/mode checks, including private directory modes, `O_NOFOLLOW`, hard-link creation and symlink checks. The code has not been demonstrated against Windows filesystem semantics or a macOS application-managed data directory.

The desktop version must define a stable per-user application data location, permissions, backup/export location, migration behaviour and protection against users selecting the application install directory or a shared/public folder. Those decisions belong to Items 25–26 and subsequent implementation/testing, not this assessment.

### 6.3 Reusable local processing

The core ingestion, semantic confirmation, metric calculation, dashboard generation, visualization and report logic is implemented in Dashboard-owned TypeScript modules. The columnar engine uses an in-process DuckDB instance and Parquet artifacts, so it is not inherently dependent on a remote analytics service. It still depends on the database for durable metadata/transactions and the storage abstraction for source and result files.

This separation is promising for offline processing, but it does not make the complete application offline-ready by itself.

## 7. External services and online-only capabilities

The current source makes direct outbound HTTPS requests for several provider operations:

- Billing: Stripe and PayPal APIs and signed webhook flows under `src/features/billing/**`.
- Connectors: OAuth authorization/token exchange and remote data APIs under `src/features/connectors/**`.
- Email: Resend delivery from `src/server/local-credentials.ts`.
- Object storage: S3-compatible object endpoint in `src/server/object-storage.ts`.

These are external services, not local runtime components. They cannot be assumed available when a customer's computer is offline. Ordinary offline dashboard access and local processing must be separated from provider-dependent actions. The desktop design must define which operations are disabled offline, which can be safely deferred, and which require an active connection. It must not queue/replay financial or other unsafe mutations without a separately designed idempotent workflow.

No online provider is configured or called as part of this assessment. This report does not change existing hosted billing or connector behaviour.

## 8. Native and platform-specific runtime dependencies

The application currently includes native or platform-sensitive packages:

| Dependency | Current role | Desktop packaging consideration |
| --- | --- | --- |
| `@duckdb/node-api` 1.4.5-r.1 | In-process analytical/columnar processing | Native DuckDB bindings must be available for each supported OS/CPU architecture |
| `sharp` 0.35.5 | Image processing | Platform-specific native binary must be included and verified |
| `@resvg/resvg-js` 2.6.2 | SVG rendering | Platform-specific native binary must be included and verified |
| `@prisma/client` / Prisma 6.19.3 | PostgreSQL ORM and generated runtime | Generated client/query engine must match the packaged runtime and target platform |
| `exceljs-hardened` 5.1.0 | Spreadsheet ingestion | Must be included in the local server runtime and tested with real workbooks |
| Next.js 16.4.6, React 19 | Application server and UI | Requires a supported local Node/server or equivalent packaged runtime |

The current release builder is explicitly Node 22 and Linux-server oriented. No checked-in Electron, Tauri, Neutralino, Wails, Capacitor or other desktop shell configuration, platform installer, code-signing configuration or update package was found in the assessed repository tree.

The presence of native dependencies does not prove they cannot run on Windows or macOS. It means target-specific installation, build, startup, file access and application packaging must be verified before a desktop technology is accepted.

## 9. Current architecture versus desktop requirements

| Existing component | Current state | Desktop requirement / blocker |
| --- | --- | --- |
| Dashboard UI and business logic | Existing Next.js App Router application and shared domain engines | Reuse; run locally with an appropriate local server/runtime |
| Database | PostgreSQL-only Prisma client and 47 PostgreSQL migrations | Local database architecture and migration compatibility must be solved |
| Authentication | Database-backed local Dashboard accounts and signed browser sessions | Local session/key lifecycle and offline account access must be designed |
| Workspace authorization | Database-backed memberships and roles | Preserve the same rules against local durable records |
| Worker | Separate Node process; PostgreSQL durable queue, locks, leases and heartbeat | Local supervisor plus equivalent durable local queue semantics |
| File storage | Private filesystem or remote S3-compatible object store | Use customer-local storage for offline mode; verify Windows/macOS filesystem behaviour |
| Analytics | TypeScript engines plus in-process DuckDB/Parquet | Reuse engines; ensure local persistence and native binaries work |
| Billing/connectors/email | Outbound provider APIs | Clearly identify online-only actions and safe offline behaviour |
| Release build | Node 22 Linux server release | Separate Windows/macOS packaging, signing, upgrades and uninstall |
| Licensing/updates | No desktop implementation found | Design and implement separately; not supplied by hosted release tooling |

## 10. Reusable assets and non-reusable assumptions

### Reuse candidates

- Existing Next.js pages and components, subject to local-origin and server-runtime compatibility.
- Dashboard-owned ingestion, semantic understanding, metric calculations, analysis, generation, visualization and report logic.
- Existing Prisma domain model as the starting point for data-model compatibility analysis.
- Existing workspace roles, entitlements and tenant-bound data relationships as business/security rules to preserve.
- Existing worker processors and job payload contracts.
- Existing local filesystem storage abstraction as a starting point, subject to platform-specific verification.

### Hosted assumptions that cannot be carried over unchanged

- A separately provisioned PostgreSQL server at `DASHBOARD_DATABASE_URL`.
- A hosted process supervisor and remote worker heartbeat/readiness contract.
- Public-domain base path and reverse-proxy origin assumptions.
- A hosted browser cookie and long-lived server signing secret with no desktop key-management design.
- S3 object storage as the primary file store.
- Availability of Resend, Stripe, PayPal and remote connector APIs.
- Linux-only release artifact generation.

## 11. Decisions deliberately deferred

This assessment does **not** select or implement:

- Desktop framework or packaging technology — Item 24.
- Local database technology, Prisma compatibility strategy or migration design — Item 25.
- Desktop data-directory and local storage architecture — Item 26.
- Local runtime dependency separation — Item 27.
- Local worker/scheduler implementation — Item 28.
- Desktop shell — Item 29.
- Desktop authentication — Item 30.
- Offline licensing — Item 31.
- Online update mechanism — Item 32.
- Backup/recovery implementation — Item 33.
- Installers and signing — Item 34.

No SQLite, embedded PostgreSQL, Electron, Tauri or other option is recommended or rejected by this assessment. Those choices require their own comparison and proof of concept, with database compatibility and the complete offline requirement treated as acceptance constraints.

## 12. Completion and verification boundary

**Completed:** source-based examination of the Next.js runtime, Prisma schema and migrations, database access and PostgreSQL-specific operations, session/authentication flow, workspace authorization, worker queue/process lifecycle, storage adapters, ingestion/columnar processing, external provider calls, native dependencies and release packaging. The concrete blockers and reusable components are recorded above.

**Not claimed:** Windows/macOS execution, database migration compatibility, local worker operation, native binary compatibility, offline acceptance, performance, installer behaviour or a working desktop proof of concept. No application code, database schema, dependencies, customer workflows, KPI calculations, billing rules or permissions were changed for this assessment. No tests or builds were run because this item is a source architecture assessment; runtime proof and technology selection are later plan items.

**No staging or production resources were accessed or changed.**
