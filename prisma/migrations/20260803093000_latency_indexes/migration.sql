CREATE INDEX IF NOT EXISTS "orders_status_createdAt_idx" ON "orders"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "orders_assignedVehicleId_status_createdAt_idx" ON "orders"("assignedVehicleId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "orders_createdAt_idx" ON "orders"("createdAt");

CREATE INDEX IF NOT EXISTS "invoices_invoiceDate_idx" ON "invoices"("invoiceDate");
CREATE INDEX IF NOT EXISTS "invoices_orderId_idx" ON "invoices"("orderId");
CREATE INDEX IF NOT EXISTS "invoices_paymentStatus_invoiceDate_idx" ON "invoices"("paymentStatus", "invoiceDate");

CREATE INDEX IF NOT EXISTS "payments_paymentDate_idx" ON "payments"("paymentDate");

CREATE INDEX IF NOT EXISTS "stock_transactions_referenceType_referenceId_transactionDate_idx" ON "stock_transactions"("referenceType", "referenceId", "transactionDate");
CREATE INDEX IF NOT EXISTS "stock_transactions_invoiceId_transactionType_idx" ON "stock_transactions"("invoiceId", "transactionType");
