"use client";

import { useMemo, useState } from "react";
import { useActiveRole } from "@/components/AppProviders";
import { DataTable } from "@/components/DataTable";
import { useErpStore } from "@/components/ErpStoreProvider";
import { copy } from "@/lib/content";
import { applyPaymentToInvoice, invoiceDueAmount, normalizeInvoice, PaymentMode } from "@/lib/local-erp";

export function PaymentsWorkspace() {
  const { role, activeDeliveryVehicleId } = useActiveRole();
  const { invoices, setInvoices, isLoaded } = useErpStore();
  const normalizedInvoices = useMemo(
    () => {
      const normalized = invoices.map(normalizeInvoice);
      return role === "SALES_DELIVERY" ? normalized.filter((invoice) => invoice.assignedVehicleId === activeDeliveryVehicleId) : normalized;
    },
    [activeDeliveryVehicleId, invoices, role]
  );
  const payableInvoices = normalizedInvoices.filter((invoice) => invoiceDueAmount(invoice) > 0);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState("");
  const [mode, setMode] = useState<PaymentMode>("Cash");
  const [amount, setAmount] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [message, setMessage] = useState("");
  const selectedInvoice = normalizedInvoices.find((invoice) => invoice.id === selectedInvoiceId) ?? payableInvoices[0] ?? normalizedInvoices[0];
  const rows = normalizedInvoices.map((invoice) => ({
    Invoice: invoice.invoiceNumber,
    Party: invoice.partyName,
    Date: new Date(invoice.invoiceDate).toLocaleDateString("en-IN"),
    Total: `₹${invoice.totalAmount.toLocaleString("en-IN")}`,
    Paid: `₹${invoice.paidAmount.toLocaleString("en-IN")}`,
    Balance: `₹${invoiceDueAmount(invoice).toLocaleString("en-IN")}`,
    Status: invoice.paymentStatus,
    Details: copy.common.viewDetails
  }));

  function savePayment() {
    if (!selectedInvoice) return;
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setMessage("Enter a valid payment amount.");
      return;
    }

    const nextInvoice = applyPaymentToInvoice(selectedInvoice, {
      amount: parsedAmount,
      mode,
      referenceNumber
    });
    const nextInvoices = invoices.map((invoice) => (invoice.id === nextInvoice.id ? nextInvoice : invoice));
    setInvoices(nextInvoices);
    setAmount("");
    setReferenceNumber("");
    setSelectedInvoiceId(nextInvoice.id);
    setMessage(`Payment recorded. Balance ₹${invoiceDueAmount(nextInvoice).toLocaleString("en-IN")}.`);
  }

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">{copy.payments.eyebrow}</p>
          <h1>{copy.payments.title}</h1>
        </div>
        <button className="button primary" onClick={() => setAmount(selectedInvoice ? String(invoiceDueAmount(selectedInvoice)) : "")}>{copy.payments.newPayment}</button>
      </header>

      {message ? <div className="detail-toast">{message}</div> : null}

      <section className="grid content-grid table-first-layout">
        <div className="panel">
          <h2>{copy.payments.unpaidInvoices}</h2>
          <DataTable
            columns={["Invoice", "Party", "Date", "Total", "Paid", "Balance", "Status", "Details"]}
            rows={isLoaded ? rows : []}
            getRowKey={(row) => row.Invoice}
            getRowHref={(_, index) => `/payments/${invoices[index].id}`}
            emptyText={isLoaded ? copy.payments.noInvoices : copy.payments.loading}
          />
        </div>
        <aside className="panel">
          <h2>{copy.payments.entry}</h2>
          <div className="form-grid">
            <div className="field">
              <label>{copy.payments.party}</label>
              <select value={selectedInvoice?.id ?? ""} onChange={(event) => setSelectedInvoiceId(event.target.value)}>
                {payableInvoices.length ? payableInvoices.map((invoice) => (
                  <option key={invoice.id} value={invoice.id}>
                    {invoice.partyName} | {invoice.invoiceNumber} | ₹{invoiceDueAmount(invoice).toLocaleString("en-IN")}
                  </option>
                )) : <option>{copy.payments.selectParty}</option>}
              </select>
            </div>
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
            <div className="field">
              <label>{copy.payments.reference}</label>
              <input value={referenceNumber} onChange={(event) => setReferenceNumber(event.target.value)} placeholder={copy.payments.referencePlaceholder} />
            </div>
          </div>
          <button className="button primary glow" onClick={savePayment} disabled={!selectedInvoice}>{copy.payments.recordPayment}</button>
        </aside>
      </section>
    </>
  );
}
