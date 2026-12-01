# Averidi Dashboard desktop application shell — Item 29

## What this implements

The Electron shell runs the existing Averidi Dashboard interface, worker and server. It does not recreate the Dashboard UI, KPI calculations, ingestion, analytics, permissions or business logic.

The trusted Electron main process now performs this startup sequence:

1. Creates and validates the per-user data directories using the existing desktop storage policy.
2. Loads or creates a database password and local session-signing secret, encrypted by Electron safeStorage (Windows DPAPI / macOS Keychain). Plaintext fallback is prohibited.
3. Starts the customer's local PostgreSQL 18 cluster using the platform's pinned native binaries and pg_ctl.
4. Creates a dedicated local application role and database. The application role is a non-superuser; bootstrap credentials remain in the main process.
5. Runs the repository's existing guarded scripts/migrate-database.mjs migration path against that local database.
6. Starts the existing Dashboard worker, waits for its readiness, then starts the existing Next.js application.
7. Opens the existing interface through the private averidi://app origin.

The Electron renderer remains sandboxed, context-isolated and without Node integration. It receives no database URL, credentials, local file paths or process controls.

## Local database lifecycle

The local database manager is desktop/database/local-postgres.mjs.

- PostgreSQL 18.7 native binaries are pinned for Windows x64, macOS Intel x64 and macOS Apple silicon arm64.
- The data directory is below the per-user data root; logs are stored beside it.
- The database listens only on 127.0.0.1 and requires SCRAM-SHA-256 authentication.
- The runtime connects using the dedicated averidi_dashboard non-superuser role and averidi_dashboard_local database.
- Existing PostgreSQL schema, all checked-in migrations, Prisma Client and SQL locking behaviour are retained.
- Startup validates the existing cluster version and refuses to overwrite a non-empty uninitialized directory or a stale postmaster PID.
- Shutdown uses pg_ctl stop -m fast -w; if needed it escalates to PostgreSQL's immediate shutdown mode. It waits for postmaster.pid removal and confirms the TCP port has closed before reporting success. It does not use the embedded wrapper's Windows taskkill implementation.
- Customer database directories are never deleted by normal shutdown or application upgrades.

This replaces the previously tested embedded-postgres wrapper for process lifecycle management. The native binary packages remain third-party dependencies and must be covered by the later release provenance, licence-notice and security-update review.

## Local credentials

desktop/app/local-secrets.mjs stores a versioned encrypted credential file under the protected per-user data directory. Electron safeStorage must report encryption available; otherwise startup fails closed. The file contains distinct database bootstrap and non-superuser application passwords, plus the local session-signing secret. The bootstrap password is never passed to the Dashboard worker or web-server environment. It is not written to browser storage or the renderer.

If the credential file is missing while an existing database cluster is present, startup refuses to generate replacement credentials. A corrupted or undecryptable file also stops startup rather than resetting the database.

The local session authentication workflow itself remains Item 30. This item provisions the signing secret required by the existing session service; it does not claim to complete account management or licensing.

## Runtime configuration

The database URL and session secret are no longer required as manually supplied environment variables.

For development, the shell uses the repository root as the Dashboard application root and requires AVERIDI_NODE_EXECUTABLE to point to a separate Node.js 22 executable. The native PostgreSQL package is installed in this desktop app's dependencies.

For a packaged application, the shell expects the release bundle to provide:
- resources/dashboard: the built existing Dashboard runtime, source modules, Prisma migrations and production dependencies.
- resources/node: the separate Node.js 22 runtime.
- resources/runtime, resources/storage and resources/database: trusted desktop runtime modules.
- resources/postgres/<platform>/native: the pinned platform PostgreSQL binaries.

The first three infrastructure modules and PostgreSQL binary resource mappings are wired into the Electron packaging configuration. The complete Dashboard/Node runtime bundle is still a release-build task; it is not claimed to be present until Item 34.

## Security boundaries

- Database, server and worker processes bind only to loopback.
- Database URLs and session secrets stay in the trusted main process and supervised child-process environments; they are never exposed to renderer JavaScript.
- The renderer can reach only the fixed loopback bridge. It cannot choose an upstream host, and external redirects are rejected.
- Same-origin mutation headers are translated only in the trusted main process to the local HTTPS public origin expected by the existing CSRF boundary.
- External navigation and permission requests are denied.
- The application uses local filesystem storage only; it does not fall back to the hosted website's uploads or remote object storage.
- Migration failure stops startup and shuts down the local worker/database. Existing customer data is not deleted or reinitialized.

## Tests and acceptance boundary

- desktop/app/tests/shell.test.mjs covers protocol security, local-only database enforcement, startup order, migration gating and reverse shutdown.
- desktop/app/tests/local-secrets.test.mjs covers encrypted credential persistence, missing-key recovery protection and failure when OS encryption is unavailable.
- desktop/poc/local-database/verify.mjs applies the complete existing migration history to a disposable PostgreSQL 18.7 cluster, checks the existing Prisma/schema/SQL features, then verifies graceful shutdown, port release and persistent restart.
- .github/workflows/local-postgres-poc.yml tests Windows x64, macOS Intel and macOS Apple silicon. .github/workflows/desktop-app-shell.yml tests the shell and secret lifecycle on the same platforms.

The shell and service orchestration are not yet a finished customer installer. A real packaged launch still depends on the complete Dashboard/Node runtime bundle, and the full local account workflow, licensing, backups, installer/signing and offline acceptance remain later plan items. No production server, staging environment, hosted database, customer data or production credentials are used.
