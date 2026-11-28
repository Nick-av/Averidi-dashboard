-- Basic has two billing intervals. Provider prices are attached by an administrator;
-- keep both entries inactive until their Stripe Price IDs and/or PayPal Plan IDs are validated.
INSERT INTO "DashboardBillingPlan"
  ("id", "code", "name", "entitlements", "active", "createdAt", "updatedAt", "currency", "amountMinor", "billingInterval")
VALUES
  ('dashboard-plan-basic-monthly-v1', 'BASIC_MONTHLY', 'Basic — Monthly',
   '{"dashboardAccess":true,"quotas":{"seats":5,"dashboards":4}}'::jsonb,
   false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'USD', 1172, 'month'),
  ('dashboard-plan-basic-annual-v1', 'BASIC_ANNUAL', 'Basic — Annual',
   '{"dashboardAccess":true,"quotas":{"seats":5,"dashboards":4}}'::jsonb,
   false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'USD', 14064, 'year')
ON CONFLICT ("code") DO UPDATE
SET "name" = EXCLUDED."name",
    "entitlements" = EXCLUDED."entitlements",
    "updatedAt" = CURRENT_TIMESTAMP,
    "currency" = EXCLUDED."currency",
    "amountMinor" = EXCLUDED."amountMinor",
    "billingInterval" = EXCLUDED."billingInterval";
