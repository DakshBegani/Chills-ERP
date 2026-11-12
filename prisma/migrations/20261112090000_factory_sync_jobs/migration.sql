-- Outbox for mirroring app writes into the factory database (ChillsAmo_ERP2627).
-- One row per order/invoice/payment; stays PENDING until it lands in the factory.

-- CreateTable
CREATE TABLE "factory_sync_jobs" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "appId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "factoryRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "factory_sync_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "factory_sync_jobs_kind_appId_key" ON "factory_sync_jobs"("kind", "appId");

-- CreateIndex
CREATE INDEX "factory_sync_jobs_status_createdAt_idx" ON "factory_sync_jobs"("status", "createdAt");
