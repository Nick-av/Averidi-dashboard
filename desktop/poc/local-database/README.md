# Local PostgreSQL compatibility proof of concept (Item 25)

This experiment evaluates the local database direction without changing the hosted application or adding a runtime dependency to the root package.

## Run on Windows x64 or macOS (Intel / Apple silicon)

Requirements: Node.js 22, npm, and the repository dependencies installed.

```sh
npm ci
npm run db:generate
npm install --no-save --package-lock=false embedded-postgres@18.7.0-beta.19
node desktop/poc/local-database/verify.mjs
```

The script downloads/uses the platform-specific PostgreSQL 18.7 binaries supplied by the pinned embedded-postgres package, creates a disposable cluster under the operating system temporary directory, binds PostgreSQL to 127.0.0.1 only, creates an isolated database, and applies the repository's complete existing migration history using the existing guarded migration script. It then exercises the generated Prisma Client and PostgreSQL-specific SQL used by Averidi. The temporary cluster is stopped and deleted after the test.

The package is installed with `--no-save --package-lock=false` only for this experiment. It is not added to the root package manifest or lockfile.

## Scope and safety

- No hosted database, production credentials, customer data, or staging services are used.
- The test database name is distinct from website/Analyst database names and passes the existing database boundary.
- PostgreSQL listens only on loopback; the test cluster is disposable.
- No production app code, Prisma schema, migrations, KPI logic, subscriptions, permissions or customer workflows are modified.
- The test uses the existing Prisma migrations rather than generating a translated SQLite schema.

## Item 25 decision

The recommended local database is a **per-user embedded PostgreSQL cluster**, with the existing PostgreSQL Prisma provider, generated client, migration history and SQL semantics retained. The PostgreSQL process should be supervised by the desktop runtime, use a per-user data directory outside the installation directory, bind only to loopback, and use a non-superuser runtime role. The actual data-directory placement, ACLs and backup handling are detailed in Item 26; startup/shutdown supervision is detailed in Items 27–28.

SQLite is rejected as a direct local replacement because the existing Prisma schema and SQL depend on PostgreSQL-specific arrays, native enums, JSONB and PostgreSQL locking functions. A SQLite conversion would require a separate schema and query-compatibility project, contrary to the requirement to preserve existing business logic.

PGlite is a promising embedded PostgreSQL/WASM alternative, but its Prisma adapter is community-maintained rather than Prisma-maintained. It should not replace the real PostgreSQL server until the complete migration history, queue locking/concurrency semantics, durability and recovery have been proven against the exact PGlite and adapter versions. It is not selected for this stage.

## Known limitations

This is a compatibility proof, not a finished desktop database runtime. It does not yet implement persistent per-user cluster lifecycle, secure secret storage, least-privilege runtime roles, automatic crash recovery, data-directory ACLs, backup/restore, upgrade migrations during app updates, or installer bundling. Those belong to later desktop implementation stages.

The embedded-postgres wrapper version is pinned for reproducibility of this experiment. It is a beta-labelled package; the package and PostgreSQL binary licenses, security-update policy, binary provenance, supported architectures and lifecycle reliability must be reviewed before it becomes a production dependency. Windows ARM64 is not covered by the package support matrix consulted for this decision; initial Windows support is therefore x64 pending a separate verified binary distribution.
