-- Basic has two billing intervals. Provider prices are attached by an administrator;
-- keep both entries inactive until their dedicated Stripe price IDs are validated.
INSERT INTO "DashboardBillingPlan"
  ("id", "code", "name", "entitlements", "active", "createdAt", "updatedAt")
VALUES
  ('dashboard-plan-basic-monthly-v1', 'BASIC_MONTHLY', 'Basic — Monthly',
   '{"dashboardAccess":true,"quotas":{"seats":5,"dashboards":4}}'::jsonb,
   false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('dashboard-plan-basic-annual-v1', 'BASIC_ANNUAL', 'Basic — Annual',
   '{"dashboardAccess":true,"quotas":{"seats":5,"dashboards":4}}'::jsonb,
   false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO UPDATE
SET "name" = EXCLUDED."name",
    "entitlements" = EXCLUDED."entitlements",
    "updatedAt" = CURRENT_TIMESTAMP;
