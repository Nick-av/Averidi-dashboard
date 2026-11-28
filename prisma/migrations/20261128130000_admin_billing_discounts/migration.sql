CREATE TABLE "DashboardBillingDiscount" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "percentageOff" INTEGER NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT false,
  "stripeCouponId" TEXT,
  "stripePromotionCodeId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DashboardBillingDiscount_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DashboardBillingDiscount_percentage_check" CHECK ("percentageOff" BETWEEN 1 AND 100),
  CONSTRAINT "DashboardBillingDiscount_code_check" CHECK ("code" ~ '^[A-Z0-9][A-Z0-9_-]{2,63}$')
);
CREATE UNIQUE INDEX "DashboardBillingDiscount_code_key" ON "DashboardBillingDiscount"("code");
CREATE UNIQUE INDEX "DashboardBillingDiscount_stripeCouponId_key" ON "DashboardBillingDiscount"("stripeCouponId");
CREATE UNIQUE INDEX "DashboardBillingDiscount_stripePromotionCodeId_key" ON "DashboardBillingDiscount"("stripePromotionCodeId");
