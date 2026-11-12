"use client";

import { useState } from "react";
import { Overlay } from "@/components/Overlay";
import { upiAccounts } from "@/lib/content";
import { createId } from "@/lib/id";
import { PaymentMode } from "@/lib/local-erp";

export type PaymentChoice = { mode: PaymentMode; amount: number; account?: string; referenceNumber?: string; paymentId: string };

type Choice = "Cash" | "UPI" | "Cheque" | "Credit";

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

/**
 * Asked right before an invoice is generated: how did the shop pay, and how much?
 * "Credit" = nothing paid now (the whole bill stays as balance).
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
  onConfirm: (payment: PaymentChoice | null) => void;
  onClose: () => void;
}) {
  const [choice, setChoice] = useState<Choice>("Cash");
  const [account, setAccount] = useState<string>(upiAccounts[0]);
  const [amount, setAmount] = useState(String(total));
  const [reference, setReference] = useState("");
  const [error, setError] = useState("");
  // One id per sheet so a double tap / retry never records the payment twice.
  const [paymentId] = useState(() => createId("payment"));

  const paid = choice === "Credit" ? 0 : Number(amount) || 0;
  const balance = Math.max(0, Math.round((total - paid) * 100) / 100);

  function submit() {
    if (choice === "Credit") return onConfirm(null);
    if (!Number.isFinite(paid) || paid <= 0) return setError("Enter the amount received, or choose Credit.");
    if (paid > total) return setError(`Amount cannot be more than the bill (${money(total)}).`);
    setError("");
    onConfirm({
      mode: choice,
      amount: paid,
      account: choice === "UPI" ? account : undefined,
      referenceNumber: choice === "Cheque" || choice === "UPI" ? reference.trim() || undefined : undefined,
      paymentId
    });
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
          <p className="payment-question">How did the shop pay?</p>
          <div className="payment-modes" role="radiogroup" aria-label="Payment mode">
            {(["Cash", "UPI", "Cheque", "Credit"] as Choice[]).map((item) => (
              <button
                key={item}
                type="button"
                role="radio"
                aria-checked={choice === item}
                className={choice === item ? "active" : undefined}
                onClick={() => {
                  setChoice(item);
                  setError("");
                  if (item !== "Credit" && !Number(amount)) setAmount(String(total));
                }}
              >
                {item === "Credit" ? "Pay later" : item}
              </button>
            ))}
          </div>

          {choice === "UPI" ? (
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

          {choice !== "Credit" ? (
            <div className="payment-row">
              <label className="field">
                <span>Amount received (₹)</span>
                <input value={amount} onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" />
              </label>
              {choice === "Cheque" || choice === "UPI" ? (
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
