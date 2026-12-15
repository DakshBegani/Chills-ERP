import { CustomerCategory } from "@prisma/client";
import { prisma } from "@/lib/db";
import { factoryDb } from "@/lib/factory/factory-client";

/**
 * Counters come from the factory's party master (tbl_partymaster).
 *
 * The app's list was loaded once from a spreadsheet (5 Nov 2026) and nothing
 * brought later counters across, so a shop the office added never reached the
 * phones. This runs with the factory sync (at most every IMPORT_EVERY_MS):
 *
 *   - links each app counter to its factory party_id (parties.factoryPartyId),
 *     by name for the ones loaded from the spreadsheet;
 *   - creates every factory customer the app does not have, with the next
 *     CL- number and the beat from beat_code.
 *
 * It only adds and links. It never renames, moves or deletes an app counter:
 * the app's edits stay the app's.
 */

const IMPORT_EVERY_MS = 10 * 60 * 1000;
/** Internal ledgers that are filed as customers but are not shops. */
const NOT_SHOPS = new Set(["retailcashsales", "suspense acc", "free ice cream"]);

type FactoryParty = {
  party_id: string;
  party_name: string;
  category: string | null;
  beat: string | null;
  city: string | null;
  address: string | null;
  phone: string | null;
  phone2: string | null;
  contact: string | null;
  gstin: string | null;
};

const normalize = (name: string) => name.toLowerCase().replace(/\s+/g, " ").trim();

function categoryFor(value: string | null) {
  const category = (value ?? "").toLowerCase();
  if (category.includes("distributor")) return CustomerCategory.DISTRIBUTOR;
  if (category.includes("dealer")) return CustomerCategory.DEALER;
  return CustomerCategory.OTHER;
}

let lastRun = 0;

/** Returns how many counters were added. */
export async function importFactoryParties(force = false): Promise<number> {
  if (!force && Date.now() - lastRun < IMPORT_EVERY_MS) return 0;
  lastRun = Date.now();

  const rows = await factoryDb().$queryRaw<FactoryParty[]>`
    SELECT TRIM(party_id) AS party_id, TRIM(party_name) AS party_name, category, NULLIF(TRIM(beat_code), '') AS beat,
           NULLIF(TRIM(city), '') AS city, NULLIF(TRIM(address), '') AS address,
           NULLIF(TRIM(primary_contact), '') AS phone, NULLIF(TRIM(secondary_contact), '') AS phone2,
           NULLIF(TRIM(contact_name), '') AS contact, NULLIF(TRIM(gstin), '') AS gstin
    FROM tbl_partymaster
    WHERE party_type = 'Customer' AND party_id LIKE 'CUST-%'
      AND COALESCE(category, '') <> 'Transfer'
      AND COALESCE(TRIM(party_name), '') <> ''
  `;
  const shops = rows.filter((row) => !NOT_SHOPS.has(normalize(row.party_name)));

  const parties = await prisma.party.findMany({ select: { id: true, name: true, partyNumber: true, factoryPartyId: true } });
  const linked = new Set(parties.map((party) => party.factoryPartyId).filter(Boolean) as string[]);

  // Link spreadsheet counters by name, only when the name is unique on both sides.
  const countBy = <T,>(items: T[], key: (item: T) => string) => {
    const counts = new Map<string, number>();
    for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
    return counts;
  };
  const factoryNameCount = countBy(shops, (row) => normalize(row.party_name));
  const appNameCount = countBy(parties, (party) => normalize(party.name));
  const unlinkedByName = new Map(parties.filter((party) => !party.factoryPartyId).map((party) => [normalize(party.name), party]));
  const appNames = new Set(parties.map((party) => normalize(party.name)));

  for (const row of shops) {
    if (linked.has(row.party_id)) continue;
    const name = normalize(row.party_name);
    const party = unlinkedByName.get(name);
    if (party && factoryNameCount.get(name) === 1 && appNameCount.get(name) === 1) {
      await prisma.party.update({ where: { id: party.id }, data: { factoryPartyId: row.party_id } });
      linked.add(row.party_id);
      unlinkedByName.delete(name);
    }
  }

  // Counters the app has never had. A name the app already uses (but could not
  // link because it is duplicated) is left for the office rather than doubled.
  const missing = shops.filter((row) => !linked.has(row.party_id) && !appNames.has(normalize(row.party_name)));
  if (!missing.length) return 0;

  const routeIdByCode = new Map<string, string>();
  for (const code of new Set(missing.map((row) => row.beat?.toUpperCase()).filter(Boolean) as string[])) {
    const route = await prisma.route.upsert({ where: { code }, update: {}, create: { code, name: code, cityArea: code } });
    routeIdByCode.set(code, route.id);
  }

  const [{ next }] = await prisma.$queryRaw<{ next: number }[]>`
    SELECT (COALESCE(MAX(NULLIF(regexp_replace("partyNumber", '\\D', '', 'g'), '')::integer), 0) + 1)::int AS next
    FROM "parties" WHERE "partyNumber" LIKE 'CL-%'
  `;
  let number = Number(next);
  let added = 0;
  for (const row of missing) {
    const beat = row.beat?.toUpperCase() ?? null;
    const address = [row.address, row.city].filter(Boolean).join(", ");
    try {
      await prisma.party.create({
        data: {
          partyNumber: `CL-${String(number).padStart(5, "0")}`,
          factoryPartyId: row.party_id,
          name: row.party_name.replace(/\s+/g, " "),
          contactPerson: row.contact ?? row.party_name,
          phone: row.phone ?? row.phone2 ?? "",
          whatsapp: row.phone2 ?? row.phone ?? "",
          billingAddress: address || beat || "",
          deliveryAddress: address || beat || "",
          gstNumber: row.gstin,
          category: categoryFor(row.category),
          beatCode: beat,
          routeId: beat ? routeIdByCode.get(beat) : undefined,
          creditLimit: 0,
          isActive: true
        }
      });
      number += 1;
      added += 1;
    } catch (error) {
      // A counter added in the app at this very moment can take the number; skip and retry next run.
      console.error(`[party-import] ${row.party_id} ${row.party_name} not added:`, error instanceof Error ? error.message : error);
      number += 1;
    }
  }
  return added;
}
