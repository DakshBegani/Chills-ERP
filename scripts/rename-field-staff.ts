/**
 * One-time (idempotent) switch from placeholder names to the real field team.
 *
 *   Delivery carts (vehicleNumber must EXACTLY match the factory's cart names):
 *     Delivery 1 → CoWFiroz       (Firoz Ahmed,      login firoz)
 *     Delivery 2 → CoWDharmendra  (Dharmendra, login dharmendra)
 *     Delivery 3 → CoWUmesh       (Umesh Banjare,      login umesh)
 *   Marketing people:
 *     Marketing 1 → P Rajeshwar    (login rajeshwar)
 *     Marketing 2 → Niket Deshmukh (login niket)
 *     Marketing 3 → Raju Rao       (login raju)
 *     Marketing 4 → retired (account deactivated)
 *
 * Every renamed login gets the password Chill@2026. Internal vehicle ids
 * (delivery-1, marketing-1, …) stay the same, so stock, odometer history and
 * counter visits are untouched.
 *
 *   docker compose -f docker-compose.prod.yml --profile admin run --rm admin npx tsx scripts/rename-field-staff.ts
 */
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";

const prisma = new PrismaClient();

const PASSWORD = "Chill@2026";

const vehicleRenames: { from: string; to: string; driverName: string }[] = [
  { from: "Delivery 1", to: "CoWFiroz", driverName: "Firoz Ahmed" },
  { from: "Delivery 2", to: "CoWDharmendra", driverName: "Dharmendra Markande" },
  { from: "Delivery 3", to: "CoWUmesh", driverName: "Umesh Banjare" },
  { from: "Marketing 1", to: "P Rajeshwar", driverName: "P Rajeshwar" },
  { from: "Marketing 2", to: "Niket Deshmukh", driverName: "Niket Deshmukh" },
  { from: "Marketing 3", to: "Raju Rao", driverName: "Raju Rao" }
];

const accountRenames: { from: string; to: string; displayName: string }[] = [
  { from: "delivery001", to: "firoz", displayName: "Firoz Ahmed" },
  { from: "delivery002", to: "dharmendra", displayName: "Dharmendra Markande" },
  { from: "delivery003", to: "umesh", displayName: "Umesh Banjare" },
  { from: "marketing001", to: "rajeshwar", displayName: "P Rajeshwar" },
  { from: "marketing002", to: "niket", displayName: "Niket Deshmukh" },
  { from: "marketing003", to: "raju", displayName: "Raju Rao" }
];

async function main() {
  const passwordHash = await hashPassword(PASSWORD);

  for (const rename of vehicleRenames) {
    const result = await prisma.vehicle.updateMany({
      where: { vehicleNumber: rename.from },
      data: { vehicleNumber: rename.to, driverName: rename.driverName }
    });
    console.log(`vehicle ${rename.from} → ${rename.to}: ${result.count ? "renamed" : "already done / not present"}`);
  }

  for (const rename of accountRenames) {
    // Re-runs (and fresh databases seeded with the new names) match on the new username.
    const account =
      (await prisma.staffAccount.findUnique({ where: { username: rename.from } })) ??
      (await prisma.staffAccount.findUnique({ where: { username: rename.to } }));
    if (!account) {
      console.log(`account ${rename.from}: not found, skipped`);
      continue;
    }
    await prisma.staffAccount.update({
      where: { id: account.id },
      data: {
        username: rename.to,
        displayName: rename.displayName,
        passwordHash,
        mustChangePassword: false,
        failedLoginCount: 0,
        lockedUntil: null,
        isActive: true
      }
    });
    console.log(`account ${account.username} → ${rename.to} (password set)`);
  }

  // The fourth marketing profile is retired.
  const retired = await prisma.staffAccount.updateMany({ where: { username: "marketing004" }, data: { isActive: false } });
  if (retired.count) console.log("account marketing004: deactivated");
  const retiredVehicle = await prisma.vehicle.updateMany({ where: { vehicleNumber: "Marketing 4" }, data: { isActive: false } });
  if (retiredVehicle.count) console.log("vehicle Marketing 4: deactivated");

  console.log(`Done. All six field logins use the password: ${PASSWORD}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
