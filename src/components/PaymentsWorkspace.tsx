"use client";

import Link from "next/link";
import type { Route } from "next";
import { useMemo, useState } from "react";
import { useActiveRole } from "@/components/AppProviders";
import { useErpStore } from "@/components/ErpStoreProvider";
import { invoiceDueAmount, normalizeInvoice } from "@/lib/local-erp";

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

/** Owner view: who still owes money, and what was collected. Collection itself happens on the invoice. */
export function PaymentsWorkspace() {
  const { role, activeDeliveryVehicleId } = useActiveRole();
  const { invoices, isLoaded } = useErpStore();
  const [tab, setTab] = useState<"due" | "collected">("due");

  const scoped = useMemo(() => {
    const normalized = invoices.map(normalizeInvoice);
    return role === "DELIVERY" ? normalized.filter((invoice) => invoice.assignedVehicleId === activeDeliveryVehicleId) : normalized;
  }, [activeDeliveryVehicleId, invoices, role]);

  const due = scoped.filter((invoice) => invoiceDueAmount(invoice) > 0);
  const collected = scoped
    .flatMap((invoice) => invoice.payments.map((payment) => ({ payment, invoice })))
    .sort((a, b) => b.payment.date.localeCompare(a.payment.date));
  const totalDue = due.reduce((total, invoice) => total + invoiceDueAmount(invoice), 0);
  const totalCollected = collected.reduce((total, entry) => total + entry.payment.amount, 0);

  return (
    <>
      <header className="page-header page-header-compact">
        <div>
          <h1>Payments</h1>
          <p>Recent bills (last 7 days and all unpaid bills)</p>
        </div>
      </header>

      <section className="summary-strip">
        <article><span>Still to collect</span><strong>{money(totalDue)}</strong></article>
        <article><span>Collected</span><strong>{money(totalCollected)}</strong></article>
      </section>

      <div className="segmented-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "due"} className={tab === "due" ? "active" : undefined} onClick={() => setTab("due")}><span>Unpaid bills</span><b>{due.length}</b></button>
        <button type="button" role="tab" aria-selected={tab === "collected"} className={tab === "collected" ? "active" : undefined} onClick={() => setTab("collected")}><span>Collected</span><b>{collected.length}</b></button>
      </div>

      <section className="panel order-queue-panel">
        {!isLoaded ? (
          <div className="table-empty">Loading…</div>
        ) : tab === "due" ? (
          due.length ? (
            <div className="order-card-list">
              {due.map((invoice) => (
                <Link key={invoice.id} href={`/invoices/${invoice.id}` as Route} className="active-order-card">
                  <div className="active-order-main">
                    <strong>{invoice.partyName}</strong>
                    <small className="active-order-meta">{invoice.invoiceNumber} · {new Date(invoice.invoiceDate).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</small>
                  </div>
                  <div className="active-order-side">
                    <strong className="active-order-price">{money(invoiceDueAmount(invoice))}</strong>
                    <span className={`status status-${invoice.paymentStatus === "Partially Paid" ? "assigned" : "new"}`}>{invoice.paymentStatus}</span>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="table-empty">No unpaid bills.</div>
          )
        ) : collected.length ? (
          <div className="order-card-list">
            {collected.map(({ payment, invoice }) => (
              <Link key={payment.id} href={`/invoices/${invoice.id}` as Route} className="active-order-card">
                <div className="active-order-main">
                  <strong>{invoice.partyName}</strong>
                  <small className="active-order-meta">{new Date(payment.date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · {payment.mode} · {invoice.invoiceNumber}</small>
                </div>
                <div className="active-order-side">
                  <strong className="active-order-price">{money(payment.amount)}</strong>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="table-empty">No payments recorded yet.</div>
        )}
      </section>
    </>
  );
}
