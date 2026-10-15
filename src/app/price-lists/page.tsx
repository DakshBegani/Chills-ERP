import { DataTable } from "@/components/DataTable";
import { copy } from "@/lib/content";
import { prisma } from "@/lib/db";

export default async function PriceListsPage() {
  const priceLists = await prisma.priceList.findMany({
    include: { product: true, party: true },
    orderBy: [{ product: { productNumber: "asc" } }, { customerCategory: "asc" }]
  });

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">{copy.priceLists.eyebrow}</p>
          <h1>{copy.priceLists.title}</h1>
        </div>
        <button className="button primary">{copy.common.addPrice}</button>
      </header>

      <DataTable
        columns={["Product", "Tier", "Party", "Box Price", "Effective", "Status"]}
        rows={priceLists.map((priceList) => ({
          Product: priceList.product.invoicePrintName,
          Tier: priceList.customerCategory ?? "Party-specific",
          Party: priceList.party?.name ?? "-",
          "Box Price": `₹${Number(priceList.pricePerBox)}`,
          Effective: priceList.effectiveFrom.toLocaleDateString("en-IN"),
          Status: priceList.isActive ? copy.common.active : "Inactive"
        }))}
      />
    </>
  );
}
