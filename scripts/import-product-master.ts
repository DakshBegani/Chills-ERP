import { CustomerCategory, PrismaClient, ProductCategory } from "@prisma/client";
import { erpProducts } from "../src/lib/products";

const prisma = new PrismaClient();

const categoryMap: Record<string, ProductCategory> = {
  "Candy / Bar": ProductCategory.BAR,
  Cassatta: ProductCategory.OTHER,
  Cone: ProductCategory.CONE,
  Cup: ProductCategory.CUP,
  "Family Pack": ProductCategory.FAMILY_PACK,
  "Ice Cream": ProductCategory.OTHER,
  Kulfi: ProductCategory.KULFI,
  "Party Pack": ProductCategory.FAMILY_PACK,
  Tub: ProductCategory.TUB
};

const priceTierCategoryMap: Record<string, CustomerCategory> = {
  Dealer: CustomerCategory.DEALER,
  Parlour: CustomerCategory.OTHER,
  SchemeInclDealer: CustomerCategory.DEALER,
  SchemeInclDistributor: CustomerCategory.DISTRIBUTOR
};

async function main() {
  if (process.argv.includes("--dry-run")) {
    console.log(`Product master dry run`);
    console.log(`Products: ${erpProducts.length}`);
    console.log(`Price tiers: ${erpProducts.reduce((total, product) => total + Object.keys(product.priceTiers).length, 0)}`);
    console.log(`First product: ${erpProducts[0]?.sku} - ${erpProducts[0]?.invoicePrintName}`);
    return;
  }

  let importedProducts = 0;
  let importedPriceLists = 0;
  const effectiveFrom = new Date("2026-01-01T00:00:00.000Z");

  for (const product of erpProducts) {
    const savedProduct = await prisma.product.upsert({
      where: { sku: product.sku },
      update: {
        productNumber: product.productNumber,
        name: product.name,
        invoicePrintName: product.invoicePrintName,
        internalCodeName: product.sourceName,
        category: categoryMap[product.category] ?? ProductCategory.OTHER,
        packSize: product.packSize,
        unitsPerBox: product.unitsPerBox,
        mrp: product.defaultPricePerBox,
        defaultPricePerBox: product.defaultPricePerBox,
        gstRate: product.gstRate,
        isActive: product.isActive
      },
      create: {
        productNumber: product.productNumber,
        sku: product.sku,
        name: product.name,
        invoicePrintName: product.invoicePrintName,
        internalCodeName: product.sourceName,
        category: categoryMap[product.category] ?? ProductCategory.OTHER,
        packSize: product.packSize,
        unitsPerBox: product.unitsPerBox,
        mrp: product.defaultPricePerBox,
        defaultPricePerBox: product.defaultPricePerBox,
        gstRate: product.gstRate,
        isActive: product.isActive
      }
    });

    await prisma.priceList.deleteMany({
      where: {
        productId: savedProduct.id,
        partyId: null
      }
    });

    for (const [tierName, pricePerBox] of Object.entries(product.priceTiers)) {
      const customerCategory = priceTierCategoryMap[tierName];
      if (!customerCategory) continue;

      await prisma.priceList.create({
        data: {
          productId: savedProduct.id,
          customerCategory,
          pricePerBox,
          effectiveFrom,
          isActive: product.isActive
        }
      });

      importedPriceLists += 1;
    }

    importedProducts += 1;

    if (importedProducts % 100 === 0) {
      console.log(`Imported ${importedProducts}/${erpProducts.length} products`);
    }
  }

  console.log(`Imported ${importedProducts} products and ${importedPriceLists} price-list rows.`);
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
