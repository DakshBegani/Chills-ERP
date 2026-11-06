/**
 * Creates the role rows and the single system user that write operations are
 * attributed to, and nothing else.
 *
 * Why this exists separately from prisma/seed.ts:
 *
 * Sign-in accounts live in `staff_accounts` (see seed-staff-accounts.ts). The
 * `users` table is a different thing — it only backs the createdByUserId
 * foreign key on orders, invoices, payments, returns and stock transactions.
 * With `users` empty, getDefaultUserId() throws and EVERY write fails with
 * "No user found", which on a fresh production database is every order,
 * invoice and stock save.
 *
 * prisma/seed.ts does create that row, but it also inserts a demo party, a
 * demo product, a demo vehicle and a route, plus a user whose password is the
 * hardcoded "ChangeMe@123" — none of which belong in production.
 *
 * Safe to re-run: everything here is an upsert.
 *
 *   npm run seed:system:prod
 */
import { PrismaClient, RoleCode } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";

const prisma = new PrismaClient();

const SYSTEM_EMAIL = "system@chillserp.local";

const ROLES = [
  [RoleCode.ADMIN_OWNER, "Admin/Owner", "Full ERP access"],
  [RoleCode.OFFICE_STAFF, "Office Staff", "Orders and masters"],
  [RoleCode.SALES_DELIVERY, "Sales/Delivery Staff", "Mobile delivery workflow"],
  [RoleCode.DISPATCH_MANAGER, "Dispatch Manager", "Routes, vehicles, dispatch sheets"],
  [RoleCode.ACCOUNTANT, "Accountant", "Payments, ledgers, reports"],
  [RoleCode.VIEWER, "Viewer", "Read-only reporting"]
] as const;

async function main() {
  for (const [code, name, description] of ROLES) {
    await prisma.role.upsert({
      where: { code },
      update: { name, description },
      create: { code, name, description }
    });
  }
  console.log(`Roles ready (${ROLES.length}).`);

  const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: RoleCode.ADMIN_OWNER } });

  const existing = await prisma.user.findUnique({ where: { email: SYSTEM_EMAIL }, select: { id: true } });
  if (existing) {
    // Leave the stored hash alone on re-run so the row is stable.
    console.log(`System user already present (${SYSTEM_EMAIL}).`);
  } else {
    // Nobody signs in as this row — authentication goes through staff_accounts.
    // The column is non-nullable, so it gets a hash of random bytes that is
    // never printed and therefore cannot be used to log in.
    const passwordHash = await bcrypt.hash(randomBytes(32).toString("hex"), 12);
    await prisma.user.create({
      data: {
        name: "Chills ERP System",
        email: SYSTEM_EMAIL,
        passwordHash,
        roleId: adminRole.id
      }
    });
    console.log(`Created system user (${SYSTEM_EMAIL}).`);
  }

  const total = await prisma.user.count();
  console.log(`users table now holds ${total} row(s). Writes will no longer fail.`);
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
