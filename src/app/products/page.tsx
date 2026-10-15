import { DataTable } from "@/components/DataTable";
import { StatCard } from "@/components/StatCard";
import { copy } from "@/lib/content";
import { prisma } from "@/lib/db";

export default async function ProductsPage() {
  const products = await prisma.product.findMany({
    include: { priceLists: true },
    orderBy: { productNumber: "asc" }
  });
  const categoryCount = new Set(products.map((product) => product.category)).size;
  const priceTierCount = products.reduce((total, product) => total + product.priceLists.length, 0);

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">{copy.products.eyebrow}</p>
          <h1>{copy.products.title}</h1>
        </div>
        <button className="button primary">{copy.common.addProduct}</button>
      </header>

      <section className="grid stats-grid" style={{ marginBottom: 18 }}>
        <StatCard label={copy.products.masterCount} value={products.length.toLocaleString("en-IN")} detail="From PostgreSQL product master" trend="Live" />
        <StatCard label={copy.products.priceTiers} value={priceTierCount.toLocaleString("en-IN")} detail={copy.products.priceTierDetail} trend="Ready" />
        <StatCard label={copy.products.categories} value={categoryCount.toLocaleString("en-IN")} detail={copy.products.categoryDetail} trend="Clean" />
        <StatCard label={copy.products.defaultGst} value="5%" detail={copy.products.gstDetail} trend="Ready" />
      </section>

      <DataTable
        columns={["SKU", "Name", "Category", "Unit Pkg", "Dealer", "Default", "Distributor", "Active"]}
        rows={products.map((product) => {
          const priceByCategory = Object.fromEntries(product.priceLists.map((priceList) => [priceList.customerCategory ?? "PARTY", Number(priceList.pricePerBox)]));
          return {
            SKU: product.sku,
            Name: product.name,
            Category: product.category,
            "Unit Pkg": product.packSize,
            Dealer: `₹${priceByCategory.DEALER ?? "-"}`,
            Default: `₹${Number(product.defaultPricePerBox)}`,
            Distributor: `₹${priceByCategory.DISTRIBUTOR ?? "-"}`,
            Active: product.isActive ? copy.common.yes : "No"
          };
        })}
      />
    </>
  );
}
