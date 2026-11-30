# Database and storage provisioning — implementation-plan item 9

**Repository:** `Nick-av/Averidi-dashboard`  
**Branch:** `app-creation`  
**Scope:** database provisioning, migrations, storage permissions, customer-data isolation and backup procedures for the hosted Dashboard.

This item prepares the complete provisioning and verification procedure using the existing application infrastructure. It does not create production accounts, databases, buckets, credentials or backups. Those resources and their secrets are to be created during the separately authorized hosting stage, after development and acceptance are complete.

## 1. Existing implementation reused

No replacement database or storage subsystem is required for this item.

- PostgreSQL is the Dashboard's relational database. Prisma schema and the ordered `prisma/migrations` chain are the source of truth.
- `DASHBOARD_DATABASE_URL` is the restricted web/worker runtime role.
- `DASHBOARD_MIGRATION_DATABASE_URL` is the separate schema-owner credential used only for controlled migrations and grants.
- `DASHBOARD_BACKUP_DATABASE_URL` is a separate read-only backup identity.
- The runtime release preflight checks database identity, non-owner role status and schema privileges. The schema check validates the expected tables, columns, completed migration names/checksums and runtime grants.
- The existing storage layer supports a private local filesystem or an S3-compatible object backend. The Dashboard owns its storage namespace and credentials; it must not use the website's upload directory, Analyst storage, or their credentials.
- Workspace-scoped storage keys, application authorization, tenant-bound database relationships, immutable writes, conditional deletion and encrypted storage backup/restore already exist.
- The coordinated backup runner already captures the database and referenced storage under the storage maintenance fence.

This stage does not change KPI logic, customer workflows, subscription rules, roles or permissions.

## 2. Production database target and isolation

Provision a dedicated PostgreSQL 17 database for Averidi Dashboard. It may be hosted by the selected managed PostgreSQL provider or by the approved Averidi infrastructure, but it must be a distinct database with its own credentials and network policy. Do not reuse the website, Analyst, sales-solutions, default `postgres`, or any shared application database.

Use the existing `public` schema unless a later, tested change explicitly supports another schema. The current database checks and backup procedures expect the production schema to match the configured Prisma schema.

Create three independent database identities:

| Identity | Purpose | Required boundary |
| --- | --- | --- |
| Migration owner | Applies Prisma migrations and grants runtime access | Used only by the release migration operation; never injected into web/worker runtime |
| Runtime | Web and worker CRUD | No superuser, CREATEDB, CREATEROLE, REPLICATION or BYPASSRLS; must not own or inherit ownership of application tables; no schema CREATE or migration-ledger writes |
| Backup reader | Reads a consistent database dump | Separate from runtime and migration identities; read-only access sufficient for PostgreSQL 17 `pg_dump` |

The runtime role receives only schema USAGE, SELECT/INSERT/UPDATE/DELETE on Dashboard application tables, and SELECT on `_prisma_migrations`. It receives no DDL, table ownership, migration-ledger write, role-management or database-management permissions. The existing grant script enforces the non-owner role boundary and applies these grants.

The database provider/network must require encrypted connections and restrict inbound connections to the Dashboard application host and approved maintenance/backup operators. Use provider-side TLS verification (prefer `sslmode=verify-full` with the provider CA when supported); do not rely on an unverified public database endpoint. Keep passwords URL-encoded in PostgreSQL connection URLs.

## 3. Database provisioning and migration sequence

Perform these operations only against a new, dedicated, empty Dashboard database during hosting/staging setup:

1. Create the database and the three roles above using the database provider's administrative interface or approved infrastructure automation. Store credentials in the host's restricted configuration/secrets store, not in Git or a release artifact.
2. Configure `DASHBOARD_DATABASE_URL` for the runtime role and `DASHBOARD_MIGRATION_DATABASE_URL` for the migration owner. Both URLs must resolve to the same host, port, database and schema, but have different usernames.
3. Configure `DASHBOARD_BACKUP_DATABASE_URL` for the separate read-only backup role. It must target the same database but use a different username from the runtime role.
4. Validate the schema source and migration chain in development before applying it to the hosted test database:
   ```sh
   npm run db:validate
   npm run verify:database
   npm run verify:database:upgrade
   npm run test:database-runtime-role
   ```
   These commands are for disposable development resources; never point the development verification suite at live customer data.
5. For a controlled hosted release, use the existing release supervisor's migration-enabled activation path. It verifies the migration/runtime identity boundary, applies the packaged Prisma migrations with the migration-owner credential, applies restricted runtime grants, and then runs database and storage preflight before serving traffic. Do not run `prisma db push`, edit migration history, or bypass a failed migration.
6. Confirm the resulting database with the existing database check under the runtime identity. It verifies the selected database and role, expected Prisma tables/columns, all packaged migration names and checksums, schema USAGE without CREATE, CRUD grants on application tables and read-only access to the migration ledger.
7. Confirm the runtime role cannot perform DDL or write to the migration ledger using the existing runtime-role integration test in the disposable hosted test environment.

The release supervisor is designed to run the migration before launching the candidate release. Migration-owner credentials remain outside the web/worker environment. A failed migration or failed post-migration grant/preflight is a release blocker; do not weaken the checks or point the application at a partially prepared database.

## 4. Storage provider and bucket separation

### Working provider assumption

The intended provider is **Cloudflare R2**, because it offers an S3-compatible API and may be the same provider used by the Averidi website. This remains a hosting-time provider confirmation, not a claim that the website's current hosting or storage has been inspected.

Create a **separate, private R2 bucket owned by Averidi Dashboard**. Do not place Dashboard customer uploads in the website's public asset bucket, website upload folder, or any bucket shared with another Averidi product. Using the same provider account is acceptable; sharing the bucket, access keys, public access policy or storage namespace is not.

Configure the existing backend using:

- `DASHBOARD_STORAGE_BACKEND=object`
- `DASHBOARD_OBJECT_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com`
- `DASHBOARD_OBJECT_BUCKET=<dedicated-private-dashboard-bucket>`
- `DASHBOARD_OBJECT_REGION=auto`
- `DASHBOARD_OBJECT_ACCESS_KEY_ID=<dashboard-bucket-scoped-access-key>`
- `DASHBOARD_OBJECT_SECRET_ACCESS_KEY=<dashboard-bucket-scoped-secret>`

Use the provider's account-specific S3 API endpoint and the R2 region value `auto`. The existing object configuration accepts `auto`. Keep the endpoint as an HTTPS origin, without a bucket path, query, fragment or embedded credentials.

Create credentials scoped to the Dashboard bucket only, with the read/write/list/delete operations required by the application and provider acceptance probe. Do not use an account-wide token when a bucket-scoped token is available. Keep the bucket private; do not enable public bucket access or expose customer objects through a public custom domain. The application performs authenticated object requests through its server-side storage layer.

The release configuration currently requires `DASHBOARD_STORAGE_ROOT` to be present even when `DASHBOARD_STORAGE_BACKEND=object`. For the object backend, set it to an absolute private, non-public path reserved for local-backend compatibility; do not point it at website uploads or a public static directory. The object backend uses the dedicated bucket as the actual customer file store.

### Object ownership and tenant isolation

The existing storage key layout is workspace-scoped:

- `uploads/{workspace}/{dataset}/{version}/source.bin`
- `processed/{workspace}/{artifact}.bin`
- `snapshots/{workspace}/{artifact}.bin`
- `reports/{workspace}/{artifact}.bin`
- `exports/{workspace}/{artifact}.bin`
- `temporary/{workspace}/{artifact}.bin`

Request-facing storage access must continue through the workspace authorization layer. Worker operations use authorized tenant-scoped jobs. Never accept arbitrary object keys from a customer or bypass the workspace authorization check. Database foreign keys bind workspace-owned records and cross-workspace relationships; they complement, but do not replace, request and worker authorization.

The object backend uses signed HTTPS requests, immutable conditional writes and conditional deletion for retention operations. The provider must honor the conditional-delete semantics; an implementation that silently ignores the object fingerprint is not accepted.

### R2 acceptance

A local S3-compatible HTTPS fixture is useful development evidence, but it does not certify R2. Once the private R2 bucket and bucket-scoped credentials exist in the hosting/staging environment, run the existing provider probe against a disposable prefix in that bucket:

```sh
DASHBOARD_STORAGE_BACKEND=object \
DASHBOARD_STORAGE_WRITE_CHECK=true \
npm run storage:provider-check
```

Accept the provider only if the probe verifies TLS, immutable PUT, read-back, ListObjectsV2 inventory, rejection of a mismatched conditional DELETE, and successful deletion of only the probe's own object. Also verify the bucket is private and credentials cannot access another bucket. If R2's behaviour differs from the existing S3-compatible contract, stop and investigate; do not weaken conditional deletion, tenant checks or the provider test to force acceptance.

## 5. Coordinated database and file-storage backups

Database and file storage are separate persistence systems and must be backed up as one coordinated recovery point. Use the existing `npm run backup:run` runner, not an unrelated database dump and storage copy taken at arbitrary times.

The runner:

- Requires the worker to be disabled for the backup window and uses the storage-maintenance lease to fence storage publications and cleanup.
- Uses the separate read-only `DASHBOARD_BACKUP_DATABASE_URL` role for PostgreSQL 17 `pg_dump`.
- Encrypts the custom-format database dump using AES-256-GCM without writing a plaintext dump to disk.
- Uses the existing encrypted storage backup for object contents and manifest, including checksums, sizes and exact database references.
- Publishes a backup as COMPLETE only after both database and storage backup succeed; incomplete attempts are not recovery points.
- Uses separate 32-byte keys: `DASHBOARD_DATABASE_BACKUP_KEY` and `DASHBOARD_STORAGE_BACKUP_KEY`.
- Requires `DASHBOARD_BACKUP_ROOT` to be an absolute private directory with mode 0700, separate from the active storage root. Backup files are restricted to mode 0600.
- Defaults to 30-day local backup retention, with a configurable 7–3650-day range. Retention of an external backup vault is managed separately.

Keep backup keys in a restricted secrets manager or backup-operator environment, separate from the backup destination. Loss of either matching key makes the corresponding backup component unrecoverable.

The backup destination must be a dedicated encrypted backup volume or restricted remote-mounted backup vault, not the application storage bucket, active storage root, release directory or the same host disk as the only disaster-recovery copy. The current runner writes to a filesystem path; it does not directly upload backups to R2. If encrypted backup copies are later replicated to a separate R2 backup bucket, that replication must be a separately configured and verified operation and must not be mistaken for functionality provided by this runner.

Initial operational targets are RPO 24 hours and RTO 4 hours, as recorded in the existing backup runbook. These are planning targets, not a customer SLA. Validate them with production-equivalent data volume and provider performance.

Schedule `npm run backup:scheduled` at least daily through the host scheduler, using the configured worker service unit and restricted backup environment. Configure failure notifications and confirm each scheduled run creates a new COMPLETE manifest. A scheduled command or cron entry alone is not evidence of a successful backup.

## 6. Restore and recoverability acceptance

Never restore over the live database or live bucket.

For a recovery drill:

1. Provision a separate empty recovery database with distinct migration-owner and runtime roles.
2. Provision a separate empty recovery storage destination. For R2, use a different private recovery bucket and different bucket-scoped credentials; do not point restore at the source bucket.
3. Supply the original database and storage backup keys to the restricted recovery operator environment.
4. Disable the worker and run the existing `npm run backup:restore -- /absolute/path/to/completed-backup-directory` command with the recovery database and storage settings.
5. Confirm the restore verifies the encrypted dump, restores without overwriting existing tables, reapplies restricted runtime grants, restores file objects and checks their exact database references, checksums and sizes.
6. Run database, storage, worker/readiness and customer-journey acceptance checks against the isolated recovery environment.
7. Measure elapsed restore time and the actual recoverable data point; record evidence against the RPO/RTO targets.

The restore command rejects a source database as the target, non-empty recovery databases, conflicting storage objects, incorrect keys and mismatched database references. If storage restore fails after the database restore, keep the isolated recovery target quarantined for diagnosis; never point customer traffic at it.

Run the existing development verification before the hosted restore drill:

```sh
npm run verify:storage
npm run verify:backup
npm run verify:database:recovery
```

These checks exercise disposable development resources. They are not a substitute for the later real-provider R2 probe, scheduled hosted backup or full isolated restore drill.

## 7. Completion boundary

The repository already contains the database migration, least-privilege grant, runtime schema preflight, tenant-bound relational model, private storage, S3-compatible object protocol, storage lifecycle and coordinated encrypted backup/restore implementations. This item records the production provisioning contract and the exact order in which those existing mechanisms are to be used.

**Completed in development:** provisioning procedure, identity separation, migration and grant path, storage ownership and tenant boundaries, provider acceptance command, coordinated backup/restore procedure and verification commands are documented against the existing implementation.

**Reserved for the actual hosting stage:** creation of the PostgreSQL database and roles, creation of the private R2 bucket and bucket-scoped credentials, network/TLS restrictions, backup vault/volume and scheduler, execution of real-provider acceptance, and a full hosted restore drill. No production resources or credentials are created by this commit.
