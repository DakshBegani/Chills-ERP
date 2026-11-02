-- Old balance printed on an invoice is frozen at the moment the invoice is created.
ALTER TABLE "invoices" ADD COLUMN "previousBalance" DECIMAL(12,2) NOT NULL DEFAULT 0;
