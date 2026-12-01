# Local database architecture — implementation-plan item 25

**Decision:** retain PostgreSQL as the local desktop database engine. Run a per-user PostgreSQL cluster from bundled platform-specific binaries, managed by the desktop runtime. Continue using the existing PostgreSQL Prisma provider, Prisma Client, schema, migrations and PostgreSQL query semantics.

**Pinned binary source:** the platform-specific `@embedded-postgres/{windows-x64,darwin-x64,darwin-arm64}@18.7.0-beta.19` packages. The desktop runtime calls the bundled `initdb` and `pg_ctl` executables directly; it no longer uses the `embedded-postgres` JavaScript wrapper.

## 1. Existing database contract

The current Dashboard is deliberately separate from the website and Analyst databases. Its database boundary accepts PostgreSQL URLs only. The current schema and migration history are the authoritative data contract; this item does not create a second schema or alter business logic.

Source audit findings:

- Prisma datasource provider: `postgresql`.
- 72 Prisma models, 3 Prisma enums and 47 SQL migration directories in the audited branch.
- PostgreSQL-specific schema features include scalar `String[]` columns, native enum types, JSON/JSONB columns, timestamp expressions and database constraints/indexes.
- Worker enqueue/claim logic uses `pg_advisory_xact_lock(hashtextextended(...))` and `FOR UPDATE SKIP LOCKED`.
- Existing `src/server/db.ts` constructs the generated Prisma Client using `DASHBOARD_DATABASE_URL`.
- Existing `src/server/data-boundary.ts` rejects non-PostgreSQL URLs and prevents known website/Analyst database names.
- Existing `scripts/migrate-database.mjs` verifies database identity and refuses to migrate a schema containing non-Dashboard tables before invoking Prisma Migrate.

The desktop database must satisfy this existing contract rather than weakening the hosted database boundary or maintaining divergent Prisma schemas.

## 2. Options evaluated

| Option | Compatibility with current schema and SQL | Desktop deployment implications | Decision |
| --- | --- | --- | --- |
| **Bundled native PostgreSQL** | Highest. Runs the same PostgreSQL engine family, SQL, types, locks, constraints and migration scripts. Existing Prisma PostgreSQL provider remains in use. | Adds platform-specific native binaries and a supervised database process. Requires careful per-user data paths, process lifecycle, permissions, local-only network binding, binary updates and backup/recovery. | **Selected.** Best preservation of existing data semantics and business logic. |
| SQLite | Not a drop-in match. Prisma documents that scalar arrays are not supported for SQLite relational models; SQLite enum values are stored as text without database-level enum enforcement. PostgreSQL advisory locks and queue-claim SQL must be rewritten. JSON and date/number semantics also need regression review. | Small local file and no database server process, but requires a second schema/migration history, query adaptation and concurrency redesign. | Rejected for this product's current data model; the conversion cost and risk are disproportionate. |
| PGlite (PostgreSQL in WebAssembly) | PostgreSQL-compatible SQL is attractive, but the Prisma adapter is community-maintained. Full migration, advisory-lock, row-lock, concurrency, durability and recovery compatibility must be demonstrated against exact versions. | Avoids native database server binaries but introduces WASM runtime/adapter and an embedded database lifecycle distinct from standard PostgreSQL. | Not selected. May be reconsidered only after complete compatibility and recovery testing. |
| Require a separately installed system PostgreSQL | Database compatibility is high. | Requires customers to install and configure PostgreSQL themselves, manage versions/services/ports and troubleshoot permissions. It undermines a self-contained installer and predictable customer setup. | Rejected as the default customer experience. |

## 3. Selected architecture

### Database engine and process

- Bundle a supported native PostgreSQL distribution for each supported target architecture.
- The desktop main process supervises PostgreSQL initialization, startup, readiness, authenticated database creation, shutdown and restart. `desktop/database/local-postgres.mjs` uses `pg_ctl` directly and waits for both postmaster PID-file removal and loopback-port closure.
- Keep PostgreSQL data in a per-user application-data directory, never in the installation directory, application bundle, source tree or temporary directory.
- Use one isolated local cluster for the current OS user and the Averidi desktop installation. Database naming and ownership must remain separate from any website or Analyst databases.
- Bind the server only to loopback (`127.0.0.1`); do not listen on LAN interfaces or expose a remote database port.
- Use authenticated connections with SCRAM-SHA-256. Do not use trust authentication.
- Use a non-superuser application role for normal application access. A separate controlled bootstrap/migration role may be used for cluster initialization and schema upgrades; do not expose superuser credentials to the renderer.
- Select a free local port at startup and pass the resulting connection URL only to the trusted local server/worker processes. Do not expose it to browser storage, service workers or frontend JavaScript.

### Prisma and migrations

- Keep the existing PostgreSQL datasource provider and generated Prisma Client.
- Keep the same Prisma schema and ordered SQL migration history for hosted and desktop environments.
- Apply pending migrations to the local cluster using the existing guarded migration script and migration history. Do not use `db push`, create a SQLite schema, or fork migrations for desktop.
- Test every migration from an empty cluster before accepting a database-engine or major-version upgrade.
- Preserve the existing database identity and table-isolation guard. Desktop connection setup must satisfy the existing PostgreSQL URL validation without relaxing it for SQLite or other providers.
- Database migration failures must stop application startup and preserve the prior data directory; do not delete/reinitialize customer data automatically.

### Data and concurrency semantics

The local PostgreSQL server must preserve the existing database-level guarantees used by Averidi:

- Native PostgreSQL enum types and enum constraints.
- Scalar arrays, JSONB, numeric precision, timestamp expressions and relational foreign keys.
- Transaction boundaries and uniqueness constraints.
- Advisory transaction locks used for idempotent job enqueue.
- Row-level locks and `SKIP LOCKED` used by concurrent worker claims.
- Migration ordering, migration checksums and rollback/failure records.

No KPI, metric, dashboard-generation, ingestion, subscription, billing or permission logic is changed by this database decision.

## 4. Migration and compatibility implications

### Hosted PostgreSQL to local PostgreSQL

The preferred path is to retain the same logical schema and migration lineage, then transfer customer data into the local database through a controlled, versioned export/import or PostgreSQL backup/restore process designed in the later backup and recovery stage.

The migration process must:

1. Confirm the source database identity and schema version.
2. Produce a consistent backup/export from the source.
3. Initialize a new local PostgreSQL cluster and create a dedicated local database.
4. Apply or verify the expected migration history before importing data.
5. Restore data while preserving IDs, constraints, enum values, JSONB, arrays, timestamps and numeric precision.
6. Rebuild/verify indexes and constraints as required by the chosen restore method.
7. Run row-count, relationship, checksum and representative application-level checks.
8. Keep the source unchanged until the local copy has passed verification.

This item does not implement hosted-to-local customer migration. It establishes that both environments can use the same PostgreSQL schema and migration lineage.

### PostgreSQL version policy

The POC uses PostgreSQL 18.7 binaries because the embedded package documents Windows x64, macOS x64 and macOS arm64 support for that release line. The exact engine major/minor must be pinned for a desktop release and updated only through tested desktop upgrades. Do not silently upgrade the local data directory to a new major version. Major-version upgrades require a backup, a documented `pg_upgrade` or dump/restore path, integrity checks and rollback strategy.

### Platform support boundary

The consulted embedded binary support matrix covers:

- Windows x64
- macOS Intel x64
- macOS Apple silicon arm64

Windows ARM64 is not listed in that package matrix and is not included in the initial supported desktop target until a separate binary source and end-to-end test are approved.

## 5. Proof of concept and automated verification

The isolated experiment is in `desktop/poc/local-database/`.

It:

1. Starts a disposable PostgreSQL 18.7 cluster in the operating system temporary directory.
2. Uses SCRAM authentication and binds only to `127.0.0.1`.
3. Creates a distinct test database and connection URL.
4. Invokes the repository's existing guarded `scripts/migrate-database.mjs` to apply the full existing migration history.
5. Checks that the complete migration history was applied and that the migrated Dashboard schema contains its expected relational tables, array columns, JSONB columns and enum types.
6. Exercises Prisma Client reads against the migrated schema.
7. Executes representative PostgreSQL array, JSONB, numeric, enum and UTC timestamp expressions.
8. Executes the same advisory transaction lock function and `FOR UPDATE SKIP LOCKED` query forms used by the existing worker.
9. Stops the test cluster and removes the temporary data directory.

The CI workflow runs the experiment on native Windows x64, macOS Intel and macOS Apple-silicon runners. **Run 46539953048 passed on all three targets**: Windows x64, macOS Intel x64 and macOS Apple silicon arm64. The successful run applied all 47 checked-in migrations and verified 72 Dashboard tables, 4 array columns, 35 JSONB columns, 3 native enum types, Prisma Client CRUD/relations, numeric and UTC timestamp expressions, advisory transaction locks, `FOR UPDATE SKIP LOCKED`, and loopback-only listening. [View the successful cross-platform run](https://github.com/Nick-av/Averidi-dashboard/actions/runs/46539953048).

The earlier schema-compatibility run used the JavaScript wrapper and confirmed PostgreSQL 18.7 schema/SQL behaviour, but it exposed a Windows shutdown defect in that wrapper. The desktop implementation therefore avoids the wrapper entirely and uses the platform-specific native binary packages with PostgreSQL's own synchronous `pg_ctl stop -m fast -w` lifecycle, escalating to `immediate` only when needed. The new CI proof also checks that the PID file is removed, the TCP port is closed, and the same cluster can be restarted with its migration history intact. The wrapper's upstream Windows issue remains documented for provenance ([embedded-postgres issue #41](https://github.com/leinelissen/embedded-postgres/issues/41)), but its `stop()` implementation is no longer part of the selected runtime. The native binary packages still require separate license, provenance, security-update and package-size review before production adoption.

## 6. Security, reliability and operational requirements for later items

These are architectural constraints, not claims that the features have already been implemented:

- Per-user data directory with restrictive OS permissions/ACLs.
- No database listener on external network interfaces.
- SCRAM credentials; store persistent secrets in the OS credential store or another protected mechanism, not in source files or renderer storage.
- Non-superuser runtime role and tightly controlled schema-upgrade role.
- PostgreSQL process supervision, single-instance protection, startup readiness checks, graceful shutdown and crash recovery. On Windows, confirm the postmaster and every forked PostgreSQL child have exited before releasing the data directory or reporting shutdown complete; the POC wrapper's current stop behaviour is not yet approved.
- No automatic deletion or reinitialization of a damaged or incompatible customer data directory.
- Consistent local backup, restore, export and data-migration tooling.
- Disk-space checks, database health checks and clear recovery diagnostics.
- Verify platform-specific binary signatures/provenance, licenses and security updates.
- Test clean install, upgrade, interrupted migration, power loss, disk-full, backup restore and uninstall-with-data-preservation behaviour.

Items 26–28 and 30–38 implement and test the relevant storage, runtime, worker, authentication, backup, security and installation responsibilities.

## 7. Acceptance status

| Item 25 criterion | Result |
| --- | --- |
| Examine PostgreSQL-dependent schema and operations | Completed by source audit |
| Evaluate SQLite, PGlite, bundled PostgreSQL and system PostgreSQL | Completed; comparison documented |
| Select a local database architecture | Bundled native PostgreSQL selected |
| Preserve the existing schema and business logic | Architecture reuses the existing Prisma provider, schema, migrations and SQL; no product code changed |
| Test the full migration history on local PostgreSQL | **Passed in the earlier engine proof; direct pg_ctl lifecycle rerun pending** — all 47 migrations applied on Windows x64, macOS Intel and macOS Apple silicon |
| Test PostgreSQL arrays, JSONB, enums and locking operations | **Passed** — 4 array columns, 35 JSONB columns, 3 enum types and the advisory/row-lock probes |
| Verify Windows/macOS architecture compatibility | **Engine compatibility passed; direct supervisor acceptance pending** — Windows x64, macOS Intel x64 and macOS arm64 engine CI jobs succeeded |
| Implement persistent customer database lifecycle | Deferred to later desktop runtime items |
| Implement local backup, restore and customer data migration | Deferred to Items 26 and 33 |

**Decision:** use a per-user, loopback-only bundled PostgreSQL cluster for the offline desktop application, retaining the current PostgreSQL Prisma schema and migration lineage. The database-engine compatibility decision is verified by the successful three-platform migration/feature proof of concept. The specific `embedded-postgres` wrapper is **not production-approved** until its Windows shutdown/process-tree lifecycle issue and the remaining package provenance, security and update requirements are resolved.

## References

- Existing repository contract: `prisma/schema.prisma`, `prisma/migrations/`, `src/server/db.ts`, `src/server/data-boundary.ts`, `src/worker/queue.ts`, `scripts/migrate-database.mjs`.
- Prisma SQLite connector and type mappings: https://www.prisma.io/docs/orm/v6/overview/databases/sqlite
- Prisma database feature matrix: https://www.prisma.io/docs/orm/v6/reference/database-features
- Prisma driver adapter status, including community-maintained PGlite adapter: https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/database-drivers
- Embedded PostgreSQL API, platform matrix and licensing: https://github.com/leinelissen/embedded-postgres
