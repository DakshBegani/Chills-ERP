import { NextRequest, NextResponse } from "next/server";
import { resolvePrice } from "@/lib/pricing";
import { prisma } from "@/lib/db";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const partyNumber = searchParams.get("partyId") ?? searchParams.get("partyNumber") ?? "PTY-1001";
  const productSku = searchParams.get("productId") ?? searchParams.get("sku") ?? "CANDY-KK-25";
  const party = await prisma.party.findUnique({ where: { partyNumber } });
  const product = await prisma.product.findUnique({
    where: { sku: productSku },
    include: { priceLists: true }
  });

  if (!product) {
    return NextResponse.json({ message: "Product not found" }, { status: 404 });
  }

  const customerCategory = party?.category ?? (searchParams.get("customerCategory") as "RETAILER" | "DISTRIBUTOR" | "DEALER" | "OTHER" | null) ?? "DISTRIBUTOR";

  const price = resolvePrice({
    partyId: party?.id ?? partyNumber,
    customerCategory,
    product: {
      productId: product.id,
      defaultPricePerBox: Number(product.defaultPricePerBox)
    },
    priceLists: product.priceLists.map((priceList) => ({
      productId: product.id,
      customerCategory: priceList.customerCategory,
      partyId: priceList.partyId,
      pricePerBox: Number(priceList.pricePerBox),
      effectiveFrom: priceList.effectiveFrom.toISOString(),
      effectiveTo: priceList.effectiveTo?.toISOString() ?? null,
      isActive: priceList.isActive
    })),
    pricingDate: new Date()
  });

  return NextResponse.json({ data: price });
}
