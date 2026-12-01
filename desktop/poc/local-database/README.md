# Local PostgreSQL compatibility proof of concept (Item 25)

This experiment validates the existing PostgreSQL schema and the direct pg_ctl lifecycle used by the desktop runtime. It does not change the hosted application or add dependencies to the root application manifest.

## Run on supported targets

Requirements: Node.js 22, npm and the repository dependencies installed.

Install the platform-specific native binary package matching the machine:

- Windows x64: @embedded-postgres/windows-x64@18.7.0-beta.19
- macOS Intel: @embedded-postgres/darwin-x64@18.7.0-beta.19
- macOS Apple silicon: @embedded-postgres/darwin-arm64@18.7.0-beta.19

Then run:

    npm ci
    npm run db:generate
    npm install --no-save --package-lock=false @embedded-postgres/<platform-package>@18.7.0-beta.19
    node desktop/poc/local-database/verify.mjs

The experiment creates a disposable cluster under the operating system temporary directory, initializes it with SCRAM authentication, binds it to 127.0.0.1 only, and uses the existing Prisma Client to create a dedicated non-superuser application role and database. It applies the repository's complete existing migration history using the guarded migration script, exercises the existing Prisma/schema/SQL features, shuts PostgreSQL down through pg_ctl, confirms the postmaster PID file and TCP port are gone, and restarts the same cluster to verify migration history persists.

The JavaScript embedded-postgres wrapper is deliberately not used. The native PostgreSQL 18.7 binaries are invoked through pg_ctl directly, avoiding the wrapper's known Windows child-process shutdown issue.

## Scope and safety

- No hosted database, production credentials, customer data or staging services are used.
- The test database name is distinct from website/Analyst database names and passes the existing database boundary.
- PostgreSQL listens only on loopback; the test cluster is disposable.
- The test uses the existing Prisma migrations rather than generating a translated SQLite schema.
- The root package manifest and lockfile are not modified by this experiment. The desktop shell separately pins platform binaries as optional dependencies.

## Item 25 decision

The recommended local database is a per-user native PostgreSQL cluster, with the existing PostgreSQL Prisma provider, generated client, migration history and SQL semantics retained. The PostgreSQL process is managed by the desktop runtime, uses a per-user data directory outside the installation directory, binds only to loopback and exposes a non-superuser runtime role to the Dashboard.

SQLite is rejected as a direct local replacement because the existing Prisma schema and SQL depend on PostgreSQL-specific arrays, native enums, JSONB and PostgreSQL locking functions. A SQLite conversion would require a separate schema and query-compatibility project, contrary to the requirement to preserve existing business logic.

PGlite is a promising embedded PostgreSQL/WASM alternative, but its Prisma adapter is community-maintained rather than Prisma-maintained. It should not replace the real PostgreSQL server until the complete migration history, queue locking/concurrency semantics, durability and recovery have been proven against the exact PGlite and adapter versions. It is not selected for this stage.

## Known limitations

This remains a compatibility and lifecycle proof, not a finished customer installer. It now verifies database startup, role/database provisioning, migration, graceful shutdown, port release and persistent restart. The desktop application integrates the manager and OS-encrypted credentials, but full local account workflows, crash-recovery UI, backup/restore, upgrade migrations during app updates, release signing and the complete Dashboard/Node runtime bundle are handled by later desktop items.

The PostgreSQL binary packages are beta-labelled and their license notices, provenance, security-update policy, binary signing, package size and release update procedure must be reviewed before production adoption. Windows ARM64 is not covered by the supported package matrix; initial Windows support is x64 pending a separately verified binary distribution.
