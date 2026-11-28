-- Commercial Trial plan policy. Basic remains explicitly configured by an administrator
-- because its provider price IDs are environment/account-specific.
INSERT INTO "DashboardBillingPlan"
  ("id", "code", "name", "entitlements", "active", "createdAt", "updatedAt")
VALUES
  ('dashboard-plan-trial-v1', 'TRIAL', 'Trial',
   '{"dashboardAccess":true,"quotas":{"dashboards":1,"teams":2}}'::jsonb,
   true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO UPDATE
SET "name" = EXCLUDED."name",
    "entitlements" = EXCLUDED."entitlements",
    "active" = true,
    "updatedAt" = CURRENT_TIMESTAMP;
