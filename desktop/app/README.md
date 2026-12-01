# Averidi Dashboard desktop application shell and local authentication — Items 29–30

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

## Local authentication — Item 30

The desktop runtime sets DASHBOARD_DESKTOP_MODE=true only for the local Dashboard server and worker. This exposes a desktop-only, one-time first-account setup page and API; the hosted application does not expose the setup route.

- The first local user creates a name, email sign-in ID and password without an email provider or external identity service. The email is an identifier only; no verification message is sent.
- A PostgreSQL transaction-scoped advisory lock serializes first-run setup. The account is created only when the local DashboardUser table is empty; later setup attempts are rejected.
- The local account uses the existing scrypt password hashing and the existing Dashboard browser-session service. The first session is issued immediately and stored/revoked in the local database.
- The session is signed with the random secret stored in the encrypted safeStorage credential file. The browser receives only the existing Secure, HttpOnly, SameSite=Lax cookie scoped to /dashboard/app.
- Subsequent sign-in, session renewal, expiry, logout and logout-all use the existing authentication endpoints. No bearer-token or renderer-supplied identity fallback is introduced.
- The account is separate from an Averidi website account. Its identity, password hash, sessions and workspace memberships live in this computer's local database.
- Workspace membership and OWNER / ADMINISTRATOR / EDITOR / VIEWER authorization continue to use the existing server-side workspace-access checks. An unauthenticated or different local browser context cannot access the user's workspace APIs.
- First-run setup is available only when DASHBOARD_DESKTOP_MODE=true and is protected by the existing same-origin boundary, rate limiting, and a database-level one-time initialization lock. Hosted registration and sign-in behaviour is unchanged.

This bootstrap establishes the first local account for the current operating-system user profile on an otherwise empty installation. The current desktop build is single-local-user per OS profile: additional local account creation, offline workspace invitations, and offline password recovery are not implemented. The desktop sign-in screen therefore does not offer email-dependent sign-up or password-reset links. Existing server-side workspace membership and role checks remain authoritative for every account present in the local database. The local authentication path does not synchronize identities or passwords with website accounts. Licensing and desktop backup/recovery remain separate plan items.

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

- desktop/app/tests/shell.test.mjs covers protocol security, local-only database enforcement, desktop-mode environment, startup order, migration gating and reverse shutdown.
- desktop/app/tests/local-secrets.test.mjs covers encrypted credential persistence, missing-key recovery protection and failure when OS encryption is unavailable.\n- tests/browser/desktop-authentication.test.ts covers first-run local account creation, one-time setup, password hashing, session cookies, workspace API access, bearer rejection, same-origin protection, sign-in and logout.
- desktop/poc/local-database/verify.mjs applies the complete existing migration history to a disposable PostgreSQL 18.7 cluster, checks the existing Prisma/schema/SQL features, then verifies graceful shutdown, port release and persistent restart.
- .github/workflows/local-postgres-poc.yml tests Windows x64, macOS Intel and macOS Apple silicon. .github/workflows/desktop-app-shell.yml tests the shell and secret lifecycle on the same platforms.

The shell and service orchestration are not yet a finished customer installer. A real packaged launch still depends on the complete Dashboard/Node runtime bundle, and licensing, backups, installer/signing and full offline acceptance remain later plan items. No production server, staging environment, hosted database, customer data or production credentials are used.
