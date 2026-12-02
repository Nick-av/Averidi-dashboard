# Dependency compatibility decisions for application handoff

## Prisma ORM 7.10.1

The branch now upgrades `prisma` and `@prisma/client` together to 7.10.1 and uses the matching PostgreSQL driver adapter:

- `@prisma/adapter-pg` 7.10.1
- `pg` 8.16.3
- `dotenv` 16.6.1
- A shared Dashboard Prisma-client factory keeps runtime, migration, recovery and acceptance connections on the same adapter and connection-pool settings. The legacy generator's runtime DMMF is used only for table/column verification metadata; no internal Prisma package is required.

The repository is explicitly configured as an ES module as required by Prisma 7. The existing `.js` files are browser-only scripts and contain no CommonJS entry points; Node CommonJS scripts retain the `.cjs` extension. The schema continues using the legacy `prisma-client-js` generator for the smallest compatible import change; the provider remains supported in Prisma 7 but is deprecated for future migration. The database URL has moved out of `schema.prisma` into `prisma.config.ts`. The config explicitly loads `.env.local` and `.env`, and uses the migration URL for CLI operations when supplied. Client generation and schema validation can run without database credentials using a deliberately unreachable local placeholder; migration and drift commands therefore cannot silently fall back to a runtime database URL.

The adapter factory explicitly reads the PostgreSQL `schema` parameter and applies it both to PrismaPg's schema option and PostgreSQL's `search_path`. This is required for isolated schema-based acceptance/recovery workflows and raw SQL functions. It also preserves the existing 5-second connection timeout and 10-connection pool ceiling.

The Prisma 7 upgrade must pass the isolated database migration rehearsal, schema drift check, runtime-role checks, recovery tests, typecheck and full hosted/desktop acceptance before release. No schema migration or customer data change is included in this dependency upgrade.

## OpenTelemetry

- `@vercel/otel` is updated to 2.3.0.
- The current Vercel wrapper and its OpenTelemetry SDK 2.x peer set are retained.
- `@opentelemetry/api` remains at 1.9.1 intentionally. OpenTelemetry SDK 2.x packages declare peer ranges below 1.10.0; moving the API alone to 1.10.0 would create an incompatible dependency tree. The SDK 3.x line is a separate breaking migration and is not mixed into this application update until the Vercel wrapper supports it and the instrumentation is verified as a coordinated set.

## Other applied dependency updates

- `jose` 6.2.18 and `exceljs-hardened` 5.1.1.
- GitHub Actions `checkout`, `setup-node` and `upload-artifact` v7 updates.
- TypeScript 7.0.2 with TypeScript 6.0.2 retained through the compatibility package for existing compiler-API consumers.

No dependency update authorizes changes to the dashboard engine, Prisma data models, migration history or customer data.
