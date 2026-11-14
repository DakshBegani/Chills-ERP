"use client";

import { useState } from "react";
import { Overlay } from "@/components/Overlay";
import { upiAccounts } from "@/lib/content";
import { createId } from "@/lib/id";
import { PaymentMode } from "@/lib/local-erp";

export type PaymentChoice = { mode: PaymentMode; amount: number; account?: string; referenceNumber?: string; paymentId: string };

/**
 * How the shop settled the bill:
 *   Cash      — all of it in notes
 *   UPI       — all of it to one UPI account
 *   Cash+UPI  — part cash, part UPI (e.g. ₹1000 cash, ₹500 UPI)
 *   Cheque    — one cheque
 *   Pay later — nothing now, whole bill stays as balance
 */
type Choice = "Cash" | "UPI" | "Cash+UPI" | "Cheque" | "Credit";

const choices: Choice[] = ["Cash", "UPI", "Cash+UPI", "Cheque", "Credit"];
const choiceLabel = (choice: Choice) => (choice === "Credit" ? "Pay later" : choice);

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function amountOf(value: string) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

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
  const [choice, setChoice] = useState<Choice>("Cash");
  const [account, setAccount] = useState<string>(upiAccounts[0]);
  // Single-tender amount (Cash / UPI / Cheque), pre-filled with the full bill.
  const [amount, setAmount] = useState(String(total));
  // Split amounts. Cash is typed and UPI takes the rest, because that is how
  // it happens at the counter: the shop hands over notes, the balance is paid
  // on the phone.
  const [cashPart, setCashPart] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState("");
  // One id per tender per sheet, so a double tap / retry cannot pay twice.
  const [paymentIds] = useState(() => [createId("payment"), createId("payment")]);

  const isSplit = choice === "Cash+UPI";
  const splitCash = Math.min(amountOf(cashPart), total);
  const splitUpi = Math.round((total - splitCash) * 100) / 100;
  const paid = choice === "Credit" ? 0 : isSplit ? Math.round((splitCash + splitUpi) * 100) / 100 : amountOf(amount);
  const balance = Math.max(0, Math.round((total - paid) * 100) / 100);

  function submit() {
    if (choice === "Credit") return onConfirm(null);

    if (isSplit) {
      if (splitCash <= 0) return setError("Enter how much came in cash, or choose UPI only.");
      if (splitCash >= total) return setError("Cash covers the whole bill — choose Cash instead.");
      setError("");
      return onConfirm([
        { mode: "Cash", amount: splitCash, paymentId: paymentIds[0] },
        { mode: "UPI", amount: splitUpi, account, referenceNumber: reference.trim() || undefined, paymentId: paymentIds[1] }
      ]);
    }

    if (paid <= 0) return setError("Enter the amount received, or choose Pay later.");
    if (paid > total) return setError(`Amount cannot be more than the bill (${money(total)}).`);
    setError("");
    onConfirm([
      {
        mode: choice,
        amount: paid,
        account: choice === "UPI" ? account : undefined,
        referenceNumber: choice === "Cheque" || choice === "UPI" ? reference.trim() || undefined : undefined,
        paymentId: paymentIds[0]
      }
    ]);
  }

  const showAccount = choice === "UPI" || isSplit;
  const showReference = choice === "Cheque" || choice === "UPI" || isSplit;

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
          <p className="payment-question">How did the shop pay?</p>
          <div className="payment-modes" role="radiogroup" aria-label="Payment mode">
            {choices.map((item) => (
              <button
                key={item}
                type="button"
                role="radio"
                aria-checked={choice === item}
                className={choice === item ? "active" : undefined}
                onClick={() => {
                  setChoice(item);
                  setError("");
                  if (item !== "Credit" && !amountOf(amount)) setAmount(String(total));
                }}
              >
                {choiceLabel(item)}
              </button>
            ))}
          </div>

          {showAccount ? (
            <>
              <p className="payment-question">Paid to which UPI?</p>
              <div className="payment-modes accounts" role="radiogroup" aria-label="UPI account">
                {upiAccounts.map((item) => (
                  <button key={item} type="button" role="radio" aria-checked={account === item} className={account === item ? "active" : undefined} onClick={() => setAccount(item)}>
                    {item}
                  </button>
                ))}
              </div>
            </>
          ) : null}

          {isSplit ? (
            <>
              <div className="payment-row">
                <label className="field">
                  <span>Cash received (₹)</span>
                  <input value={cashPart} onChange={(event) => setCashPart(event.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="0" autoFocus />
                </label>
                <label className="field">
                  <span>UPI reference (UTR)</span>
                  <input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Last digits of UTR" />
                </label>
              </div>
              <div className="payment-split-note" role="status">
                Cash <b>{money(splitCash)}</b> + UPI <b>{money(splitUpi)}</b> to <b>{account}</b>
              </div>
            </>
          ) : choice !== "Credit" ? (
            <div className="payment-row">
              <label className="field">
                <span>Amount received (₹)</span>
                <input value={amount} onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" />
              </label>
              {showReference ? (
                <label className="field">
                  <span>{choice === "Cheque" ? "Cheque no." : "UPI reference (UTR)"}</span>
                  <input value={reference} onChange={(event) => setReference(event.target.value)} placeholder={choice === "Cheque" ? "Optional" : "Last digits of UTR"} />
                </label>
              ) : null}
            </div>
          ) : null}

          <div className="payment-summary">
            <span>Paid now <b>{money(paid)}</b></span>
            <span>Balance <b className={balance > 0 ? "text-danger" : undefined}>{money(balance)}</b></span>
          </div>
          {paid > total ? <p className="order-cart-message" role="alert">Amount is more than the bill ({money(total)}).</p> : null}
          {error ? <p className="order-cart-message" role="alert">{error}</p> : null}
        </div>

        <footer>
          <button className="button primary" type="button" onClick={submit} disabled={busy || paid > total}>
            {busy ? "Saving…" : confirmLabel}
          </button>
        </footer>
      </section>
    </div>
    </Overlay>
  );
}
