import { CustomerCategory } from "@prisma/client";
import { NextRequest } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { cached } from "@/lib/server-cache";

function mapParty(party: {
  partyNumber: string;
  name: string;
  contactPerson: string | null;
  phone: string;
  whatsapp: string | null;
  billingAddress: string;
  deliveryAddress: string | null;
  gstNumber: string | null;
  category: CustomerCategory;
  beatCode: string | null;
  creditLimit: unknown;
  openingBalance: unknown;
  isActive: boolean;
  route: { code: string } | null;
}) {
  return {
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
  };
}

function mapProduct(product: {
  productNumber: string;
  sku: string;
  internalCodeName: string | null;
  name: string;
  invoicePrintName: string;
  category: string;
  packSize: string;
  unitsPerBox: number;
  gstRate: unknown;
  defaultPricePerBox: unknown;
  isActive: boolean;
  priceLists: { customerCategory: CustomerCategory | null; pricePerBox: unknown }[];
}) {
  return {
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
  };
}

export async function GET(request: NextRequest) {
  try {
    return await handleGet(request);
  } catch (error) {
    return jsonError(error);
  }
}

async function handleGet(request: NextRequest) {
  // Party and product masters include pricing and credit limits — staff only.
  await requireSession(request);

  const data = await cached("erp:master-data", 60000, async () => {
    const [parties, products] = await Promise.all([
      prisma.party.findMany({
        select: {
          partyNumber: true,
          name: true,
          contactPerson: true,
          phone: true,
          whatsapp: true,
          billingAddress: true,
          deliveryAddress: true,
          gstNumber: true,
          category: true,
          beatCode: true,
          creditLimit: true,
          openingBalance: true,
          isActive: true,
          route: { select: { code: true } }
        },
        orderBy: { partyNumber: "asc" }
      }),
      prisma.product.findMany({
        select: {
          productNumber: true,
          sku: true,
          internalCodeName: true,
          name: true,
          invoicePrintName: true,
          category: true,
          packSize: true,
          unitsPerBox: true,
          gstRate: true,
          defaultPricePerBox: true,
          isActive: true,
          priceLists: {
            select: {
              customerCategory: true,
              pricePerBox: true
            }
          }
        },
        orderBy: { productNumber: "asc" }
      })
    ]);

    return {
      parties: parties.map(mapParty),
      products: products.map(mapProduct)
    };
  });

  return jsonData(data, { privateMaxAge: 60, staleWhileRevalidate: 300 });
}
