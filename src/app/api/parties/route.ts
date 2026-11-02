import { CustomerCategory, Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { AuthError, requirePermission, requireSession } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { cached, invalidateCache } from "@/lib/server-cache";

function normalizeCategory(value: unknown): CustomerCategory {
  if (value === "RETAILER") return CustomerCategory.RETAILER;
  if (value === "DISTRIBUTOR") return CustomerCategory.DISTRIBUTOR;
  if (value === "OTHER") return CustomerCategory.OTHER;
  return CustomerCategory.DEALER;
}

function formatPartyNumber(nextNumber: number) {
  return `CL-${String(nextNumber).padStart(5, "0")}`;
}

async function nextPartyNumber() {
  const result = await prisma.$queryRaw<Array<{ next_number: number | bigint | null }>>`
    SELECT COALESCE(MAX(NULLIF(regexp_replace("partyNumber", '\\D', '', 'g'), '')::integer), 0) + 1 AS next_number
    FROM "parties"
  `;
  return formatPartyNumber(Number(result[0]?.next_number ?? 1));
}

export async function GET(request: NextRequest) {
  try {
    return await handleGet(request);
  } catch (error) {
    return jsonError(error);
  }
}

async function handleGet(request: NextRequest) {
  // Every field role needs the party list to take an order, so a session is enough.
  await requireSession(request);

  const payload = await cached("erp:parties", 30000, async () => {
    const [parties, totalParties, totalRoutes, missingPhoneCount, categoryCounts] = await Promise.all([
      prisma.party.findMany({ include: { route: true }, orderBy: { partyNumber: "asc" } }),
      prisma.party.count(),
      prisma.route.count(),
      prisma.party.count({ where: { OR: [{ phone: "" }, { phone: "0" }] } }),
      prisma.party.groupBy({ by: ["category"], _count: { category: true } })
    ]);

    return {
      data: parties.map((party) => ({
        partyNumber: party.partyNumber,
        name: party.name,
        contactPerson: party.contactPerson,
        phone: party.phone,
        whatsapp: party.whatsapp,
        billingAddress: party.billingAddress,
        deliveryAddress: party.deliveryAddress,
        gstNumber: party.gstNumber,
        category: party.category,
        beatCode: party.beatCode ?? "",
        routeCode: party.route?.code ?? party.beatCode ?? "",
        creditLimit: Number(party.creditLimit),
        openingBalance: Number(party.openingBalance),
        isActive: party.isActive
      })),
      meta: {
        totalParties,
        totalRoutes,
        missingPhoneCount,
        categoryCounts: Object.fromEntries(categoryCounts.map((item) => [item.category, item._count.category]))
      }
    };
  });

  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": "private, max-age=30, stale-while-revalidate=120",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

export async function POST(request: NextRequest) {
  try {
    await requirePermission(request, "parties:manage");
    const body = await request.json();
    const name = String(body.name ?? "").trim();
    if (!name) {
      return NextResponse.json({ message: "Party name is required." }, { status: 400 });
    }

    const beatCode = String(body.beatCode ?? body.routeCode ?? "").trim().toUpperCase();
    const route = beatCode
      ? await prisma.route.upsert({
        where: { code: beatCode },
        update: {},
        create: {
          code: beatCode,
          name: beatCode,
          cityArea: beatCode
        }
      })
      : null;

    const party = await prisma.party.create({
      data: {
        partyNumber: await nextPartyNumber(),
        name,
        contactPerson: String(body.contactPerson ?? name).trim(),
        phone: String(body.phone ?? "").trim(),
        whatsapp: String(body.whatsapp ?? body.phone ?? "").trim(),
        billingAddress: String(body.billingAddress ?? beatCode ?? "").trim(),
        deliveryAddress: String(body.deliveryAddress ?? body.billingAddress ?? beatCode ?? "").trim(),
        gstNumber: String(body.gstNumber ?? "").trim() || null,
        category: normalizeCategory(body.category),
        beatCode,
        routeId: route?.id,
        creditLimit: Number(body.creditLimit) || 0,
        openingBalance: Number(body.openingBalance) || 0,
        isActive: true
      },
      include: { route: true }
    });

    invalidateCache("erp:parties", "erp:master-data");

    return jsonData({
      partyNumber: party.partyNumber,
      name: party.name,
      contactPerson: party.contactPerson,
      phone: party.phone,
      whatsapp: party.whatsapp,
      billingAddress: party.billingAddress,
      deliveryAddress: party.deliveryAddress,
      gstNumber: party.gstNumber,
      category: party.category,
      beatCode: party.beatCode ?? "",
      routeCode: party.route?.code ?? party.beatCode ?? "",
      creditLimit: Number(party.creditLimit),
      openingBalance: Number(party.openingBalance),
      isActive: party.isActive
    }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) return jsonError(error);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ message: "Party ID collision. Please try again." }, { status: 409 });
    }

    console.error("Add party failed", error);
    return NextResponse.json({ message: error instanceof Error ? error.message : "Could not save party." }, { status: 500 });
  }
}
