"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useActiveRole } from "@/components/AppProviders";
import { useErpStore } from "@/components/ErpStoreProvider";
import { InvoicePreview } from "@/components/InvoicePreview";
import { MobileActionBar } from "@/components/MobileActionBar";
import { copy } from "@/lib/content";
import { downloadInvoiceExcel } from "@/lib/invoice-export";
import { normalizeInvoice } from "@/lib/local-erp";

export function InvoiceWorkspace() {
  const router = useRouter();
  const { role, activeDeliveryVehicleId } = useActiveRole();
  const { invoices, isLoaded } = useErpStore();
  const normalizedInvoices = useMemo(() => invoices.map(normalizeInvoice), [invoices]);
  const scopedInvoices = useMemo(
    () => role === "SALES_DELIVERY" ? normalizedInvoices.filter((invoice) => invoice.assignedVehicleId === activeDeliveryVehicleId) : normalizedInvoices,
    [activeDeliveryVehicleId, normalizedInvoices, role]
  );
  const [invoiceId, setInvoiceId] = useState(scopedInvoices[0]?.id ?? "");
  const [smsStatus, setSmsStatus] = useState("");
  const [isSendingSms, setIsSendingSms] = useState(false);
  const selectedInvoice = useMemo(() => scopedInvoices.find((invoice) => invoice.id === invoiceId) ?? scopedInvoices[0], [invoiceId, scopedInvoices]);

  useEffect(() => {
    if (!scopedInvoices.length) {
      setInvoiceId("");
      return;
    }
    if (!scopedInvoices.some((invoice) => invoice.id === invoiceId)) {
      setInvoiceId(scopedInvoices[0].id);
    }
  }, [invoiceId, scopedInvoices]);

  function printInvoice() {
    window.print();
  }

  function copyWhatsAppText() {
    if (!selectedInvoice) return;
    const text = `Chills ERP Invoice ${selectedInvoice.invoiceNumber}%0AParty: ${selectedInvoice.partyName}%0AAmount: ₹${selectedInvoice.totalAmount.toLocaleString("en-IN")}`;
    navigator.clipboard?.writeText(decodeURIComponent(text));
  }

  function downloadExcel() {
    if (!selectedInvoice) return;
    downloadInvoiceExcel(selectedInvoice);
  }

  async function sendInvoiceSms() {
    if (!selectedInvoice || isSendingSms) return;

    setIsSendingSms(true);
    setSmsStatus(copy.invoices.smsSending);

    try {
      const response = await fetch(`/api/invoices/${encodeURIComponent(selectedInvoice.id)}/sms`, { method: "POST" });
      const body = (await response.json().catch(() => null)) as { error?: string } | null;

      if (!response.ok) {
        throw new Error(body?.error ?? "Unable to send SMS.");
      }

      setSmsStatus(copy.invoices.smsSent);
    } catch (error) {
      setSmsStatus(error instanceof Error ? error.message : "Unable to send SMS.");
    } finally {
      setIsSendingSms(false);
    }
  }

  return (
    <>
      <header className="page-header hero-panel no-print">
        <div>
          <p className="eyebrow">{copy.invoices.eyebrow}</p>
          <h1>{copy.invoices.title}</h1>
        </div>
        <button className="button primary glow" onClick={printInvoice} disabled={!selectedInvoice}>
          {copy.invoices.print}
        </button>
      </header>

      {!isLoaded ? (
        <div className="panel empty-state">{copy.invoices.loading}</div>
      ) : selectedInvoice ? (
        <section className="grid content-grid invoice-workspace">
          <div>
            <div className="field no-print" style={{ marginBottom: 14 }}>
              <label>{copy.invoices.selectInvoice}</label>
              <select value={selectedInvoice.id} onChange={(event) => setInvoiceId(event.target.value)}>
                {scopedInvoices.map((invoice) => (
                  <option key={invoice.id} value={invoice.id}>
                    {invoice.invoiceNumber} - {invoice.partyName}
                  </option>
                ))}
              </select>
            </div>
            <InvoicePreview invoice={selectedInvoice} />
          </div>
          <aside className="panel glass-panel no-print">
            <h2>{copy.invoices.actions}</h2>
            <div className="action-list">
              <button className="button primary" onClick={() => router.push(`/invoices/${selectedInvoice.id}/edit`)}>Edit Invoice</button>
              <button className="button primary" onClick={printInvoice}>{copy.invoices.print}</button>
              <button className="button secondary" onClick={downloadExcel}>{copy.invoices.downloadExcel}</button>
              <button className="button secondary" onClick={copyWhatsAppText}>{copy.invoices.share}</button>
              <button className="button secondary" onClick={sendInvoiceSms} disabled={isSendingSms || !selectedInvoice.phone}>{copy.invoices.sendSms}</button>
              {smsStatus ? <p className="form-helper">{smsStatus}</p> : null}
            </div>
          </aside>
        </section>
      ) : (
        <div className="panel empty-state">{copy.invoices.noInvoices}</div>
      )}

      <MobileActionBar secondary={copy.invoices.sendSms} primary={copy.invoices.print} onSecondary={sendInvoiceSms} onPrimary={printInvoice} />
    </>
  );
}
