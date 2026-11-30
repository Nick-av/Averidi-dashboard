ALTER TABLE "DashboardConnectorConfiguration"
  ADD COLUMN "refreshIntervalSeconds" INTEGER NOT NULL DEFAULT 3600,
  ADD COLUMN "refreshScheduleId" TEXT;

ALTER TABLE "DashboardConnectorConfiguration"
  ADD CONSTRAINT "DashboardConnectorConfiguration_refreshIntervalSeconds_check"
  CHECK ("refreshIntervalSeconds" IN (900, 1800, 3600, 21600, 86400));

-- Existing authorized Google Sheets connections receive the same default schedule.
WITH eligible AS MATERIALIZED (
  SELECT
    c."id" AS "connectorId",
    c."workspaceId",
    c."sourceId",
    d."id" AS "datasetId",
    gen_random_uuid()::text AS "scheduleId",
    c."refreshIntervalSeconds"
  FROM "DashboardConnectorConfiguration" c
  JOIN LATERAL (
    SELECT ds."id"
    FROM "DashboardDataset" ds
    WHERE ds."workspaceId" = c."workspaceId"
      AND ds."sourceId" = c."sourceId"
      AND ds."status" <> 'ARCHIVED'
    ORDER BY ds."createdAt" ASC
    LIMIT 1
  ) d ON TRUE
  WHERE c."provider" = 'GOOGLE_SHEETS'
    AND c."enabled" = TRUE
    AND c."refreshScheduleId" IS NULL
),
inserted AS (
  INSERT INTO "DashboardJobSchedule"
    ("id", "workspaceId", "kind", "payload", "intervalSeconds", "nextRunAt", "enabled")
  SELECT
    e."scheduleId",
    e."workspaceId",
    'SOURCE_REFRESH',
    jsonb_build_object('sourceId', e."sourceId", 'datasetId', e."datasetId"),
    e."refreshIntervalSeconds",
    CURRENT_TIMESTAMP,
    TRUE
  FROM eligible e
  RETURNING "id"
)
UPDATE "DashboardConnectorConfiguration" c
SET "refreshScheduleId" = e."scheduleId"
FROM eligible e
JOIN inserted i ON i."id" = e."scheduleId"
WHERE c."id" = e."connectorId";
