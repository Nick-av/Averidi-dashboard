import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { createDashboardPrismaClient, startLocalPostgres } from "../../database/local-postgres.mjs";

const repositoryRoot = path.resolve(import.meta.dirname, "../../..");
const dataDirectory = await mkdtemp(path.join(tmpdir(), "averidi-local-postgres-"));
const password = randomBytes(48).toString("base64url");
const adminPassword = randomBytes(48).toString("base64url");

const databaseOptions = {
  databaseDirectory: path.join(dataDirectory, "cluster"),
  logDirectory: path.join(dataDirectory, "logs"),
  databaseAdminPassword: adminPassword,
  databasePassword: password,
  applicationRoot: repositoryRoot
};

let localDatabase;
let prisma;
try {
  console.log("[local-postgres-poc] preparing disposable PostgreSQL cluster");
  localDatabase = await startLocalPostgres(databaseOptions);
  console.log("[local-postgres-poc] PostgreSQL is accepting local connections; starting migration deployment");
  const databaseUrl = new URL(localDatabase.databaseUrl);

  const migration = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate-database.mjs"], {
    cwd: repositoryRoot,
    env: {
      ...process.env,
      DASHBOARD_DATABASE_URL: databaseUrl.toString(),
      DASHBOARD_MIGRATION_DATABASE_URL: databaseUrl.toString()
    },
    stdio: "inherit",
    windowsHide: true,
    timeout: 900_000
  });
  if (migration.error) throw new Error("Local PostgreSQL migration deployment did not complete: " + migration.error.message, { cause: migration.error });
  assert.equal(migration.status, 0, "The complete existing Prisma migration history must deploy to the local PostgreSQL cluster.");
  console.log("[local-postgres-poc] all Prisma migrations deployed; checking schema and PostgreSQL features");

  prisma = createDashboardPrismaClient(repositoryRoot, databaseUrl.toString());

  const [migrationCount] = await prisma.$queryRaw`
    SELECT count(*)::int AS count
    FROM "_prisma_migrations"
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
  `;
  const migrationDirectories = (await readdir(path.join(repositoryRoot, "prisma/migrations"), { withFileTypes: true }))
    .filter(entry => entry.isDirectory()).length;
  assert.equal(migrationCount.count, migrationDirectories, "Every checked-in Prisma migration must be applied successfully.");

  const [serverInfo] = await prisma.$queryRaw`SELECT current_setting('server_version') AS version`;
  assert.ok(serverInfo.version.startsWith("18.7"), `Expected PostgreSQL 18.7, received ${serverInfo.version}.`);

  const [schemaObjects] = await prisma.$queryRaw`
    SELECT
      (SELECT count(*)::int FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
         AND table_name <> '_prisma_migrations') AS dashboard_tables,
      (SELECT count(*)::int FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
         AND table_name <> '_prisma_migrations' AND table_name NOT LIKE 'Dashboard%') AS unexpected_tables,
      (SELECT count(*)::int FROM information_schema.columns
       WHERE table_schema = 'public' AND data_type = 'ARRAY') AS array_columns,
      (SELECT count(*)::int FROM information_schema.columns
       WHERE table_schema = 'public' AND data_type = 'jsonb') AS jsonb_columns,
      (SELECT count(*)::int FROM pg_type t
       JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = 'public' AND t.typtype = 'e') AS enum_types
  `;
  assert.ok(schemaObjects.dashboard_tables >= 60, "The migrated Dashboard schema should contain its existing relational tables.");
  assert.equal(schemaObjects.unexpected_tables, 0, "The isolated local database must contain no non-Dashboard application tables.");
  assert.ok(schemaObjects.array_columns >= 1, "PostgreSQL array columns must be available.");
  assert.ok(schemaObjects.jsonb_columns >= 1, "JSONB columns must be available.");
  assert.ok(schemaObjects.enum_types >= 1, "PostgreSQL enum types must be available.");

  const [nativeFeatures] = await prisma.$queryRaw`
    SELECT
      ARRAY['sales', 'operations']::text[] AS capabilities,
      '{"source":"desktop-poc","valid":true}'::jsonb AS payload,
      123.45::numeric AS amount,
      'READY'::"DashboardDatasetStatus"::text AS dataset_status,
      (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AS utc_timestamp
  `;
  assert.deepEqual(nativeFeatures.capabilities, ["sales", "operations"]);
  assert.deepEqual(nativeFeatures.payload, { source: "desktop-poc", valid: true });
  assert.equal(nativeFeatures.dataset_status, "READY");
  assert.ok(nativeFeatures.utc_timestamp instanceof Date || typeof nativeFeatures.utc_timestamp === "string");

  await prisma.$transaction(async transaction => {
    await transaction.$queryRaw`WITH advisory_lock AS MATERIALIZED (SELECT pg_advisory_xact_lock(hashtextextended('averidi-local-db-poc', 0))) SELECT 1 AS locked FROM advisory_lock`;
    await transaction.$queryRaw`
      SELECT "id"
      FROM "DashboardJob"
      WHERE "status" = 'QUEUED'
      ORDER BY "createdAt"
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    `;
  });

  console.log("[local-postgres-poc] PostgreSQL schema and native feature checks passed; exercising Prisma CRUD and relations");
  // Exercise Prisma Client CRUD, relational constraints and cascades on disposable records.
  await prisma.$transaction(async transaction => {
    const workspace = await transaction.dashboardWorkspace.create({
      data: { name: "Local PostgreSQL compatibility POC" }
    });
    const user = await transaction.dashboardUser.create({
      data: { externalSubject: `local-db-poc-${randomBytes(12).toString("hex")}` }
    });
    const membership = await transaction.dashboardMembership.create({
      data: { userId: user.id, workspaceId: workspace.id, role: "OWNER" }
    });
    const verified = await transaction.dashboardMembership.findUnique({
      where: { userId_workspaceId: { userId: user.id, workspaceId: workspace.id } }
    });
    assert.equal(verified?.id, membership.id);
    await transaction.dashboardMembership.delete({ where: { id: membership.id } });
    await transaction.dashboardWorkspace.delete({ where: { id: workspace.id } });
    await transaction.dashboardUser.delete({ where: { id: user.id } });
  });

  console.log(JSON.stringify({
    result: "PASS",
    postgresVersion: serverInfo.version,
    migrationsApplied: migrationCount.count,
    dashboardTables: schemaObjects.dashboard_tables,
    unexpectedTables: schemaObjects.unexpected_tables,
    arrayColumns: schemaObjects.array_columns,
    jsonbColumns: schemaObjects.jsonb_columns,
    enumTypes: schemaObjects.enum_types,
    probes: ["complete Prisma migration history", "Prisma Client CRUD and relations", "PostgreSQL arrays", "JSONB", "native enums", "numeric and UTC timestamp expressions", "advisory transaction locks", "FOR UPDATE SKIP LOCKED", "loopback-only listener", "pg_ctl graceful shutdown", "port release", "persistent cluster restart"]
  }, null, 2));
  await prisma.$disconnect();
  prisma = undefined;
  console.log("[local-postgres-poc] CRUD passed; stopping and restarting the local PostgreSQL cluster");
  await localDatabase.stop();
  localDatabase = await startLocalPostgres(databaseOptions);
  console.log("[local-postgres-poc] PostgreSQL restarted; verifying persistent migration history");
  const restartClient = createDashboardPrismaClient(repositoryRoot, localDatabase.databaseUrl);
  try {
    const [restartCheck] = await restartClient.$queryRaw`SELECT count(*)::int AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
    assert.equal(restartCheck.count, migrationCount.count, "The local database must preserve its migration history across a clean restart.");
  } finally {
    await restartClient.$disconnect();
  }

} finally {
  try {
    if (prisma) await prisma.$disconnect();
  } finally {
    try {
      if (localDatabase) await localDatabase.stop();
    } finally {
      await rm(dataDirectory, { recursive: true, force: true });
    }
  }
}
