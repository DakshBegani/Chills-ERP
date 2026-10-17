"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useActiveRole } from "@/components/AppProviders";
import { useErpStore } from "@/components/ErpStoreProvider";
import { InvoicePreview } from "@/components/InvoicePreview";
import { copy } from "@/lib/content";
import { downloadInvoiceExcel } from "@/lib/invoice-export";
import { applyPaymentToInvoice, invoiceDueAmount, LocalInvoice, normalizeInvoice, PaymentMode } from "@/lib/local-erp";

type PaymentDetailWorkspaceProps = {
  id: string;
};

export function PaymentDetailWorkspace({ id }: PaymentDetailWorkspaceProps) {
  const router = useRouter();
  const { role, activeDeliveryVehicleId } = useActiveRole();
  const { invoices, setInvoices } = useErpStore();
  const [invoice, setInvoice] = useState<LocalInvoice | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [mode, setMode] = useState<PaymentMode>("Cash");
  const [amount, setAmount] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    async function loadInvoice() {
      setIsLoading(true);
      const localInvoice = invoices.find((item) => item.id === id || item.invoiceNumber === id);
      if (localInvoice) {
        if (role === "SALES_DELIVERY" && localInvoice.assignedVehicleId !== activeDeliveryVehicleId) {
          setInvoice(null);
          setIsLoading(false);
          return;
        }
        const normalized = normalizeInvoice(localInvoice);
        setInvoice(normalized);
        setAmount(String(invoiceDueAmount(normalized)));
        setIsLoading(false);
        return;
      }
      const response = await fetch(`/api/local/invoices/${id}`, { cache: "no-store" });
      if (!response.ok) {
        setInvoice(null);
        setIsLoading(false);
        return;
      }

      const payload = (await response.json()) as { data: LocalInvoice };
      const normalized = normalizeInvoice(payload.data);
      setInvoice(normalized);
      setAmount(String(invoiceDueAmount(normalized)));
      setIsLoading(false);
    }

    void loadInvoice();
  }, [activeDeliveryVehicleId, id, invoices, role]);

  function printInvoice() {
    window.print();
  }

  function copyWhatsAppText() {
    if (!invoice) return;
    navigator.clipboard?.writeText(`Chills ERP Invoice ${invoice.invoiceNumber}\nParty: ${invoice.partyName}\nAmount: ₹${invoice.totalAmount.toLocaleString("en-IN")}`);
  }

  function downloadExcel() {
    if (!invoice) return;
    downloadInvoiceExcel(invoice);
  }

  function savePayment() {
    if (!invoice) return;
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setMessage("Enter a valid payment amount.");
      return;
    }

    const nextInvoice = applyPaymentToInvoice(invoice, {
      amount: parsedAmount,
      mode,
      referenceNumber
    });
    setInvoice(nextInvoice);
    setInvoices(invoices.map((item) => (item.id === nextInvoice.id ? nextInvoice : item)));
    setAmount(String(invoiceDueAmount(nextInvoice)));
    setReferenceNumber("");
    setMessage(`Payment recorded. Balance ₹${invoiceDueAmount(nextInvoice).toLocaleString("en-IN")}.`);
  }

  if (isLoading) {
    return <div className="panel empty-state">{copy.common.loading}</div>;
  }

  if (!invoice) {
    return <div className="panel empty-state">{copy.invoices.notFound}</div>;
  }

  return (
    <>
      <header className="detail-hero no-print">
        <div>
          <Link className="detail-back-link" href="/payments">{copy.common.back}</Link>
          <p className="eyebrow">{copy.payments.eyebrow}</p>
          <h1>{invoice.invoiceNumber}</h1>
          <p>{invoice.partyName}</p>
        </div>
        <div className="detail-hero-metrics">
          <span>{copy.invoices.vehicle}<strong>{invoice.assignedVehicleNumber ?? copy.common.missing}</strong></span>
          <span>{copy.invoices.deliveryPerson}<strong>{invoice.assignedDeliveryPersonName ?? copy.common.missing}</strong></span>
          <span>{copy.invoices.totalBalanceDue}<strong>₹{invoice.totalBalanceDue.toLocaleString("en-IN")}</strong></span>
        </div>
      </header>

      <section className="grid content-grid invoice-workspace">
        <div>
          <InvoicePreview invoice={invoice} />
        </div>
        <aside className="detail-panel dark-detail-panel no-print">
          <p className="eyebrow">{copy.payments.entry}</p>
          <h2>{copy.payments.detailActionTitle}</h2>
          {message ? <div className="detail-toast">{message}</div> : null}
          <div className="form-grid payment-detail-form">
            <div className="field">
              <label>{copy.payments.mode}</label>
              <select value={mode} onChange={(event) => setMode(event.target.value as PaymentMode)}>
                <option value="Cash">Cash</option>
                <option value="UPI">UPI</option>
                <option value="Bank transfer">Bank transfer</option>
                <option value="Cheque">Cheque</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div className="field">
              <label>{copy.payments.amount}</label>
              <input value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0.00" inputMode="decimal" />
            </div>
            <div className="field span-2">
              <label>{copy.payments.reference}</label>
              <input value={referenceNumber} onChange={(event) => setReferenceNumber(event.target.value)} placeholder={copy.payments.referencePlaceholder} />
            </div>
          </div>
          <div className="detail-actions">
            <button className="button secondary" onClick={() => router.push(`/invoices/${invoice.id}/edit`)}>Edit Invoice</button>
            <button className="button primary glow" onClick={savePayment} disabled={invoiceDueAmount(invoice) <= 0}>{copy.payments.recordPayment}</button>
            <button className="button secondary" onClick={copyWhatsAppText}>{copy.invoices.share}</button>
            <button className="button secondary" onClick={downloadExcel}>{copy.invoices.downloadExcel}</button>
            <button className="button secondary" onClick={printInvoice}>{copy.invoices.print}</button>
          </div>
        </aside>
      </section>
    </>
  );
}
