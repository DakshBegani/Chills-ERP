CREATE TABLE "daily_vehicle_reports" (
    "id" TEXT NOT NULL,
    "reportDate" DATE NOT NULL,
    "username" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "roleCode" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "vehicleName" TEXT NOT NULL,
    "openingOdometer" DECIMAL(12,1) NOT NULL,
    "closingOdometer" DECIMAL(12,1),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "daily_vehicle_reports_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "daily_vehicle_reports_reportDate_username_key" ON "daily_vehicle_reports"("reportDate", "username");
CREATE INDEX "daily_vehicle_reports_reportDate_vehicleId_idx" ON "daily_vehicle_reports"("reportDate", "vehicleId");
