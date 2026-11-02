"use client";

import Link from "next/link";
import type { Route } from "next";
import { useMemo, useState } from "react";
import { useActiveRole } from "@/components/AppProviders";
import { useErpStore } from "@/components/ErpStoreProvider";
import { copy } from "@/lib/content";
import { invoiceDueAmount, normalizeInvoice } from "@/lib/local-erp";

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function InvoiceWorkspace() {
  const { role, activeDeliveryVehicleId } = useActiveRole();
  const { invoices, isLoaded } = useErpStore();
  const [query, setQuery] = useState("");
  const canCreate = role === "DELIVERY" || role === "ADMIN";

  const visible = useMemo(() => {
    const normalized = invoices.map(normalizeInvoice);
    const scoped = role === "DELIVERY" ? normalized.filter((invoice) => invoice.assignedVehicleId === activeDeliveryVehicleId) : normalized;
    const search = query.trim().toLowerCase();
    return scoped
      .filter((invoice) => !search || [invoice.partyName, invoice.invoiceNumber, invoice.phone].some((value) => value?.toLowerCase().includes(search)))
      .sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate));
  }, [activeDeliveryVehicleId, invoices, query, role]);

  const today = new Date().toDateString();
  const todays = visible.filter((invoice) => new Date(invoice.invoiceDate).toDateString() === today);
  const todaysTotal = todays.reduce((total, invoice) => total + invoice.totalAmount, 0);

  return (
    <>
      <header className="page-header page-header-compact">
        <div>
          <h1>{copy.invoices.title}</h1>
          <p>{todays.length} today · {money(todaysTotal)}</p>
        </div>
        {canCreate ? (
          <Link className="button primary" href="/delivery/invoice/new">
            New invoice
          </Link>
        ) : null}
      </header>

      <div className="list-search">
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search party or invoice no." aria-label="Search invoices" />
      </div>

      <section className="panel order-queue-panel">
        {!isLoaded ? (
          <div className="table-empty">{copy.invoices.loading}</div>
        ) : visible.length ? (
          <div className="order-card-list">
            {visible.map((invoice) => {
              const due = invoiceDueAmount(invoice);
              return (
                <Link href={`/invoices/${invoice.id}` as Route} className="active-order-card" key={invoice.id}>
                  <div className="active-order-main">
                    <strong>{invoice.partyName}</strong>
                    <small className="active-order-meta">
                      {invoice.invoiceNumber} · {new Date(invoice.invoiceDate).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                      {role !== "DELIVERY" && invoice.assignedVehicleNumber ? ` · ${invoice.assignedVehicleNumber}` : ""}
                    </small>
                  </div>
                  <div className="active-order-side">
                    <strong className="active-order-price">{money(invoice.totalAmount)}</strong>
                    <span className={`status status-${due <= 0 ? "done" : invoice.paidAmount > 0 ? "assigned" : "new"}`}>{due <= 0 ? "Paid" : invoice.paidAmount > 0 ? `Due ${money(due)}` : "Unpaid"}</span>
                  </div>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="table-empty">{query ? "No invoice matches this search." : copy.invoices.noInvoices}</div>
        )}
      </section>
    </>
  );
}
