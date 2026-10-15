import { PrismaClient, ProductCategory, RoleCode } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  for (const role of [
    [RoleCode.ADMIN_OWNER, "Admin/Owner", "Full ERP access"],
    [RoleCode.OFFICE_STAFF, "Office Staff", "Orders and masters"],
    [RoleCode.SALES_DELIVERY, "Sales/Delivery Staff", "Mobile delivery workflow"],
    [RoleCode.DISPATCH_MANAGER, "Dispatch Manager", "Routes, vehicles, dispatch sheets"],
    [RoleCode.ACCOUNTANT, "Accountant", "Payments, ledgers, reports"],
    [RoleCode.VIEWER, "Viewer", "Read-only reporting"]
  ] as const) {
    await prisma.role.upsert({
      where: { code: role[0] },
      update: { name: role[1], description: role[2] },
      create: { code: role[0], name: role[1], description: role[2] }
    });
  }

  const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: RoleCode.ADMIN_OWNER } });
  const passwordHash = await bcrypt.hash("ChangeMe@123", 12);

  await prisma.user.upsert({
    where: { email: "admin@chillserp.local" },
    update: { roleId: adminRole.id, passwordHash },
    create: {
      name: "Chills Admin",
      email: "admin@chillserp.local",
      passwordHash,
      roleId: adminRole.id,
      phone: "7000000000"
    }
  });

  const route = await prisma.route.upsert({
    where: { code: "RAIPUR-01" },
    update: { name: "Raipur Route 01", cityArea: "Raipur" },
    create: { code: "RAIPUR-01", name: "Raipur Route 01", cityArea: "Raipur" }
  });

  await prisma.vehicle.upsert({
    where: { vehicleNumber: "CG04 AB 3085" },
    update: { driverName: "Ramesh", driverPhone: "7000988879" },
    create: { vehicleNumber: "CG04 AB 3085", driverName: "Ramesh", driverPhone: "7000988879" }
  });

  await prisma.party.upsert({
    where: { partyNumber: "PTY-1001" },
    update: { routeId: route.id },
    create: {
      partyNumber: "PTY-1001",
      name: "Shree Radha Madhav Agencies Raipur",
      contactPerson: "Shree Radha Madhav Agencies",
      phone: "7000988879",
      whatsapp: "7000988879",
      billingAddress: "Raipur",
      deliveryAddress: "Raipur",
      category: "DISTRIBUTOR",
      beatCode: "RAIPUR-01",
      routeId: route.id,
      creditLimit: "250000",
      openingBalance: "-164350.51"
    }
  });

  await prisma.product.upsert({
    where: { sku: "CANDY-KK-25" },
    update: {},
    create: {
      productNumber: "PRD-1001",
      name: "Kachi Keri Candy",
      invoicePrintName: "Kachi Keri Candy",
      internalCodeName: "KK Candy",
      sku: "CANDY-KK-25",
      category: ProductCategory.CANDY,
      packSize: "25 per box",
      unitsPerBox: 25,
      mrp: "10",
      defaultPricePerBox: "110",
      hsnCode: "21050000",
      gstRate: "5",
      specialSchemeEligible: true
    }
  });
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
