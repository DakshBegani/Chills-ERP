"use client";

import { useRouter } from "next/navigation";
import { useActiveRole } from "@/components/AppProviders";
import { DataTable } from "@/components/DataTable";
import { useErpStore } from "@/components/ErpStoreProvider";
import { StatCard } from "@/components/StatCard";
import { deliveryDaySummary } from "@/lib/local-erp";

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function DeliveryDayReportWorkspace() {
  const router = useRouter();
  const { activeDeliveryVehicleId, deliveryVehicles } = useActiveRole();
  const { invoices, stock, isLoaded } = useErpStore();
  const activeVehicle = deliveryVehicles.find((vehicle) => vehicle.id === activeDeliveryVehicleId) ?? deliveryVehicles[0];
  const summary = deliveryDaySummary(invoices, stock, activeDeliveryVehicleId);

  if (!activeVehicle) return <div className="panel empty-state">Delivery vehicle master is empty.</div>;

  return (
    <>
      <header className="detail-hero mobile-invoice-hero">
        <div>
          <button className="detail-back-link" onClick={() => router.push("/delivery")}>Back</button>
          <p className="eyebrow">End of Day</p>
          <h1>Daily Delivery Report</h1>
          <p>{new Date().toLocaleDateString("en-IN", { dateStyle: "full" })}</p>
        </div>
        <div className="detail-hero-metrics">
          <span>Vehicle<strong>{activeVehicle.number}</strong></span>
          <span>Delivery person<strong>{activeVehicle.driverName}</strong></span>
        </div>
      </header>

      <section className="grid stats-grid">
        <StatCard label="Stock at Start" value={`${summary.openingBoxes} boxes`} detail="Opening stock inferred from sales and balance" trend="Stock" />
        <StatCard label="Sold Today" value={`${summary.soldBoxes} boxes`} detail={`${summary.invoiceCount} invoices | ${money(summary.soldAmount)}`} trend="Sales" />
        <StatCard label="Amount Collected" value={money(summary.collectedAmount)} detail={`${money(summary.outstandingAmount)} pending`} trend="Cash" />
        <StatCard label="Stock Left" value={`${summary.remainingBoxes} boxes`} detail="Physical closing stock to reconcile" trend="Closing" />
      </section>

      <section className="panel elevated full-width-panel" style={{ marginTop: 18 }}>
        <div className="section-toolbar">
          <div>
            <p className="eyebrow">Product Reconciliation</p>
            <h2>Opening, sold, and closing stock</h2>
          </div>
          <strong>{money(summary.soldAmount)} sales</strong>
        </div>
        {!isLoaded ? (
          <div className="table-empty">Loading report...</div>
        ) : (
          <DataTable
            columns={["Product", "Opening", "Sold", "Left", "Sales Value"]}
            rows={summary.products.map((item) => ({
              Product: item.productName,
              Opening: String(item.openingBoxes),
              Sold: String(item.soldBoxes),
              Left: String(item.remainingBoxes),
              "Sales Value": money(item.soldAmount)
            }))}
            emptyText="No stock or delivery activity recorded for this vehicle today."
          />
        )}
      </section>
    </>
  );
}
