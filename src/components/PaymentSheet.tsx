"use client";

import { useState } from "react";
import { Banknote, Smartphone } from "lucide-react";
import { Overlay } from "@/components/Overlay";
import { upiAccounts } from "@/lib/content";
import { createId } from "@/lib/id";

export type PaymentChoice = { mode: "Cash" | "UPI"; amount: number; account?: string; referenceNumber?: string; paymentId: string };

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function amountOf(value: string) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0;
}

/**
 * Asked right before an invoice is generated: how much came in cash, how much
 * by UPI. Any mix works — all cash, all UPI, a split, or both boxes empty for
 * pay-later (the whole bill stays as balance).
 */
export function PaymentSheet({
  total,
  partyName,
  busy,
  confirmLabel,
  onConfirm,
  onClose
}: {
  total: number;
  partyName: string;
  busy: boolean;
  confirmLabel: string;
  /** One entry per tender; null means nothing was paid now. */
  onConfirm: (payments: PaymentChoice[] | null) => void;
  onClose: () => void;
}) {
  const [cash, setCash] = useState("");
  const [upi, setUpi] = useState("");
  const [account, setAccount] = useState<string>(upiAccounts[0]);
  const [reference, setReference] = useState("");
  const [error, setError] = useState("");
  // One id per tender per sheet, so a double tap / retry cannot pay twice.
  const [paymentIds] = useState(() => [createId("payment"), createId("payment")]);

  const cashAmount = amountOf(cash);
  const upiAmount = amountOf(upi);
  const paid = Math.round((cashAmount + upiAmount) * 100) / 100;
  const balance = Math.max(0, Math.round((total - paid) * 100) / 100);
  const overpaid = paid > total;

  function submit() {
    if (overpaid) return setError(`Received ${money(paid)} is more than the bill (${money(total)}).`);
    setError("");
    if (paid <= 0) return onConfirm(null); // pay later
    const payments: PaymentChoice[] = [];
    if (cashAmount > 0) payments.push({ mode: "Cash", amount: cashAmount, paymentId: paymentIds[0] });
    if (upiAmount > 0) payments.push({ mode: "UPI", amount: upiAmount, account, referenceNumber: reference.trim() || undefined, paymentId: paymentIds[1] });
    onConfirm(payments);
  }

  return (
    <Overlay>
    <div className="order-cart-backdrop payment-sheet-backdrop" role="presentation" onClick={onClose}>
      <section className="order-cart-sheet payment-sheet" role="dialog" aria-modal="true" aria-labelledby="payment-title" onClick={(event) => event.stopPropagation()}>
        <header>
          <div>
            <span>{partyName}</span>
            <h2 id="payment-title">Bill {money(total)}</h2>
          </div>
          <button className="cart-close-button" type="button" onClick={onClose} aria-label="Close">×</button>
        </header>

        <div className="payment-sheet-body">
          <p className="payment-question">How did the shop pay? Leave both empty for pay later.</p>

          <div className="payment-tender-row">
            <span className="payment-tender-label"><Banknote size={18} aria-hidden="true" /> Cash</span>
            <input
              value={cash}
              onChange={(event) => { setCash(event.target.value.replace(/[^\d.]/g, "")); setError(""); }}
              inputMode="decimal"
              placeholder="0"
              aria-label="Cash received"
            />
            <button type="button" className="payment-fill-button" onClick={() => { setCash(String(Math.max(0, Math.round((total - upiAmount) * 100) / 100))); setError(""); }}>
              Rest
            </button>
          </div>

          <div className="payment-tender-row">
            <span className="payment-tender-label"><Smartphone size={18} aria-hidden="true" /> UPI</span>
            <input
              value={upi}
              onChange={(event) => { setUpi(event.target.value.replace(/[^\d.]/g, "")); setError(""); }}
              inputMode="decimal"
              placeholder="0"
              aria-label="UPI received"
            />
            <button type="button" className="payment-fill-button" onClick={() => { setUpi(String(Math.max(0, Math.round((total - cashAmount) * 100) / 100))); setError(""); }}>
              Rest
            </button>
          </div>

          {upiAmount > 0 ? (
            <>
              <div className="payment-modes accounts" role="radiogroup" aria-label="UPI account">
                {upiAccounts.map((item) => (
                  <button key={item} type="button" role="radio" aria-checked={account === item} className={account === item ? "active" : undefined} onClick={() => setAccount(item)}>
                    {item}
                  </button>
                ))}
              </div>
              <label className="field">
                <span>UPI reference (UTR)</span>
                <input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Last digits of UTR" />
              </label>
            </>
          ) : null}

          <div className="payment-summary">
            <span>Paid now <b>{money(paid)}</b></span>
            <span>Balance <b className={balance > 0 ? "text-danger" : undefined}>{money(balance)}</b></span>
          </div>
          {overpaid ? <p className="order-cart-message" role="alert">Amount is more than the bill ({money(total)}).</p> : null}
          {error ? <p className="order-cart-message" role="alert">{error}</p> : null}
        </div>

        <footer>
          <button className="button primary" type="button" onClick={submit} disabled={busy || overpaid}>
            {busy ? "Saving…" : paid <= 0 ? `${confirmLabel} · Pay later` : confirmLabel}
          </button>
        </footer>
      </section>
    </div>
    </Overlay>
  );
}
