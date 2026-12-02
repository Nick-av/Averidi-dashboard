CREATE TABLE "DashboardDesktopLicense" (
  "id" TEXT NOT NULL,
  "licenseId" TEXT NOT NULL,
  "installationId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "customerEmail" TEXT NOT NULL,
  "planCode" TEXT NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3),
  "offlineUntil" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DashboardDesktopLicense_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DashboardDesktopLicense_licenseId_key" ON "DashboardDesktopLicense"("licenseId");
CREATE INDEX "DashboardDesktopLicense_installationId_status_idx" ON "DashboardDesktopLicense"("installationId", "status");
CREATE INDEX "DashboardDesktopLicense_userId_status_idx" ON "DashboardDesktopLicense"("userId", "status");
ALTER TABLE "DashboardDesktopLicense" ADD CONSTRAINT "DashboardDesktopLicense_userId_fkey" FOREIGN KEY ("userId") REFERENCES "DashboardUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "DashboardDesktopLicenseNotification" (
  "id" TEXT NOT NULL,
  "licenseRecordId" TEXT NOT NULL,
  "event" TEXT NOT NULL,
  "scheduledAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL,
  "leaseUntil" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3),
  "lastErrorCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DashboardDesktopLicenseNotification_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DashboardDesktopLicenseNotification_licenseRecordId_event_key" ON "DashboardDesktopLicenseNotification"("licenseRecordId", "event");
CREATE INDEX "DashboardDesktopLicenseNotification_status_nextAttemptAt_idx" ON "DashboardDesktopLicenseNotification"("status", "nextAttemptAt");
ALTER TABLE "DashboardDesktopLicenseNotification" ADD CONSTRAINT "DashboardDesktopLicenseNotification_licenseRecordId_fkey" FOREIGN KEY ("licenseRecordId") REFERENCES "DashboardDesktopLicense"("id") ON DELETE CASCADE ON UPDATE CASCADE;
