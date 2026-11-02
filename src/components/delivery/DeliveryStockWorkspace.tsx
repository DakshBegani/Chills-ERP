"use client";

import Link from "next/link";
import { useActiveRole } from "@/components/AppProviders";
import { useErpStore } from "@/components/ErpStoreProvider";
import { copy } from "@/lib/content";
import { useMasterData } from "@/lib/use-master-data";

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

export function DeliveryStockWorkspace() {
  const { role, activeDeliveryVehicleId, deliveryVehicles, changeDeliveryVehicle } = useActiveRole();
  const { stock, isLoaded } = useErpStore();
  const { products } = useMasterData();
  const stockVehicles = deliveryVehicles.filter((vehicle) => vehicle.kind !== "MARKETING");
  const activeVehicle = deliveryVehicles.find((vehicle) => vehicle.id === activeDeliveryVehicleId) ?? stockVehicles[0];
  const rows = stock
    .filter((item) => item.vehicleId === activeVehicle?.id)
    .map((item) => {
      const product = products.find((entry) => entry.sku === item.sku);
      const rate = product?.defaultPricePerBox ?? 0;
      return { sku: item.sku, name: product?.invoicePrintName ?? item.sku, boxes: item.boxes, value: rate * item.boxes };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const totalBoxes = rows.reduce((total, row) => total + row.boxes, 0);
  const totalValue = rows.reduce((total, row) => total + row.value, 0);
  const canEdit = role === "DELIVERY" || role === "ADMIN";

  return (
    <>
      <header className="page-header page-header-compact">
        <div>
          <h1>Vehicle stock</h1>
          <p>{activeVehicle?.number} · {totalBoxes} boxes · {money(totalValue)}</p>
        </div>
        {canEdit ? (
          <Link className="button primary" href="/delivery/stock/edit">
            {rows.length ? "Update stock" : "Load stock"}
          </Link>
        ) : null}
      </header>

      {role === "ADMIN" ? (
        <div className="segmented-tabs" role="tablist">
          {stockVehicles.map((vehicle) => (
            <button key={vehicle.id} type="button" role="tab" aria-selected={vehicle.id === activeVehicle?.id} className={vehicle.id === activeVehicle?.id ? "active" : undefined} onClick={() => changeDeliveryVehicle(vehicle.id)}>
              <span>{vehicle.number}</span>
              <b>{stock.filter((item) => item.vehicleId === vehicle.id).reduce((total, item) => total + item.boxes, 0)}</b>
            </button>
          ))}
        </div>
      ) : null}

      <section className="panel stock-list-panel">
        {!isLoaded ? (
          <div className="table-empty">{copy.common.loading}</div>
        ) : rows.length ? (
          <ul className="stock-list">
            {rows.map((row) => (
              <li key={row.sku}>
                <span>{row.name}</span>
                <strong>{row.boxes}</strong>
                <small>{money(row.value)}</small>
              </li>
            ))}
          </ul>
        ) : (
          <div className="table-empty">{copy.delivery.noStock}</div>
        )}
      </section>
    </>
  );
}
