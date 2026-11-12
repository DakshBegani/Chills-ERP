"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, MessageCircle, Pencil, Printer, Share2 } from "lucide-react";
import { useActiveRole } from "@/components/AppProviders";
import { useConfirm } from "@/components/Confirmation";
import { useErpStore } from "@/components/ErpStoreProvider";
import { InvoicePreview } from "@/components/InvoicePreview";
import { company, copy, upiAccounts } from "@/lib/content";
import { invoiceDueAmount, LocalInvoice, normalizeInvoice, PaymentMode } from "@/lib/local-erp";

const paymentModes: PaymentMode[] = ["Cash", "UPI", "Cheque", "Bank transfer"];
const modeLabel = (mode: PaymentMode) => (mode === "Bank transfer" ? "Bank" : mode);

export function InvoiceViewWorkspace({ id }: { id: string }) {
  const confirm = useConfirm();
  const router = useRouter();
  const { role, activeDeliveryVehicleId } = useActiveRole();
  const { invoices, recordPayment } = useErpStore();
  const localInvoice = invoices.find((item) => item.id === id || item.invoiceNumber === id);
  const [fetched, setFetched] = useState<LocalInvoice | null>(null);
  const [isFetching, setIsFetching] = useState(!localInvoice);
  const [mode, setMode] = useState<PaymentMode>("Cash");
  const [amount, setAmount] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [account, setAccount] = useState<string>(upiAccounts[0]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<"" | "pdf" | "share" | "payment">("");
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [info, setInfo] = useState("");
  const invoice = localInvoice ? normalizeInvoice(localInvoice) : fetched;
  const due = invoice ? invoiceDueAmount(invoice) : 0;
  const canCollect = role === "ADMIN" || role === "DELIVERY";
  const canEdit = role === "ADMIN" || (role === "DELIVERY" && invoice?.assignedVehicleId === activeDeliveryVehicleId);

  useEffect(() => {
    if (localInvoice) {
      setIsFetching(false);
      return;
    }
    let cancelled = false;
    fetch(`/api/local/invoices/${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (response) => (response.ok ? normalizeInvoice(((await response.json()) as { data: LocalInvoice }).data) : null))
      .then((data) => {
        if (!cancelled) setFetched(data);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setIsFetching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, localInvoice]);

  useEffect(() => {
    setAmount(due > 0 ? String(due) : "");
  }, [due]);

  // The PDF is prepared as soon as the invoice opens, so tapping Share reacts instantly
  // (phones only allow the share sheet right after a tap).
  const pdfKey = invoice ? `${invoice.id}:${invoice.paidAmount}:${invoice.totalAmount}` : "";
  useEffect(() => {
    if (!invoice) return;
    let cancelled = false;
    setPdfBlob(null);
    import("@/lib/invoice-pdf")
      .then(({ invoicePdfBlob }) => invoicePdfBlob(invoice))
      .then((blob) => {
        if (!cancelled) setPdfBlob(blob);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [pdfKey]); // eslint-disable-line react-hooks/exhaustive-deps

  async function pdf(share: boolean) {
    if (!invoice || busy) return;
    setBusy(share ? "share" : "pdf");
    setMessage("");
    setInfo("");
    try {
      const [{ invoicePdfBlob, invoicePdfFileName }, files] = await Promise.all([import("@/lib/invoice-pdf"), import("@/lib/native-files")]);
      const blob = pdfBlob ?? (await invoicePdfBlob(invoice));
      const fileName = invoicePdfFileName(invoice);
      if (share) {
        const result = await files.shareFile(blob, fileName, `${copy.invoices.challanTitle} ${invoice.invoiceNumber}`);
        if (result === "downloaded") setInfo("This browser cannot share files, so the PDF was downloaded instead.");
      } else {
        await files.saveFile(blob, fileName);
      }
    } catch (error) {
      setMessage(error instanceof Error && error.message ? error.message : "Could not create the PDF. Please try again.");
    } finally {
      setBusy("");
    }
  }

  async function print() {
    setMessage("");
    try {
      const { printScreen } = await import("@/lib/native-files");
      await printScreen(`Invoice ${invoice?.invoiceNumber ?? ""}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not open printing.");
    }
  }

  /** Works everywhere (even old app versions): opens WhatsApp with the bill summary for the shop's number. */
  function whatsappText() {
    if (!invoice) return;
    const lines = [
      `${company.name} – ${copy.invoices.challanTitle} ${invoice.invoiceNumber}`,
      `${invoice.partyName}`,
      ...invoice.items.map((item) => `${item.productName} × ${item.boxes} = ₹${item.lineTotal.toLocaleString("en-IN")}`),
      `Bill: ₹${invoice.totalAmount.toLocaleString("en-IN")}`,
      `Paid: ₹${invoice.paidAmount.toLocaleString("en-IN")}`,
      `Balance due: ₹${invoice.totalBalanceDue.toLocaleString("en-IN")}`
    ];
    const phone = invoice.phone.replace(/\D/g, "");
    const target = phone.length === 10 ? `91${phone}` : phone;
    const url = `https://wa.me/${target}?text=${encodeURIComponent(lines.join("\n"))}`;
    // Inside the app, navigating to an outside link hands it to WhatsApp; in a browser use a new tab.
    if ((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) window.location.href = url;
    else window.open(url, "_blank", "noopener");
  }

  async function savePayment() {
    if (!invoice || busy) return;
    const parsed = Number(amount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setMessage("Enter the amount received.");
      return;
    }
    setBusy("payment");
    setMessage("");
    try {
      const saved = await recordPayment({ invoiceId: invoice.id, amount: parsed, mode, referenceNumber, account: mode === "UPI" ? account : undefined });
      if (!localInvoice) setFetched(saved);
      setReferenceNumber("");
      confirm("Payment recorded", `₹${Math.min(parsed, due).toLocaleString("en-IN")} · ${mode}${mode === "UPI" ? ` (${account})` : ""}`);
      router.replace("/" as Route);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not record the payment.");
    } finally {
      setBusy("");
    }
  }

  if (!invoice && isFetching) return <div className="panel empty-state">{copy.common.loading}</div>;
  if (!invoice) return <div className="panel empty-state">{copy.invoices.notFound}</div>;

  return (
    <div className="invoice-view">
      <div className="invoice-actions no-print">
        <button type="button" className="button primary" onClick={() => void pdf(true)} disabled={Boolean(busy)}>
          <Share2 size={17} aria-hidden="true" /> {busy === "share" ? "Preparing…" : "Share"}
        </button>
        <button type="button" className="button secondary" onClick={() => void pdf(false)} disabled={Boolean(busy)}>
          <Download size={17} aria-hidden="true" /> {busy === "pdf" ? "Preparing…" : "PDF"}
        </button>
        <button type="button" className="button secondary icon-only" onClick={() => void print()} aria-label="Print invoice">
          <Printer size={17} aria-hidden="true" />
        </button>
        {canEdit ? (
          <Link className="button secondary icon-only" href={`/invoices/${invoice.id}/edit` as Route} aria-label="Edit invoice">
            <Pencil size={17} aria-hidden="true" />
          </Link>
        ) : null}
      </div>
      {invoice.phone ? (
        <button type="button" className="button secondary whatsapp-text-button no-print" onClick={whatsappText}>
          <MessageCircle size={17} aria-hidden="true" /> Send bill summary on WhatsApp
        </button>
      ) : null}

      {info ? <div className="detail-toast no-print" role="status">{info}</div> : null}
      {message ? <div className="detail-toast no-print" role="alert">{message}</div> : null}

      <InvoicePreview invoice={invoice} />

      {canCollect ? (
        <section className="panel payment-panel no-print">
          <div className="section-toolbar">
            <h2>Collect payment</h2>
            <span className={`status status-${invoice.paymentStatus === "Paid" ? "done" : invoice.paymentStatus === "Partially Paid" ? "assigned" : "new"}`}>{invoice.paymentStatus}</span>
          </div>
          {due > 0 ? (
            <>
              <div className="payment-modes" role="radiogroup" aria-label="Payment mode">
                {paymentModes.map((item) => (
                  <button key={item} type="button" role="radio" aria-checked={mode === item} className={mode === item ? "active" : undefined} onClick={() => setMode(item)}>
                    {modeLabel(item)}
                  </button>
                ))}
              </div>
              {mode === "UPI" ? (
                <div className="payment-modes accounts" role="radiogroup" aria-label="UPI account">
                  {upiAccounts.map((item) => (
                    <button key={item} type="button" role="radio" aria-checked={account === item} className={account === item ? "active" : undefined} onClick={() => setAccount(item)}>{item}</button>
                  ))}
                </div>
              ) : null}
              <div className="payment-row">
                <label className="field">
                  <span>Amount (₹)</span>
                  <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" placeholder="0" />
                </label>
                {mode !== "Cash" ? (
                  <label className="field">
                    <span>{mode === "Cheque" ? "Cheque no." : mode === "UPI" ? "UPI reference (UTR)" : "Reference no."}</span>
                    <input value={referenceNumber} onChange={(event) => setReferenceNumber(event.target.value)} placeholder={mode === "UPI" ? "Last digits of UTR" : "Optional"} />
                  </label>
                ) : null}
              </div>
              <button type="button" className="button primary full-width" onClick={savePayment} disabled={Boolean(busy)}>
                {busy === "payment" ? "Saving…" : `Record ₹${(Number(amount) || 0).toLocaleString("en-IN")} received`}
              </button>
            </>
          ) : (
            <p className="payment-done">This bill is fully paid.</p>
          )}
          {invoice.payments.length ? (
            <ul className="payment-history">
              {invoice.payments.map((payment) => (
                <li key={payment.id}>
                  <span>{new Date(payment.date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · {payment.mode}{payment.account ? ` (${payment.account})` : ""}{payment.referenceNumber ? ` · ${payment.referenceNumber}` : ""}</span>
                  <strong>₹{payment.amount.toLocaleString("en-IN")}</strong>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
