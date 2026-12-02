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

if (!datasourceUrl) {
  throw new Error(
    "DASHBOARD_MIGRATION_DATABASE_URL or DASHBOARD_DATABASE_URL must be configured for Prisma CLI operations."
  );
}

const schemaPath = process.env.DASHBOARD_PRISMA_SCHEMA_PATH || "prisma/schema.prisma";
const migrationsPath = process.env.DASHBOARD_PRISMA_MIGRATIONS_PATH;

export default defineConfig({
  schema: schemaPath,
  ...(migrationsPath ? { migrations: { path: migrationsPath } } : {}),
  datasource: {
    url: datasourceUrl
  }
});
