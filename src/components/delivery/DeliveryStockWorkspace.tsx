"use client";

import { useRouter } from "next/navigation";
import { useActiveRole } from "@/components/AppProviders";
import { DataTable } from "@/components/DataTable";
import { useErpStore } from "@/components/ErpStoreProvider";
import { copy } from "@/lib/content";
import { displayPackSize } from "@/lib/products";
import { useMasterData } from "@/lib/use-master-data";

export function DeliveryStockWorkspace() {
  const router = useRouter();
  const { activeDeliveryVehicleId, deliveryVehicles } = useActiveRole();
  const { stock, isLoaded } = useErpStore();
  const { products } = useMasterData();
  const activeVehicle = deliveryVehicles.find((vehicle) => vehicle.id === activeDeliveryVehicleId) ?? deliveryVehicles[0];
  const stockRows = stock
    .filter((item) => item.vehicleId === activeDeliveryVehicleId)
    .map((item) => {
      const product = products.find((entry) => entry.sku === item.sku) ?? products[0];
      return {
        Product: product?.invoicePrintName ?? item.sku,
        Category: product?.category ?? "-",
        Pack: product ? displayPackSize(product) : "-",
        Boxes: String(item.boxes),
        Updated: new Date(item.updatedAt).toLocaleDateString("en-IN")
      };
    });
  const totalBoxes = stockRows.reduce((sum, row) => sum + Number(row.Boxes), 0);

  return (
    <>
      <header className="detail-hero mobile-invoice-hero">
        <div>
          <button className="detail-back-link" onClick={() => router.push("/delivery")}>{copy.common.back}</button>
          <p className="eyebrow">{copy.delivery.stockEyebrow}</p>
          <h1>{copy.delivery.stockTitle}</h1>
        </div>
        <div className="detail-hero-metrics">
          <span>{copy.orders.vehicle}<strong>{activeVehicle.number}</strong></span>
          <span>{copy.orders.totalBoxes}<strong>{totalBoxes}</strong></span>
        </div>
      </header>

      <section className="panel elevated full-width-panel">
        <div className="section-toolbar">
          <div>
            <h2>{copy.delivery.currentStock}</h2>
            <p>{activeVehicle.driverName}</p>
          </div>
          <button className="button primary glow" onClick={() => router.push("/delivery/stock/edit")}>
            {stockRows.length ? copy.delivery.editStock : copy.delivery.addStock}
          </button>
          <button className="button secondary" onClick={() => router.push("/delivery/report")}>End of Day</button>
        </div>
        {!isLoaded ? (
          <div className="table-empty">{copy.common.loading}</div>
        ) : (
          <DataTable
            columns={[copy.orders.product, copy.common.category, copy.common.pack, copy.orders.totalBoxes, copy.common.updated]}
            rows={stockRows.map((row) => ({
              [copy.orders.product]: row.Product,
              [copy.common.category]: row.Category,
              [copy.common.pack]: row.Pack,
              [copy.orders.totalBoxes]: row.Boxes,
              [copy.common.updated]: row.Updated
            }))}
            emptyText={copy.delivery.noStock}
          />
        )}
      </section>
    </>
  );
}
