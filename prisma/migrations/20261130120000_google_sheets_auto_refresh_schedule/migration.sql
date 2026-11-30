ALTER TABLE "DashboardConnectorConfiguration"
  ADD COLUMN "refreshIntervalSeconds" INTEGER NOT NULL DEFAULT 3600,
  ADD COLUMN "refreshScheduleId" TEXT;

ALTER TABLE "DashboardConnectorConfiguration"
  ADD CONSTRAINT "DashboardConnectorConfiguration_refreshIntervalSeconds_check"
  CHECK ("refreshIntervalSeconds" IN (900, 1800, 3600, 21600, 86400));
