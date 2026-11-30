# Phase 1 — item 5: tenant isolation, backups and production security

This item adds an executable acceptance gate for the Phase 1 release blocker. It does not claim that production infrastructure has been provisioned or that a live restore drill has been performed.

## Run the gate

Use Node 22, `npm ci` dependencies, OpenSSL, PostgreSQL 17 and its `pg_dump`, `pg_restore`, `createdb` and `dropdb` tools. Configure a disposable loopback database named `dashboard_test`, the public schema, and distinct owner/runtime credentials for that same database:

```sh
DASHBOARD_DATABASE_URL=postgresql://dashboard_ci_runtime:runtime-only@127.0.0.1:5434/dashboard_test?schema=public
DASHBOARD_MIGRATION_DATABASE_URL=postgresql://dashboard:owner-only@127.0.0.1:5434/dashboard_test?schema=public
npm run verify:item5
```

The runtime role must be a non-owner with no elevated PostgreSQL privileges. The migration role must be able to create and drop the uniquely named temporary restore database. Never point this command at production, the website or Analyst databases. The gate mutates its dedicated test database with fixtures and migrations.

## What is verified

### Tenant isolation

`tests/tenant-isolation.test.ts` creates two independent workspaces and authenticates a user who belongs only to the first. It verifies membership denial, rejects a cross-workspace dataset/view relational reference, rejects reading a private object from the second workspace, and calls the real job, storage-policy and storage-lifecycle GET handlers against that workspace. Each API request must be rejected with 403 and must not disclose the second workspace's dataset or view names.

Dataset and view handlers now establish workspace membership before evaluating subscription entitlement. An unrelated user therefore receives an authorization denial, not a subscription-status response that obscures the tenant boundary. Existing database constraints, permission tests, collaboration tests and storage namespace tests remain part of the wider acceptance coverage.

### Backups and restoration

- The storage lifecycle suite creates authenticated AES-256-GCM backups, validates object checksums and exact database references, restores into a separate destination, and rejects wrong keys, corrupted ciphertext, changed references and conflicting objects.
- The database recovery check writes a representative relational fixture, runs PostgreSQL 17 `pg_dump` and `pg_restore` into a new temporary database, reapplies restricted runtime grants, checks the restored database and compares row fingerprints across the application tables and migration ledger.
- The restore target and temporary dump are removed after the check. The command does not overwrite the selected source database.

The repository now includes a coordinated encrypted database + file-storage backup runner, bounded retention, a separate-environment restore command and initial RPO/RTO targets. The runner must be scheduled by the host and pointed at a dedicated protected backup destination; this commit does not provision that production scheduler, cloud vault, off-site replication or provider-side immutable retention. See `docs/backup-recovery.md` for the deployment steps and required production restore drill.

### Production security

- Production must supply an explicit HTTPS `DASHBOARD_PUBLIC_ORIGIN` containing only the origin (no path, query, fragment or credentials). Missing or malformed configuration fails closed for cookie-authenticated mutations.
- Global response headers include `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, a strict referrer policy, a restrictive permissions policy and `X-Permitted-Cross-Domain-Policies: none`.
- HSTS is enabled only for production responses. It intentionally omits `includeSubDomains` and `preload` so Dashboard configuration does not impose policy on other Averidi services.
- The gate also checks secure host-only session-cookie settings, same-origin mutation protection, shared database-backed request limits, the default OFF release mode, signed admin separation and dependency vulnerabilities. High and critical dependency findings block the audit.

## Production boundary

The gate is a local/disposable acceptance command. A passing run does not establish that production secrets, TLS termination, proxy header overwrites, database/network ACLs, storage IAM, backup schedules, alerting or incident response are correctly configured. Before release, operators must provision those controls in the actual staging/production environment and perform a separate restore drill using production-equivalent resources.

No production database, storage bucket, provider credential, deployment or other Averidi application is accessed or changed by this implementation.


## Engine boundary

This item deliberately does not run a full application build or repository-wide typecheck, because those operations traverse the protected engine area. No engine source, tests, configuration or artifacts are changed or invoked by the item 5 test sequence. CI remains deferred until the final verification stage.
