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
  const backHref = mode === "dispatch" ? "/dispatch" : "/orders";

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
        const nextValue = key === "deliveredBoxes"
          ? Math.min(item.boxes, Math.max(0, value || 0))
          : Math.max(0, value || 0);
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

  async function generateInvoice() {
    if (!order || isSaving) return;
    if (order.status === "BILLED") {
      const existingInvoice = invoices.find((invoice) => invoice.orderId === order.id || invoice.orderNumber === order.orderNumber);
      router.push(existingInvoice ? `/invoices/${existingInvoice.id}/edit` : "/invoices");
      return;
    }

    const deliveredItems = billableItemsFromDeliveredItems(order.items);
    if (!deliveredItems.length) {
      setMessage("Set at least one billable box before generating the invoice.");
      return;
    }

    const shortages = stockShortages(stock, order.assignedVehicleId, deliveredItems);
    if (shortages.length) {
      setMessage(`Not enough stock for ${shortages[0].productName}. Available ${shortages[0].available}, bill needs ${shortages[0].required}.`);
      return;
    }

    const invoice = createInvoiceFromOrder({ ...order, items: deliveredItems, totalAmount: deliveredTotal }, invoices);
    const billedOrder = { ...order, items: order.items, status: "BILLED" as const };
    const shouldDeductStock = order.status !== "DELIVERED";
    const nextStock = shouldDeductStock ? deductStockForInvoice(stock, order.assignedVehicleId, deliveredItems) : stock;

    const nextOrders = orders.map((item) => (item.id === order.id ? billedOrder : item));
    setIsSaving(true);
    setMessage("Generating invoice...");
    setOrder(billedOrder);
    setOrders(nextOrders);

    try {
      if (shouldDeductStock) await saveStock(nextStock);
      await saveInvoice(invoice);
      await patchOrder({ items: order.items, status: "BILLED" });
      router.push(`/invoices/${invoice.id}/edit`);
    } catch (error) {
      if (shouldDeductStock) await saveStock(stock).catch(() => undefined);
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
    <div className="order-details-page">
      <header className="detail-hero">
        <div>
          <Link className="detail-back-link" href={backHref}>{copy.common.back}</Link>
          {!isDeliveryMode ? <p className="eyebrow">{mode === "dispatch" ? copy.dispatch.eyebrow : copy.orders.eyebrow}</p> : null}
          <h1>{order.partyName}</h1>
          <div className="order-reference-row">
            <p>{order.orderNumber}</p>
            <span className={`status status-${order.status.toLowerCase()}`}>{order.status}</span>
          </div>
        </div>
      </header>

      {message ? <div className="detail-toast">{message}</div> : null}

      <section className="detail-grid detail-grid-single">
        <article className="detail-panel detail-primary-panel">
          <div className="detail-stat-grid">
            <span>{copy.orders.phone}<strong>{order.phone || copy.common.missing}</strong></span>
            <span>{copy.orders.deliveryPerson}<strong>{order.assignedDeliveryPersonName ?? copy.common.missing}</strong></span>
            <span>{copy.orders.vehicle}<strong>{order.assignedVehicleNumber ?? copy.common.missing}</strong></span>
            <span>{copy.orders.beat}<strong>{order.routeCode}</strong></span>
          </div>
        </article>
      </section>

      <section className="detail-panel order-items-panel">
        <div className="section-toolbar">
          <h2>{copy.orders.itemLines}</h2>
        </div>
        <div className="detail-line-list">
          {order.items.map((item) => {
            const billableBoxes = Math.max(0, item.deliveredBoxes - item.returnedBoxes);

            if (isDeliveryMode) {
              return (
                <article className="delivery-product-row" key={item.sku}>
                  <div className="delivery-product-name">
                    <strong>{item.productName}</strong>
                    <span>
                      {displayPackSize(item)} · ₹{item.rate.toLocaleString("en-IN")} {copy.common.perBox} · <b>₹{roundMoney(item.rate * billableBoxes).toLocaleString("en-IN")}</b>
                    </span>
                  </div>
                  <div className="quantity-stepper" aria-label={`${item.productName} delivered boxes`}>
                    <button type="button" disabled={isBilled || item.deliveredBoxes <= 0} onClick={() => updateDelivered(item.sku, "deliveredBoxes", item.deliveredBoxes - 1)} aria-label={`Decrease ${item.productName}`}>−</button>
                    <input disabled={isBilled} value={item.deliveredBoxes} inputMode="numeric" onChange={(event) => updateDelivered(item.sku, "deliveredBoxes", Number(event.target.value))} aria-label={`${item.productName} quantity`} />
                    <button type="button" disabled={isBilled || item.deliveredBoxes >= item.boxes} onClick={() => updateDelivered(item.sku, "deliveredBoxes", item.deliveredBoxes + 1)} aria-label={`Increase ${item.productName}`}>+</button>
                  </div>
                </article>
              );
            }

            return (
              <article className="detail-line-card" key={item.sku}>
                <div>
                  <strong>{item.productName}</strong>
                  <span>{displayPackSize(item)}</span>
                </div>
                <span>{item.boxes} {copy.orders.totalBoxes}</span>
                <span>₹{item.rate.toLocaleString("en-IN")} {copy.common.perBox}</span>
                <b>₹{item.lineTotal.toLocaleString("en-IN")}</b>
              </article>
            );
          })}
        </div>
        {isDeliveryMode ? (
          <div className="order-detail-actions">
            <div className="order-detail-total">
              <span>Total</span>
              <strong>₹{deliveredTotal.toLocaleString("en-IN")}</strong>
            </div>
            <button className="button primary glow" onClick={generateInvoice} disabled={isSaving}>
              {isSaving ? copy.common.loading : isBilled ? "Edit Invoice" : "Generate Invoice"}
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
