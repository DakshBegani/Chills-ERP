import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/api-response";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";

export async function GET(request: NextRequest) {
  try {
    return await handleGet(request);
  } catch (error) {
    return jsonError(error);
  }
}

async function handleGet(request: NextRequest) {
  await requirePermission(request, "prices:manage");

  const priceLists = await prisma.priceList.findMany({
    include: { product: true, party: true },
    orderBy: [{ product: { productNumber: "asc" } }, { customerCategory: "asc" }]
  });

  return NextResponse.json({
    data: priceLists.map((priceList) => ({
      id: priceList.id,
      productId: priceList.product.sku,
      productName: priceList.product.invoicePrintName,
      customerCategory: priceList.customerCategory,
      partyId: priceList.party?.partyNumber ?? null,
      partyName: priceList.party?.name ?? null,
      pricePerBox: Number(priceList.pricePerBox),
      effectiveFrom: priceList.effectiveFrom.toISOString(),
      effectiveTo: priceList.effectiveTo?.toISOString() ?? null,
      isActive: priceList.isActive
    }))
  });
}
