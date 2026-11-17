"use client";

import { useState } from "react";
import { Banknote, Smartphone } from "lucide-react";
import { Overlay } from "@/components/Overlay";
import { upiAccounts } from "@/lib/content";
import { useLabels } from "@/lib/use-labels";
import { createId } from "@/lib/id";
import { PaymentMode } from "@/lib/local-erp";

export type PaymentChoice = { mode: PaymentMode; amount: number; account?: string; referenceNumber?: string; paymentId: string };

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function amountOf(value: string) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0;
}

/**
 * Asked right before an invoice is generated. Two boxes — cash and UPI — in
 * any mix; "Other payment options" unfolds cheque and card for the rare shop
 * that pays that way. Both boxes empty = pay later.
 *
 * More than the bill is allowed on purpose: shops pay off old balance or pay
 * ahead, and the extra simply reduces what the party owes overall.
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
  const labels = useLabels();
  const [cash, setCash] = useState("");
  const [upi, setUpi] = useState("");
  const [account, setAccount] = useState<string>(upiAccounts[0]);
  const [reference, setReference] = useState("");
  const [showOther, setShowOther] = useState(false);
  const [cheque, setCheque] = useState("");
  const [chequeNumber, setChequeNumber] = useState("");
  const [card, setCard] = useState("");
  // One id per tender per sheet, so a double tap / retry cannot pay twice.
  const [paymentIds] = useState(() => [createId("payment"), createId("payment"), createId("payment"), createId("payment")]);

  const cashAmount = amountOf(cash);
  const upiAmount = amountOf(upi);
  const chequeAmount = showOther ? amountOf(cheque) : 0;
  const cardAmount = showOther ? amountOf(card) : 0;
  const paid = Math.round((cashAmount + upiAmount + chequeAmount + cardAmount) * 100) / 100;
  const balance = Math.round((total - paid) * 100) / 100;

  function submit() {
    if (paid <= 0) return onConfirm(null); // pay later
    const payments: PaymentChoice[] = [];
    if (cashAmount > 0) payments.push({ mode: "Cash", amount: cashAmount, paymentId: paymentIds[0] });
    if (upiAmount > 0) payments.push({ mode: "UPI", amount: upiAmount, account, referenceNumber: reference.trim() || undefined, paymentId: paymentIds[1] });
    if (chequeAmount > 0) payments.push({ mode: "Cheque", amount: chequeAmount, referenceNumber: chequeNumber.trim() || undefined, paymentId: paymentIds[2] });
    if (cardAmount > 0) payments.push({ mode: "Other", amount: cardAmount, referenceNumber: "Card", paymentId: paymentIds[3] });
    onConfirm(payments);
  }

  return (
    <Overlay>
    <div className="order-cart-backdrop payment-sheet-backdrop" role="presentation" onClick={onClose}>
      <section className="order-cart-sheet payment-sheet" role="dialog" aria-modal="true" aria-labelledby="payment-title" onClick={(event) => event.stopPropagation()}>
        <header>
          <div>
            <span>{partyName}</span>
            <h2 id="payment-title">{labels.billLabel(money(total))}</h2>
          </div>
          <button className="cart-close-button" type="button" onClick={onClose} aria-label={labels.close}>×</button>
        </header>

        <div className="payment-sheet-body">
          <div className="payment-tender-row">
            <span className="payment-tender-label"><Banknote size={18} aria-hidden="true" /> {labels.cash}</span>
            <input value={cash} onChange={(event) => setCash(event.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="0" aria-label={labels.cash} />
          </div>

          <div className="payment-tender-row">
            <span className="payment-tender-label"><Smartphone size={18} aria-hidden="true" /> {labels.upi}</span>
            <input value={upi} onChange={(event) => setUpi(event.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="0" aria-label={labels.upi} />
          </div>

          {upiAmount > 0 ? (
            <div className="payment-upi-details">
              <div className="payment-modes accounts" role="radiogroup" aria-label="UPI account">
                {upiAccounts.map((item) => (
                  <button key={item} type="button" role="radio" aria-checked={account === item} className={account === item ? "active" : undefined} onClick={() => setAccount(item)}>
                    {item}
                  </button>
                ))}
              </div>
              <label className="field">
                <span>{labels.utrLast4}</span>
                <input
                  value={reference}
                  onChange={(event) => setReference(event.target.value.replace(/\D/g, "").slice(0, 4))}
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="e.g. 4821"
                />
              </label>
            </div>
          ) : null}

          {showOther ? (
            <>
              <div className="payment-tender-row">
                <span className="payment-tender-label">{labels.cheque}</span>
                <input value={cheque} onChange={(event) => setCheque(event.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="0" aria-label={labels.cheque} />
              </div>
              {chequeAmount > 0 ? (
                <label className="field">
                  <span>{labels.chequeNo}</span>
                  <input value={chequeNumber} onChange={(event) => setChequeNumber(event.target.value)} placeholder={labels.optional} />
                </label>
              ) : null}
              <div className="payment-tender-row">
                <span className="payment-tender-label">{labels.card}</span>
                <input value={card} onChange={(event) => setCard(event.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="0" aria-label={labels.card} />
              </div>
            </>
          ) : (
            <button type="button" className="payment-other-link" onClick={() => setShowOther(true)}>
              {labels.otherPaymentOptions}
            </button>
          )}

          <div className="payment-summary">
            <span>{labels.paidNow} <b>{money(paid)}</b></span>
            <span>
              {balance >= 0 ? labels.balance : labels.extraPaid}{" "}
              <b className={balance > 0 ? "text-danger" : undefined}>{money(Math.abs(balance))}</b>
            </span>
          </div>
          {balance < 0 ? (
            <p className="payment-overpay-note" role="status">
              {labels.extraPaidNote(money(Math.abs(balance)))}
            </p>
          ) : null}
        </div>

        <footer>
          <button className="button primary" type="button" onClick={submit} disabled={busy}>
            {busy ? labels.saving : paid <= 0 ? `${confirmLabel} · ${labels.payLater}` : confirmLabel}
          </button>
        </footer>
      </section>
    </div>
    </Overlay>
  );
}
