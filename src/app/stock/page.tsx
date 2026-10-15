"use client";

import { useActiveRole } from "@/components/AppProviders";
import { DataTable } from "@/components/DataTable";
import { useErpStore } from "@/components/ErpStoreProvider";
import { copy } from "@/lib/content";
import { useMasterData } from "@/lib/use-master-data";

export default function StockPage() {
  const { role, activeDeliveryVehicleId, deliveryVehicles } = useActiveRole();
  const { stock, isLoaded } = useErpStore();
  const { products } = useMasterData();
  const visibleStock = role === "SALES_DELIVERY" ? stock.filter((item) => item.vehicleId === activeDeliveryVehicleId) : stock;
  const rows = visibleStock.map((item) => {
    const product = products.find((entry) => entry.sku === item.sku);
    const vehicle = deliveryVehicles.find((entry) => entry.id === item.vehicleId);
    return {
      Vehicle: vehicle?.number ?? item.vehicleId,
      Product: product?.invoicePrintName ?? item.sku,
      Category: product?.category ?? "-",
      Boxes: String(item.boxes),
      Updated: new Date(item.updatedAt).toLocaleString("en-IN")
    };
  });
  const totalBoxes = visibleStock.reduce((total, item) => total + item.boxes, 0);

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">{copy.stock.eyebrow}</p>
          <h1>{copy.stock.title}</h1>
        </div>
        <strong className="status">{totalBoxes} {copy.orders.totalBoxes}</strong>
      </header>

      <DataTable
        columns={["Vehicle", "Product", "Category", "Boxes", "Updated"]}
        rows={isLoaded ? rows : []}
        emptyText={isLoaded ? copy.stock.noTransactions : copy.common.loading}
      />
    </>
  );
}
