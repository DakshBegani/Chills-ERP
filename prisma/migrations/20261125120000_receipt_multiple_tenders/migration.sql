-- A receipt is a document, not a single tender: one collection can be part cash
-- and part UPI, and both lines belong to the same RCP number. Unique therefore
-- becomes a plain index.
DROP INDEX IF EXISTS "payments_receiptNumber_key";
CREATE INDEX IF NOT EXISTS "payments_receiptNumber_idx" ON "payments"("receiptNumber");
