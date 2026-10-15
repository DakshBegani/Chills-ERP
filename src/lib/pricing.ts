export type CustomerCategory = "RETAILER" | "DISTRIBUTOR" | "DEALER" | "OTHER";

export type ProductPrice = {
  productId: string;
  defaultPricePerBox: number;
};

export type PriceListEntry = {
  productId: string;
  customerCategory?: CustomerCategory | null;
  partyId?: string | null;
  pricePerBox: number;
  effectiveFrom: string;
  effectiveTo?: string | null;
  isActive: boolean;
};

export type ResolvePriceInput = {
  partyId: string;
  customerCategory: CustomerCategory;
  product: ProductPrice;
  priceLists: PriceListEntry[];
  pricingDate?: Date;
};

export type ResolvedPrice = {
  pricePerBox: number;
  source: "PARTY" | "CATEGORY" | "DEFAULT";
};

function isEffective(entry: PriceListEntry, date: Date) {
  if (!entry.isActive) return false;

  const from = new Date(entry.effectiveFrom);
  const to = entry.effectiveTo ? new Date(entry.effectiveTo) : null;

  return from <= date && (!to || to >= date);
}

export function resolvePrice(input: ResolvePriceInput): ResolvedPrice {
  const date = input.pricingDate ?? new Date();
  const applicable = input.priceLists
    .filter((entry) => entry.productId === input.product.productId)
    .filter((entry) => isEffective(entry, date))
    .sort((a, b) => new Date(b.effectiveFrom).getTime() - new Date(a.effectiveFrom).getTime());

  const partySpecific = applicable.find((entry) => entry.partyId === input.partyId);

  if (partySpecific) {
    return {
      pricePerBox: partySpecific.pricePerBox,
      source: "PARTY"
    };
  }

  const categoryPrice = applicable.find(
    (entry) => !entry.partyId && entry.customerCategory === input.customerCategory
  );

  if (categoryPrice) {
    return {
      pricePerBox: categoryPrice.pricePerBox,
      source: "CATEGORY"
    };
  }

  return {
    pricePerBox: input.product.defaultPricePerBox,
    source: "DEFAULT"
  };
}
