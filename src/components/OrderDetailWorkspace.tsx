"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useErpStore } from "@/components/ErpStoreProvider";
import { copy } from "@/lib/content";
import { roundMoney } from "@/lib/finance";
import {
  billableItemsFromDeliveredItems,
  createInvoiceFromOrder,
  deductStockForInvoice,
  stockShortages,
  LocalOrder
} from "@/lib/local-erp";
import { displayPackSize } from "@/lib/products";

type OrderDetailWorkspaceProps = {
  id: string;
  mode: "order" | "dispatch" | "delivery";
};

export function OrderDetailWorkspace({ id, mode }: OrderDetailWorkspaceProps) {
  const router = useRouter();
  const { orders, invoices, stock, setOrders, saveInvoice, saveStock } = useErpStore();
  const [order, setOrder] = useState<LocalOrder | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState("");
  const isDeliveryMode = mode === "delivery";
  const isBilled = order?.status === "BILLED";
  const backHref = mode === "dispatch" ? "/dispatch" : mode === "delivery" ? "/delivery" : "/orders";

  useEffect(() => {
    async function loadOrder() {
      const localOrder = orders.find((item) => item.id === id || item.orderNumber === id);
      if (localOrder) {
        setOrder(localOrder);
        setIsLoading(false);
      }

      if (!localOrder) setIsLoading(true);
      const response = await fetch(`/api/local/orders/${id}`, { cache: "no-store" });
      if (!response.ok) {
        if (!localOrder) setOrder(null);
        setIsLoading(false);
        return;
      }

      const payload = (await response.json()) as { data: LocalOrder };
      setOrder(payload.data);
      setIsLoading(false);
    }

    void loadOrder();
  }, [id, orders]);

  const deliveredTotal = useMemo(() => {
    if (!order) return 0;
    return roundMoney(
      order.items.reduce((total, item) => {
        return total + billableItemsFromDeliveredItems([item]).reduce((lineTotal, lineItem) => lineTotal + lineItem.lineTotal, 0);
      }, 0)
    );
  }, [order]);

  async function patchOrder(patch: Partial<LocalOrder>) {
    if (!order) return null;
    const previousOrder = order;
    const optimisticOrder = { ...order, ...patch };
    setOrder(optimisticOrder);
    setOrders(orders.map((item) => (item.id === optimisticOrder.id ? optimisticOrder : item)));

    const response = await fetch(`/api/local/orders/${order.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch)
    });
    if (!response.ok) {
      setOrder(previousOrder);
      setOrders(orders.map((item) => (item.id === previousOrder.id ? previousOrder : item)));
      throw new Error(`Order update failed: ${response.status}`);
    }
    const payload = (await response.json()) as { data: LocalOrder };
    setOrder(payload.data);
    setOrders(orders.map((item) => (item.id === payload.data.id ? payload.data : item)));
    return payload.data;
  }

  function updateDelivered(sku: string, key: "deliveredBoxes" | "returnedBoxes", value: number) {
    if (!order) return;
    setOrder({
      ...order,
      items: order.items.map((item) => {
        if (item.sku !== sku) return item;
        const nextValue = Math.max(0, value || 0);
        const nextItem = { ...item, [key]: nextValue };
        if (key === "deliveredBoxes" && nextItem.returnedBoxes > nextValue) {
          nextItem.returnedBoxes = nextValue;
        }
        if (key === "returnedBoxes" && nextValue > nextItem.deliveredBoxes) {
          nextItem.returnedBoxes = nextItem.deliveredBoxes;
        }
        return nextItem;
      })
    });
  }

  async function saveDelivery() {
    if (!order || isSaving) return;
    if (order.status === "BILLED") {
      const existingInvoice = invoices.find((invoice) => invoice.orderId === order.id || invoice.orderNumber === order.orderNumber);
      router.push(existingInvoice ? `/invoices/${existingInvoice.id}/edit` : "/invoices");
      return;
    }
    const deliveredItems = billableItemsFromDeliveredItems(order.items);
    const shortages = stockShortages(stock, order.assignedVehicleId, deliveredItems);
    if (shortages.length) {
      setMessage(`Not enough stock for ${shortages[0].productName}. Available ${shortages[0].available}, delivery needs ${shortages[0].required}.`);
      return;
    }
    setIsSaving(true);
    setMessage("Confirming delivery and updating stock...");
    const shouldDeductStock = order.status !== "DELIVERED";
    const nextStock = shouldDeductStock ? deductStockForInvoice(stock, order.assignedVehicleId, deliveredItems) : stock;
    try {
      if (shouldDeductStock) await saveStock(nextStock);
      await patchOrder({ items: order.items, status: "DELIVERED" });
      setMessage("Delivery confirmed. Vehicle stock has been updated.");
    } catch (error) {
      if (shouldDeductStock) await saveStock(stock).catch(() => undefined);
      setMessage(error instanceof Error ? error.message : "Could not save delivery quantities.");
    } finally {
      setIsSaving(false);
    }
  }

  async function generateInvoice() {
    if (!order || isSaving) return;
    if (order.status === "BILLED") {
      const existingInvoice = invoices.find((invoice) => invoice.orderId === order.id || invoice.orderNumber === order.orderNumber);
      router.push(existingInvoice ? `/invoices/${existingInvoice.id}/edit` : "/invoices");
      return;
    }

    if (order.status !== "DELIVERED") {
      setMessage("Confirm the delivery first, then generate the invoice.");
      return;
    }

    const deliveredItems = billableItemsFromDeliveredItems(order.items);
    if (!deliveredItems.length) {
      setMessage("No billable boxes left after returns. Save delivery without generating a bill.");
      return;
    }

    const shortages = stockShortages(stock, order.assignedVehicleId, deliveredItems);
    if (shortages.length) {
      setMessage(`Not enough stock for ${shortages[0].productName}. Available ${shortages[0].available}, bill needs ${shortages[0].required}.`);
      return;
    }

    const invoice = createInvoiceFromOrder({ ...order, items: deliveredItems, totalAmount: deliveredTotal }, invoices);
    const billedOrder = { ...order, items: order.items, status: "BILLED" as const };

    const nextOrders = orders.map((item) => (item.id === order.id ? billedOrder : item));
    setIsSaving(true);
    setMessage("Generating invoice...");
    setOrder(billedOrder);
    setOrders(nextOrders);

    try {
      await saveInvoice(invoice);
      await patchOrder({ items: order.items, status: "BILLED" });
      router.push(`/invoices/${invoice.id}/edit`);
    } catch (error) {
      setOrder(order);
      setOrders(orders);
      setMessage(error instanceof Error ? error.message : "Could not generate invoice.");
      setIsSaving(false);
    }
  }

  if (isLoading) {
    return <div className="panel empty-state">{copy.common.loading}</div>;
  }

  if (!order) {
    return <div className="panel empty-state">{copy.orders.notFound}</div>;
  }

  return (
    <>
      <header className="detail-hero">
        <div>
          <Link className="detail-back-link" href={backHref}>{copy.common.back}</Link>
          <p className="eyebrow">{mode === "delivery" ? copy.delivery.eyebrow : mode === "dispatch" ? copy.dispatch.eyebrow : copy.orders.eyebrow}</p>
          <h1>{order.orderNumber}</h1>
          <p>{order.partyName}</p>
        </div>
        <div className="detail-hero-metrics">
          <span>{copy.orders.vehicle}<strong>{order.assignedVehicleNumber ?? copy.common.missing}</strong></span>
          <span>{copy.orders.beat}<strong>{order.routeCode}</strong></span>
          <span>{copy.orders.totalItems}<strong>{order.items.length}</strong></span>
          <span>{isDeliveryMode ? copy.delivery.deliveredValue : copy.invoices.amount}<strong>₹{(isDeliveryMode ? deliveredTotal : order.totalAmount).toLocaleString("en-IN")}</strong></span>
        </div>
      </header>

      {message ? <div className="detail-toast">{message}</div> : null}

      <section className="detail-grid">
        <article className="detail-panel detail-primary-panel">
          <div className="section-toolbar">
            <div>
              <p className="eyebrow">{copy.orders.partyDetails}</p>
              <h2>{order.partyName}</h2>
            </div>
            <span className="status">{order.status}</span>
          </div>
          <div className="detail-stat-grid">
            <span>{copy.orders.phone}<strong>{order.phone || copy.common.missing}</strong></span>
            <span>{copy.orders.deliveryPerson}<strong>{order.assignedDeliveryPersonName ?? copy.common.missing}</strong></span>
            <span>{copy.orders.vehicle}<strong>{order.assignedVehicleNumber ?? copy.common.missing}</strong></span>
            <span>{copy.orders.beat}<strong>{order.routeCode}</strong></span>
          </div>
        </article>

        <aside className="detail-panel dark-detail-panel">
          <p className="eyebrow">{copy.common.nextAction}</p>
          <h2>{isDeliveryMode ? copy.delivery.detailActionTitle : copy.orders.detailActionTitle}</h2>
          <div className="detail-actions">
            {isDeliveryMode ? (
              <>
                <button className="button secondary" onClick={saveDelivery} disabled={isSaving || order.status === "DELIVERED"}>
                  {isBilled ? "Edit Invoice" : order.status === "DELIVERED" ? "Delivery Confirmed" : isSaving ? copy.common.loading : "Confirm Delivery"}
                </button>
                <button className="button primary glow" onClick={generateInvoice} disabled={isSaving}>{isSaving ? copy.common.loading : isBilled ? "Edit Invoice" : "Generate Invoice"}</button>
              </>
            ) : (
              <button className="button primary glow" onClick={() => router.push(`/delivery/${order.id}`)}>
                {isBilled ? "View Delivery & Invoice" : "Update Delivery"}
              </button>
            )}
          </div>
        </aside>
      </section>

      <section className="detail-panel">
        <div className="section-toolbar">
          <h2>{copy.orders.itemLines}</h2>
          <strong>₹{order.totalAmount.toLocaleString("en-IN")}</strong>
        </div>
        <div className="detail-line-list">
          {order.items.map((item) => (
            <article className="detail-line-card" key={item.sku}>
              <div>
                <strong>{item.productName}</strong>
                <span>{displayPackSize(item)}</span>
              </div>
              <span>{item.boxes} {copy.orders.totalBoxes}</span>
              <span>₹{item.rate.toLocaleString("en-IN")} {copy.common.perBox}</span>
              <b>₹{item.lineTotal.toLocaleString("en-IN")}</b>
              {isDeliveryMode ? (
                <div className="delivery-edit-grid">
                  <label>
                    {copy.delivery.deliveredBoxes}
                    <input disabled={isBilled} value={item.deliveredBoxes} inputMode="numeric" onChange={(event) => updateDelivered(item.sku, "deliveredBoxes", Number(event.target.value))} />
                  </label>
                  <label>
                    {copy.delivery.returnedBoxes}
                    <input disabled={isBilled} value={item.returnedBoxes} inputMode="numeric" onChange={(event) => updateDelivered(item.sku, "returnedBoxes", Number(event.target.value))} />
                  </label>
                  <span className="net-delivery-note">
                    {copy.delivery.billableBoxes}: <strong>{Math.max(0, item.deliveredBoxes - item.returnedBoxes)}</strong>
                  </span>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
