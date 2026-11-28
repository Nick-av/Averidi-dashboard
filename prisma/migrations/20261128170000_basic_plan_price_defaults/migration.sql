UPDATE "DashboardBillingPlan"
SET "currency" = 'USD', "amountMinor" = 1172, "billingInterval" = 'month'
WHERE "code" = 'BASIC_MONTHLY'
  AND "externalPriceId" IS NULL
  AND "externalPaypalPlanId" IS NULL;

UPDATE "DashboardBillingPlan"
SET "currency" = 'USD', "amountMinor" = 14064, "billingInterval" = 'year'
WHERE "code" = 'BASIC_ANNUAL'
  AND "externalPriceId" IS NULL
  AND "externalPaypalPlanId" IS NULL;
