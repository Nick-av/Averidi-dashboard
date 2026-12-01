# Desktop local runtime — implementation-plan item 27

This package separates the desktop application's trusted local runtime from the Electron renderer. It reuses the existing Dashboard application and does not copy or reimplement business logic.

## Runtime dependency separation

| Existing dependency | Desktop runtime equivalent | Boundary |
| --- | --- | --- |
| Next.js App Router application and server-side API routes | Existing application started by the separately bundled Node.js 22 runtime | Same application, routes, Prisma client and domain engines; no second business-logic implementation |
| PostgreSQL database | Per-user bundled PostgreSQL cluster selected in Item 25 | Loopback-only listener, authenticated connection, existing PostgreSQL schema and migrations |
| Dashboard file/object storage | Per-user local filesystem store selected in Item 26 | Existing storage abstraction with the local backend; no dependency on hosted S3/R2 for local data |
| Native analytics and document libraries | Existing Node.js application dependencies, installed/bundled for each target OS and CPU | DuckDB, Prisma, Sharp, Resvg and spreadsheet dependencies must load in the Node 22 runtime for each supported target |
| Worker and scheduled jobs | Existing `src/worker/service.ts` started by the local Node 22 worker launcher | Runs against the customer-local PostgreSQL database; existing queue leases, job processors, report/dashboard schedules and maintenance tasks are reused unchanged |
| Resend, Stripe, PayPal and remote connectors | Existing providers when online; explicit unavailable state when offline | External services, not local runtime dependencies; no fake local payment, email or connector success |
| Hosted reverse proxy, TLS termination and release supervisor | Local desktop-origin and local process lifecycle, integrated with Electron later | Current hosted release supervisor is Linux/server-specific and is not reused as a desktop supervisor |

## Local application server

The dashboard-server launcher invokes the repository's existing Next.js CLI using a separately bundled Node.js 22 executable. It verifies the Node major version, confirms the Next.js entry point is inside the application directory, validates that PostgreSQL is authenticated and loopback-only, requires the local filesystem storage backend, starts the server with an explicit environment and no shell, binds the server to 127.0.0.1 only, and waits for the existing readiness endpoint under the application's configured base path.

The launcher deliberately does not use Electron's embedded Node runtime for the Dashboard's native dependencies. The application runtime and Electron shell remain separate processes.

## Process boundary

The service supervisor starts a child process using an explicit absolute executable, arguments, working directory and environment. It never invokes a shell and never inherits the parent environment implicitly. It waits for a readiness endpoint restricted to loopback HTTP, detects early process exit, supports abort-triggered shutdown and escalates to forced termination after a bounded grace period.

The caller must construct the environment from trusted desktop configuration and supply only the secrets required by that service. Database URLs, session secrets, filesystem paths and provider credentials must never be sent to the renderer or stored in browser storage. Environment injection variables such as NODE_OPTIONS, NODE_PATH, LD_PRELOAD and DYLD_INSERT_LIBRARIES are rejected.

## Existing application compatibility constraints

- The Dashboard database boundary requires a PostgreSQL URL; do not relax it to accept SQLite or an unrelated database.
- The local PostgreSQL URL must use loopback, authenticated credentials and a database name dedicated to the desktop Dashboard.
- DASHBOARD_STORAGE_BACKEND=local and DASHBOARD_STORAGE_ROOT must point to the customer-local data directory selected in Item 26.
- The application server must bind to loopback only. It must not listen on LAN interfaces.
- The current readiness route includes worker readiness when `DASHBOARD_WORKER_ENABLED=true`; the desktop runtime must start the local worker first and only then declare the full application ready.
- src/server/request-origin.ts currently requires HTTPS for a configured public origin in production. The final desktop origin/TLS arrangement must be validated in Item 29; this item does not weaken existing origin/CSRF checks.
- Local account/session key lifecycle belongs to Item 30. Do not invent a persistent signing secret or silently reuse hosted credentials here.
- Billing, email delivery and remote integrations require network access. Offline operation must report these actions unavailable rather than queueing irreversible actions or claiming success.

## Deliberate scope boundary

Implemented here: a reusable process supervisor, Node 22 Next.js and worker launchers, local PostgreSQL/filesystem dependency validation, dependency mapping and cross-platform regression tests. The worker launcher runs the existing worker service as a separate supervised process, exposes a loopback-only readiness endpoint only after its initial database heartbeat, and stops it through the worker's existing graceful-abort path. Scheduled dashboard and report jobs continue to be dispatched by the existing worker against the local database; no remote Averidi worker or hosted queue is required.

Not implemented here: Electron integration/orchestration, starting the local PostgreSQL cluster, customer data-directory creation, local HTTPS/origin setup, local authentication, licensing, backup, installers or production packaging. The worker launcher is implemented but is not yet started automatically by Electron; that wiring belongs to Item 29. Those belong to Items 25–38. The process supervisor and launcher are isolated so the Electron main process can wire them in Item 29 without modifying dashboard domain logic.

## Verification

Run:

    node --test desktop/runtime/tests/*.test.mjs

Tests exercise real child-process startup/readiness/shutdown, Node 22 enforcement, Next.js entry-point validation, early process exit, loopback-only health-check enforcement and environment isolation. They do not claim that the complete Dashboard server has already been packaged or launched on Windows/macOS.
