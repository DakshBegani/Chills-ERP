"use client";

import { useRouter } from "next/navigation";
import type { Route } from "next";
import { useRef, useState } from "react";
import { ArrowLeft, Camera, Store } from "lucide-react";
import { useConfirm } from "@/components/Confirmation";
import { useLabels } from "@/lib/use-labels";

type LeadStatus = "HOT" | "WARM" | "COLD";

/**
 * Shrinks a shopfront photo to something a phone on a weak signal can actually
 * upload. Same approach as the odometer photos: longest edge 1280, JPEG, and a
 * second pass at lower quality before giving up.
 */
async function compressPhoto(file: File) {
  if (!file.type.startsWith("image/")) throw new Error("Please take a photo.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Could not read this photo."));
      image.src = url;
    });
    const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
    let result = canvas.toDataURL("image/jpeg", 0.7);
    if (result.length > 1_400_000) result = canvas.toDataURL("image/jpeg", 0.5);
    return result.length > 1_400_000 ? null : result;
  } finally {
    URL.revokeObjectURL(url);
  }
}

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
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [leadStatus, setLeadStatus] = useState<LeadStatus>("WARM");
  const [photoData, setPhotoData] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const leadOptions: { value: LeadStatus; label: string; hint: string }[] = [
    { value: "HOT", label: labels.leadHot, hint: labels.leadHotHint },
    { value: "WARM", label: labels.leadWarm, hint: labels.leadWarmHint },
    { value: "COLD", label: labels.leadCold, hint: labels.leadColdHint }
  ];

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    setMessage("");
    try {
      const compressed = await compressPhoto(file);
      if (!compressed) {
        setMessage(labels.photoTooLarge);
        return;
      }
      setPhotoData(compressed);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : labels.photoTooLarge);
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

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
        body: JSON.stringify({ name, ownerName, phone, notes, leadStatus, photoData })
      });
      const payload = (await response.json().catch(() => ({}))) as { data?: { message?: string }; message?: string };
      if (!response.ok) throw new Error(payload.data?.message ?? payload.message ?? "Could not save this prospect.");
      confirm(labels.counterSaved, labels.counterSavedDetail);
      router.replace("/counter" as Route);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save this prospect.");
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

      <fieldset className="lead-status-field">
        <legend>{labels.howInterested}</legend>
        <div className="lead-status-options" role="radiogroup" aria-label={labels.howInterested}>
          {leadOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={leadStatus === option.value}
              className={`lead-status-option is-${option.value.toLowerCase()}${leadStatus === option.value ? " active" : ""}`}
              onClick={() => setLeadStatus(option.value)}
              disabled={busy}
            >
              <strong>{option.label}</strong>
              <small>{option.hint}</small>
            </button>
          ))}
        </div>
      </fieldset>

      <div className="field">
        <span className="field-label">{labels.counterPhoto}</span>
        {photoData ? (
          <button type="button" className="prospect-photo" onClick={() => fileRef.current?.click()} disabled={busy}>
            <img src={photoData} alt={labels.counterPhoto} />
            <em>{labels.retakePhoto}</em>
          </button>
        ) : (
          <button type="button" className="button secondary full-width" onClick={() => fileRef.current?.click()} disabled={busy}>
            <Camera size={18} aria-hidden="true" /> {labels.takePhoto}
          </button>
        )}
        {/* capture="environment" opens the back camera straight away on phones */}
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(event) => void onPhoto(event.target.files?.[0])} />
      </div>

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
