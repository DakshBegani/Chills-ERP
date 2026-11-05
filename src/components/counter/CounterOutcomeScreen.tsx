"use client";

import { useRouter } from "next/navigation";
import type { Route } from "next";
import { useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, Store, XCircle } from "lucide-react";
import { useActiveRole } from "@/components/AppProviders";
import { useConfirm } from "@/components/Confirmation";
import { readFlowParty, type FlowMode } from "@/components/catalog/CatalogFlow";
import { noOrderReasons, type NoOrderReason } from "@/lib/counter-visits";
import { saveCounterVisit } from "@/lib/use-counter-day";
import { useMasterData } from "@/lib/use-master-data";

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
  const mode = flowModeForRole(role);

  const partyNumber = useMemo(() => readFlowParty(mode), [mode]);
  const party = parties.find((item) => item.partyNumber === partyNumber);

  const [step, setStep] = useState<"choose" | "reason">("choose");
  const [reason, setReason] = useState<NoOrderReason | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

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
    try {
      await saveCounterVisit({
        partyNumber,
        partyName: party?.name ?? partyNumber,
        outcome: "NO_ORDER",
        noOrderReason: reason,
        noOrderNote: note.trim() || undefined
      });
      confirm("Counter saved", "Recorded as no order");
      router.replace("/counter" as Route);
    } catch (saveError) {
      setMessage(saveError instanceof Error ? saveError.message : "Could not save this counter.");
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
        </div>
      </div>

      {step === "choose" ? (
        <>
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
