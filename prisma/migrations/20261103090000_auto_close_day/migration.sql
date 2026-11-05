-- A day left open overnight is closed automatically by the 04:30 sweep.
-- Recorded separately from closingOdometer so the report can show "not closed
-- by the employee" rather than inventing a reading.
ALTER TABLE "daily_vehicle_reports" ADD COLUMN "autoClosedAt" TIMESTAMP(3);

-- Finding days still open is the sweep's only query.
CREATE INDEX "daily_vehicle_reports_autoClosedAt_idx"
  ON "daily_vehicle_reports"("reportDate", "autoClosedAt");
