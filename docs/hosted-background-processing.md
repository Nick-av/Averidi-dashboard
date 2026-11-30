# Hosted background processing — implementation-plan item 10

**Repository:** `Nick-av/Averidi-dashboard`  
**Branch:** `app-creation`  
**Scope:** hosted worker operation, durable job queue, scheduled work, retries and failure recovery.

## 1. Existing system and implementation decision

The Dashboard already has a dedicated Node.js worker and durable PostgreSQL-backed job system. The hosted design reuses these components; it does not introduce Redis, a second queue, a second scheduler, a duplicate worker implementation or changes to dashboard business logic.

The web application and worker are separate Node processes built from the same verified release artifact and run with the same restricted Dashboard runtime identity. The worker is started and supervised by the existing Dashboard release supervisor. It is not started inside a Next.js request process and does not use the website or Analyst runtime.

The release supervisor:

1. Validates the release artifact and database schema.
2. Runs database and storage preflight checks.
3. Starts the worker as a separate child process.
4. Waits for the worker's explicit IPC readiness message.
5. Starts the web process only after worker startup succeeds.
6. Requires repeated application readiness responses confirming database, worker and storage health.
7. Monitors both child processes. Loss of either process marks the release unhealthy and stops the paired processes; the supervisor does not leave a web-only release serving traffic.
8. Stops the worker and web process during activation, rollback or supervisor shutdown.

The hosted runtime forces `DASHBOARD_WORKER_ENABLED=true` for its supervised worker. Standalone development remains disabled by default. Do not run a second manually started worker alongside the supervised production worker unless a separately reviewed scaling configuration explicitly requires it.

## 2. Durable queue and job lifecycle

PostgreSQL is the durable queue store. Enqueue operations validate the job kind and strict payload schema, verify workspace/resource scope, and use a transaction-scoped advisory lock with a workspace/idempotency-key pair. Repeating the same request is idempotent; reusing the key for a different payload is rejected.

Workers claim jobs using PostgreSQL `FOR UPDATE SKIP LOCKED` and an atomic update. Each claim receives a unique lease token and expiry. The token fences progress, publication and acknowledgement so a stale worker cannot complete or overwrite another worker's attempt.

The worker registry in `src/worker/contracts.ts` is the authoritative list of supported job kinds and payload schemas. The processors in `src/worker/processors.ts` and `src/worker/handlers/` perform the actual work. Do not add a second job registry or accept arbitrary job payloads.

Current safeguards include:

- Workspace ownership and resource relationship validation before enqueue and before scheduled dispatch.
- Request-side role, permission, entitlement and same-origin checks.
- Strict, bounded payload schemas.
- Per-workspace idempotency keys.
- Atomic multi-process claims and lease ownership.
- Monotonic progress updates, cancellation checks and attempt deadlines.
- Publication receipts committed with business results, allowing recovery after a crash between publication and queue acknowledgement without repeating committed effects.
- Safe diagnostic codes rather than raw job payloads, credentials or exception details in operational logs.

The worker executes one active job at a time per process. Additional worker processes can safely coordinate through the database queue, but the current hosted release supervisor launches one worker child per application release. Do not scale worker count or introduce concurrency settings without measuring database/storage capacity and reviewing per-job resource limits.

## 3. Hosted worker configuration and readiness

The worker uses the same private runtime configuration as the hosted web process. In particular:

- `DASHBOARD_DATABASE_URL`: restricted Dashboard runtime database identity.
- `DASHBOARD_STORAGE_BACKEND` and its corresponding private local or S3-compatible settings: Dashboard-owned storage only.
- `DASHBOARD_WORKER_ENABLED=true`: set by the release supervisor for the hosted runtime.
- `DASHBOARD_WORKER_POLL_MS`: 100–60,000 ms; default 1,000 ms.
- `DASHBOARD_WORKER_JOB_TIMEOUT_MS`: 1,000–1,800,000 ms; default 600,000 ms.

The worker writes a versioned database heartbeat every 10 seconds. Its heartbeat advertises the capabilities actually loaded by that process. Health requires a non-stopping, version-2 heartbeat seen within the last 30 seconds with all capabilities required by the configured runtime. A process that exists but has a stale heartbeat or incomplete capability set is not healthy.

The release supervisor waits for the worker readiness IPC message before starting Next.js. The application's readiness endpoint additionally checks database, worker and storage health. The standalone `npm run worker:health` command checks the database heartbeat and capability set.

External integrations, billing, admin bridge and data connectors remain governed by their existing release feature flags and their own acceptance gates. Starting the worker does not itself activate those features.

## 4. Scheduled processing

The worker is also the application scheduler. It dispatches due generic dashboard schedules and report schedules from PostgreSQL as part of its normal service loop. No separate cron process is required for these application schedules.

- Schedule definitions and next-run timestamps are persisted in the Dashboard database.
- Schedule creation validates supported job payloads, workspace resource scope and configured admission controls.
- Dispatch uses a transaction to advance the due timestamp and enqueue a deterministic occurrence key. Concurrent dispatchers cannot enqueue the same occurrence twice.
- Missed intervals coalesce to the next interval rather than creating an unbounded catch-up backlog.
- Each dispatch pass is bounded to 100 due generic schedules and 100 due report schedules.
- Generic schedule intervals are constrained to 60 seconds through 30 days.
- Report schedules validate current workspace-member recipients before queuing report generation.
- Permanently invalid schedules are disabled and receive a safe `lastErrorCode`; transient database failures do not silently advance the schedule.

Other worker-managed maintenance includes source-monitoring sweeps, optional account-erasure reconciliation, optional query-cache cleanup, authentication-session cleanup and observation-bucket retention. Optional capabilities are advertised only when enabled and operational.

The separate database-and-storage backup schedule is covered by implementation-plan item 9. It is intentionally not treated as an application job schedule: its existing backup runner stops the worker during the coordinated backup window and restarts it afterwards.

## 5. Retry, timeout and failure recovery

The queue applies bounded retries:

- Maximum attempts: 3.
- Base retry delay: 30 seconds, doubling per attempt (30 seconds, then 60 seconds); the implementation caps exponential delay at one hour.
- Provider-requested retry delays are bounded and combined with the normal backoff.
- Known permanent validation, authorization, unavailable-resource and unsupported-operation errors are terminal rather than repeatedly retried.
- Unexpected errors are reduced to safe error codes; raw error strings are not exposed to customers.

Each job has a configurable absolute execution deadline (default 10 minutes, maximum 30 minutes). A watchdog checks cancellation and lease ownership and renews the lease during long-running work. The worker checks cancellation/lease state during execution and before publication. A cancellation request cannot claim to undo a result whose publication has already committed.

The lease duration is five minutes. The worker renews an active lease during execution; the recovery path scans expired running jobs and safely returns eligible uncommitted work to the queue, marks exhausted/cancelled work terminal, and recognizes already committed publication receipts. Stale lease tokens cannot publish or acknowledge work.

On SIGTERM/SIGINT the worker stops claiming new jobs, signals the active attempt, flushes observations, and writes a stopping heartbeat. Uncommitted interrupted jobs remain recoverable through lease expiry. The release supervisor stops the worker and web process together; the example systemd unit uses control-group process management and restarts the supervisor after an unexpected failure.

A worker iteration failure is logged with a bounded event and worker identifier, then the loop waits for the configured poll interval and continues unless shutdown has been requested. Job-specific failure state and safe error codes remain in the durable job record. A worker that cannot maintain its heartbeat or database connection fails readiness rather than silently presenting as healthy.

## 6. Hosted process management

Use the existing release supervisor as the single owner of the web and worker child processes. The existing example is `infrastructure/releases/averidi-dashboard.service.example`; it is an example for review, not an installed service.

The host setup must provide:

- A dedicated unprivileged Dashboard OS user and group.
- A private host root and runtime configuration with the documented restrictive ownership/modes.
- A persistent Dashboard database and Dashboard-owned storage.
- A compatible Node 22 runtime and the verified release artifact.
- A process manager (the supplied example is systemd) configured to restart the supervisor on failure and stop its whole process group.
- Loopback-only application and supervisor control listeners; public ingress is handled separately by the approved HTTPS reverse proxy.
- Log collection for supervisor/system service output and application structured diagnostics, with access restricted to operators.

Do not create a separate systemd worker unit that bypasses the release supervisor. Do not start the worker manually in production. The supervisor must be able to stop, start and verify the worker as part of one release transition.

## 7. Development verification and hosted acceptance

Run worker verification only against the dedicated disposable development database and separate test storage. The following commands are already present:

```sh
npm run db:validate
npm run db:deploy
npm run db:generate
npm run test:worker-config
npm run test:worker-retry
npm run verify:worker
npm run worker:health
```

`verify:worker` runs the worker handler, independent-process recovery, worker lifecycle, database integration and TypeScript checks. `worker:health` is a live database-heartbeat check and must be run only when the intended disposable worker is running.

The existing tests cover actual handlers, idempotency, workspace boundaries, schedule dispatch, retry backoff, safe failure codes, cancellation, graceful shutdown, process-loss recovery, stale-token rejection and worker/database integration. The existing `docs/item7-worker-acceptance.md` records prior native PostgreSQL 17 and Chromium acceptance evidence. That historical evidence is useful but is not a new execution of the current branch or a hosted-provider certification.

Before hosted customer activation, repeat the worker verification against a production-equivalent staging database and storage; activate the staged release through the release supervisor; verify the worker heartbeat and advertised capabilities; confirm the readiness endpoint remains healthy; enqueue representative supported jobs; verify scheduled occurrences dispatch once; induce a controlled transient failure and confirm bounded retry; stop/restart the worker and verify lease recovery; and inspect logs for safe diagnostics without customer payloads or secrets. Record the results with the staged release revision.

## 8. Completion boundary

**Completed in development:** the existing durable PostgreSQL queue, worker process, registered processors, persisted schedules, retry/backoff, leases, cancellation, timeout, crash recovery, publication receipts, heartbeats, readiness integration and release-supervisor process management have been inspected and documented as the hosted operating model. Existing code and tests are reused; this item adds no duplicate infrastructure.

**Reserved for hosting/staging acceptance:** installation and configuration of the host process manager, real host runtime and private environment, database/storage connectivity, worker service startup under the actual OS identity, live heartbeat/readiness verification, real scheduled execution and controlled failure/recovery drills.

No existing application source, Prisma schema, dependencies, job semantics, retry policy, permissions, billing rules or customer workflows are changed by this documentation-only implementation. No production service is installed, restarted or deployed by this commit.
