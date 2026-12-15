"use client";

import { useRouter } from "next/navigation";
import type { Route } from "next";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, Store, Wallet, XCircle } from "lucide-react";
import { useActiveRole } from "@/components/AppProviders";
import { useConfirm } from "@/components/Confirmation";
import { readFlowParty, type FlowMode } from "@/components/catalog/CatalogFlow";
import { noOrderReasons, type NoOrderReason } from "@/lib/counter-visits";
import { saveCounterVisit } from "@/lib/use-counter-day";
import { useMasterData } from "@/lib/use-master-data";
import { useLabels } from "@/lib/use-labels";
import { upiAccounts } from "@/lib/content";
import { createId } from "@/lib/id";

/** Marketing collects orders for later delivery; delivery sells off the van. */
function flowModeForRole(role: string): FlowMode {
  return role === "DELIVERY" ? "sale" : "order";
}

const catalogHref: Record<FlowMode, string> = {
  order: "/items",
  sale: "/delivery/item-picker"
};

export function CounterOutcomeScreen() {
  const router = useRouter();
  const confirm = useConfirm();
  const { role } = useActiveRole();
  const { parties } = useMasterData();
  const labels = useLabels();
  const mode = flowModeForRole(role);

  const partyNumber = useMemo(() => readFlowParty(mode), [mode]);
  const party = parties.find((item) => item.partyNumber === partyNumber);

  const [step, setStep] = useState<"choose" | "reason" | "payment">("choose");
  // What this counter owes, so earlier dues can be collected with no order today.
  const [balance, setBalance] = useState<number | null>(null);
  // A shop can clear dues part in cash and part by UPI, so both are open at once.
  const [payCash, setPayCash] = useState("");
  const [payUpi, setPayUpi] = useState("");
  const [payAccount, setPayAccount] = useState<string>(upiAccounts[0]);
  const [payReference, setPayReference] = useState("");
  const [paymentId] = useState(() => createId("payment"));
  const [reason, setReason] = useState<NoOrderReason | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  // Old dues collected on this visit. Collecting is not an outcome: the counter
  // still has to be marked order / no order afterwards.
  const [collected, setCollected] = useState<{ amount: number; receiptNumber?: string } | null>(null);

  useEffect(() => {
    if (!partyNumber) return;
    let cancelled = false;
    fetch(`/api/parties/${encodeURIComponent(partyNumber)}/balance`, { cache: "no-store", credentials: "same-origin" })
      .then(async (response) => (response.ok ? ((await response.json()) as { data: { balance: number } }).data.balance : null))
      .then((value) => {
        if (!cancelled && value != null) setBalance(value);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [partyNumber]);

  // A direct visit to this URL without a chosen counter goes back to the picker.
  if (!partyNumber) {
    return (
      <div className="panel empty-state">
        <p>No counter selected.</p>
        <button type="button" className="button primary" onClick={() => router.replace("/counter" as Route)}>
          Choose a counter
        </button>
      </div>
    );
  }

  async function saveNoOrder() {
    if (!reason) {
      setMessage("Choose a reason.");
      return;
    }
    if (reason === "OTHER" && !note.trim()) {
      setMessage("Write the reason.");
      return;
    }

    setBusy(true);
    setMessage("");
    const collectedNote = collected
      ? `Old balance collected: ${collected.amount}${collected.receiptNumber ? ` (${collected.receiptNumber})` : ""}`
      : "";
    try {
      await saveCounterVisit({
        partyNumber,
        partyName: party?.name ?? partyNumber,
        outcome: "NO_ORDER",
        noOrderReason: reason,
        noOrderNote: [note.trim(), collectedNote].filter(Boolean).join(" · ") || undefined
      });
      confirm("Counter saved", "Recorded as no order");
      router.replace("/counter" as Route);
    } catch (saveError) {
      setMessage(saveError instanceof Error ? saveError.message : "Could not save this counter.");
      setBusy(false);
    }
  }

  async function saveOldPayment(allowRepeat = false) {
    const cashAmount = Math.max(0, Number(payCash) || 0);
    const upiAmount = Math.max(0, Number(payUpi) || 0);
    const amount = Math.round((cashAmount + upiAmount) * 100) / 100;
    if (amount <= 0) {
      setMessage(labels.enterAmount);
      return;
    }
    const tenders = [
      ...(cashAmount > 0 ? [{ mode: "Cash", amount: cashAmount }] : []),
      ...(upiAmount > 0 ? [{ mode: "UPI", amount: upiAmount, account: payAccount, referenceNumber: payReference || undefined }] : [])
    ];
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/payments", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ partyNumber, tenders, paymentId, allowRepeat })
      });
      const payload = (await response.json().catch(() => ({}))) as { data?: { message?: string; receiptNumber?: string }; message?: string };
      // Same amount collected from this counter minutes ago: ask before taking it twice.
      if (response.status === 428) {
        const text = payload.data?.message ?? payload.message ?? "This amount was already collected from this counter.";
        if (window.confirm(`${text}\n\nCollect it again as a new receipt?`)) {
          setBusy(false);
          await saveOldPayment(true);
        }
        return;
      }
      if (!response.ok) throw new Error(payload.data?.message ?? payload.message ?? "Could not record the payment.");
      const receiptNumber = payload.data?.receiptNumber;
      confirm(
        labels.paymentRecorded,
        `${labels.received(`₹${amount.toLocaleString("en-IN")}`)}${receiptNumber ? ` · ${labels.receiptNo} ${receiptNumber}` : ""}`,
        receiptNumber ? { label: labels.printReceipt, href: `/receipts/${encodeURIComponent(receiptNumber)}` } : undefined
      );
      // Taking money is not the visit's outcome: back to "did they order?",
      // so the counter is still marked order / no order like any other.
      setCollected({ amount, receiptNumber });
      setBalance((current) => (current == null ? current : Math.max(0, Math.round((current - amount) * 100) / 100)));
      setStep("choose");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not record the payment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flow-screen counter-outcome">
      <div className="counter-outcome-head">
        <span className="counter-outcome-icon"><Store size={22} aria-hidden="true" /></span>
        <div>
          <small>Counter</small>
          <strong>{party?.name ?? partyNumber}</strong>
          {party ? <small className="muted">{party.partyNumber}{party.routeCode ? ` · ${party.routeCode}` : ""}</small> : null}
          {balance != null && balance > 0 ? (
            <small className="counter-balance-due">{labels.oldBalance}: ₹{balance.toLocaleString("en-IN")}</small>
          ) : null}
        </div>
      </div>

      {step === "choose" ? (
        <>
          {collected ? (
            <div className="counter-collected">
              <Wallet size={16} aria-hidden="true" />
              <span>
                {labels.received(`₹${collected.amount.toLocaleString("en-IN")}`)}
                {collected.receiptNumber ? (
                  <>
                    {" · "}
                    <a href={`/receipts/${encodeURIComponent(collected.receiptNumber)}`}>{collected.receiptNumber}</a>
                  </>
                ) : null}
              </span>
            </div>
          ) : null}

          <p className="counter-outcome-question">Did this counter place an order?</p>

          <button
            type="button"
            className="counter-choice is-yes"
            onClick={() => router.push(catalogHref[mode] as Route)}
          >
            <span><CheckCircle2 size={24} aria-hidden="true" /></span>
            <div>
              <strong>Yes, take the order</strong>
              <small>{mode === "sale" ? "Pick items and make the invoice" : "Pick items and send to Back Office"}</small>
            </div>
          </button>

          {!collected && balance != null && balance > 0 ? (
            <button
              type="button"
              className="counter-choice is-payment"
              onClick={() => { setPayCash(String(balance)); setStep("payment"); }}
            >
              <span><Wallet size={24} aria-hidden="true" /></span>
              <div>
                <strong>{labels.collectOldPayment}</strong>
                <small>{labels.collectOldPaymentHint}</small>
              </div>
            </button>
          ) : null}

          <button type="button" className="counter-choice is-no" onClick={() => setStep("reason")}>
            <span><XCircle size={24} aria-hidden="true" /></span>
            <div>
              <strong>No order</strong>
              <small>Record why, so it shows in the day report</small>
            </div>
          </button>

          <button type="button" className="text-button counter-outcome-back" onClick={() => router.replace("/counter" as Route)}>
            <ArrowLeft size={15} aria-hidden="true" /> Choose a different counter
          </button>
        </>
      ) : step === "payment" ? (
        <>
          <p className="counter-outcome-question">{labels.collectOldPayment}</p>

          <div className="payment-tender-row">
            <span className="payment-tender-label">{labels.cash}</span>
            <input
              value={payCash}
              onChange={(event) => { setPayCash(event.target.value.replace(/[^\d.]/g, "")); setMessage(""); }}
              inputMode="decimal"
              placeholder="0"
              aria-label={labels.cash}
              disabled={busy}
            />
          </div>

          <div className="payment-tender-row">
            <span className="payment-tender-label">{labels.upi}</span>
            <input
              value={payUpi}
              onChange={(event) => { setPayUpi(event.target.value.replace(/[^\d.]/g, "")); setMessage(""); }}
              inputMode="decimal"
              placeholder="0"
              aria-label={labels.upi}
              disabled={busy}
            />
          </div>

          {Number(payUpi) > 0 ? (
            <div className="payment-upi-details">
              <div className="payment-modes accounts" role="radiogroup" aria-label={labels.upi}>
                {upiAccounts.map((item) => (
                  <button key={item} type="button" role="radio" aria-checked={payAccount === item} className={payAccount === item ? "active" : undefined} onClick={() => setPayAccount(item)}>
                    {item}
                  </button>
                ))}
              </div>
              <label className="field">
                <span>{labels.utrLast4}</span>
                <input
                  value={payReference}
                  onChange={(event) => setPayReference(event.target.value.replace(/\D/g, "").slice(0, 4))}
                  inputMode="numeric"
                  maxLength={4}
                  disabled={busy}
                />
              </label>
            </div>
          ) : null}

          <div className="payment-summary">
            <span>{labels.paidNow} <b>₹{(Math.round(((Number(payCash) || 0) + (Number(payUpi) || 0)) * 100) / 100).toLocaleString("en-IN")}</b></span>
          </div>

          {message ? <div className="warning">{message}</div> : null}

          <button type="button" className="button primary full-width" onClick={() => void saveOldPayment()} disabled={busy}>
            {busy ? labels.saving : labels.paymentRecorded}
          </button>

          <button type="button" className="text-button counter-outcome-back" onClick={() => setStep("choose")} disabled={busy}>
            <ArrowLeft size={15} aria-hidden="true" /> {labels.back}
          </button>
        </>
      ) : (
        <>
          <p className="counter-outcome-question">Why was there no order?</p>

          <label className="field">
            <span>Reason</span>
            <select
              className="counter-reason-select"
              value={reason}
              disabled={busy}
              onChange={(event) => {
                setReason(event.target.value as NoOrderReason | "");
                setMessage("");
              }}
            >
              <option value="">Choose a reason…</option>
              {noOrderReasons.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>{reason === "OTHER" ? "Write the reason" : "Anything to add? (optional)"}</span>
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder={reason === "OTHER" ? "e.g. Shifting to a new shop next week" : "Optional note"}
              disabled={busy}
            />
          </label>

          {message ? <div className="warning">{message}</div> : null}

          <button type="button" className="button primary full-width" onClick={() => void saveNoOrder()} disabled={busy || !reason}>
            {busy ? "Saving…" : "Save counter"}
          </button>

          <button type="button" className="text-button counter-outcome-back" onClick={() => setStep("choose")} disabled={busy}>
            <ArrowLeft size={15} aria-hidden="true" /> Back
          </button>
        </>
      )}
    </div>
  );
}
