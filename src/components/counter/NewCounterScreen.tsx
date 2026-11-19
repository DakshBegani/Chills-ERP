"use client";

import { useRouter } from "next/navigation";
import type { Route } from "next";
import { useState } from "react";
import { ArrowLeft, Store } from "lucide-react";
import { useConfirm } from "@/components/Confirmation";
import { useLabels } from "@/lib/use-labels";

/**
 * Captures a shop the team has just walked into that is not a customer yet.
 *
 * Deliberately separate from adding a Party: real accounts are opened by the
 * office in the factory master. This only records the lead, so a shop that
 * never converts can never be billed by accident.
 */
export function NewCounterScreen() {
  const router = useRouter();
  const confirm = useConfirm();
  const labels = useLabels();
  const [name, setName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function save() {
    if (!name.trim()) {
      setMessage(labels.enterCounterName);
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/prospects", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, ownerName, phone, notes })
      });
      const payload = (await response.json().catch(() => ({}))) as { data?: { message?: string }; message?: string };
      if (!response.ok) throw new Error(payload.data?.message ?? payload.message ?? "Could not save this counter.");
      confirm(labels.counterSaved, labels.counterSavedDetail);
      router.replace("/counter" as Route);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save this counter.");
      setBusy(false);
    }
  }

  return (
    <div className="flow-screen counter-outcome">
      <div className="counter-outcome-head">
        <span className="counter-outcome-icon"><Store size={22} aria-hidden="true" /></span>
        <div>
          <strong>{labels.newCounterTitle}</strong>
          <small className="muted">{labels.newCounterHint}</small>
        </div>
      </div>

      <label className="field">
        <span>{labels.counterName}</span>
        <input value={name} onChange={(event) => { setName(event.target.value); setMessage(""); }} disabled={busy} autoFocus />
      </label>

      <label className="field">
        <span>{labels.counterOwnerName}</span>
        <input value={ownerName} onChange={(event) => setOwnerName(event.target.value)} disabled={busy} />
      </label>

      <label className="field">
        <span>{labels.counterPhone}</span>
        <input
          value={phone}
          onChange={(event) => setPhone(event.target.value.replace(/\D/g, "").slice(0, 10))}
          inputMode="numeric"
          maxLength={10}
          disabled={busy}
        />
      </label>

      <label className="field">
        <span>{labels.counterNotes}</span>
        <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder={labels.counterNotesHint} disabled={busy} />
      </label>

      {message ? <div className="warning">{message}</div> : null}

      <button type="button" className="button primary full-width" onClick={() => void save()} disabled={busy || !name.trim()}>
        {busy ? labels.saving : labels.saveCounter}
      </button>

      <button type="button" className="text-button counter-outcome-back" onClick={() => router.replace("/counter" as Route)} disabled={busy}>
        <ArrowLeft size={15} aria-hidden="true" /> {labels.back}
      </button>
    </div>
  );
}
