-- Counter visits: one row per counter a field employee walked into, including
-- the ones that produced no order (that is the reporting value).

CREATE TYPE "CounterVisitOutcome" AS ENUM ('ORDER', 'NO_ORDER');

CREATE TYPE "NoOrderReason" AS ENUM (
  'STOCK_AVAILABLE',
  'SHOP_CLOSED',
  'OWNER_ABSENT',
  'PAYMENT_PENDING',
  'PRICE_TOO_HIGH',
  'CREDIT_LIMIT_REACHED',
  'BUYING_FROM_COMPETITOR',
  'SLOW_SEASON',
  'FREEZER_PROBLEM',
  'OTHER'
);

CREATE TABLE "counter_visits" (
  "id" TEXT NOT NULL,
  "visitDate" DATE NOT NULL,
  "username" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "roleCode" TEXT NOT NULL,
  "vehicleId" TEXT NOT NULL,
  "partyNumber" TEXT NOT NULL,
  "partyName" TEXT NOT NULL,
  "outcome" "CounterVisitOutcome" NOT NULL,
  "noOrderReason" "NoOrderReason",
  "noOrderNote" TEXT,
  "orderId" TEXT,
  "orderNumber" TEXT,
  "orderAmount" DECIMAL(12,2),
  "invoiceId" TEXT,
  "invoiceNumber" TEXT,
  "visitedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "counter_visits_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "counter_visits_visitDate_username_partyNumber_key"
  ON "counter_visits"("visitDate", "username", "partyNumber");
CREATE INDEX "counter_visits_visitDate_username_idx" ON "counter_visits"("visitDate", "username");
CREATE INDEX "counter_visits_visitDate_vehicleId_idx" ON "counter_visits"("visitDate", "vehicleId");
CREATE INDEX "counter_visits_visitDate_outcome_idx" ON "counter_visits"("visitDate", "outcome");
