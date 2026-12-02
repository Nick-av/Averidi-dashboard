import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

/**
 * Creates the shared PostgreSQL adapter used by the hosted app, workers and
 * operational scripts. Keep the Prisma schema and PostgreSQL search_path in
 * sync: PrismaPg's schema option qualifies model queries, while pg's options
 * set the search_path used by raw SQL and database functions.
 */
export function createDashboardPrismaClient(databaseUrl: string): PrismaClient {
  let connection: URL;
  try {
    connection = new URL(databaseUrl);
  } catch {
    throw new Error("DASHBOARD_DATABASE_URL_INVALID");
  }
  if (connection.protocol !== "postgres:" && connection.protocol !== "postgresql:") {
    throw new Error("DASHBOARD_DATABASE_URL_INVALID");
  }
  const schema = connection.searchParams.get("schema") || "public";
  if (!/^[A-Za-z_][A-Za-z0-9_$]{0,62}$/.test(schema)) {
    throw new Error("DASHBOARD_DATABASE_SCHEMA_INVALID");
  }

  const existingOptions = connection.searchParams.get("options")?.trim();
  connection.searchParams.set(
    "options",
    [existingOptions, `-c search_path=${schema}`].filter(Boolean).join(" ")
  );

  const adapter = new PrismaPg(
    {
      connectionString: connection.toString(),
      max: 10,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 10_000
    },
    { schema }
  );
  return new PrismaClient({ adapter });
}
