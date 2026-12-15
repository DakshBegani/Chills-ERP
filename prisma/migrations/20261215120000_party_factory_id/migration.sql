-- The factory's own id for this counter (tbl_partymaster.party_id, e.g. CUST-2184).
ALTER TABLE "parties" ADD COLUMN "factoryPartyId" TEXT;
CREATE UNIQUE INDEX "parties_factoryPartyId_key" ON "parties"("factoryPartyId");
