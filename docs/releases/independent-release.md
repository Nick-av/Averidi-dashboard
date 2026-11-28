# Independent Dashboard releases

Audit reference 9 adds a Linux/Node 22 build, installation, activation and application rollback path. It uses the existing Next production server, dedicated database/storage checks and separately leased worker. The website, Analyst, production service and routing are unchanged. Nothing here installs a service, connects SSH, provisions infrastructure or deploys automatically.

## Build and artifact trust

Use a committed, reviewed Dashboard checkout. `npm run release:build -- /absolute/output/outside-checkout version` exports only committed application/configuration/dependency-lock/test source into a temporary directory, installs locked dependencies and generates Prisma, checks source isolation and creates a fresh Next build. Runtime/owner credentials, application environment variables, `.env` files and the developer's npm user configuration are excluded. The build uses OFF and a deliberately unreachable build-only database URL. Uncommitted source and an existing output directory are refused.

The resulting directory includes the build, source required by the worker, locked dependencies and `release.json`. Before the artifact is sealed, the build pipeline validates a non-empty Next build ID, the production server manifest, route manifest, App Router manifest, the configured `/dashboard/app` base path and the compiled `/api/health/ready` route. Artifact verification repeats these checks at install and activation, so a build with a missing/incomplete server output or readiness route cannot be promoted. Its SHA-256 digest identifies the complete manifest; the manifest records every file's path, byte count, content hash and mode, safe relative links, committed revision, version, platform/architecture, Node major and migration checksums. Verification rejects changed/missing/extra files, unsafe links, secret/environment files, incomplete packages and foreign products. Only Next's local `.next/cache` contents may change; a symlink at that cache path is refused. Builds and hosts must have compatible Linux architecture, libc/OpenSSL and Node 22. This is a self-contained directory artifact, not a Docker image or static export.

The manual `Build independent Dashboard release artifact` GitHub workflow builds the selected committed revision and uploads a tar archive plus archive checksum and manifest digest. Tar preserves relative links and executable permissions. Obtain the digest through a trusted review/CI channel; a checksum supplied alongside an untrusted artifact is not proof of authenticity. Transfer and extract only a reviewed archive as an unprivileged deployment user into a private staging directory, then verify/install it with that trusted manifest digest. This workflow has read-only repository permissions and no deployment credentials or deploy step. Successful hosted execution remains acceptance work, not a claim made from local tests.

## Host preparation

Use a dedicated OS user, a separate Dashboard database with a restricted non-owner runtime role, and a migration owner. Keep private storage independent of release directories. The example runtime and migration JSON files under `infrastructure/releases` are placeholders, not live configuration. Place actual files outside the artifact at `HOST_ROOT/runtime.json` and `HOST_ROOT/migration.json`, owned by the deployment user with mode 0600. `HOST_ROOT` must be that user's real, private 0700 directory. Initialization refuses a nonempty unrelated directory.

```bash
node scripts/dashboard-release.mjs init /absolute/dashboard-host
node scripts/dashboard-release.mjs verify /absolute/staged-artifact TRUSTED_MANIFEST_DIGEST
node scripts/dashboard-release.mjs install /absolute/dashboard-host /absolute/staged-artifact TRUSTED_MANIFEST_DIGEST
node scripts/dashboard-release.mjs serve /absolute/dashboard-host
```

Run the foreground supervisor under a dedicated process manager. `averidi-dashboard.service.example` is a reviewable systemd example only; adapt Node/tool paths, provision the dedicated user/directories and review it before a separately authorized installation. `KillMode=control-group` ensures supervisor and children stop together even after a crash. Node and util-linux `flock` are required. A kernel file lock prevents two supervisors owning the same root. The internal entry point verifies possession of the locked file descriptor.

The control endpoint binds only to loopback and authenticates each bounded request using a random 256-bit capability in a private 0600 `control.json`. It has no public HTTP route, shell execution or SSH support. Only an OS principal allowed to read this private host directory can operate it. The web server also binds only to loopback; independently approved HTTPS ingress remains necessary. Never expose either loopback listener through an unrestricted proxy.

Runtime configuration accepts Dashboard settings only. Generic app variables, Node preload hooks, migration-owner settings and development/test settings are refused. Runtime processes receive no inherited application environment or owner credential. Cross-product bridges/integration remain forced OFF. Customer release defaults to OFF; a healthy process is not customer authorization. Config changes require a supervisor restart. Existing authentication, billing, connector, release and tenant policies still apply.

## Production configuration (independent Dashboard)

The production template is `infrastructure/releases/runtime.example.json`; the separate migration-owner template is `infrastructure/releases/migration.example.json`. Copy them to the private host root as `runtime.json` and `migration.json` (both owned by the deployment user, mode 0600; host root mode 0700). Replace every `REPLACE_` value with credentials generated for this Dashboard only. Never commit the completed files or paste credentials into chat.

Development remains isolated in `.env.example` and `compose.yaml` with the local `dashboard_dev` database. Staging uses `infrastructure/releases/staging.runtime.example.json` and `staging.migration.example.json`, its own `averidi_dashboard_staging` database and storage directory, and a separately provisioned staging hostname/sender. Production uses `runtime.example.json` and `migration.example.json`, its own `averidi_dashboard_prod` database and storage directory. Never reuse a database, storage bucket, session secret, backup key, email API key or migration role between these environments.\n\nThe initial production target is the separate `app.averidi.com` hostname. DNS must point to the approved ingress host before Caddy can issue/renew TLS. The supplied Caddy file routes only `/dashboard/app` and returns 404 for other paths; it does not alter the main website. The app and worker run as the dedicated `dashboard` OS user, the app binds to loopback port 3000, and Caddy overwrites `X-Dashboard-Client-IP`. Only with this exclusive ingress boundary should the runtime enable trusted-proxy rate limiting.

The database is a dedicated `averidi_dashboard_prod` PostgreSQL database. Create separate `dashboard_runtime` and `dashboard_migrations` roles; the runtime role must not own tables or have elevated privileges. The migration owner URL is held only in private `migration.json` and is never passed to the web or worker. Apply migrations through the release supervisor's explicit `--migrate` path after a verified backup.

The initial storage target is a persistent, Dashboard-only local directory at `/var/lib/averidi-dashboard-data`, outside release directories and mode 0700. If an independently provisioned S3-compatible service is selected instead, use its Dashboard-only credentials and set all five object-storage values; do not reuse website/Analyst buckets or credentials. The backup encryption key is independent of the session key and must be stored in the operator's secret manager as well as the private runtime configuration.

Generate secrets without sending them to ChatGPT or committing them:

```bash
openssl rand -hex 32  # DASHBOARD_SESSION_SECRET
openssl rand -hex 32  # DASHBOARD_STORAGE_BACKUP_KEY
```

Configure a Dashboard-specific Resend API key and verified sender. The staging template keeps customer release `OFF`. The production template explicitly sets customer release to `GENERAL` rather than relying on a default. Billing, self-service checkout, external integrations, admin bridge and data connectors remain `false` until their own production acceptance and explicit activation. Do not install the production template until its real credentials, DNS, TLS ingress, database, persistent storage and email sender have been provisioned and verified. Local email/password authentication is used; no customer OIDC provider is required.

After copying the templates and replacing secrets, run:

```bash
node scripts/dashboard-release.mjs init /var/lib/averidi-dashboard-host
# Copy the completed private runtime.json and migration.json into this directory.
chmod 0700 /var/lib/averidi-dashboard-host
chmod 0600 /var/lib/averidi-dashboard-host/runtime.json /var/lib/averidi-dashboard-host/migration.json
npm run release:config:check -- /var/lib/averidi-dashboard-host
```

The checker validates both private files, exact HTTPS public URL/origin agreement, strong independent keys, email sender format, database identity, distinct runtime/migration principals, storage configuration and disabled-by-default feature flags without printing secrets or connecting to the database. A successful check is configuration validation only; it does not prove DNS, TLS issuance, database provisioning, sender verification, object-store access or a live release. Those are checked by the release supervisor and operator acceptance on the actual host.

## Database and runtime startup preflight (item 6)

The production runtime receives only the private host's `DASHBOARD_DATABASE_URL`; it does not inherit `DATABASE_URL`, development credentials or the migration-owner URL. The release supervisor runs the database preflight before starting the web process or worker. It verifies a live PostgreSQL connection, the exact configured database and role, non-elevated runtime-role attributes, schema USAGE without CREATE, and absence of table ownership. It then checks every Prisma model table and column, the complete ordered migration ledger and each committed migration checksum, and the runtime grants required for CRUD on application tables while keeping the migration ledger read-only. Any missing table/column, pending/unknown/changed migration, identity mismatch, insufficient grant or connection failure prevents the release from becoming ready. The readiness endpoint independently checks the live database and worker before ingress should route traffic.

The migration-owner URL is used only by the explicit migration path. The supervisor checks it against the same database/schema and a distinct principal before migration; the web process and worker never receive it. Never set a production fallback to a development database. A successful Next build or configuration-only check is not evidence of database readiness. On startup preflight failure, the supervisor keeps the application offline and reports a safe degraded status; inspect the host-side release event/error code and correct the private configuration, database grants or migration state before activating traffic.

Monitoring uses `infrastructure/monitoring/monitor.env.example`; set the production readiness URL, same dedicated read-only runtime DB role and storage location, plus an authenticated alert webhook. Install the provided systemd monitor timer only after validating the monitoring environment and alert receiver. Keep the watchdog on a separate host if that failure domain is required.

## Activation, rollback and recovery

```bash
node scripts/dashboard-release.mjs status /absolute/dashboard-host
node scripts/dashboard-release.mjs activate /absolute/dashboard-host NEW_DIGEST
node scripts/dashboard-release.mjs rollback /absolute/dashboard-host
```

The supervisor serializes operations and rejects stale expected state. It verifies the installed artifact before executing it, stops/drains its old worker and web process, checks the dedicated runtime role/database/private storage, starts a new worker and waits for that worker's first committed heartbeat, starts Next, and requires two real readiness successes while both new processes remain alive. State is committed only after readiness succeeds, using a flushed temporary file, atomic rename and flushed directory metadata. The previous release is retained. An unhealthy same-schema candidate is stopped and the old release is restarted and checked before returning failure. Promotion has a brief interruption; it is not a zero-downtime or multi-host orchestrator. Worker abort/lease recovery reuses the existing queue behavior.

Application rollback requires identical migration histories. Database downgrades are never executed. Review stored-data and queued-job compatibility before approving a rollback; matching migration history is a necessary guard and does not prove semantic compatibility. A release with a new migration chain requires the explicit command below and separate private migration-owner configuration:

```bash
node scripts/dashboard-release.mjs activate /absolute/dashboard-host NEW_DIGEST --migrate
```

The migration preflight verifies a matching dedicated database/schema, distinct non-elevated runtime role and unchanged applied migration checksums/prefix. Before any migration write, durably flushed state enters maintenance and clears rollback. The existing forward-only migration/grant commands then run; the owner credential is passed only to these short-lived commands, never to the web process or worker. Failure or interruption after this fence keeps the application stopped. Install a corrected candidate containing the same applied history and retry `activate … --migrate`. Do not force an old application against uncertain/new schema or remove ledger rows to bypass the fence. Make and verify the existing database/storage backups before an authorized real migration; the release tool does not silently create a customer-data copy or assume a backup exists.

Unexpected process loss stops the remaining owned process and exposes degraded status. An operator can reactivate the same verified release or roll back to a same-schema previous release. On supervisor restart, the last committed release is verified and restarted; a migration-maintenance fence prevents automatic boot. Structured `events.jsonl` records lifecycle events and safe error codes without command output, runtime settings or secrets. Keep old artifacts needed for rollback; this implementation never prunes customer data, storage or releases automatically.

## Local verification and scope

`npm run test:releases` verifies integrity, secret/link boundaries, private host installation, environment isolation and the actual exclusive-lock/authenticated-control behavior. `npm run verify:releases` requires Node 22, a committed source tree, the disposable loopback `dashboard_test` database and separate runtime/migration roles. It refuses development/customer database URLs before fixture work, runs unit/type checks and builds a real committed artifact in a clean context. Native lifecycle acceptance relocates that build and tests the real Next process and worker: activation, OFF preservation, promotion/rollback, unhealthy-candidate recovery, stale operations, migration fencing, forward repair, maintenance-fenced restart, healthy restart and retained database/storage fixtures. The only extra acceptance migration executes `SELECT 1`; its fixture receipt is removed after fixture processes stop, exclusively in the guarded disposable database.

Actual host/service/HTTPS provisioning, deployed monitoring (220), hosted CI and full final acceptance (228–230) remain separate. This infrastructure does not enable billing, data-provider connections, production release or any external Averidi integration.
\n\n## Build and startup sequencing (item 7)\n\nThe production build is a separate artifact-generation step: `npm run release:build -- /absolute/output/outside-checkout version`. It installs the locked dependencies, generates Prisma, runs the source/security checks, completes `next build`, and then validates the actual Next server output before sealing or copying the artifact. A failed command or missing build output aborts the build; it is never followed by a server start.\n\nThe host accepts only a sealed artifact whose build ID, server manifests, `/dashboard/app` base path and compiled readiness route are present and valid. Installation verifies this output, and activation verifies it again before database preflight, worker startup, or web startup. Activation waits for the worker's explicit ready message before starting Next, then requires two consecutive successful application readiness checks while both processes remain alive. Any failure stops the candidate and prevents activation; for same-schema releases the supervisor attempts to restore the previous healthy release. Run the foreground host supervisor under the reviewed process manager only after the build artifact has been generated and installed.\n