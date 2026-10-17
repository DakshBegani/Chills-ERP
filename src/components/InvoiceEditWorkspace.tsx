"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useErpStore } from "@/components/ErpStoreProvider";
import { invoicePaymentStatus, roundMoney } from "@/lib/finance";
import {
  adjustStockForInvoiceUpdate,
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
  const { invoices, orders, stock, saveInvoice, saveOrder, saveStock } = useErpStore();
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

  function updateQuantity(sku: string, boxes: number) {
    setItems((current) => current
      .map((item) => item.sku === sku ? recalculateOrderItem(item, boxes) : item)
      .filter((item) => item.boxes > 0));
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
    if (!invoice || !items.length || isSaving) return;
    const shortages = stockShortagesForInvoiceUpdate(stock, invoice.assignedVehicleId, invoice.items, items);
    if (shortages.length) {
      setMessage(`Not enough stock for ${shortages[0].productName}. Available ${shortages[0].available}, extra needed ${shortages[0].required}.`);
      return;
    }

    const balanceDue = roundMoney(Math.max(0, totals.total - invoice.paidAmount));
    const nextInvoice: LocalInvoice = {
      ...invoice,
      items,
      subtotalAmount: totals.subtotal,
      gstAmount: totals.gst,
      totalAmount: totals.total,
      balanceDue,
      totalBalanceDue: roundMoney(invoice.oldBalance + balanceDue),
      paymentStatus: invoicePaymentStatus(totals.total, invoice.paidAmount)
    };
    const nextStock = adjustStockForInvoiceUpdate(stock, invoice.assignedVehicleId, invoice.items, items);
    const linkedOrder = orders.find((order) => order.id === invoice.orderId || order.orderNumber === invoice.orderNumber);

    setIsSaving(true);
    setMessage("Saving invoice changes...");
    try {
      await saveStock(nextStock);
      const savedInvoice = await saveInvoice(nextInvoice);
      if (linkedOrder) {
        await saveOrder({
          ...linkedOrder,
          status: "BILLED",
          items: items.map((item) => ({ ...item, deliveredBoxes: item.boxes, returnedBoxes: 0 })),
          totalAmount: totals.total
        });
      }
      setInvoice(savedInvoice);
      setItems(savedInvoice.items);
      setMessage("Invoice updated. Stock and order totals are in sync.");
    } catch (error) {
      await saveStock(stock).catch(() => undefined);
      setMessage(error instanceof Error ? error.message : "Could not update this invoice.");
    } finally {
      setIsSaving(false);
    }
  }

  if (isLoading) return <div className="panel empty-state">Loading invoice...</div>;
  if (!invoice) return <div className="panel empty-state">Invoice not found.</div>;

  return (
    <>
      <header className="detail-hero mobile-invoice-hero">
        <div>
          <Link className="detail-back-link" href="/invoices">Back</Link>
          <p className="eyebrow">Editable invoice</p>
          <h1>{invoice.invoiceNumber}</h1>
          <p>{invoice.partyName}</p>
        </div>
        <div className="detail-hero-metrics">
          <span>Items<strong>{items.length}</strong></span>
          <span>Total<strong>₹{totals.total.toLocaleString("en-IN")}</strong></span>
          <span>Status<strong>{invoice.paymentStatus}</strong></span>
        </div>
      </header>

      {message ? <div className="detail-toast">{message}</div> : null}

      <section className="panel elevated invoice-editor-panel">
        <div className="section-toolbar">
          <div>
            <p className="eyebrow">Invoice items</p>
            <h2>Update quantities at any time</h2>
          </div>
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
            <article className="detail-line-card invoice-edit-line" key={item.sku}>
              <div>
                <strong>{item.productName}</strong>
                <span>{displayPackSize(item)}</span>
              </div>
              <label className="field compact-quantity-field">
                <span>Boxes</span>
                <input value={item.boxes} min={0} inputMode="numeric" onChange={(event) => updateQuantity(item.sku, Number(event.target.value) || 0)} />
              </label>
              <span>₹{item.rate.toLocaleString("en-IN")} / box</span>
              <b>₹{item.lineTotal.toLocaleString("en-IN")}</b>
            </article>
          ))}
        </div>

        <div className="invoice-editor-footer">
          <div>
            <span>Subtotal ₹{totals.subtotal.toLocaleString("en-IN")}</span>
            <span>GST ₹{totals.gst.toLocaleString("en-IN")}</span>
            <strong>Total ₹{totals.total.toLocaleString("en-IN")}</strong>
          </div>
          <button className="button primary glow" onClick={save} disabled={isSaving || !items.length}>
            {isSaving ? "Saving..." : "Save Invoice"}
          </button>
        </div>
      </section>
    </>
  );
}
