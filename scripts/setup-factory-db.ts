import { PrismaClient } from "@prisma/client";

/**
 * One-time (idempotent) preparation of the FACTORY database so the app can
 * mirror its entries there:
 *
 *   - entry_source column on every table the app writes to, DEFAULT 'Factory'.
 *     Rows made in PgAdmin or the Access forms never mention the column, so
 *     they are automatically stamped 'Factory'; the app writes 'Application'.
 *   - an APP row in tbl_source_modules, so accountants can filter
 *     tbl_masteraccountstable by where an entry came from.
 *
 * Run with the factory connection string:
 *   FACTORY_DATABASE_URL="postgresql://postgres:…@HOST:5432/ChillsAmo_ERP2627" npm run factory:setup
 */

const statements = [
  `ALTER TABLE tbl_order_header       ADD COLUMN IF NOT EXISTS entry_source varchar(20) NOT NULL DEFAULT 'Factory'`,
  `ALTER TABLE tbl_order_details      ADD COLUMN IF NOT EXISTS entry_source varchar(20) NOT NULL DEFAULT 'Factory'`,
  // Accounts entries identify themselves by source_module (ERP_POS), so a second
  // flag there was redundant — and worse, misleading, because app rows would
  // have carried the column's 'Factory' default. Dropping a column this script
  // added itself; no original factory data lives in it.
  `ALTER TABLE tbl_masteraccountstable DROP COLUMN IF EXISTS entry_source`,
  // tbl_masteraccountstable.source_module is a foreign key onto this table, so
  // the app's code must exist here. The factory owns this list and renamed the
  // app's row from APP to ERP_POS, so only create it when it is missing.
  `INSERT INTO tbl_source_modules (module_code, module_name, description, is_active)
   VALUES ('ERP_POS', 'Chills ERP App', 'Orders, bills and payments recorded in the Chills ERP mobile application', true)
   ON CONFLICT (module_code) DO NOTHING`
];

async function main() {
  const url = process.env.FACTORY_DATABASE_URL?.trim();
  if (!url) {
    console.error("Set FACTORY_DATABASE_URL to the factory database (…/ChillsAmo_ERP2627) and re-run.");
    process.exit(1);
  }
  const factory = new PrismaClient({ datasourceUrl: url });
  try {
    for (const sql of statements) {
      await factory.$executeRawUnsafe(sql);
      console.log(`ok: ${sql.split("\n")[0].trim().slice(0, 80)}`);
    }
    const sources = await factory.$queryRawUnsafe<{ module_code: string }[]>(`SELECT module_code FROM tbl_source_modules ORDER BY module_code`);
    console.log(`Factory database ready. Source modules: ${sources.map((row) => row.module_code).join(", ")}`);
  } finally {
    await factory.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
