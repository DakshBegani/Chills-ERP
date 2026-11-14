"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { Phone, Truck } from "lucide-react";
import { useActiveRole } from "@/components/AppProviders";
import { useConfirm } from "@/components/Confirmation";
import { useErpStore } from "@/components/ErpStoreProvider";
import { PaymentChoice, PaymentSheet } from "@/components/PaymentSheet";
import { copy } from "@/lib/content";
import { roundMoney } from "@/lib/finance";
import { LocalOrder } from "@/lib/local-erp";
import { orderStatusLabel, orderStatusTone } from "@/lib/order-status";
import { displayPackSize } from "@/lib/products";

type OrderDetailWorkspaceProps = {
  id: string;
  mode: "order" | "dispatch" | "delivery";
};

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function OrderDetailWorkspace({ id }: OrderDetailWorkspaceProps) {
  const router = useRouter();
  const confirm = useConfirm();
  const { role, activeDeliveryVehicleId, deliveryVehicles } = useActiveRole();
  const { orders, invoices, stock, createSale, assignOrder } = useErpStore();
  const localOrder = orders.find((item) => item.id === id || item.orderNumber === id) ?? null;
  const [fetchedOrder, setFetchedOrder] = useState<LocalOrder | null>(null);
  const [isFetching, setIsFetching] = useState(!localOrder);
  const [delivered, setDelivered] = useState<Record<string, number>>({});
  const [assignVehicleId, setAssignVehicleId] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [message, setMessage] = useState("");
  const order = localOrder ?? fetchedOrder;

  // Only go to the server when the order is not already on the phone.
  useEffect(() => {
    if (localOrder) {
      setIsFetching(false);
      return;
    }
    let cancelled = false;
    setIsFetching(true);
    fetch(`/api/local/orders/${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { data: LocalOrder }).data : null))
      .then((data) => {
        if (!cancelled) setFetchedOrder(data);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setIsFetching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, localOrder]);

  useEffect(() => {
    if (!order) return;
    setDelivered(Object.fromEntries(order.items.map((item) => [item.sku, Math.max(0, item.deliveredBoxes - item.returnedBoxes)])));
  }, [order?.id, order?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const deliveryVehicleOptions = deliveryVehicles.filter((vehicle) => vehicle.kind !== "MARKETING");
  const isBilled = order?.status === "BILLED" || order?.status === "DELIVERED";
  const assignedVehicle = deliveryVehicles.find((vehicle) => vehicle.id === order?.assignedVehicleId);
  const isAssignedToDeliveryVehicle = Boolean(assignedVehicle && assignedVehicle.kind !== "MARKETING");
  const canDeliver = !isBilled && isAssignedToDeliveryVehicle && (role === "ADMIN" || (role === "DELIVERY" && order?.assignedVehicleId === activeDeliveryVehicleId));
  const canAssign = !isBilled && (role === "BACK_OFFICE" || role === "ADMIN");
  const invoice = order ? invoices.find((item) => item.orderId === order.id || item.orderNumber === order.orderNumber) : undefined;

  useEffect(() => {
    if (!order) return;
    setAssignVehicleId((current) => current || (isAssignedToDeliveryVehicle ? order.assignedVehicleId ?? "" : deliveryVehicleOptions[0]?.id ?? ""));
  }, [order?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const stockBySku = useMemo(() => {
    const vehicleId = order?.assignedVehicleId;
    return Object.fromEntries(stock.filter((item) => item.vehicleId === vehicleId).map((item) => [item.sku, item.boxes]));
  }, [order?.assignedVehicleId, stock]);

  const deliveredTotal = useMemo(() => {
    if (!order) return 0;
    return roundMoney(order.items.reduce((total, item) => total + item.rate * (delivered[item.sku] ?? 0), 0));
  }, [delivered, order]);

  function setBoxes(sku: string, value: number, max: number) {
    setDelivered((current) => ({ ...current, [sku]: Math.min(max, Math.max(0, Number.isFinite(value) ? Math.floor(value) : 0)) }));
    setMessage("");
  }

  /** Checks quantities, then asks how the shop paid before creating the invoice. */
  function startDelivery() {
    if (!order || isSaving) return;
    const items = order.items.filter((item) => (delivered[item.sku] ?? 0) > 0);
    if (!items.length) return setMessage("Set at least one delivered box.");
    const short = order.items.find((item) => (delivered[item.sku] ?? 0) > (stockBySku[item.sku] ?? 0));
    if (short) return setMessage(`Not enough stock in the vehicle for ${short.productName}. In vehicle: ${stockBySku[short.sku] ?? 0}.`);
    setMessage("");
    setIsPaymentOpen(true);
  }

  async function deliver(payments: PaymentChoice[] | null) {
    if (!order || isSaving) return;
    const items = order.items.map((item) => ({ sku: item.sku, boxes: delivered[item.sku] ?? 0 })).filter((item) => item.boxes > 0);
    if (!items.length) {
      setMessage("Set at least one delivered box.");
      return;
    }
    const short = order.items.find((item) => (delivered[item.sku] ?? 0) > (stockBySku[item.sku] ?? 0));
    if (short) {
      setMessage(`Not enough stock in the vehicle for ${short.productName}. In vehicle: ${stockBySku[short.sku] ?? 0}.`);
      return;
    }
    setIsSaving(true);
    setMessage("");
    try {
      const receivedNow = payments?.reduce((total, payment) => total + payment.amount, 0) ?? 0;
      const result = await createSale({ orderId: order.id, items, vehicleId: order.assignedVehicleId ?? activeDeliveryVehicleId, vehicleNumber: order.assignedVehicleNumber, payments: payments ?? undefined });
      confirm(
        "Order delivered",
        result.invoice ? `Invoice ${result.invoice.invoiceNumber}${receivedNow ? ` · ${money(receivedNow)} received` : ""}` : undefined,
        result.invoice ? { label: "View / share invoice", href: `/invoices/${result.invoice.id}` } : undefined
      );
      router.replace("/" as Route);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not deliver this order.");
      setIsPaymentOpen(false);
      setIsSaving(false);
    }
  }

  async function assign() {
    const vehicle = deliveryVehicleOptions.find((item) => item.id === assignVehicleId);
    if (!order || !vehicle || isSaving) return;
    setIsSaving(true);
    setMessage("");
    try {
      await assignOrder(order.id, { id: vehicle.id, number: vehicle.number });
      confirm("Order assigned", `Sent to ${vehicle.number}`);
      router.replace("/" as Route);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not assign this order.");
      setIsSaving(false);
    }
  }

  if (!order && isFetching) return <div className="panel empty-state">{copy.common.loading}</div>;
  if (!order) return <div className="panel empty-state">{copy.orders.notFound}</div>;

  return (
    <div className="order-details-page">
      <section className="panel order-summary-card">
        <div className="order-summary-head">
          <div>
            <h1>{order.partyName}</h1>
            <p>{order.orderNumber} · {new Date(order.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</p>
          </div>
          <span className={`status status-${orderStatusTone(order.status)}`}>{orderStatusLabel(order.status)}</span>
        </div>
        <dl className="order-facts">
          <div><dt>Collected by</dt><dd>{order.createdByName ?? (order.source === "MARKETING" ? "Marketing" : "Ready Stock")}</dd></div>
          <div><dt>Delivery vehicle</dt><dd>{isAssignedToDeliveryVehicle ? assignedVehicle?.number : "Not assigned"}</dd></div>
          <div><dt>Beat</dt><dd>{order.routeCode || "—"}</dd></div>
          <div>
            <dt>Phone</dt>
            <dd>{order.phone ? <a href={`tel:${order.phone}`} className="inline-link"><Phone size={14} aria-hidden="true" /> {order.phone}</a> : "—"}</dd>
          </div>
        </dl>
      </section>

      {message ? <div className="detail-toast" role="alert">{message}</div> : null}

      <section className="panel order-items-panel">
        <div className="section-toolbar">
          <h2>{canDeliver ? "Boxes delivered" : "Items"}</h2>
          <span className="muted-count">{order.items.length} {order.items.length === 1 ? "item" : "items"}</span>
        </div>
        <div className="detail-line-list">
          {order.items.map((item) => {
            const boxes = delivered[item.sku] ?? 0;
            const inVehicle = stockBySku[item.sku] ?? 0;
            return (
              <article className="order-line" key={item.sku}>
                <div className="order-line-name">
                  <strong>{item.productName}</strong>
                  <span>
                    {displayPackSize(item)} · {money(item.rate)}/box
                    {canDeliver ? <> · {inVehicle <= 0 ? <em className="no-stock-inline">No stock</em> : <em className={inVehicle < boxes ? "text-danger" : undefined}>{inVehicle} in vehicle</em>}</> : null}
                  </span>
                </div>
                {canDeliver ? (
                  <div className="quantity-stepper" aria-label={`${item.productName} delivered boxes`}>
                    <button type="button" disabled={boxes <= 0} onClick={() => setBoxes(item.sku, boxes - 1, item.boxes)} aria-label={`Decrease ${item.productName}`}>−</button>
                    <input value={boxes} inputMode="numeric" onChange={(event) => setBoxes(item.sku, Number(event.target.value), Math.min(item.boxes, inVehicle))} aria-label={`${item.productName} boxes`} />
                    <button type="button" disabled={boxes >= Math.min(item.boxes, inVehicle)} onClick={() => setBoxes(item.sku, boxes + 1, Math.min(item.boxes, inVehicle))} aria-label={`Increase ${item.productName}`}>+</button>
                  </div>
                ) : (
                  <div className="order-line-qty">
                    <strong>{isBilled ? Math.max(0, item.deliveredBoxes - item.returnedBoxes) : item.boxes} box{item.boxes === 1 ? "" : "es"}</strong>
                    <span>{money(item.rate * (isBilled ? Math.max(0, item.deliveredBoxes - item.returnedBoxes) : item.boxes))}</span>
                  </div>
                )}
              </article>
            );
          })}
        </div>
        <div className="order-detail-total">
          <span>{canDeliver ? "Invoice total" : "Order total"}</span>
          <strong>{money(canDeliver ? deliveredTotal : order.totalAmount)}</strong>
        </div>
      </section>

      {canAssign ? (
        <section className="panel assign-panel">
          <div className="section-toolbar">
            <h2><Truck size={18} aria-hidden="true" /> Assign for delivery</h2>
          </div>
          <div className="assign-row">
            <select value={assignVehicleId} onChange={(event) => setAssignVehicleId(event.target.value)} aria-label="Delivery vehicle">
              {deliveryVehicleOptions.map((vehicle) => (
                <option key={vehicle.id} value={vehicle.id}>{vehicle.number}{vehicle.driverName && vehicle.driverName !== vehicle.number ? ` · ${vehicle.driverName}` : ""}</option>
              ))}
            </select>
            <button type="button" className="button primary" onClick={assign} disabled={isSaving || !assignVehicleId}>
              {isSaving ? "Assigning…" : isAssignedToDeliveryVehicle ? "Re-assign" : "Assign"}
            </button>
          </div>
        </section>
      ) : null}

      {canDeliver ? (
        <div className="mobile-sticky-action single-action">
          <button className="button primary" onClick={startDelivery} disabled={isSaving}>
            {isSaving ? "Saving…" : `Deliver & create invoice · ${money(deliveredTotal)}`}
          </button>
        </div>
      ) : isBilled && invoice ? (
        <div className="mobile-sticky-action single-action">
          <button className="button primary" onClick={() => router.push(`/invoices/${invoice.id}` as Route)}>View invoice</button>
        </div>
      ) : null}
      {isPaymentOpen ? (
        <PaymentSheet
          total={deliveredTotal}
          partyName={order.partyName}
          busy={isSaving}
          confirmLabel="Generate invoice"
          onClose={() => !isSaving && setIsPaymentOpen(false)}
          onConfirm={(payment) => void deliver(payment)}
        />
      ) : null}
    </div>
  );
}
