"use client";

import Link from "next/link";
import type { Route } from "next";
import { BarChart3, CheckCircle2, ClipboardList, ClipboardPlus, FilePlus2, PackagePlus } from "lucide-react";
import { useActiveRole } from "@/components/AppProviders";
import { useErpStore } from "@/components/ErpStoreProvider";

const deliveryActions = [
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
  const { role, session, activeDeliveryVehicleId } = useActiveRole();
  const { orders, invoices, stock, isLoaded } = useErpStore();
  const isDelivery = role === "DELIVERY";
  const isMarketing = role === "MARKETING";
  const isBackOffice = role === "BACK_OFFICE";
  const assignedOrders = orders.filter((order) => {
    if (isDelivery) return order.assignedVehicleId === activeDeliveryVehicleId;
    if (isMarketing) return order.source === "MARKETING" && (order.createdByUsername === session?.username || order.assignedVehicleId === activeDeliveryVehicleId);
    return true;
  });
  const openOrders = assignedOrders.filter((order) => order.status === "CONFIRMED" || order.status === "DISPATCHED" || order.status === "DELIVERED");
  const stockBoxes = stock
    .filter((item) => !isDelivery || item.vehicleId === activeDeliveryVehicleId)
    .reduce((total, item) => total + item.boxes, 0);
  const today = new Date().toDateString();
  const invoicesToday = invoices.filter((invoice) => {
    const inScope = !isDelivery || invoice.assignedVehicleId === activeDeliveryVehicleId;
    return inScope && new Date(invoice.invoiceDate).toDateString() === today;
  });
  const pendingOrders = orders.filter((order) => order.status !== "DELIVERED" && order.status !== "BILLED");
  const deliveredOrders = orders.filter((order) => order.status === "DELIVERED" || order.status === "BILLED");
  const marketingOrdersToday = assignedOrders.filter((order) => new Date(order.createdAt).toDateString() === today);
  const quickActions = isMarketing
    ? [
        { href: "/orders/new", label: "Add Order", description: "Collect a counter order", icon: ClipboardPlus },
        { href: "/daily-report", label: "Daily Report", description: "Enter odometer readings", icon: BarChart3 }
      ]
    : isBackOffice
      ? [
          { href: "/orders", label: "Pending Orders", description: "Marketing and Ready Stock", icon: ClipboardList },
          { href: "/orders", label: "Delivered Orders", description: "Completed order list", icon: CheckCircle2 },
          { href: "/daily-report", label: "Daily Reports", description: "Vehicle and staff summary", icon: BarChart3 }
        ]
      : role === "ADMIN"
        ? [
            ...deliveryActions,
            { href: "/daily-report", label: "Daily Reports", description: "Vehicle and staff summary", icon: BarChart3 }
          ]
        : deliveryActions;

  return (
    <>
      <header className="dashboard-brand" aria-label="Chills Amore home">
        <img src="/brand/chills-logo.png" alt="Chills Amore" />
      </header>

      <section className="dashboard-actions" aria-label="Quick actions">
        {quickActions.map((action) => {
          const Icon = action.icon;
          return (
            <Link className="dashboard-action-tile" href={action.href as Route} key={action.href}>
              <span><Icon size={26} aria-hidden="true" /></span>
              <strong>{action.label}</strong>
              <small>{action.description}</small>
            </Link>
          );
        })}
      </section>

      <section className="dashboard-work-strip" aria-label="Today at a glance">
        {isMarketing ? (
          <>
            <Link href="/orders"><span>Orders collected today</span><strong>{isLoaded ? marketingOrdersToday.length : "—"}</strong></Link>
            <Link href="/orders"><span>Order value</span><strong>{isLoaded ? `₹${marketingOrdersToday.reduce((total, order) => total + order.totalAmount, 0).toLocaleString("en-IN")}` : "—"}</strong></Link>
            <Link href="/daily-report"><span>Daily travel report</span><strong>Open</strong></Link>
          </>
        ) : isBackOffice ? (
          <>
            <Link href="/orders"><span>Pending orders</span><strong>{isLoaded ? pendingOrders.length : "—"}</strong></Link>
            <Link href="/orders"><span>Delivered orders</span><strong>{isLoaded ? deliveredOrders.length : "—"}</strong></Link>
            <Link href="/daily-report"><span>Vehicle reports</span><strong>Open</strong></Link>
          </>
        ) : (
          <>
            <Link href="/orders"><span>Orders to deliver</span><strong>{isLoaded ? openOrders.length : "—"}</strong></Link>
            <Link href="/delivery/stock"><span>Boxes in stock</span><strong>{isLoaded ? stockBoxes : "—"}</strong></Link>
            <Link href="/invoices"><span>Invoices today</span><strong>{isLoaded ? invoicesToday.length : "—"}</strong></Link>
          </>
        )}
      </section>
    </>
  );
}
