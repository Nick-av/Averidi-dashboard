# Roadmap item 42 — Performance and reliability testing

**Repository:** `Nick-av/Averidi-dashboard`  
**Branch:** `app-creation`  
**Scope:** hosted application startup, dataset upload/ingestion, analysis processing, dashboard generation, concurrent engine execution and failure recovery.

## Acceptance coverage

- `tests/performance-runtime.test.ts` runs the actual existing ingestion, analysis and widget-generation engines at 1,000, 10,000 and 50,000 rows (the existing supported maximum). It records input bytes, per-stage elapsed time, total time, RSS and generated widget count.
- The same real engine pipeline is executed concurrently for three independent 10,000-row datasets. Each result must be complete and independently valid; the combined wall-clock budget is 8 seconds and peak RSS must remain below 1 GiB.
- A malformed CSV is rejected without publishing a prepared result; a subsequent valid upload parse and analysis must succeed. The database-backed BI workflow also exercises authenticated upload, background processing, dashboard generation, cancellation/stale-run handling and source-integrity failure recovery.
- A separate hosted startup smoke test measures the built Next.js server until its health endpoint responds; the startup budget is 45 seconds.
- `npm run verify:bi` exercises the authenticated upload API, worker processing, analysis confirmation, dashboard generation/editing, report generation, browser startup/readiness and failure/retry scenarios against an isolated PostgreSQL database.
- The existing seeded 100k/1m/10m CSV generator and streaming reader remain a separate file-generation/stream-I/O stress check. They are not presented as dashboard-engine measurements.

## Execution

Run `npm run verify:performance` for the direct engine benchmark and generator/stream-I/O stress check. The `.github/workflows/performance-reliability.yml` workflow additionally builds the hosted app and runs the end-to-end BI acceptance suite using isolated PostgreSQL 17 and private local storage. CI retains the generated performance report for 30 days.

## Acceptance requirements

- Every supported-size ingestion, analysis and dashboard-generation case completes without an exception, invalid result, missing widget output or process memory exhaustion.
- Concurrent runs return three complete, independent results without cross-run data contamination.
- Malformed input fails closed; a valid retry succeeds.
- The authenticated upload/worker/dashboard workflow, application startup/readiness and existing worker failure/recovery checks pass.
- Measurements are retained by CI so repeat runs can be compared on the same runner class. The current suite records measurements; hard latency regression budgets are intentionally not fabricated before a stable runner baseline has been collected. Once baseline evidence is available, budgets must be derived from measured p50/p95 values and reviewed before being enforced.
  
## Existing product boundaries

The current ingestion implementation supports up to 50,000 rows per dataset version and the configured file-size limit. This item tests the real engine within its existing supported contract; it does not change row/file limits, engine behaviour, database schema, customer-facing functionality, KPI logic, billing, roles or subscription entitlements. The 100k/1m/10m synthetic stress cases test only CSV generation and streaming reads, not dashboard processing.

## Change boundary

This item adds performance tests, a CI workflow and documentation. No production deployment is performed. Any future application-engine change needed to improve measured performance must be proposed with exact file paths, dependencies and impact for approval before editing.
