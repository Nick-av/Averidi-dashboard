# Operational infrastructure readiness — implementation-plan item 13

**Repository:** `Nick-av/Averidi-dashboard`  
**Branch:** `dashboard_apps`  
**Scope:** operational logging, error reporting, monitoring, health checks, backups and recovery procedures for the hosted application.

## 1. Implementation decision

The repository already contains the core operational mechanisms required by this item:

- Structured, privacy-filtered application diagnostics and request/job duration aggregation.
- Separate liveness and dependency-readiness endpoints.
- An independent operational monitor with application, database, storage, worker, job, request, payment, authentication and infrastructure signals.
- Durable alert state, retries, incident grouping, recovery notifications and an optional separate-host dead-man watchdog.
- Encrypted coordinated PostgreSQL and file-storage backup, retention and isolated restore tooling.

This item documents how those existing components fit together and what must be provisioned and proven in hosted staging. It does not add another monitoring agent, logging framework, backup implementation or alerting service.

**No monitor, scheduler, alert sink, backup destination, external watchdog or production service is installed or activated by this documentation.** The example configuration and historical test coverage do not establish operational readiness of a real hosted environment.

## 2. Operational health endpoints

The application exposes two distinct endpoints. Keep their semantics separate.

| Endpoint | Purpose | Expected response |
|---|---|---|
| `GET /dashboard/app/api/health` | Liveness: confirms the Next.js process is responding | HTTP 200, `live: true`; no dependency claims |
| `GET /dashboard/app/api/health/ready` | Readiness: confirms required dependencies/configuration are available | HTTP 200 when ready; HTTP 503 otherwise |

The readiness response identifies the product and release mode and reports four dependency checks:

- `database`: Dashboard database connection succeeds.
- `storage`: configured local or object-storage configuration is valid.
- `worker`: when enabled, a fresh compatible worker heartbeat exists and includes required capabilities.
- `billing`: billing configuration is valid when billing is enabled.

The aggregate `ready` result also requires valid release configuration and related runtime settings. Readiness does not certify customer journeys, actual object-store write durability, backup completion, provider webhook delivery, alert delivery or disaster recovery. The independent monitor performs additional storage/database/worker probes.

Both endpoints are dynamic and return `Cache-Control: no-store`. Liveness should be used to determine whether the process itself is alive; readiness should be used to decide whether it should receive application traffic. Do not make a process restart the automatic response to every readiness failure: database or object-storage outages may be external dependencies, and restart loops do not repair them.

## 3. Logging and error reporting

### 3.1 Existing structured diagnostics

The application has a privacy-filtered structured diagnostic format in `src/features/observability/contracts.ts`. It emits a fixed product identifier, event type, timestamp and allowlisted metadata such as route, result class, bounded duration, job kind, safe error code and a validated correlation ID.

Request instrumentation in `src/features/observability/metrics.ts` records server request route/result/duration observations. Request paths are normalized against a fixed route allowlist; unknown paths become `OTHER`. Job kinds and result classes are similarly constrained.

The instrumentation aggregates observations in memory into one-minute buckets and persists them to `DashboardObservationBucket`. It bounds pending in-memory cardinality. The operational snapshot reads up to 1,000 buckets from the last hour and reports whether the result was limited.

The current diagnostics deliberately do not capture request bodies, query strings, arbitrary URLs, headers, cookies, authorization tokens, raw exceptions, uploaded source data or customer/workspace identifiers in observation buckets. Do not add those fields to logs or alert payloads.

### 3.2 What this does and does not provide

This is structured application diagnostics and aggregate observability, not a fully provisioned centralized log-management or commercial error-reporting service.

The repository does not, by itself, establish:
- A centralized log collector, searchable retention store or off-host log archive.
- An external error-reporting/SaaS account or alert destination.
- A customer-visible trace explorer or general-purpose distributed tracing backend.
- A guaranteed durable queue for every diagnostic event; the observation implementation has bounded in-memory aggregation before database flush.
- An operator paging rota or confirmed delivery to a named responder.

For hosting, direct service stdout/stderr to the host's protected service journal or an approved log collector. Configure access controls, rotation/retention, disk limits, clock synchronization and restricted operator access. Export only approved structured events to any off-host destination. Keep secrets and customer data out of logs; never log environment files, database URLs, session cookies, bearer tokens, payment secrets, raw webhook bodies or uploaded records.

Before selecting an external error-reporting provider or changing application instrumentation, identify the exact required capability and data contract. Do not add an SDK or transmit application/customer data to an external service without a separately reviewed and approved change.

## 4. Independent operational monitoring

### 4.1 Existing runner and signals

The monitor runs independently of the web and worker processes:

`npm run monitor:once`

Its current source defines the following signal set:

| Signal | What is checked |
|---|---|
| `application` | HTTPS readiness endpoint, expected product, successful status, ready state and all four readiness checks; redirects rejected and response bounded |
| `storage` | Independent storage write/read, immutable-overwrite rejection and temporary cleanup probe |
| `database` | Dedicated Dashboard database, schema and migration identity/checksum validation |
| `worker` | Fresh compatible worker heartbeat and required capabilities |
| `failedJobs` | Terminal failed jobs within the configured window |
| `uploadFailures` | Upload failure threshold |
| `calculationFailures` | Calculation failure threshold |
| `authenticationFailures` | Authentication failure threshold |
| `paymentFailures` | Payment failure threshold |
| `queueDelay` | Queued work delayed beyond the configured threshold; future scheduled work excluded |
| `expiredLeases` | Running jobs with expired leases |
| `operationalErrors` | Error/critical operational events in the selected window |
| `refreshFailures` | Refresh failure threshold |
| `metricFailures` | Metric failure threshold |
| `requestErrors` | Request error threshold |
| `requestLatency` | Request latency threshold |
| `jobLatency` | Job latency threshold |
| `infrastructure` | Host/container CPU load per core, memory percentage and storage-filesystem disk percentage |

The runner collects these signals concurrently, bounds child-process deadlines and outputs aggregate healthy/unhealthy results rather than database payloads or customer identifiers. Database signal queries use database time, a statement timeout and the restricted Dashboard runtime principal. Infrastructure thresholds and reliability thresholds are operator configuration, not customer business rules.

The readiness probe and storage/database/worker probes are separate checks. A healthy readiness response alone is not enough to mark the entire operational system healthy.

### 4.2 Incident behaviour and delivery

The monitor requires consecutive failed samples before opening an incident and consecutive healthy samples before resolving it. Defaults are two failure samples and two recovery samples; sustained incidents repeat after 30 minutes. Thresholds are configurable in the private monitor environment file.

Alerts are sent to an operator-supplied HTTPS JSON sink. Redirects are rejected, delivery has a deadline, and only HTTP 2xx is accepted. Payloads contain fixed signal/status codes, product, event ID and timestamp; no customer or source payloads are included.

Incident state is written to a private persistent state directory before delivery. Failed deliveries remain pending and retry with the same idempotency key. Delivery is at least once, not exactly once; the receiver must deduplicate the key. State and lock files have restrictive permissions, symlink/hard-link checks, atomic replacement and an exclusive lock.

A nonzero monitor exit means a signal is unhealthy, delivery failed or the runner failed. The timer/scheduler must treat this as an operational failure and surface it; do not ignore the exit status.

### 4.3 Monitor installation examples

Repository examples are under `infrastructure/monitoring/`:

- `averidi-dashboard-monitor.service.example`
- `averidi-dashboard-monitor.timer.example`
- `monitor.env.example`
- `averidi-dashboard-watchdog.service.example`
- `watchdog.env.example`

The monitor service example runs as the non-elevated `dashboard` OS identity, with a one-minute timer, 90-second execution deadline, restrictive umask and systemd sandboxing. The monitor state directory is separate and persistent across releases. Set the actual release path, Node executable, private environment file, exact storage write permission and database runtime principal before installation.

The monitor environment must contain only the Dashboard restricted runtime database URL and the required Dashboard storage configuration. It must not contain migration-owner credentials, website/Analyst credentials or unrelated billing/payment secrets. For local storage, the monitor identity must have only the necessary access and must respect the storage root's existing permissions. For R2/object storage, use dedicated Dashboard bucket credentials and the existing object configuration; do not widen bucket permissions merely to make the probe pass.

### 4.4 Off-host dead-man monitoring

A timer on the application host cannot detect loss of that host. The optional watchdog in `scripts/monitoring/watchdog.mjs` is designed to run on a separate host.

The application-host monitor sends an authenticated heartbeat to the watchdog. The watchdog validates the token and bounded heartbeat payload, persists its state, and alerts if heartbeats stop or resume. Its service example is separate from the application host and requires TLS ingress before its loopback listener, private state, a strong token and an independent alert sink.

Provision the watchdog on a genuinely independent host/provider/failure domain. Do not place it on the same server and call that off-host monitoring.

## 5. Backup design and schedule

### 5.1 Coordinated backup

The existing backup command is:

`npm run backup:run`

A completed backup includes:

- PostgreSQL custom-format database dump encrypted as a stream using AES-256-GCM, with authenticated metadata.
- Encrypted file-storage backup, manifest, checksums, object sizes and exact database references.
- A manifest marking the backup complete and recording completion time, checksums, object counts and configured recovery objectives.

The database backup uses a dedicated read-only backup database principal distinct from the application runtime principal. The storage backup takes a renewable maintenance lease while inventory and copy operations run; storage-reference changes and retention deletion are fenced. A backup is marked COMPLETE only after both database and storage parts succeed. An incomplete run is not a recovery point.

### 5.2 Keys, destination and retention

Required independent keys:
- `DASHBOARD_DATABASE_BACKUP_KEY`: 32-byte/64-hex AES-256-GCM key for the database dump.
- `DASHBOARD_STORAGE_BACKUP_KEY`: separate 32-byte/64-hex key for storage objects and manifest.

Keep keys in a restricted secrets manager or protected environment file, separately from the backup destination. Do not reuse session, billing, connector or other product secrets. A backup without both matching keys cannot be restored.

Set `DASHBOARD_BACKUP_ROOT` to a private absolute directory on a dedicated encrypted volume or restricted remote-mounted backup vault, distinct from the live storage root. Directories use 0700 and files use 0600. The application web process must not serve or expose the backup path.

Retention defaults to 30 days and is bounded to 7–3650 days. The runner deletes only expired completed backup directories matching its own naming convention. External vault retention/versioning/immutability policies must be configured separately.

A same-host backup copy is not disaster recovery. The hosted environment must provide off-host replication or a separate protected backup vault, and separately protect encryption keys.

### 5.3 Schedule

The scheduled wrapper is:

`npm run backup:scheduled`

It checks the configured worker service, stops it for the coordinated backup, runs backup with the worker disabled, and restarts it only if it was active beforehand. The example schedule is daily at 02:00 UTC. The actual scheduler, service name, environment file, permissions and failure notifications must be configured on the host.

A configured cron/systemd timer is not proof of successful backup. Monitor completed manifests and age of the latest successful backup, and alert on missed schedules, incomplete backups, destination capacity, key/configuration errors and restore-test failures.

## 6. Recovery objectives and restore procedure

The documented initial operating targets (not an SLA) are:

- **RPO:** 24 hours.
- **RTO:** 4 hours.
- **Retention:** 30 days by default.

Validate these targets against actual database size, file volume, backup destination throughput, provider limits and measured restore time before release.

Restore only into a separately provisioned, empty recovery database and separate storage destination. The recovery database must not be the source database, and the recovery bucket/path must not be the source storage. Supply the original backup keys and set the worker disabled.

Command:

`npm run backup:restore -- /absolute/path/to/dashboard-backup-YYYYMMDDTHHMMSSZ-UUID`

The restore flow verifies the encrypted dump, refuses a non-empty or source database, restores without overwriting existing tables, reapplies restricted runtime grants, then restores and verifies file objects against database references and checksums. Never restore over live production.

After restore, validate database migrations/identity, storage reads, worker startup/heartbeat, health/readiness and representative customer workflows before directing any application traffic to the recovery environment. If the database succeeds but storage restore fails, leave the isolated recovery database for diagnosis; do not point the application at it. Recreate the isolated target before retrying.

## 7. Required development verification

The repository provides these existing verification commands:

| Command | Purpose |
|---|---|
| `npm run test:operational-monitoring` | Monitor probes, restricted DB signals, HTTPS alert delivery/retry, state integrity, thresholds and recovery |
| `npm run verify:backup` | Backup encryption/retention, storage lifecycle and PostgreSQL dump/restore recovery verification |
| `npm run monitor:once` | One real configured monitor sample; requires a provisioned private environment and HTTPS readiness endpoint |
| `npm run backup:run` | Creates a real encrypted coordinated backup; requires provisioned DB, storage, keys and destination |
| `npm run backup:restore -- <backup-directory>` | Performs an isolated recovery; requires separate empty recovery resources and original keys |

The monitoring test harness uses a disposable loopback Dashboard test database and tests a local HTTPS alert fixture. The backup verification uses the repository's disposable database and storage fixtures. Those tests are designed to avoid customer/production resources.

**No test command above was executed as part of this item.** Do not interpret the existence of test scripts or prior historical acceptance documents as a fresh pass for the current branch.

## 8. Hosted staging operational acceptance

Before the hosted application is considered operationally ready, record the exact release commit and complete the following against isolated staging resources:

1. Confirm liveness and readiness responses through the actual HTTPS reverse proxy; verify no redirect, correct base path and expected no-store headers.
2. Confirm readiness becomes unhealthy when each required dependency is unavailable, and recovers when it is restored.
3. Install the independent monitor service/timer using the restricted runtime principal and private environment; confirm its version matches the deployed release.
4. Deliver a real test incident and resolution to the approved alert sink; confirm the on-call owner receives both and the sink deduplicates retries.
5. Deliberately stop the worker, make storage unavailable and make the staging database unavailable; verify each corresponding signal fires and resolves after recovery.
6. Test monitor failure, alert-sink outage, persistent pending alert, monitor restart and off-host watchdog heartbeat loss/recovery.
7. Confirm host CPU, memory, disk, network and storage capacity thresholds produce actionable alerts; add external network/provider latency and availability checks where not measured by the local monitor.
8. Confirm application logs are protected, rotated, retained, time-synchronized and accessible only to authorized operators; inspect that credentials and customer payloads are absent.
9. Configure the daily coordinated backup to an off-host protected destination; verify COMPLETE manifests, backup age alerting, destination capacity and retention behaviour.
10. Perform a full restore drill into a separate database and separate storage bucket/path; record elapsed restore time and achieved RPO/RTO.
11. Verify backup keys can be recovered under the documented key-custody procedure without placing them beside the backup data.
12. Document the actual on-call owner, escalation route, incident severity, response expectations and recovery authority; prove that alert delivery reaches the responsible person.
13. Retain test evidence, command output, release commit, alert event IDs, backup manifest ID and measured restore timings in the restricted operations record.

These checks require the real hosting environment, provider accounts, alert sink and operator. They cannot be completed by source documentation alone.

## 9. Outstanding operational dependencies

The following are intentionally deferred to actual hosting/staging:

- Install and enable the monitor timer and its private environment.
- Provision the alert sink and test its delivery/deduplication with the responsible operator.
- Deploy the watchdog on an independent host and configure TLS ingress and a separate alert sink.
- Provision centralized log collection/retention if required by the operator's support model.
- Provision the off-host encrypted backup destination, replication/immutability and key custody.
- Install the daily backup schedule and failure notification.
- Execute the full restore drill and measure RPO/RTO.
- Establish on-call ownership, escalation and incident response procedures.
- Test real provider/network availability and latency.

No real external service, secret, backup destination, host service or production resource is provisioned by this item.

## 10. Change boundary

This item adds only:

- `docs/operational-infrastructure-readiness.md` — operational architecture, existing commands, configuration requirements, recovery procedure, acceptance checklist and hosting dependencies.

No existing application source, schema, migration, dependency, customer workflow, KPI calculation, permission, billing behaviour or production resource is changed. Existing monitoring, health, backup and recovery mechanisms are reused rather than duplicated.
