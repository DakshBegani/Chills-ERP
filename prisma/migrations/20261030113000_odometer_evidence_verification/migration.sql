ALTER TABLE "daily_vehicle_reports"
  ADD COLUMN "openingImageData" TEXT,
  ADD COLUMN "closingImageData" TEXT,
  ADD COLUMN "status" TEXT NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "verificationNote" TEXT,
  ADD COLUMN "verifiedByUsername" TEXT,
  ADD COLUMN "verifiedAt" TIMESTAMP(3);

CREATE INDEX "daily_vehicle_reports_status_reportDate_idx"
  ON "daily_vehicle_reports"("status", "reportDate");
