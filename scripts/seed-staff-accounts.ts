/**
 * Creates the sign-in accounts for the app.
 *
 * Safe to re-run: existing accounts are left alone (including their passwords),
 * only missing ones are created. Each generated password is printed once —
 * nothing can read it back afterwards, because only the bcrypt hash is stored.
 *
 *   npm run auth:seed
 */
import { PrismaClient, type AppRole } from "@prisma/client";
import { hashPassword, suggestPassword } from "../src/lib/auth/password";
import { defaultVehicles } from "../src/lib/operations";

const prisma = new PrismaClient();

type Plan = { username: string; displayName: string; role: AppRole; vehicleId: string | null };

function plannedAccounts(): Plan[] {
  const marketing = defaultVehicles.filter((vehicle) => vehicle.kind === "MARKETING");
  const delivery = defaultVehicles.filter((vehicle) => vehicle.kind !== "MARKETING");

  return [
    {
      username: (process.env.ADMIN_USERNAME ?? "chillsicecream").toLowerCase(),
      displayName: "Admin",
      role: "ADMIN",
      vehicleId: null
    },
    { username: "backoffice001", displayName: "Back Office", role: "BACK_OFFICE", vehicleId: null },
    ...marketing.map((vehicle, index) => ({
      username: `marketing${String(index + 1).padStart(3, "0")}`,
      displayName: vehicle.driverName || vehicle.number,
      role: "MARKETING" as AppRole,
      vehicleId: vehicle.id
    })),
    ...delivery.map((vehicle, index) => ({
      username: `delivery${String(index + 1).padStart(3, "0")}`,
      displayName: vehicle.driverName || vehicle.number,
      role: "DELIVERY" as AppRole,
      vehicleId: vehicle.id
    }))
  ];
}

async function main() {
  const created: { username: string; password: string; role: string }[] = [];
  let skipped = 0;

  for (const plan of plannedAccounts()) {
    const existing = await prisma.staffAccount.findUnique({ where: { username: plan.username } });
    if (existing) {
      skipped += 1;
      continue;
    }

    // The admin password can be supplied for an unattended deploy; everyone else gets a fresh one.
    const password = plan.role === "ADMIN" && process.env.ADMIN_INITIAL_PASSWORD
      ? process.env.ADMIN_INITIAL_PASSWORD
      : suggestPassword();

    await prisma.staffAccount.create({
      data: {
        username: plan.username,
        displayName: plan.displayName,
        role: plan.role,
        vehicleId: plan.vehicleId,
        passwordHash: await hashPassword(password),
        mustChangePassword: true
      }
    });

    created.push({ username: plan.username, password, role: plan.role });
  }

  if (created.length === 0) {
    console.log(`All ${skipped} accounts already exist. Nothing created.`);
    console.log("To change a password, sign in as admin and use Settings → Staff accounts.");
    return;
  }

  console.log("\nCreated accounts — write these down now, they cannot be shown again:\n");
  for (const account of created) {
    console.log(`  ${account.username.padEnd(16)} ${account.password.padEnd(14)} (${account.role})`);
  }
  if (skipped) console.log(`\n(${skipped} accounts already existed and were left unchanged.)`);
  console.log("\nEveryone is prompted to change their password on first sign-in.\n");
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
