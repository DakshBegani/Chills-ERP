import { PrismaClient } from "@prisma/client";

/**
 * Connection to the factory's own database (ChillsAmo_ERP2627) — the one Back
 * Office opens in PgAdmin and the Access forms query over ODBC. It has a
 * completely different schema (tbl_order_header, tbl_masteraccountstable, …),
 * so this client is used for raw SQL only, never for Prisma models.
 *
 * When FACTORY_DATABASE_URL is not set the integration is simply off: every
 * entry point checks `factorySyncEnabled()` first.
 */

const globalForFactory = globalThis as typeof globalThis & {
  factoryPrisma?: PrismaClient;
};

export function factorySyncEnabled() {
  return Boolean(process.env.FACTORY_DATABASE_URL?.trim());
}

export function factoryDb(): PrismaClient {
  const url = process.env.FACTORY_DATABASE_URL?.trim();
  if (!url) throw new Error("FACTORY_DATABASE_URL is not configured.");
  globalForFactory.factoryPrisma ??= new PrismaClient({
    datasourceUrl: url,
    log: ["error"]
  });
  return globalForFactory.factoryPrisma;
}
