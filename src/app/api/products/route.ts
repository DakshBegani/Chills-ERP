import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { cached } from "@/lib/server-cache";

export async function GET() {
  const data = await cached("erp:products", 60000, async () => {
    const products = await prisma.product.findMany({
      include: { priceLists: true },
      orderBy: { productNumber: "asc" }
    });

    return products.map((product) => ({
      productNumber: product.productNumber,
      sku: product.sku,
      sourceName: product.internalCodeName ?? product.name,
      name: product.name,
      invoicePrintName: product.invoicePrintName,
      category: product.category,
      packSize: product.packSize,
      unitsPerBox: product.unitsPerBox,
      gstRate: Number(product.gstRate),
      defaultPricePerBox: Number(product.defaultPricePerBox),
      priceTiers: Object.fromEntries(product.priceLists.map((priceList) => [priceList.customerCategory ?? "PARTY", Number(priceList.pricePerBox)])),
      isActive: product.isActive
    }));
  });

  return NextResponse.json({ data }, {
    headers: {
      "Cache-Control": "private, max-age=60, stale-while-revalidate=300",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
