-- Which account received a payment (UPI1 / UPI2 ...).
ALTER TABLE "payments" ADD COLUMN "account" TEXT;

-- Opening and closing odometer readings are verified separately.
ALTER TABLE "daily_vehicle_reports"
  ADD COLUMN "openingStatus" TEXT NOT NULL DEFAULT 'NOT_SUBMITTED',
  ADD COLUMN "openingNote" TEXT,
  ADD COLUMN "openingVerifiedByUsername" TEXT,
  ADD COLUMN "openingVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "closingStatus" TEXT NOT NULL DEFAULT 'NOT_SUBMITTED',
  ADD COLUMN "closingNote" TEXT,
  ADD COLUMN "closingVerifiedByUsername" TEXT,
  ADD COLUMN "closingVerifiedAt" TIMESTAMP(3);

-- Carry existing reports over to the per-stage statuses.
UPDATE "daily_vehicle_reports" SET
  "openingStatus" = CASE WHEN "status" = 'VERIFIED' THEN 'VERIFIED' ELSE 'PENDING' END,
  "openingVerifiedByUsername" = CASE WHEN "status" = 'VERIFIED' THEN "verifiedByUsername" END,
  "openingVerifiedAt" = CASE WHEN "status" = 'VERIFIED' THEN "verifiedAt" END,
  "closingStatus" = CASE
    WHEN "closingOdometer" IS NULL THEN 'NOT_SUBMITTED'
    WHEN "status" = 'VERIFIED' THEN 'VERIFIED'
    WHEN "status" = 'CORRECTION_REQUIRED' THEN 'CORRECTION_REQUIRED'
    ELSE 'PENDING' END,
  "closingNote" = CASE WHEN "status" = 'CORRECTION_REQUIRED' THEN "verificationNote" END,
  "closingVerifiedByUsername" = CASE WHEN "status" = 'VERIFIED' THEN "verifiedByUsername" END,
  "closingVerifiedAt" = CASE WHEN "status" = 'VERIFIED' THEN "verifiedAt" END;
