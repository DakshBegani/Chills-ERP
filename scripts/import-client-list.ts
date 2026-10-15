import { PrismaClient } from "@prisma/client";
import { importedClientParties } from "../src/lib/client-list";

const prisma = new PrismaClient();

async function main() {
  if (process.argv.includes("--dry-run")) {
    const routeCount = new Set(importedClientParties.map((party) => party.routeCode || "UNASSIGNED")).size;
    const missingPhoneCount = importedClientParties.filter((party) => !party.phone).length;

    console.log(`Client list dry run`);
    console.log(`Parties: ${importedClientParties.length}`);
    console.log(`Routes/beats: ${routeCount}`);
    console.log(`Missing phones: ${missingPhoneCount}`);
    console.log(`First party: ${importedClientParties[0]?.partyNumber} - ${importedClientParties[0]?.name}`);
    return;
  }

  const routeCodes = [...new Set(importedClientParties.map((party) => party.routeCode || "UNASSIGNED"))];

  const routeIdByCode = new Map<string, string>();

  for (const routeCode of routeCodes) {
    const route = await prisma.route.upsert({
      where: { code: routeCode },
      update: {
        name: `${routeCode} Beat`,
        cityArea: routeCode,
        isActive: true
      },
      create: {
        code: routeCode,
        name: `${routeCode} Beat`,
        cityArea: routeCode,
        isActive: true
      }
    });

    routeIdByCode.set(routeCode, route.id);
  }

  let imported = 0;

  for (const party of importedClientParties) {
    await prisma.party.upsert({
      where: { partyNumber: party.partyNumber },
      update: {
        name: party.name,
        contactPerson: party.contactPerson,
        phone: party.phone,
        whatsapp: party.whatsapp,
        billingAddress: party.billingAddress,
        deliveryAddress: party.deliveryAddress,
        gstNumber: party.gstNumber || null,
        category: party.category,
        beatCode: party.beatCode,
        routeId: routeIdByCode.get(party.routeCode),
        isActive: party.isActive
      },
      create: {
        partyNumber: party.partyNumber,
        name: party.name,
        contactPerson: party.contactPerson,
        phone: party.phone,
        whatsapp: party.whatsapp,
        billingAddress: party.billingAddress,
        deliveryAddress: party.deliveryAddress,
        gstNumber: party.gstNumber || null,
        category: party.category,
        beatCode: party.beatCode,
        routeId: routeIdByCode.get(party.routeCode),
        creditLimit: party.creditLimit,
        openingBalance: party.openingBalance,
        isActive: party.isActive
      }
    });

    imported += 1;

    if (imported % 500 === 0) {
      console.log(`Imported ${imported}/${importedClientParties.length} parties`);
    }
  }

  console.log(`Imported ${imported} parties across ${routeCodes.length} routes.`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
