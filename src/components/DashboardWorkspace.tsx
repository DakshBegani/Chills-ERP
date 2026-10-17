"use client";

import Link from "next/link";
import { ClipboardPlus, FilePlus2, PackagePlus } from "lucide-react";
import { useActiveRole } from "@/components/AppProviders";
import { useErpStore } from "@/components/ErpStoreProvider";

const quickActions = [
  {
    href: "/delivery/invoice/new",
    label: "Generate Invoice",
    description: "Create a counter-sale invoice",
    icon: FilePlus2
  },
  {
    href: "/orders/new",
    label: "New Order",
    description: "Take a party order",
    icon: ClipboardPlus
  },
  {
    href: "/delivery/stock/edit",
    label: "Add Stock",
    description: "Update vehicle inventory",
    icon: PackagePlus
  }
] as const;

export function DashboardWorkspace() {
  const { session, role, activeDeliveryVehicleId, deliveryVehicles } = useActiveRole();
  const { orders, invoices, stock, isLoaded } = useErpStore();
  const isDelivery = role === "SALES_DELIVERY";
  const activeVehicle = deliveryVehicles.find((vehicle) => vehicle.id === activeDeliveryVehicleId);
  const assignedOrders = orders.filter((order) => !isDelivery || order.assignedVehicleId === activeDeliveryVehicleId);
  const openOrders = assignedOrders.filter((order) => order.status === "CONFIRMED" || order.status === "DISPATCHED" || order.status === "DELIVERED");
  const stockBoxes = stock
    .filter((item) => !isDelivery || item.vehicleId === activeDeliveryVehicleId)
    .reduce((total, item) => total + item.boxes, 0);
  const today = new Date().toDateString();
  const invoicesToday = invoices.filter((invoice) => {
    const inScope = !isDelivery || invoice.assignedVehicleId === activeDeliveryVehicleId;
    return inScope && new Date(invoice.invoiceDate).toDateString() === today;
  });

  return (
    <>
      <header className="page-header hero-panel dashboard-hero">
        <div>
          <p className="eyebrow">{isDelivery ? "Delivery home" : "Business home"}</p>
          <h1>{session?.displayName ? `Hello, ${session.displayName}` : "Dashboard"}</h1>
          <p>{isDelivery && activeVehicle ? `${activeVehicle.number} · Keep today’s work moving.` : "Choose what you want to do next."}</p>
        </div>
        <img src="/brand/chills-logo.png" alt="Chills Amore" />
      </header>

      <section className="dashboard-actions" aria-label="Quick actions">
        {quickActions.map((action) => {
          const Icon = action.icon;
          return (
            <Link className="dashboard-action-tile" href={action.href} key={action.href}>
              <span><Icon size={26} aria-hidden="true" /></span>
              <strong>{action.label}</strong>
              <small>{action.description}</small>
            </Link>
          );
        })}
      </section>

      <section className="dashboard-work-strip" aria-label="Today at a glance">
        <Link href="/delivery">
          <span>Orders to deliver</span>
          <strong>{isLoaded ? openOrders.length : "—"}</strong>
        </Link>
        <Link href="/delivery/stock">
          <span>Boxes in stock</span>
          <strong>{isLoaded ? stockBoxes : "—"}</strong>
        </Link>
        <Link href="/invoices">
          <span>Invoices today</span>
          <strong>{isLoaded ? invoicesToday.length : "—"}</strong>
        </Link>
      </section>
    </>
  );
}
