"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useMemo, useState } from "react";
import { useActiveRole } from "@/components/AppProviders";
import { useErpStore } from "@/components/ErpStoreProvider";
import { orderStatusLabel, orderStatusTone } from "@/lib/order-status";
import { LocalOrder } from "@/lib/local-erp";

type TabKey = "marketing" | "ready-stock" | "delivered" | "to-deliver" | "sent";

const pendingStatuses = new Set<LocalOrder["status"]>(["DRAFT", "CONFIRMED", "DISPATCHED"]);
const isDelivered = (order: LocalOrder) => order.status === "DELIVERED" || order.status === "BILLED";

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function shortTime(value: string) {
  const date = new Date(value);
  const today = new Date().toDateString() === date.toDateString();
  return today
    ? date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function OrderCardList({
  orders,
  invoices,
  emptyText,
  showSource = false
}: {
  orders: LocalOrder[];
  invoices: ReturnType<typeof useErpStore>["invoices"];
  emptyText: string;
  showSource?: boolean;
}) {
  if (!orders.length) return <div className="table-empty">{emptyText}</div>;

  return (
    <div className="order-card-list">
      {orders.map((order) => {
        const invoice = invoices.find((item) => item.orderId === order.id || item.orderNumber === order.orderNumber);
        const href = isDelivered(order) && invoice ? `/invoices/${invoice.id}` : `/order-details/${order.id}`;
        const sourceLabel = order.source === "MARKETING" ? "Marketing" : order.source === "BACK_OFFICE" ? "Back Office" : "Ready Stock";

        return (
          <Link href={href as Route} className="active-order-card" key={order.id}>
            <div className="active-order-main">
              <strong>{order.partyName}</strong>
              <small className="active-order-meta">
                {order.orderNumber} · {shortTime(order.createdAt)}
                {showSource ? ` · ${order.createdByName ?? sourceLabel}` : ""}
                {order.status === "DISPATCHED" && order.assignedVehicleNumber ? ` · ${order.assignedVehicleNumber}` : ""}
              </small>
            </div>
            <div className="active-order-side">
              <strong className="active-order-price">{money(order.totalAmount)}</strong>
              <span className={`status status-${orderStatusTone(order.status)}`}>{orderStatusLabel(order.status)}</span>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function Tabs({ tabs, active, onChange }: { tabs: { key: TabKey; label: string; count: number }[]; active: TabKey; onChange: (key: TabKey) => void }) {
  return (
    <div className="segmented-tabs" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          aria-selected={tab.key === active}
          className={tab.key === active ? "active" : undefined}
          onClick={() => onChange(tab.key)}
        >
          <span>{tab.label}</span>
          <b>{tab.count}</b>
        </button>
      ))}
    </div>
  );
}

export function OrderWorkspace() {
  const { role, session, activeDeliveryVehicleId } = useActiveRole();
  const { orders, invoices, isLoaded } = useErpStore();
  const isDelivery = role === "DELIVERY";
  const isMarketing = role === "MARKETING";
  const isBackOfficeView = role === "BACK_OFFICE" || role === "ADMIN";
  const [tab, setTab] = useState<TabKey>(isBackOfficeView ? "marketing" : isMarketing ? "sent" : "to-deliver");

  useEffect(() => {
    const view = new URLSearchParams(window.location.search).get("view");
    if (view === "delivered" || view === "marketing" || view === "ready-stock" || view === "to-deliver") setTab(view);
  }, []);

  const scopedOrders = useMemo(() => orders.filter((order) => {
    if (isDelivery) return order.assignedVehicleId === activeDeliveryVehicleId;
    if (isMarketing) return order.source === "MARKETING" && order.createdByUsername === session?.username;
    return true;
  }), [activeDeliveryVehicleId, isDelivery, isMarketing, orders, session?.username]);

  const pendingMarketing = scopedOrders.filter((order) => order.source === "MARKETING" && pendingStatuses.has(order.status));
  const pendingReadyStock = scopedOrders.filter((order) => order.source !== "MARKETING" && pendingStatuses.has(order.status));
  const pending = scopedOrders.filter((order) => pendingStatuses.has(order.status));
  const delivered = scopedOrders.filter(isDelivered);

  const tabs = isBackOfficeView
    ? [
        { key: "marketing" as const, label: "Marketing", count: pendingMarketing.length },
        { key: "ready-stock" as const, label: "Ready Stock", count: pendingReadyStock.length },
        { key: "delivered" as const, label: "Delivered", count: delivered.length }
      ]
    : isMarketing
      ? [
          { key: "sent" as const, label: "Pending", count: pending.length },
          { key: "delivered" as const, label: "Delivered", count: delivered.length }
        ]
      : [
          { key: "to-deliver" as const, label: "To deliver", count: pending.length },
          { key: "delivered" as const, label: "Delivered", count: delivered.length }
        ];

  const visibleOrders =
    tab === "marketing" ? pendingMarketing
      : tab === "ready-stock" ? pendingReadyStock
        : tab === "delivered" ? delivered
          : pending;

  const emptyText =
    tab === "marketing" ? "No pending Marketing orders."
      : tab === "ready-stock" ? "No pending Ready Stock orders."
        : tab === "delivered" ? "Nothing delivered yet."
          : isMarketing ? "No orders collected yet. Tap Add Order to start."
            : "No orders waiting for delivery.";

  return (
    <>
      <header className="page-header page-header-compact">
        <div>
          <h1>{isBackOfficeView ? "Orders" : isMarketing ? "My Orders" : "Orders"}</h1>
          <p>{isBackOfficeView ? "Assign pending orders and track deliveries" : isMarketing ? "Orders you collected today and earlier" : "Deliver orders assigned to your vehicle"}</p>
        </div>
        {role !== "BACK_OFFICE" ? (
          <Link className="button primary" href="/orders/new">
            {isMarketing ? "Add Order" : "New Order"}
          </Link>
        ) : null}
      </header>

      <Tabs tabs={tabs} active={tab} onChange={setTab} />

      <section className="panel order-queue-panel">
        {!isLoaded ? (
          <div className="table-empty">Loading orders…</div>
        ) : (
          <OrderCardList orders={visibleOrders} invoices={invoices} emptyText={emptyText} showSource={isBackOfficeView} />
        )}
      </section>
    </>
  );
}
