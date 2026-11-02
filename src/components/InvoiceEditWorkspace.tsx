"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { useConfirm } from "@/components/Confirmation";
import { useErpStore } from "@/components/ErpStoreProvider";
import { invoicePaymentStatus, roundMoney } from "@/lib/finance";
import {
  createOrderItem,
  LocalInvoice,
  LocalOrderItem,
  normalizeInvoice,
  recalculateOrderItem,
  stockShortagesForInvoiceUpdate
} from "@/lib/local-erp";
import { displayPackSize } from "@/lib/products";
import { useMasterData } from "@/lib/use-master-data";

export function InvoiceEditWorkspace({ id }: { id: string }) {
  const router = useRouter();
  const { products } = useMasterData();
  const confirm = useConfirm();
  const { invoices, orders, stock, saveInvoice, saveOrder, reloadVehicleStock } = useErpStore();
  const [invoice, setInvoice] = useState<LocalInvoice | null>(null);
  const [items, setItems] = useState<LocalOrderItem[]>([]);
  const [selectedSku, setSelectedSku] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    async function loadInvoice() {
      const localInvoice = invoices.find((item) => item.id === id || item.invoiceNumber === id);
      if (localInvoice) {
        const normalized = normalizeInvoice(localInvoice);
        setInvoice(normalized);
        setItems(normalized.items);
        setIsLoading(false);
        return;
      }

      const response = await fetch(`/api/local/invoices/${encodeURIComponent(id)}`, { cache: "no-store" });
      if (!response.ok) {
        setInvoice(null);
        setIsLoading(false);
        return;
      }
      const payload = (await response.json()) as { data: LocalInvoice };
      const normalized = normalizeInvoice(payload.data);
      setInvoice(normalized);
      setItems(normalized.items);
      setIsLoading(false);
    }

    void loadInvoice();
  }, [id, invoices]);

  const totals = useMemo(() => ({
    subtotal: roundMoney(items.reduce((total, item) => total + item.taxableValue, 0)),
    gst: roundMoney(items.reduce((total, item) => total + item.gstAmount, 0)),
    total: roundMoney(items.reduce((total, item) => total + item.lineTotal, 0))
  }), [items]);

  // Lines stay visible at 0 while typing; empty lines are dropped only when saving.
  function updateQuantity(sku: string, boxes: number) {
    setItems((current) => current.map((item) => item.sku === sku ? recalculateOrderItem(item, boxes) : item));
    setMessage("");
  }

  function addProduct() {
    if (!selectedSku || !products.length) return;
    setItems((current) => {
      const existing = current.find((item) => item.sku === selectedSku);
      if (existing) return current.map((item) => item.sku === selectedSku ? recalculateOrderItem(item, item.boxes + 1) : item);
      return [...current, createOrderItem(selectedSku, 1, products)];
    });
    setSelectedSku("");
  }

  async function save() {
    const billable = items.filter((item) => item.boxes > 0);
    if (!invoice || !billable.length || isSaving) return;
    const shortages = stockShortagesForInvoiceUpdate(stock, invoice.assignedVehicleId, invoice.items, billable);
    if (shortages.length) {
      setMessage(`Not enough stock for ${shortages[0].productName}. Available ${shortages[0].available}, extra needed ${shortages[0].required}.`);
      return;
    }

    const balanceDue = roundMoney(Math.max(0, totals.total - invoice.paidAmount));
    const nextInvoice: LocalInvoice = {
      ...invoice,
      items: billable,
      subtotalAmount: totals.subtotal,
      gstAmount: totals.gst,
      totalAmount: totals.total,
      balanceDue,
      totalBalanceDue: roundMoney(invoice.oldBalance + balanceDue),
      paymentStatus: invoicePaymentStatus(totals.total, invoice.paidAmount)
    };
    const linkedOrder = orders.find((order) => order.id === invoice.orderId || order.orderNumber === invoice.orderNumber);

    setIsSaving(true);
    setMessage("Saving invoice changes...");
    try {
      // The server moves the difference in boxes back into / out of the vehicle in the same transaction.
      const savedInvoice = await saveInvoice(nextInvoice);
      await Promise.all([
        invoice.assignedVehicleId ? reloadVehicleStock(invoice.assignedVehicleId) : Promise.resolve([]),
        linkedOrder
          ? saveOrder({
              ...linkedOrder,
              status: "BILLED",
              items: billable.map((item) => ({ ...item, deliveredBoxes: item.boxes, returnedBoxes: 0 })),
              totalAmount: totals.total
            })
          : Promise.resolve(null)
      ]);
      confirm("Invoice updated", savedInvoice.invoiceNumber, { label: "View / share invoice", href: `/invoices/${savedInvoice.id}` });
      router.replace("/" as Route);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update this invoice.");
      setIsSaving(false);
    }
  }

  if (isLoading) return <div className="panel empty-state">Loading invoice...</div>;
  if (!invoice) return <div className="panel empty-state">Invoice not found.</div>;

  return (
    <>
      <section className="panel order-summary-card">
        <div className="order-summary-head">
          <div>
            <h1>{invoice.partyName}</h1>
            <p>{invoice.invoiceNumber} · {invoice.paymentStatus}</p>
          </div>
          <Link className="button secondary" href={`/invoices/${invoice.id}` as Route}>Cancel</Link>
        </div>
      </section>

      {message ? <div className="detail-toast" role="alert">{message}</div> : null}

      <section className="panel invoice-editor-panel">
        <div className="section-toolbar">
          <h2>Items</h2>
          <div className="invoice-add-product">
            <select value={selectedSku} onChange={(event) => setSelectedSku(event.target.value)} aria-label="Product to add">
              <option value="">Add a product…</option>
              {products.map((product) => <option value={product.sku} key={product.sku}>{product.invoicePrintName}</option>)}
            </select>
            <button className="button secondary" type="button" onClick={addProduct} disabled={!selectedSku}>Add</button>
          </div>
        </div>

        <div className="detail-line-list">
          {items.map((item) => (
            <article className="order-line" key={item.sku}>
              <div className="order-line-name">
                <strong>{item.productName}</strong>
                <span>{displayPackSize(item)} · ₹{item.rate.toLocaleString("en-IN")}/box · <b>₹{item.lineTotal.toLocaleString("en-IN")}</b></span>
              </div>
              <div className="quantity-stepper">
                <button type="button" disabled={item.boxes <= 0} onClick={() => updateQuantity(item.sku, item.boxes - 1)} aria-label={`Decrease ${item.productName}`}>−</button>
                <input value={item.boxes} inputMode="numeric" onChange={(event) => updateQuantity(item.sku, Number(event.target.value) || 0)} aria-label={`${item.productName} boxes`} />
                <button type="button" onClick={() => updateQuantity(item.sku, item.boxes + 1)} aria-label={`Increase ${item.productName}`}>+</button>
              </div>
            </article>
          ))}
        </div>

        <div className="order-detail-total">
          <span>Total (incl. GST ₹{totals.gst.toLocaleString("en-IN")})</span>
          <strong>₹{totals.total.toLocaleString("en-IN")}</strong>
        </div>
      </section>

      <div className="mobile-sticky-action single-action">
        <button className="button primary" onClick={save} disabled={isSaving || !items.some((item) => item.boxes > 0)}>
          {isSaving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </>
  );
}
