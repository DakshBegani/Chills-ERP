"use client";

import { useRouter } from "next/navigation";
import { useActiveRole } from "@/components/AppProviders";
import { useErpStore } from "@/components/ErpStoreProvider";
import { MobileActionBar } from "@/components/MobileActionBar";
import { copy } from "@/lib/content";
import { recalculateOrder } from "@/lib/local-erp";
import { useMasterData } from "@/lib/use-master-data";

export function DeliveryWorkspace() {
  const router = useRouter();
  const { role, activeDeliveryVehicleId, deliveryVehicles, changeDeliveryVehicle } = useActiveRole();
  const { orders, invoices, stock, isLoaded } = useErpStore();
  const { products } = useMasterData();
  const activeVehicle = deliveryVehicles.find((vehicle) => vehicle.id === activeDeliveryVehicleId) ?? deliveryVehicles[0];
  const stockForVehicle = stock.filter((item) => item.vehicleId === activeDeliveryVehicleId);
  const stockBoxes = stockForVehicle.reduce((sum, item) => sum + item.boxes, 0);
  const isOwnerView = role === "ADMIN_OWNER";
  const deliveryOrders = orders.filter((order) => {
    const isDeliveryStatus = order.status === "CONFIRMED" || order.status === "DISPATCHED" || order.status === "DELIVERED" || order.status === "BILLED";
    if (!isDeliveryStatus) return false;
    if (role !== "SALES_DELIVERY") return true;
    return order.assignedVehicleId === activeDeliveryVehicleId;
  });
  const fleetRows = deliveryVehicles.map((vehicle) => {
    const vehicleStock = stock.filter((item) => item.vehicleId === vehicle.id);
    const vehicleOrders = orders.filter((order) => order.assignedVehicleId === vehicle.id);
    const billedOrders = vehicleOrders.filter((order) => order.status === "BILLED");
    return {
      vehicle,
      stockBoxes: vehicleStock.reduce((sum, item) => sum + item.boxes, 0),
      orderCount: vehicleOrders.length,
      billedCount: billedOrders.length,
      billedValue: recalculateOrder(billedOrders.flatMap((order) => order.items))
    };
  });

  function openDeliveryOrder(orderId: string) {
    const order = orders.find((item) => item.id === orderId);
    if (!order) return;
    if (order.status === "BILLED") {
      const invoice = invoices.find((item) => item.orderId === order.id || item.orderNumber === order.orderNumber);
      router.push(invoice ? `/invoices/${invoice.id}/edit` : "/invoices");
      return;
    }
    router.push(`/delivery/${order.id}`);
  }

  return (
    <>
      <header className="page-header hero-panel">
        <div>
          <p className="eyebrow">{copy.delivery.eyebrow}</p>
          <h1>{copy.delivery.title}</h1>
        </div>
        <button className="button primary glow" onClick={() => router.push("/delivery/invoice/new")}>
          {copy.delivery.newInvoice}
        </button>
      </header>

      {isOwnerView ? (
        <section className="owner-fleet-panel">
          <div>
            <p className="eyebrow">{copy.delivery.ownerFleetTitle}</p>
            <h2>{copy.delivery.vehicleActivity}</h2>
          </div>
          <div className="owner-fleet-grid">
            {fleetRows.map((row) => (
              <button
                key={row.vehicle.id}
                type="button"
                onClick={() => {
                  changeDeliveryVehicle(row.vehicle.id);
                  router.push("/delivery/stock");
                }}
              >
                <span>{row.vehicle.number}</span>
                <strong>{row.stockBoxes}</strong>
                <small>{copy.orders.totalBoxes}</small>
                <b>{row.orderCount} {copy.delivery.ordersTaken}</b>
                <em>{row.billedCount} {copy.delivery.billedOrders.toLowerCase()} | ₹{row.billedValue.toLocaleString("en-IN")}</em>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <section className="delivery-home-grid">
        <article className="panel elevated delivery-stock-summary">
          <div className="section-toolbar">
            <div>
              <p className="eyebrow">{copy.delivery.currentStock}</p>
              <h2>{activeVehicle.number}</h2>
              <p>{stockBoxes} {copy.orders.totalBoxes.toLowerCase()} {copy.delivery.stockLoaded}</p>
            </div>
            <button className="button secondary" onClick={() => router.push("/delivery/stock")}>{copy.common.viewDetails}</button>
          </div>
          <div className="stock-chip-grid">
            {stockForVehicle.slice(0, 6).map((item) => {
              const product = products.find((entry) => entry.sku === item.sku) ?? products[0];
              return (
                <button key={item.sku} type="button" onClick={() => router.push("/delivery/stock/edit")}>
                  <span>{product?.invoicePrintName ?? item.sku}</span>
                  <strong>{item.boxes}</strong>
                </button>
              );
            })}
            {!stockForVehicle.length ? <p>{copy.delivery.noStock}</p> : null}
          </div>
          <div className="delivery-home-actions">
            <button className="button secondary" onClick={() => router.push("/delivery/stock/edit")}>{copy.delivery.addStock}</button>
            <button className="button secondary" onClick={() => router.push("/delivery/report")}>End of Day</button>
            <button className="button primary" onClick={() => router.push("/delivery/invoice/new")}>{copy.delivery.startInvoice}</button>
          </div>
        </article>
      </section>

      <section className="grid delivery-activity-section">
        <div className="section-toolbar delivery-list-heading">
          <div>
            <p className="eyebrow">{copy.delivery.activeOrders}</p>
            <h2>{isOwnerView ? copy.delivery.vehicleActivity : activeVehicle.number}</h2>
          </div>
        </div>
        {!isLoaded ? (
          <div className="panel empty-state">{copy.delivery.loading}</div>
        ) : deliveryOrders.length ? (
          deliveryOrders.map((order) => (
            <article className="delivery-card delivery-compact-card elevated" key={order.id}>
              <button
                className="delivery-row-button"
                onClick={() => openDeliveryOrder(order.id)}
              >
                <div>
                  <p className="eyebrow">{order.orderNumber}</p>
                  <strong>{order.partyName}</strong>
                </div>
                <span>{order.routeCode}</span>
                <span>{order.assignedVehicleNumber ?? copy.common.missing}</span>
                <span>{order.items.length} {copy.orders.totalItems.toLowerCase()}</span>
                <strong>₹{order.totalAmount.toLocaleString("en-IN")}</strong>
                <span className="status">{order.status}</span>
                <span className="row-chevron">{order.status === "BILLED" ? "Edit invoice" : "Update delivery"}</span>
              </button>
            </article>
          ))
        ) : (
          <div className="panel empty-state">{copy.delivery.noOrders}</div>
        )}
      </section>

      <MobileActionBar
        secondary={copy.delivery.editStock}
        primary={copy.delivery.newInvoice}
        onSecondary={() => router.push("/delivery/stock/edit")}
        onPrimary={() => router.push("/delivery/invoice/new")}
      />
    </>
  );
}
