ALTER TABLE "DashboardBillingPlan" DROP CONSTRAINT "DashboardBillingPlan_price_mapping_check";
ALTER TABLE "DashboardBillingPlan" ADD CONSTRAINT "DashboardBillingPlan_price_mapping_check" CHECK (
  (
    "externalPriceId" IS NULL AND "externalPaypalPlanId" IS NULL AND
    "currency" IS NULL AND "amountMinor" IS NULL AND "billingInterval" IS NULL
  ) OR (
    ("externalPriceId" IS NOT NULL OR "externalPaypalPlanId" IS NOT NULL) AND
    "currency" IS NOT NULL AND "amountMinor" IS NOT NULL AND "amountMinor" >= 0 AND
    "billingInterval" IN ('month','year') AND
    ("externalPriceId" IS NULL OR "externalPriceId" ~ '^price_[A-Za-z0-9]{1,100}$') AND
    ("externalPaypalPlanId" IS NULL OR "externalPaypalPlanId" ~ '^P-[A-Z0-9]{5,30}$') AND
    "currency" ~ '^[A-Z]{3}$'
  )
);
ALTER TABLE "DashboardBillingBinding" DROP CONSTRAINT "DashboardBillingBinding_resource_check";
ALTER TABLE "DashboardBillingBinding" ADD CONSTRAINT "DashboardBillingBinding_resource_check"
  CHECK ("externalSubscriptionId" ~ '^(sub_[A-Za-z0-9]{1,100}|I-[A-Z0-9]+)$');
ALTER TABLE "DashboardBillingCustomer" ADD CONSTRAINT "DashboardBillingCustomer_provider_check"
  CHECK ("provider" IN ('STRIPE','PAYPAL'));
