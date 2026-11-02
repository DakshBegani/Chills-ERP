-- Server-side staff authentication.
--
-- Replaces the browser-side credential check (which shipped passwords to the
-- client through NEXT_PUBLIC_* values) with hashed credentials and opaque,
-- database-backed sessions.

CREATE TYPE "AppRole" AS ENUM ('ADMIN', 'BACK_OFFICE', 'DELIVERY', 'MARKETING');

CREATE TABLE "staff_accounts" (
  "id" TEXT NOT NULL,
  "username" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "role" "AppRole" NOT NULL,
  "vehicleId" TEXT,
  "passwordHash" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "lastLoginAt" TIMESTAMP(3),
  "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
  "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "staff_accounts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "staff_accounts_username_key" ON "staff_accounts"("username");
CREATE INDEX "staff_accounts_role_idx" ON "staff_accounts"("role");

CREATE TABLE "staff_sessions" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "userAgent" TEXT,
  "ipAddress" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "staff_sessions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "staff_sessions_tokenHash_key" ON "staff_sessions"("tokenHash");
CREATE INDEX "staff_sessions_accountId_idx" ON "staff_sessions"("accountId");
CREATE INDEX "staff_sessions_expiresAt_idx" ON "staff_sessions"("expiresAt");

ALTER TABLE "staff_sessions"
  ADD CONSTRAINT "staff_sessions_accountId_fkey"
  FOREIGN KEY ("accountId") REFERENCES "staff_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
