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

-- Existing workspaces created under the account-level Trial receive the same
-- one-calendar-month subscription binding; paid or manually managed subscriptions are preserved.
INSERT INTO "DashboardSubscription"
  ("id", "workspaceId", "planCode", "status", "currentPeriodEnd", "updatedAt", "billingPlanId")
SELECT
  'trial-' || w."id", w."id", 'TRIAL', 'ACTIVE',
  w."trialStartedAt" + INTERVAL '1 month', CURRENT_TIMESTAMP, p."id"
FROM "DashboardWorkspace" w
CROSS JOIN "DashboardBillingPlan" p
WHERE p."code" = 'TRIAL'
  AND w."trialStartedAt" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "DashboardSubscription" s WHERE s."workspaceId" = w."id"
  );
