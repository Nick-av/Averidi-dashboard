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

-- Link legacy Trial subscriptions to the quota-bearing catalog row.
UPDATE "DashboardSubscription" s
SET "billingPlanId" = p."id",
    "currentPeriodEnd" = COALESCE(s."currentPeriodEnd", COALESCE(w."trialStartedAt", w."createdAt") + INTERVAL '1 month'),
    "status" = CASE WHEN COALESCE(s."currentPeriodEnd", COALESCE(w."trialStartedAt", w."createdAt") + INTERVAL '1 month') <= CURRENT_TIMESTAMP THEN 'INACTIVE' ELSE s."status" END
FROM "DashboardBillingPlan" p, "DashboardWorkspace" w
WHERE p."code" = 'TRIAL'
  AND s."workspaceId" = w."id"
  AND s."planCode" = 'TRIAL'
  AND s."billingPlanId" IS NULL;

-- Existing workspaces created under the account-level Trial receive the same
-- one-calendar-month subscription binding; paid or manually managed subscriptions are preserved.
INSERT INTO "DashboardSubscription"
  ("id", "workspaceId", "planCode", "status", "currentPeriodEnd", "updatedAt", "billingPlanId")
SELECT
  'trial-' || w."id", w."id", 'TRIAL',
  CASE WHEN w."trialStartedAt" + INTERVAL '1 month' > CURRENT_TIMESTAMP THEN 'ACTIVE' ELSE 'INACTIVE' END,
  w."trialStartedAt" + INTERVAL '1 month', CURRENT_TIMESTAMP, p."id"
FROM "DashboardWorkspace" w
CROSS JOIN "DashboardBillingPlan" p
WHERE p."code" = 'TRIAL'
  AND w."trialStartedAt" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "DashboardSubscription" s WHERE s."workspaceId" = w."id"
  );
