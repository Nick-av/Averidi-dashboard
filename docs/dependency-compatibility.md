# Dependency compatibility decisions for application handoff

## Applied updates

- `jose` 6.2.18 and `exceljs-hardened` 5.1.1 were already incorporated into `dashboard_apps` with the matching lockfile update.
- GitHub Actions `checkout`, `setup-node` and `upload-artifact` v7 updates are already present in the branch.
- TypeScript 7.0.2 is being introduced as the native `tsc` compiler, with TypeScript 6.0.2 retained through the official `@typescript/typescript6` compatibility package for code that still imports the compiler API. The root `typescript` dependency is an npm alias to the TypeScript 6 API package; `@typescript/native` is an alias to TypeScript 7. This avoids treating TypeScript 7's version-only package root as the legacy compiler API.

## Deferred: Prisma 7.10.1

The available Dependabot branch updates the Prisma CLI to 7.10.1 but leaves `@prisma/client` at 6.19.3. That is not a coordinated major-version update.

The current application schema still declares the PostgreSQL datasource URL in `prisma/schema.prisma`, and there is no checked-in `prisma.config.ts`. A Prisma 7 migration must coordinate the CLI, client, datasource/configuration changes, generated client output and every database/migration workflow. It must be rehearsed against the existing migrations and runtime database role before adoption. This release-readiness pass therefore keeps Prisma CLI and client aligned at 6.19.3; it does not alter schema, migrations or application data access.

## Deferred: OpenTelemetry API 1.10.0

The Dependabot branch updates only `@opentelemetry/api` to 1.10.0. The current lockfile's installed OpenTelemetry packages declare peer ranges ending below 1.10.0, including `@opentelemetry/core`, `resources`, `sdk-logs`, `sdk-metrics` and trace SDK packages. The Dependabot branch also carries unrelated older lockfile entries, so importing its lockfile wholesale would undo other approved dependency updates.

Do not apply the API-only bump. Upgrade the OpenTelemetry API and its related SDK/core packages as one compatible set, then run tracing, instrumentation, build and security verification. Until that coordinated update is available, retain the current API version.

## Acceptance

The TypeScript 7/6 side-by-side setup must pass the repository type-check, Next.js build, custom-permission AST test, desktop tests and full verification workflows before it is treated as accepted. If any supported tool still requires the old compiler API and cannot use the compatibility package, revert the TypeScript 7 change rather than changing application/engine code to accommodate it.

No dependency update in this document authorizes changes to the dashboard engine, Prisma schema, migrations or customer data.
