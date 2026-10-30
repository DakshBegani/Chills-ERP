"use client";

import Link from "next/link";
import type { Route } from "next";
import { useMemo } from "react";
import { useActiveRole } from "@/components/AppProviders";
import { useErpStore } from "@/components/ErpStoreProvider";
import { copy } from "@/lib/content";
import { normalizeInvoice } from "@/lib/local-erp";

export function InvoiceWorkspace() {
  const { role, activeDeliveryVehicleId } = useActiveRole();
  const { orders, invoices, isLoaded } = useErpStore();

  const unbilledOrders = useMemo(
    () => orders.filter((order) => {
      const isInScope = role !== "DELIVERY" || order.assignedVehicleId === activeDeliveryVehicleId;
      return isInScope && order.status !== "BILLED";
    }),
    [activeDeliveryVehicleId, orders, role]
  );

  const generatedInvoices = useMemo(() => {
    const normalized = invoices.map(normalizeInvoice);
    return role === "DELIVERY"
      ? normalized.filter((invoice) => invoice.assignedVehicleId === activeDeliveryVehicleId)
      : normalized;
  }, [activeDeliveryVehicleId, invoices, role]);

  return (
    <>
      <header className="page-header hero-panel">
        <div>
          <p className="eyebrow">Invoice Queue</p>
          <h1>{copy.invoices.title}</h1>
        </div>
        <Link className="button primary glow" href="/delivery/invoice/new">
          Generate Invoice
        </Link>
      </header>

      {!isLoaded ? (
        <div className="panel empty-state">{copy.invoices.loading}</div>
      ) : (
        <section className="grid invoice-queue-grid">
          <article className="panel elevated">
            <div className="section-toolbar invoice-queue-heading">
              <div>
                <p className="eyebrow">Action required</p>
                <h2>Needs Invoice</h2>
              </div>
              <span className="queue-count">{unbilledOrders.length}</span>
            </div>

            {unbilledOrders.length ? (
              <div className="order-card-list">
                {unbilledOrders.map((order) => (
                  <Link href={`/order-details/${order.id}` as Route} className="active-order-card" key={order.id}>
                    <div className="active-order-main">
                      <strong>{order.partyName}</strong>
                      <span className={`status status-${order.status.toLowerCase()}`}>{order.status}</span>
                    </div>
                    <strong className="active-order-price">₹{order.totalAmount.toLocaleString("en-IN")}</strong>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="table-empty">All orders have been invoiced.</div>
            )}
          </article>

          <article className="panel elevated">
            <div className="section-toolbar invoice-queue-heading">
              <div>
                <p className="eyebrow">Completed documents</p>
                <h2>Generated Invoices</h2>
              </div>
              <span className="queue-count">{generatedInvoices.length}</span>
            </div>

            {generatedInvoices.length ? (
              <div className="order-card-list">
                {generatedInvoices.map((invoice) => (
                  <Link href={`/invoices/${invoice.id}/edit` as Route} className="active-order-card" key={invoice.id}>
                    <div className="active-order-main">
                      <strong>{invoice.partyName}</strong>
                      <span className="status status-billed">Billed</span>
                    </div>
                    <strong className="active-order-price">₹{invoice.totalAmount.toLocaleString("en-IN")}</strong>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="table-empty">{copy.invoices.noInvoices}</div>
            )}
          </article>
        </section>
      )}
    </>
  );
}
