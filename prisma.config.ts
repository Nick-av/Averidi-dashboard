import dotenv from "dotenv";
import { defineConfig } from "prisma/config";

// Prisma 7 no longer loads environment files automatically. Prefer the
// Dashboard's local environment file, then fall back to the standard .env;
// real process environment variables always take precedence.
dotenv.config({ path: ".env.local" });
dotenv.config();

const datasourceUrl =
  process.env.DASHBOARD_MIGRATION_DATABASE_URL ??
  process.env.DASHBOARD_DATABASE_URL;

// Client generation and schema validation do not connect to PostgreSQL. Use a
// deliberately unreachable local URL when no DB URL is configured so those
// offline-safe commands still work. Migration/diff commands fail closed at
// connection time instead of silently falling back to runtime credentials.
const resolvedDatasourceUrl =
  datasourceUrl?.trim() ||
  "postgresql://prisma_config_missing:prisma_config_missing@127.0.0.1:1/prisma_config_missing?schema=public";

const schemaPath = process.env.DASHBOARD_PRISMA_SCHEMA_PATH || "prisma/schema.prisma";
const migrationsPath = process.env.DASHBOARD_PRISMA_MIGRATIONS_PATH;

export default defineConfig({
  schema: schemaPath,
  ...(migrationsPath ? { migrations: { path: migrationsPath } } : {}),
  datasource: {
    url: resolvedDatasourceUrl
  }
});
