-- Counters the marketing team has approached but which are not customers yet.
-- Mirrored to the factory's tbl_prospect_master; never turns into a Party here.

-- CreateTable
CREATE TABLE "prospects" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "ownerName" TEXT,
    "phone" TEXT,
    "beatCode" TEXT,
    "notes" TEXT,
    "leadStatus" TEXT NOT NULL DEFAULT 'WARM',
    "capturedByUsername" TEXT NOT NULL,
    "capturedByName" TEXT NOT NULL,
    "visitDate" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prospects_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "prospects_visitDate_idx" ON "prospects"("visitDate");

-- CreateIndex
CREATE INDEX "prospects_capturedByUsername_visitDate_idx" ON "prospects"("capturedByUsername", "visitDate");
