/**
 * Copies party opening balances from the factory database into the app, so
 * every bill's "Old balance" and "Total due" start from the factory's books
 * instead of zero.
 *
 * Source: factory tbl_openingbalances (account_name, amount, dr_cr), where the
 * account names are the party names. Debit = the party owes us (receivable),
 * Credit = we owe the party, stored negative.
 *
 * Matching is by trimmed, case-insensitive name — the same convention every
 * other factory link uses. Parties with no factory row are left untouched.
 * Safe to re-run any time (it simply overwrites openingBalance from the
 * factory numbers).
 *
 *   docker compose -f docker-compose.prod.yml --profile admin run --rm admin npm run import:balances
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const url = process.env.FACTORY_DATABASE_URL?.trim();
  if (!url) {
    console.error("Set FACTORY_DATABASE_URL and re-run.");
    process.exit(1);
  }
  const factory = new PrismaClient({ datasourceUrl: url });

  try {
    const rows = await factory.$queryRawUnsafe<{ account_name: string; amount: number; dr_cr: string | null }[]>(
      `SELECT account_name, amount::float8 AS amount, dr_cr FROM tbl_openingbalances`
    );
    const balanceByName = new Map<string, number>();
    for (const row of rows) {
      const signed = (row.dr_cr ?? "Debit").toLowerCase().startsWith("c") ? -row.amount : row.amount;
      // A name appearing twice sums (several opening lines for one account).
      const key = row.account_name.trim().toLowerCase();
      balanceByName.set(key, Math.round(((balanceByName.get(key) ?? 0) + signed) * 100) / 100);
    }
    console.log(`Factory opening balances: ${rows.length} rows, ${balanceByName.size} accounts`);

    const parties = await prisma.party.findMany({ select: { id: true, name: true, openingBalance: true } });
    let updated = 0;
    let unchanged = 0;
    let nonZero = 0;
    for (const party of parties) {
      const balance = balanceByName.get(party.name.trim().toLowerCase());
      if (balance === undefined) continue;
      if (balance !== 0) nonZero += 1;
      if (Number(party.openingBalance) === balance) {
        unchanged += 1;
        continue;
      }
      await prisma.party.update({ where: { id: party.id }, data: { openingBalance: balance } });
      updated += 1;
    }
    console.log(`Parties matched: ${updated + unchanged} of ${parties.length} (updated ${updated}, already correct ${unchanged}, non-zero balances ${nonZero})`);
  } finally {
    await factory.$disconnect();
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
