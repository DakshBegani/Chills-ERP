"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { ArrowLeft, MessageCircle, Printer } from "lucide-react";
import { company } from "@/lib/content";
import { useLabels } from "@/lib/use-labels";

type Receipt = {
  receiptNumber: string;
  date: string;
  partyName: string;
  partyNumber: string;
  phone: string;
  amount: number;
  tenders: { mode: string; amount: number; account: string | null; reference: string | null }[];
  collectedBy: string;
  balanceAfter: number;
};

const money = (value: number) => `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * The paper a shop gets when it clears older dues with no bill attached.
 *
 * Printed from the same screen it is read on, so what the shopkeeper is shown
 * and what comes out of the printer cannot drift apart.
 */
export function ReceiptWorkspace({ receiptNumber }: { receiptNumber: string }) {
  const router = useRouter();
  const labels = useLabels();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/receipts/${encodeURIComponent(receiptNumber)}`, { cache: "no-store", credentials: "same-origin" })
      .then(async (response) => {
        const payload = (await response.json().catch(() => ({}))) as { data?: Receipt & { message?: string } };
        if (!response.ok) throw new Error(payload.data?.message ?? "Receipt not found.");
        return payload.data as Receipt;
      })
      .then((data) => {
        if (!cancelled) setReceipt(data);
      })
      .catch((error: Error) => {
        if (!cancelled) setMessage(error.message);
      });
    return () => {
      cancelled = true;
    };
  }, [receiptNumber]);

  async function print() {
    try {
      const { printScreen } = await import("@/lib/native-files");
      await printScreen(`Receipt ${receiptNumber}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not open printing.");
    }
  }

  /** Opens WhatsApp with the receipt for the shop's number (the shopkeeper's copy, no printer needed). */
  function sendOnWhatsApp() {
    if (!receipt) return;
    const date = new Date(receipt.date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    const tenderLines = receipt.tenders.map((tender) => {
      const mode = tender.mode === "CASH" ? "Cash" : tender.mode === "UPI" ? "UPI" : tender.mode;
      return `${mode}${tender.reference ? ` (UTR ${tender.reference})` : ""}: ${money(tender.amount)}`;
    });
    const lines = [
      `*${company.name}*`,
      `Payment received – thank you!`,
      ``,
      `Receipt: ${receipt.receiptNumber}`,
      `Date: ${date}`,
      `Counter: ${receipt.partyName}`,
      ...tenderLines,
      `*Total received: ${money(receipt.amount)}*`,
      receipt.balanceAfter >= 0 ? `Balance due: ${money(receipt.balanceAfter)}` : `Paid in advance: ${money(Math.abs(receipt.balanceAfter))}`,
      ...(receipt.collectedBy ? [`Collected by: ${receipt.collectedBy}`] : [])
    ];
    const phone = receipt.phone.replace(/\D/g, "");
    const target = phone.length === 10 ? `91${phone}` : phone;
    const url = `https://wa.me/${target}?text=${encodeURIComponent(lines.join("\n"))}`;
    // Inside the app, navigating to an outside link hands it to WhatsApp; in a browser use a new tab.
    if ((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) window.location.href = url;
    else window.open(url, "_blank", "noopener");
  }

  if (message) return <div className="panel empty-state">{message}</div>;
  if (!receipt) return <div className="panel empty-state">{labels.loading}</div>;

  return (
    <div className="receipt-view">
      <div className="invoice-actions no-print">
        <button type="button" className="button primary" onClick={() => void print()}>
          <Printer size={17} aria-hidden="true" /> {labels.printReceipt}
        </button>
        <button type="button" className="button secondary whatsapp-text-button" onClick={sendOnWhatsApp}>
          <MessageCircle size={17} aria-hidden="true" /> {labels.sendOnWhatsApp}
        </button>
        <button type="button" className="button secondary" onClick={() => router.replace("/counter" as Route)}>
          <ArrowLeft size={16} aria-hidden="true" /> {labels.back}
        </button>
      </div>

      <article className="invoice-doc receipt-doc">
        <header className="receipt-doc-head">
          <strong>{company.name}</strong>
          {company.address ? <small>{company.address}</small> : null}
          {company.phone ? <small>{company.phone}</small> : null}
          <h1>{labels.receiptTitle}</h1>
        </header>

        <dl className="receipt-rows">
          <div><dt>{labels.receiptNo}</dt><dd><strong>{receipt.receiptNumber}</strong></dd></div>
          <div>
            <dt>{labels.dateLabel}</dt>
            <dd>{new Date(receipt.date).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}</dd>
          </div>
          <div><dt>{labels.counterName}</dt><dd>{receipt.partyName}<small>{receipt.partyNumber}</small></dd></div>
          {receipt.tenders.map((tender, index) => (
            <div key={`${tender.mode}-${index}`}>
              <dt>
                {tender.mode === "CASH" ? labels.cash : tender.mode === "UPI" ? labels.upi : tender.mode}
                {tender.account ? ` · ${tender.account}` : ""}
                {tender.reference ? ` · ${tender.reference}` : ""}
              </dt>
              <dd>{money(tender.amount)}</dd>
            </div>
          ))}
        </dl>

        <p className="receipt-amount">
          <span>{labels.amountReceived}</span>
          <strong>{money(receipt.amount)}</strong>
        </p>

        <dl className="receipt-rows">
          <div>
            <dt>{receipt.balanceAfter >= 0 ? labels.balance : labels.extraPaid}</dt>
            <dd><strong>{money(Math.abs(receipt.balanceAfter))}</strong></dd>
          </div>
          {receipt.collectedBy ? <div><dt>{labels.collectedBy}</dt><dd>{receipt.collectedBy}</dd></div> : null}
        </dl>

        <p className="receipt-foot">{labels.receiptThanks}</p>
      </article>
    </div>
  );
}
