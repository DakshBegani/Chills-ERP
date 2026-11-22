-- Shopfront photo for a prospect (data URL, like the odometer photos).
ALTER TABLE "prospects" ADD COLUMN "photoData" TEXT;

-- Receipt number for money collected against older dues, which has no bill of
-- its own to identify it. Null for payments made against an invoice.
ALTER TABLE "payments" ADD COLUMN "receiptNumber" TEXT;
CREATE UNIQUE INDEX "payments_receiptNumber_key" ON "payments"("receiptNumber");
