ALTER TABLE "DashboardBillingPlan"
  ADD COLUMN "externalPaypalPlanId" TEXT;
CREATE UNIQUE INDEX "DashboardBillingPlan_externalPaypalPlanId_key"
  ON "DashboardBillingPlan"("externalPaypalPlanId");
ALTER TABLE "DashboardBillingPlan"
  ADD CONSTRAINT "DashboardBillingPlan_paypal_plan_id_check"
  CHECK ("externalPaypalPlanId" IS NULL OR "externalPaypalPlanId" ~ '^P-[A-Z0-9]{5,30}$');

ALTER TABLE "DashboardCheckoutAttempt"
  ADD COLUMN "provider" TEXT NOT NULL DEFAULT 'STRIPE';
ALTER TABLE "DashboardCheckoutAttempt"
  ADD CONSTRAINT "DashboardCheckoutAttempt_provider_check"
  CHECK ("provider" IN ('STRIPE','PAYPAL'));
