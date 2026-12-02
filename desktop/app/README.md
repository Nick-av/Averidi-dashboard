# Averidi Dashboard desktop application — Items 29–34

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
- The first local account is established through a one-time, transaction-locked bootstrap. That lock applies only to initial owner setup; it does not restrict the number of subsequent local users.
- Workspace owners and administrators can create local workspace invitations. In desktop mode, the invitation is returned as a one-time, seven-day link that can be shared directly; no email service or internet connection is required.
- A new user creates a local password while accepting the invitation. The invitation's bound email identifier and token are checked in one database transaction, and the invitation's existing EDITOR or VIEWER role is assigned atomically with account creation.
- Existing local accounts can sign in and accept an invitation through the same server-side invitation acceptance workflow. A user cannot accept an invitation addressed to a different email identifier.
- Workspace membership and OWNER / ADMINISTRATOR / EDITOR / VIEWER authorization continue to use the existing server-side workspace-access checks. An unauthenticated or different local browser context cannot access another user's workspace APIs.
- Every local account receives a random one-time recovery code at creation. The code is stored only as a hash in the local database and is shown once. Offline recovery verifies and consumes the code, changes the password, revokes all existing sessions and issues a replacement recovery code.
- First-run setup, invitation registration and recovery are available only when DASHBOARD_DESKTOP_MODE=true and use same-origin protection, rate limiting and database transactions. Hosted registration, email verification, invitations and password recovery retain their existing hosted behaviour.

The local desktop installation supports multiple local accounts and multiple workspaces. The one-time setup lock protects only creation of the first owner; subsequent accounts join through workspace invitations, with no single-user account cap. Local accounts do not synchronize identities or passwords with website accounts. The signed desktop licence is installation-bound and is validated independently of local account identity.

## Offline licensing — Item 31

The desktop app uses the signed licence implementation in `desktop/licensing/license.mjs`.

- The stable installation UUID is generated once and stored in the OS-encrypted credential file. Existing AVD1 and AVD2 credential files migrate to AVD3 without changing database passwords, session secrets or existing customer data.
- The customer activates by pasting a signed `AVDL1` licence token into `/dashboard/app/desktop-license`. The page displays the installation UUID needed by the licence issuer.
- The HTTP proxy checks the signed licence before serving ordinary Dashboard pages and APIs. Local setup, sign-in, session recovery and the licence page remain available so activation and account recovery are possible.
- Existing subscription entitlement and quota services use the signed desktop plan and quota claims when running in desktop mode. Hosted Stripe/PayPal billing and subscription rules are unchanged.
- The verifier uses Ed25519. The private signing key is never present in the desktop app or repository; only the public verification key is bundled with the installer.
- A signed `offlineUntil` claim controls any grace period after the licence expiry. No fixed online check-in interval, device count or grace duration is hard-coded. A perpetual licence has null expiry and no check-in deadline.
- An HMAC-authenticated local clock ledger detects material system-clock rollback and ledger tampering while preserving the existing local session secret. It is tamper evidence, not a claim that customer-controlled hardware can be made tamper-proof.
- A valid licence works without internet access. Invalid, mismatched, not-yet-valid and expired licences are rejected at the application HTTP boundary.
- Before a paid licence is activated, the existing one-calendar-month account trial is honoured using the same account-created timestamp and trial evaluator as the hosted application. Trial expiry is not reset by creating another local workspace.

For release preparation, generate and protect an Ed25519 private key outside source control, then set `AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY` in the release environment. Run `node desktop/licensing/prepare-public-key.mjs` before packaging so the public key is embedded in the installer. Issue customer licences only on the controlled signing machine using `desktop/licensing/issue-license.mjs`. See [desktop/licensing/README.md](../licensing/README.md) for the payload and key-management procedure.

The repository deliberately contains no production signing key. Until the release operator provisions the matching key pair and issues customer licences, the packaged product cannot activate a customer installation. No production keys or activation data are committed.

## Online desktop updates — Item 32

The installed desktop application uses the pinned `electron-updater` runtime and electron-builder's generic HTTPS update provider.

- Packaged Windows NSIS and macOS DMG/ZIP builds read their update feed from the generated `resources/app-update.yml`. The signed production workflow configures this URL to the public GitHub Releases latest-download endpoint for this repository.
- `AVERIDI_DESKTOP_UPDATE_URL` remains a build-time setting validated as public HTTPS; the production release workflow derives it from `github.server_url` and `github.repository`, so no separate update-host secret or manual feed setup is required.
- Windows signed releases must set `AVERIDI_WINDOWS_PUBLISHER_NAME` to the exact publisher name reported by the release certificate (the certificate subject or its simple common name). This value is embedded in the Windows updater configuration and is required so downloaded updates are checked against the same publisher that signed the installed application.
- A packaged release build must set `AVERIDI_DESKTOP_RELEASE_BUILD=true`. The builder then requires the derived update-feed URL and `forceCodeSigning`; Windows update signature verification is explicitly enabled. macOS automatic updates require a signed application.
- The updater checks 30 seconds after startup and every six hours while the application is running. Users can also select **Check for Updates** from the native application menu.
- Updates are not downloaded without user approval. Download progress is reflected in the application menu. Once the updater has verified the downloaded package, the user can restart immediately or install later.
- Updates are never installed silently while the customer is working. The updater installs only after an explicit restart; the desktop runtime then starts the new application version and applies its normal guarded database migrations. The updater does not delete or reset the customer's database or local storage.
- `electron-updater` validates the downloaded artifact's SHA-512 checksum against the platform update metadata. Windows installers are checked against the Authenticode publisher identity, and macOS update packages require the application's code signature. The feed is HTTPS-only.
- The selected stable updater release uses HTTPS-protected update metadata plus package checksum and OS code-signature verification; it does not provide a separate Ed25519 signature over the metadata manifest. The release security review must preserve HTTPS, the Windows publisher identity and macOS code signing. No claim of separately signed update manifests is made.
- The official generic HTTPS update feed is hosted by the public GitHub Releases assets for this repository. The release workflow embeds `https://github.com/Nick-av/Averidi-dashboard/releases/latest/download` into packaged applications; this resolves to the latest published stable release and requires no separate update-host account or feed credential.
- The signed release workflow publishes `latest.yml`, a merged `latest-mac.yml` containing both Intel and Apple-silicon ZIP packages, all referenced installer packages and blockmaps, and SHA-256 checksums together in the same versioned GitHub Release. The release-asset assembler fails closed if either macOS architecture's update metadata or any required installer is missing, if metadata versions differ from the requested release version, or if any required asset is duplicated or empty.
- The updater uses the same public GitHub Release assets as the customer download page. No separate external update server or manually maintained metadata deployment is required. The repository must remain public for these unauthenticated customer downloads and update checks to work.

For a signed release build, the workflow sets the update URL automatically. Local development packaging remains unsigned and does not publish a customer release. The Windows publisher identity remains configured through `AVERIDI_WINDOWS_PUBLISHER_NAME`; do not put credentials or tokens in the update URL.

The update manager is in `desktop/app/update-manager.mjs`; HTTPS feed validation is in `desktop/app/update-feed.cjs`; release build policy is in `desktop/app/electron-builder.config.cjs`. Its automated tests cover HTTPS validation, feed configuration, scheduled and manual checks, explicit download approval, progress, verified restart, and fail-closed errors.

## Local backup and recovery — Item 33

The native application menu provides **Back Up Dashboard Data…** and **Restore Dashboard Data…**. Both operations temporarily stop the local web server and worker while keeping the local PostgreSQL service available, then restart the services when the operation finishes. This prevents normal application writes and background jobs from changing the storage set while the database snapshot and file objects are captured.

A backup contains both parts of the local customer data:
- A PostgreSQL 18 custom-format database dump, streamed to disk and encrypted with AES-256-GCM.
- Every regular file in the local Dashboard storage directory, encrypted individually with AES-256-GCM and recorded with its relative object key, byte count and SHA-256 digest.
- An encrypted manifest that records the backup timestamp, PostgreSQL major version, database integrity values and storage inventory.

The backup folder contains ciphertext only. The temporary plaintext database dump is written under the ACL-restricted local application data directory and removed after encryption. The application generates a random 256-bit recovery key and asks the user to save it as a separate file outside the selected backup location. The recovery key is not stored in the backup folder or local application database. Keep the key separately and securely; without it the backup cannot be decrypted. This also permits restoring to a different computer with a different local installation identity.

Restore first authenticates and verifies the encrypted manifest, database archive and every storage object before changing the active data. It restores the database into a newly created local PostgreSQL database and stages the storage tree separately. Only after both are ready does it switch the database name and storage directory. The previous database and storage directory are retained as rollback material; the application does not automatically delete them. The app and worker are restarted after the operation. The recovery key and backup must be from the same backup.

Backups are written to a user-selected location, so customers can choose an external drive or other separately managed destination. Store the recovery-key file in a different secure location. Backups are not automatically uploaded to Averidi or any third-party service. The customer is responsible for keeping backup copies and recovery keys available.

The recovery implementation is in `desktop/backup/recovery.mjs`; the native menu workflow is in `desktop/app/main.cjs`. PostgreSQL backup utilities (`pg_dump`, `pg_restore`, and `psql`) are resolved from the same pinned PostgreSQL 18 platform bundle as the local database server. The existing hosted backup process and its environment variables are not changed.

## Runtime configuration

The database URL and session secret are no longer required as manually supplied environment variables.

For development, the shell uses the repository root as the Dashboard application root and requires AVERIDI_NODE_EXECUTABLE to point to a separate Node.js 22 executable. The native PostgreSQL package is installed in this desktop app's dependencies.

For a packaged application, the shell expects the release bundle to provide:
- `resources/dashboard`: the existing Dashboard production build, source modules needed by the local worker and migration path, Prisma schema/migrations, public assets, contracts, desktop runtime/storage/database/backup/licensing modules and the complete installed Node dependency tree.
- `resources/node/node.exe` on Windows or `resources/node/bin/node` on macOS: the separately bundled Node.js 22 runtime matching the build architecture.
- `resources/postgres/<platform>/native`: the pinned platform PostgreSQL server binaries.
- `resources/postgres-backup-tools/<platform>/bin` plus adjacent runtime libraries: checksum-verified PostgreSQL 18.7 `pg_dump`, `pg_restore` and `psql` tools.
- `resources/averidi-license-public.pem`: the public Ed25519 licence verification key; the private signing key is never included.

`desktop/app/prepare-release.mjs` stages the actual build and runtime before packaging. It validates the Next.js build, Prisma schema, worker entry point and Node executable, and excludes environment files, repository metadata, local data and the Next.js build cache. The desktop backup-tool fetcher downloads the PostgreSQL 18.7 client archive from the pinned `theseus-rs/postgresql-binaries` 18.7.0 release, verifies its pinned SHA-256 digest, checks all three executable versions and stages the complete binary/runtime-library directory. The installer pack command and cross-platform CI run this fetcher.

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
- desktop/app/tests/update-manager.test.mjs covers HTTPS feed validation, release signing policy, scheduled/manual checks, explicit download approval, progress, restart and failure handling. desktop/app/tests/windows-update-signature.test.mjs covers fail-closed Windows Authenticode verification and publisher matching.
- desktop/app/tests/local-secrets.test.mjs covers encrypted credential persistence, missing-key recovery protection and failure when OS encryption is unavailable.
- desktop/backup/tests/recovery.test.mjs covers encrypted database and storage backups, portable recovery keys, tamper detection, separate-database restore and retention of the previous database/storage for rollback.
- desktop/backup/fetch-tools.mjs downloads PostgreSQL 18.7 client tools from the pinned upstream release and verifies SHA-256 before packaging.
- desktop/licensing/tests/license.test.mjs covers Ed25519 signatures, installation binding, tamper rejection, validity dates, expiry, issuer-defined offline grace, perpetual offline use and atomic activation. desktop/licensing/tests/clock.test.mjs covers authenticated clock state and rollback detection.
- tests/browser/desktop-authentication.test.ts covers first-owner bootstrap, invited multi-user registration, workspace role assignment, one-time recovery-code consumption and rotation, password reset, session cookies, workspace isolation, bearer rejection, same-origin protection, sign-in and logout.
- desktop/poc/local-database/verify.mjs applies the complete existing migration history to a disposable PostgreSQL 18.7 cluster, checks the existing Prisma/schema/SQL features, then verifies graceful shutdown, port release and persistent restart.
- .github/workflows/local-postgres-poc.yml tests Windows x64, macOS Intel and macOS Apple silicon. .github/workflows/desktop-app-shell.yml tests the shell, secret lifecycle, update manager and signature-verification module on the same platforms.

## Windows and macOS installers — Item 34

The installer build now packages the actual existing Dashboard runtime rather than an empty Electron window:

- The existing Next.js production build, application source required by the worker and migrations, Prisma schema/migrations, public assets, contracts and the installed Node.js 22 runtime are staged into `resources/dashboard` and `resources/node`.
- The package includes the local runtime, database, storage, backup and licensing modules, plus the platform-matched PostgreSQL server and checksum-verified backup utilities.
- The staging allowlist deliberately excludes repository metadata, local environment files, `.local` data and the Next.js build cache. The packaged runtime manifest records version, platform and architecture.
- The app icon is generated from the supplied `public/brand/android-chrome-512x512.png` brand icon. The original logo and complete browser/Apple/Android favicon set are retained under `public/brand/`. The icon builder creates a multi-resolution Windows ICO, macOS ICNS and PNG and verifies their container structure in tests.
- Windows x64 uses an assisted, per-user NSIS installer with an editable install directory, Start Menu and desktop shortcuts, application registration and a matching uninstaller.
- macOS Intel and Apple Silicon are built separately as a DMG installer and ZIP update archive. The DMG provides the normal drag-to-Applications installation layout.
- Installer metadata uses the explicit semantic version supplied through `AVERIDI_DESKTOP_VERSION`. The release workflow rejects malformed or missing release versions.
- Uninstalling removes the application installation only. NSIS explicitly sets `deleteAppDataOnUninstall: false`; local PostgreSQL data, uploaded files, credentials, activation state and customer backups are kept in the per-user data directory. macOS drag-to-Applications installation/removal likewise leaves that data directory untouched.

### Build and verification workflows

- `.github/workflows/desktop-installer-smoke.yml` builds the Dashboard and native installer on Windows x64, macOS Intel and macOS Apple Silicon. It installs and uninstalls the Windows NSIS package and mounts, copies and removes the macOS app bundle.
- `.github/workflows/desktop-release-build.yml` is a manual, versioned, signed release build restricted to the production `main` branch. It produces Authenticode-signed Windows installers and Developer ID-signed, hardened-runtime, Apple-notarized macOS installers, verifies signatures/notarization, and publishes a versioned GitHub Release containing stable-named customer installers and `SHA256SUMS.txt`. The workflow also retains the complete platform build artifacts for release operations.
- The public installation and download page is `/dashboard/app/download`. It links to the hosted Dashboard, explains browser-based PWA installation (there is no separate PWA installer), and provides direct latest-release links for Windows x64, macOS Apple silicon and macOS Intel. The installer URLs become available after the first successful signed release is published.
- The signed workflow requires these GitHub Actions secrets: `AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY`, `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`, `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_API_KEY_CONTENT`, `APPLE_API_KEY_ID` and `APPLE_API_ISSUER`. The Windows publisher identity is a GitHub Actions repository variable named `AVERIDI_WINDOWS_PUBLISHER_NAME`. Windows uses the certificate in `WIN_CSC_LINK`; macOS requires a Developer ID Application certificate and App Store Connect API credentials for notarization.
- Release signing fails closed if the licence verification key, signing certificate, Windows publisher identity or notarization credentials are missing. The update feed URL is derived from the public repository release URL; no update-host secret is required. No signing key, Apple credential or Windows certificate is stored in source control.
- The signed release workflow publishes customer installer downloads and the generic updater feed metadata to the same GitHub Release. The update manager uses the embedded public latest-release URL. Automatic in-app updates become available when the first signed stable release is published; until then, existing installations correctly report that no secure update feed is configured.
- The smoke-build workflow uses a temporary, throwaway Ed25519 public key only to package test installers. Those test installers are unsigned and are not customer releases.

To prepare a local unsigned packaging build, build the Dashboard first with the repository's normal production build, install the desktop packager dependencies in `desktop/app`, set `AVERIDI_DESKTOP_VERSION` and a temporary/test Ed25519 public key, then run `npm run pack` from `desktop/app`. A signed customer build must use the protected release workflow and the real release secrets; do not substitute the temporary CI key.

### Customer installation and removal

**Windows:** Run the downloaded `Averidi-Dashboard-<version>-x64.exe`, follow the installer, and choose the per-user installation directory. Launch Averidi Dashboard from the Start Menu or desktop shortcut. To remove the application, use Windows Settings → Apps → Installed apps (or the Start Menu uninstall entry). The uninstall process does not delete local business data.

**macOS:** Open the downloaded DMG and drag `Averidi Dashboard.app` to Applications. Launch it from Applications. To remove the application, quit it and move the app bundle from Applications to Trash. This does not delete local business data.

Back up business data before reinstalling or moving to another computer, and retain the separate backup recovery key.

The build and install/uninstall smoke tests are the Item 34 acceptance checks. Launching the installed app and verifying dashboard workflows, KPI results, local processing, upgrades and full offline behaviour are covered by Items 35–38. The actual signed customer installers have not yet been produced because the release signing certificates, Apple notarization credentials and licence public key have not been provisioned. No production server, staging environment, hosted database, customer data or production credentials are used.
