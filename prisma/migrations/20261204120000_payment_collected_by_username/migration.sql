-- Who took the money (staff login), so the factory accounts row can name the cart or salesperson.
ALTER TABLE "payments" ADD COLUMN "collectedByUsername" TEXT;
