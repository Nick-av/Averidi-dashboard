-- Align the provisioned plan catalogue with the approved workspace limits.
-- Seats count workspace memberships, including the Owner; team assignments do not multiply seats.
UPDATE "DashboardBillingPlan"
SET "entitlements" = jsonb_set(
  COALESCE("entitlements", '{}'::jsonb),
  '{quotas}',
  COALESCE("entitlements"->'quotas', '{}'::jsonb) || '{"seats":2,"teams":1,"dashboards":1}'::jsonb,
  true
),
"updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'TRIAL';

UPDATE "DashboardBillingPlan"
SET "entitlements" = jsonb_set(
  COALESCE("entitlements", '{}'::jsonb),
  '{quotas}',
  COALESCE("entitlements"->'quotas', '{}'::jsonb) || '{"seats":5,"teams":3,"dashboards":4}'::jsonb,
  true
),
"updatedAt" = CURRENT_TIMESTAMP
WHERE "code" IN ('BASIC_MONTHLY', 'BASIC_ANNUAL');
