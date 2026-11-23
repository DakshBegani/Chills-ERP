"use client";

import Link from "next/link";
import type { Route } from "next";
import { BarChart3, Boxes, ClipboardList, FilePlus2, FileText, PackagePlus, Store, Sunrise, Sunset, Truck } from "lucide-react";
import { useActiveRole } from "@/components/AppProviders";
import { useErpStore } from "@/components/ErpStoreProvider";
import { invoiceDueAmount } from "@/lib/local-erp";
import { DailyVehicleReport, localDateKey } from "@/lib/daily-reports";
import { useCounterDay } from "@/lib/use-counter-day";
import { useLabels } from "@/lib/use-labels";
import { useEffect, useState } from "react";

type Action = { href: string; label: string; icon: typeof FilePlus2 };

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

const isToday = (value: string) => new Date(value).toDateString() === new Date().toDateString();

export function DashboardWorkspace() {
  const { role, session, activeDeliveryVehicleId, deliveryVehicles } = useActiveRole();
  const labels = useLabels();
  const { orders, invoices, stock, isLoaded } = useErpStore();
  const show = (value: string | number) => (isLoaded ? value : "—");
  const firstName = session?.displayName ?? "";
  const [readingsToVerify, setReadingsToVerify] = useState<number | null>(null);
  const [isReopening, setIsReopening] = useState(false);
  const [reopenMessage, setReopenMessage] = useState("");
  const isReviewer = role === "BACK_OFFICE" || role === "ADMIN";
  const isFieldProfile = role === "MARKETING" || role === "DELIVERY";
  // Field staff work a day that has to be started and closed; everyone else does not.
  const day = useCounterDay(localDateKey(), isFieldProfile, session?.username);

  // Back Office sees how many odometer readings are waiting for them.
  useEffect(() => {
    if (!isReviewer) return;
    let cancelled = false;
    fetch(`/api/daily-reports?date=${localDateKey()}`, { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as { data: DailyVehicleReport[] }).data : []))
      .then((reports) => {
        if (!cancelled) setReadingsToVerify(reports.reduce((total, report) => total + Number(report.openingStatus === "PENDING") + Number(report.closingStatus === "PENDING"), 0));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isReviewer]);

  let actions: Action[] = [];
  let stats: { href: string; label: string; value: string | number }[] = [];

  if (role === "MARKETING") {
    // Counter actions only appear once the day is open; before that there is one job.
    // Entering a counter is not repeated here — the hero below this already is
    // that button, and the two sat one above the other.
    actions = day.dayState === "OPEN"
      ? [{ href: "/daily-report", label: labels.closeDay, icon: Sunset }]
      : [{ href: "/daily-report", label: labels.myDailyReport, icon: BarChart3 }];
    stats = [
      { href: "/counter", label: labels.countersVisited, value: day.isLoading ? "—" : day.summary.visited },
      { href: "/counter", label: labels.ordersTaken, value: day.isLoading ? "—" : day.summary.withOrder },
      { href: "/daily-report", label: labels.noOrder, value: day.isLoading ? "—" : day.summary.withoutOrder },
      { href: "/orders", label: labels.orderValueToday, value: day.isLoading ? "—" : money(day.summary.orderValue) }
    ];
  } else if (role === "DELIVERY") {
    const mine = orders.filter((order) => order.assignedVehicleId === activeDeliveryVehicleId);
    const toDeliver = mine.filter((order) => order.status === "CONFIRMED" || order.status === "DISPATCHED");
    const boxes = stock.filter((item) => item.vehicleId === activeDeliveryVehicleId).reduce((total, item) => total + item.boxes, 0);
    actions = day.dayState === "OPEN"
      // Stock is loaded at the works in PgAdmin and reaches the phone through
      // the factory sync, so there is nothing to edit here — only to look at.
      ? [
        { href: "/orders", label: labels.deliverOrders, icon: Truck },
        { href: "/delivery/stock", label: labels.boxesInVehicle, icon: PackagePlus },
        { href: "/daily-report", label: labels.closeDay, icon: Sunset }
      ]
      : [
        { href: "/delivery/stock", label: labels.boxesInVehicle, icon: PackagePlus },
        { href: "/daily-report", label: labels.myDailyReport, icon: BarChart3 }
      ];
    stats = [
      { href: "/counter", label: labels.countersVisited, value: day.isLoading ? "—" : day.summary.visited },
      { href: "/counter", label: labels.invoicesMade, value: day.isLoading ? "—" : day.summary.withOrder },
      { href: "/daily-report", label: labels.noOrder, value: day.isLoading ? "—" : day.summary.withoutOrder },
      { href: "/invoices", label: labels.salesToday, value: day.isLoading ? "—" : money(day.summary.orderValue) },
      { href: "/orders", label: labels.ordersToDeliver, value: show(toDeliver.length) },
      { href: "/delivery/stock", label: labels.boxesInVehicle, value: show(boxes) }
    ];
  } else if (role === "BACK_OFFICE") {
    const pendingMarketing = orders.filter((order) => order.source === "MARKETING" && (order.status === "CONFIRMED" || order.status === "DRAFT"));
    const assigned = orders.filter((order) => order.status === "DISPATCHED");
    const deliveredToday = invoices.filter((invoice) => isToday(invoice.invoiceDate));
    actions = [
      { href: "/orders?view=marketing", label: "Pending Orders", icon: ClipboardList },
      { href: "/daily-report", label: "Daily Stock Report", icon: BarChart3 },
      { href: "/invoices", label: "Invoices", icon: FileText }
    ];
    stats = [
      { href: "/daily-report", label: "Odometer readings to verify", value: readingsToVerify ?? "—" },
      { href: "/orders?view=marketing", label: "Waiting to be assigned", value: show(pendingMarketing.length) },
      { href: "/orders?view=marketing", label: "Assigned, not delivered", value: show(assigned.length) },
      { href: "/orders?view=delivered", label: "Delivered today", value: show(deliveredToday.length) }
    ];
  } else {
    const todaysInvoices = invoices.filter((invoice) => isToday(invoice.invoiceDate));
    const todaysOrders = orders.filter((order) => isToday(order.createdAt));
    const collected = invoices.flatMap((invoice) => invoice.payments).filter((payment) => isToday(payment.date));
    const due = invoices.reduce((total, invoice) => total + invoiceDueAmount(invoice), 0);
    const pending = orders.filter((order) => order.status === "CONFIRMED" || order.status === "DISPATCHED" || order.status === "DRAFT");
    const vehicleBoxes = deliveryVehicles
      .filter((vehicle) => vehicle.kind !== "MARKETING")
      .map((vehicle) => ({ vehicle, boxes: stock.filter((item) => item.vehicleId === vehicle.id).reduce((total, item) => total + item.boxes, 0) }));
    actions = [
      { href: "/orders", label: "Orders", icon: ClipboardList },
      { href: "/daily-report", label: "Daily Report", icon: BarChart3 },
      { href: "/delivery/stock", label: "Stock", icon: Boxes }
    ];
    stats = [
      { href: "/daily-report", label: "Odometer readings to verify", value: readingsToVerify ?? "—" },
      { href: "/invoices", label: "Sales today", value: show(money(todaysInvoices.reduce((total, invoice) => total + invoice.totalAmount, 0))) },
      { href: "/payments", label: "Collected today", value: show(money(collected.reduce((total, payment) => total + payment.amount, 0))) },
      { href: "/payments", label: "Still to collect (recent bills)", value: show(money(due)) },
      { href: "/orders", label: "Orders today", value: show(todaysOrders.length) },
      { href: "/orders", label: "Pending orders", value: show(pending.length) },
      ...vehicleBoxes.map(({ vehicle, boxes }) => ({ href: "/daily-report", label: `${vehicle.number} · boxes in vehicle`, value: show(boxes) }))
    ];
  }

  return (
    <>
      <header className="dashboard-greeting">
        <img src="/brand/chills-logo-invoice.png" alt="Chills Amore" />
        <div>
          <span>{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</span>
          <strong>{labels.hello}, {firstName}</strong>
        </div>
      </header>

      {/*
        Before the opening odometer reading there is nothing else to do, so the
        dashboard collapses to the single action that unblocks the day.
      */}
      {isFieldProfile && !day.isLoading && day.dayState === "NOT_STARTED" ? (
        <Link className="day-hero" href={"/daily-report" as Route}>
          <span className="day-hero-icon"><Sunrise size={28} aria-hidden="true" /></span>
          <div>
            <strong>{labels.startDay}</strong>
            <small>{labels.startDayHint}</small>
          </div>
        </Link>
      ) : null}

      {isFieldProfile && day.dayState === "OPEN" ? (
        <>
          <Link className="day-hero is-open" href={"/counter" as Route}>
            <span className="day-hero-icon"><Store size={28} aria-hidden="true" /></span>
            <div>
              <strong>{labels.enterCounter}</strong>
              <small>
                {day.summary.visited
                  ? labels.counterProgress(day.summary.visited, day.summary.withOrder)
                  : labels.enterCounterHint}
              </small>
            </div>
          </Link>
          {day.report ? (
            <p className="day-status-line" role="status">
              {labels.dayStartedAt(new Date(day.report.createdAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }))}
            </p>
          ) : null}
        </>
      ) : null}

      {isFieldProfile && day.dayState === "CLOSED" ? (
        <>
          <Link className="day-hero is-closed" href={"/daily-report" as Route}>
            <span className="day-hero-icon"><Sunset size={28} aria-hidden="true" /></span>
            <div>
              <strong>{labels.dayClosed}</strong>
              <small>{labels.dayClosedHint(day.summary.visited, day.summary.withOrder)}</small>
            </div>
          </Link>
          <p className="day-status-line">
            {labels.closedByMistake}{" "}
            <button
              type="button"
              className="text-button"
              disabled={isReopening}
              onClick={() => {
                setIsReopening(true);
                setReopenMessage("");
                fetch("/api/daily-reports", {
                  method: "PUT",
                  credentials: "same-origin",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ date: localDateKey() })
                })
                  .then(async (response) => {
                    const payload = (await response.json().catch(() => ({}))) as { message?: string };
                    if (!response.ok) throw new Error(payload.message ?? "Could not reopen the day.");
                    await day.reload();
                  })
                  .catch((error: Error) => setReopenMessage(error.message))
                  .finally(() => setIsReopening(false));
              }}
            >
              {isReopening ? labels.reopening : labels.reopenDay}
            </button>
          </p>
          {reopenMessage ? <div className="detail-toast" role="alert">{reopenMessage}</div> : null}
        </>
      ) : null}

      <section className={`dashboard-actions actions-${actions.length}`} aria-label="Quick actions">
        {actions.map((action) => {
          const Icon = action.icon;
          return (
            <Link className="dashboard-action-tile" href={action.href as Route} key={action.label}>
              <span><Icon size={24} aria-hidden="true" /></span>
              <strong>{action.label}</strong>
            </Link>
          );
        })}
      </section>

      <section className="dashboard-work-strip" aria-label="Today at a glance">
        {stats.map((stat) => (
          <Link href={stat.href as Route} key={stat.label}>
            <span>{stat.label}</span>
            <strong>{stat.value}</strong>
          </Link>
        ))}
      </section>
    </>
  );
}
