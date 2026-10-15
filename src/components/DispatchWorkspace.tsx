"use client";

import { useState } from "react";
import { DataTable } from "@/components/DataTable";
import { useActiveRole } from "@/components/AppProviders";
import { useErpStore } from "@/components/ErpStoreProvider";
import { copy } from "@/lib/content";

export function DispatchWorkspace() {
  const { deliveryVehicles } = useActiveRole();
  const { orders, isLoaded } = useErpStore();
  const [vehicleFilter, setVehicleFilter] = useState("ALL");
  const scopedOrders = vehicleFilter === "ALL" ? orders : orders.filter((order) => order.assignedVehicleId === vehicleFilter);
  const dispatchRows = scopedOrders.map((order) => ({
    Order: order.orderNumber,
    Party: order.partyName,
    Beat: order.routeCode,
    Vehicle: order.assignedVehicleNumber ?? copy.common.missing,
    "Delivery Person": order.assignedDeliveryPersonName ?? copy.common.missing,
    Status: order.status,
    Total: `₹${order.totalAmount.toLocaleString("en-IN")}`,
    Details: copy.common.viewDetails
  }));

  const vehicleRows = deliveryVehicles.map((vehicle) => {
    const vehicleOrders = scopedOrders.filter((order) => order.assignedVehicleId === vehicle.id);
    const total = vehicleOrders.reduce((sum, order) => sum + order.totalAmount, 0);

    return {
      Vehicle: vehicle.number,
      Driver: vehicle.driverName,
      Orders: String(vehicleOrders.length),
      "Loaded Value": `₹${total.toLocaleString("en-IN")}`,
      Status: vehicleOrders.some((order) => order.status === "DISPATCHED") ? "Out for delivery" : "Ready"
    };
  });

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">{copy.dispatch.eyebrow}</p>
          <h1>{copy.dispatch.title}</h1>
        </div>
        <button className="button primary">{copy.dispatch.create}</button>
      </header>

      <section className="grid content-grid table-first-layout">
        <div className="panel">
          <div className="section-toolbar">
            <h2>{copy.dispatch.loadingSheet}</h2>
            <div className="field compact-filter">
              <label>{copy.dispatch.viewDelivery}</label>
              <select value={vehicleFilter} onChange={(event) => setVehicleFilter(event.target.value)}>
                <option value="ALL">{copy.orders.allDeliveries}</option>
                {deliveryVehicles.map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>
                    {vehicle.number}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <DataTable
            columns={["Order", "Party", "Beat", "Vehicle", "Delivery Person", "Status", "Total", "Details"]}
            rows={isLoaded ? dispatchRows : []}
            getRowKey={(row) => row.Order}
            getRowHref={(_, index) => `/dispatch/${scopedOrders[index].id}`}
            emptyText={isLoaded ? copy.dispatch.noAssignedOrders : copy.dispatch.loading}
          />
        </div>
        <aside className="panel">
          <h2>{copy.dispatch.fleetOverview}</h2>
          <DataTable columns={["Vehicle", "Driver", "Orders", "Loaded Value", "Status"]} rows={vehicleRows} />
        </aside>
      </section>
    </>
  );
}
