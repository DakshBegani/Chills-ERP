import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET() {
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
