import masterProducts from "../../data/product-master-price-list.json";

export type ErpProduct = {
  productNumber: string;
  sku: string;
  /** Factory item name (tbl_itemmaster.item_name) — the key the factory database knows this product by. */
  sourceCode: string;
  sourceName: string;
  name: string;
  invoicePrintName: string;
  category: string;
  packSize: string;
  unitsPerBox: number;
  gstRate: number;
  defaultPricePerBox: number;
  priceTiers: Record<string, number>;
  isActive: boolean;
};

export const erpProducts = masterProducts as ErpProduct[];

export type ProductCategoryTile = {
  id: string;
  label: string;
  tone: "paper" | "gold" | "ink" | "rose" | "green" | "blue" | "orange" | "silver";
  count: number;
};

export function displayPackSize(product: Pick<ErpProduct, "unitsPerBox">) {
  return `${product.unitsPerBox} per box`;
}

function titleCase(value: string) {
  return value
    .toLowerCase()
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export const productCategories = Object.entries(
  erpProducts.reduce<Record<string, number>>((counts, product) => {
    counts[product.category] = (counts[product.category] ?? 0) + 1;
    return counts;
  }, {})
)
  .map(([id, count]) => ({ id, label: titleCase(id), count }))
  .sort((a, b) => a.label.localeCompare(b.label));

const categoryDefinitions: Array<Omit<ProductCategoryTile, "count"> & { match: (product: ErpProduct) => boolean }> = [
  { id: "ALL", label: "All Items", tone: "paper", match: () => true },
  { id: "LARGE_CUPS", label: "Large Cups", tone: "rose", match: (product) => product.invoicePrintName.toLowerCase().includes("large cup") },
  { id: "SMALL_CUPS", label: "Small Cups", tone: "orange", match: (product) => product.invoicePrintName.toLowerCase().includes("small cup") },
  { id: "TUB_700", label: "700ml Tub", tone: "green", match: (product) => product.invoicePrintName.toLowerCase().includes("tub") },
  { id: "CHOCOBARS", label: "Chocobars", tone: "silver", match: (product) => /chocobar|choc-o-stick|crunchy bar/.test(product.invoicePrintName.toLowerCase()) },
  { id: "BULK", label: "Bulk", tone: "ink", match: (product) => product.invoicePrintName.toLowerCase().startsWith("bulk") },
  { id: "CANDIES", label: "Candies", tone: "ink", match: (product) => /candy|rasila aam/.test(product.invoicePrintName.toLowerCase()) },
  { id: "CLASSY_CONES", label: "Classy Cones", tone: "blue", match: (product) => product.invoicePrintName.toLowerCase().includes("classy cone") },
  { id: "CUTIE_CONES", label: "CutieCone", tone: "rose", match: (product) => product.invoicePrintName.toLowerCase().includes("cutie cone") },
  { id: "DUOS", label: "Duos", tone: "orange", match: (product) => product.invoicePrintName.toLowerCase().includes("duo") },
  { id: "FAMILY_PACKS", label: "Family Packs 500ml", tone: "green", match: (product) => /family pack|family treat/.test(product.invoicePrintName.toLowerCase()) },
  { id: "KULFI", label: "Kulfi", tone: "silver", match: (product) => product.invoicePrintName.toLowerCase().includes("kulfi") },
  { id: "LA_PREMIO", label: "La Premio", tone: "ink", match: (product) => product.invoicePrintName.toLowerCase().includes("la premio") },
  { id: "MIDI_CONES", label: "Midi Cones", tone: "ink", match: (product) => product.invoicePrintName.toLowerCase().includes("midi cone") },
  { id: "NOVELTIES", label: "Novelties", tone: "blue", match: (product) => /sandwich|pastry|choco fiesta/.test(product.invoicePrintName.toLowerCase()) },
  { id: "PARTY_PACKS", label: "Party Packs 1 ltrs", tone: "rose", match: (product) => product.invoicePrintName.toLowerCase().includes("party pack") },
  { id: "SCHEME_PACKS", label: "Scheme Packs 1+1", tone: "orange", match: (product) => product.invoicePrintName.toLowerCase().includes("scheme") },
  // Rippling is the ripple sundae (factory productcat "Sundaes").
  { id: "SUNDAES", label: "Sundaes", tone: "green", match: (product) => /sundae|rippling/.test(product.invoicePrintName.toLowerCase()) },
  { id: "WUNDER_BARS", label: "Wunder Bars", tone: "silver", match: (product) => product.invoicePrintName.toLowerCase().includes("wunderbar") }
];

export function productMatchesCategory(product: ErpProduct, categoryId: string) {
  return categoryDefinitions.find((category) => category.id === categoryId)?.match(product) ?? true;
}

export const productCategoryTiles: ProductCategoryTile[] = categoryDefinitions
  .map(({ match: _match, ...category }) => ({
    ...category,
    count: erpProducts.filter((product) => productMatchesCategory(product, category.id)).length
  }))
  .filter((category) => category.id === "ALL" || category.count > 0);

export const productSummary = {
  totalProducts: erpProducts.length,
  topProducts: erpProducts.slice(0, 8),
  priceTierCount: erpProducts.reduce((total, product) => total + Object.keys(product.priceTiers).length, 0),
  categoryCounts: erpProducts.reduce<Record<string, number>>((counts, product) => {
    counts[product.category] = (counts[product.category] ?? 0) + 1;
    return counts;
  }, {})
};
