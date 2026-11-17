"use client";

import { useEffect, useRef, useState } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { Camera, Check, CheckCircle2, Clock3, RotateCcw, X } from "lucide-react";
import { useActiveRole } from "@/components/AppProviders";
import { useConfirm } from "@/components/Confirmation";
import { Overlay } from "@/components/Overlay";
import { DailyVehicleReport, localDateKey, OdometerStage, StageStatus, stageStatusLabels } from "@/lib/daily-reports";
import { useLabels } from "@/lib/use-labels";

type Vehicle = { id: string; number: string };

const STORED = "stored";

const statusTone: Record<StageStatus, string> = {
  NOT_SUBMITTED: "new",
  PENDING: "assigned",
  VERIFIED: "done",
  CORRECTION_REQUIRED: "danger"
};

async function compressOdometerImage(file: File) {
  if (!file.type.startsWith("image/")) throw new Error("Please take a photo of the odometer.");
  const imageUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Could not read this photo. Please take it again."));
      image.src = imageUrl;
    });
    const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
    let result = canvas.toDataURL("image/jpeg", 0.72);
    if (result.length > 1_400_000) result = canvas.toDataURL("image/jpeg", 0.5);
    if (result.length > 1_400_000) throw new Error("Photo is too large. Please take it again.");
    return result;
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

/** Loads both photos of one report (they are not part of the list response). */
function useReportPhotos(report: DailyVehicleReport | undefined) {
  const [photos, setPhotos] = useState<{ opening: string | null; closing: string | null }>({ opening: null, closing: null });
  const key = `${report?.id}:${report?.updatedAt}`;
  useEffect(() => {
    setPhotos({ opening: null, closing: null });
    if (!report || (report.openingImageData !== STORED && report.closingImageData !== STORED)) return;
    let cancelled = false;
    fetch(`/api/daily-reports?id=${encodeURIComponent(report.id)}`)
      .then(async (response) => (response.ok ? ((await response.json()) as { data: DailyVehicleReport }).data : null))
      .then((full) => {
        if (!cancelled && full) setPhotos({ opening: full.openingImageData, closing: full.closingImageData });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return photos;
}

function StatusPill({ status }: { status: StageStatus }) {
  const Icon = status === "VERIFIED" ? CheckCircle2 : status === "CORRECTION_REQUIRED" ? RotateCcw : Clock3;
  return (
    <span className={`status status-${statusTone[status]}`}>
      {status !== "NOT_SUBMITTED" ? <Icon size={13} aria-hidden="true" /> : null} {stageStatusLabels[status]}
    </span>
  );
}

function Photo({ src, label, onOpen }: { src: string | null; label: string; onOpen: (src: string) => void }) {
  if (!src) return <div className="odo-photo placeholder">Loading photo…</div>;
  return (
    <button type="button" className="odo-photo" onClick={() => onOpen(src)} aria-label={`Open ${label} photo`}>
      <img src={src} alt={`${label} odometer photo`} />
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Field staff: opening in the morning, closing in the evening          */
/* ------------------------------------------------------------------ */

export function OdometerFieldPanel({
  vehicle,
  report,
  onSaved
}: {
  vehicle: Vehicle;
  report: DailyVehicleReport | undefined;
  onSaved: (report: DailyVehicleReport) => void;
}) {
  const photos = useReportPhotos(report);
  const [preview, setPreview] = useState<string | null>(null);
  // "Close the day" is meaningless until there is a day to close, so the card is
  // not rendered at all before the opening reading — previously it showed up
  // disabled, which read as if the day were already running.
  //
  // It is also hidden once the 04:30 sweep has closed a forgotten day: that day
  // is over, and a closing reading taken a day late would be fiction.
  const hasStarted = Boolean(report?.openingOdometer) && !report?.autoClosedAt;

  return (
    <>
      <StageCard stage="OPENING" vehicle={vehicle} report={report} photo={photos.opening} onSaved={onSaved} onOpenPhoto={setPreview} />
      {hasStarted ? (
        <StageCard stage="CLOSING" vehicle={vehicle} report={report} photo={photos.closing} onSaved={onSaved} onOpenPhoto={setPreview} />
      ) : null}
      {preview ? <PhotoViewer src={preview} onClose={() => setPreview(null)} /> : null}
    </>
  );
}

function StageCard({
  stage,
  vehicle,
  report,
  photo,
  onSaved,
  onOpenPhoto
}: {
  stage: OdometerStage;
  vehicle: Vehicle;
  report: DailyVehicleReport | undefined;
  photo: string | null;
  onSaved: (report: DailyVehicleReport) => void;
  onOpenPhoto: (src: string) => void;
}) {
  const confirm = useConfirm();
  const router = useRouter();
  const { session, role } = useActiveRole();
  const labels = useLabels();
  const fileRef = useRef<HTMLInputElement>(null);
  const isOpening = stage === "OPENING";
  const status: StageStatus = (isOpening ? report?.openingStatus : report?.closingStatus) ?? "NOT_SUBMITTED";
  const savedReading = isOpening ? report?.openingOdometer : report?.closingOdometer;
  const note = isOpening ? report?.openingNote : report?.closingNote;
  const [reading, setReading] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [helperName, setHelperName] = useState("");
  const [helperOptions, setHelperOptions] = useState<string[]>([]);
  const locked = !isOpening && (report?.openingStatus ?? "NOT_SUBMITTED") === "NOT_SUBMITTED";
  const showForm = !locked && (status === "NOT_SUBMITTED" || status === "CORRECTION_REQUIRED" || isEditing);

  useEffect(() => {
    setReading(savedReading != null && savedReading > 0 ? String(savedReading) : "");
  }, [savedReading]);

  useEffect(() => {
    setHelperName(report?.helperName ?? "");
  }, [report?.helperName]);

  // Who else could be riding along. Only needed on the opening card.
  useEffect(() => {
    if (!isOpening || !showForm) return;
    let cancelled = false;
    fetch("/api/staff/field", { cache: "no-store", credentials: "same-origin" })
      .then(async (response) => (response.ok ? ((await response.json()) as { data: string[] }).data : []))
      .then((names) => {
        if (!cancelled) setHelperOptions(names);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isOpening, showForm]);

  function openCamera() {
    const value = Number(reading);
    if (!value || value <= 0) {
      setMessage(labels.typeKmFirst);
      return;
    }
    if (!isOpening && report && value < report.openingOdometer) {
      setMessage(`Closing km cannot be less than opening (${report.openingOdometer}).`);
      return;
    }
    setMessage("");
    fileRef.current?.click();
  }

  // As soon as the photo is taken it is uploaded and goes to Back Office.
  async function onPhoto(file: File | undefined) {
    if (!file || !session) return;
    setBusy(true);
    setMessage(labels.uploadingPhoto);
    try {
      const imageData = await compressOdometerImage(file);
      const response = await fetch("/api/daily-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: localDateKey(),
          stage,
          reading: Number(reading),
          imageData,
          // Employee, role and vehicle come from the server session.
          vehicleName: vehicle.number,
          ...(isOpening ? { helperName } : {})
        })
      });
      const payload = (await response.json().catch(() => ({}))) as { data?: DailyVehicleReport & { message?: string }; message?: string };
      if (!response.ok || !payload.data?.id) throw new Error(payload.data?.message ?? payload.message ?? "Could not send the reading.");
      onSaved(payload.data);
      setIsEditing(false);
      setMessage("");
      // Starting the day leads straight into the counter round; closing it ends there.
      const isFirstSubmission = status === "NOT_SUBMITTED";
      confirm(
        isOpening ? labels.dayStartedConfirm : labels.dayClosedConfirm,
        isOpening ? labels.dayStartedDetail : labels.dayClosedDetail
      );
      router.replace((isOpening && isFirstSubmission ? "/counter" : "/") as Route);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not send the reading.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <section className={`panel odo-stage ${locked ? "is-locked" : ""}`}>
      <div className="section-toolbar">
        <h2>{isOpening ? labels.startDay : labels.closeDay}</h2>
        <StatusPill status={status} />
      </div>

      {locked ? <p className="odo-hint">{labels.startDayFirst}</p> : null}

      {status === "CORRECTION_REQUIRED" && note ? (
        <div className="report-correction-alert"><RotateCcw size={16} aria-hidden="true" /><span><strong>Back Office asked to correct:</strong> {note}</span></div>
      ) : null}

      {!showForm && !locked && savedReading != null ? (
        <div className="odo-submitted">
          <div>
            <span>{labels.reading}</span>
            <strong>{savedReading.toLocaleString("en-IN")} KM</strong>
            {isOpening && report?.helperName ? <small className="odo-helper-note">{labels.helperIfAny}: {report.helperName}</small> : null}
            {status === "PENDING" ? <button type="button" className="text-button" onClick={() => setIsEditing(true)}>{labels.wrongSendAgain}</button> : null}
          </div>
          <Photo src={photo} label={isOpening ? "Opening" : "Closing"} onOpen={onOpenPhoto} />
        </div>
      ) : null}

      {showForm ? (
        <div className="odo-form">
          <label className="field">
            <span>{isOpening ? labels.kmNow : labels.kmAtDayEnd}</span>
            <input type="number" inputMode="decimal" min="0" step="0.1" value={reading} onChange={(event) => setReading(event.target.value)} placeholder="45210" disabled={busy} />
          </label>
          {isOpening ? (
            <label className="field">
              <span>{labels.helperIfAny}</span>
              <select value={helperName} onChange={(event) => setHelperName(event.target.value)} disabled={busy}>
                <option value="">{labels.noHelper}</option>
                {helperOptions.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </label>
          ) : null}
          <button type="button" className="button primary full-width" onClick={openCamera} disabled={busy}>
            <Camera size={18} aria-hidden="true" /> {busy ? labels.sending : labels.takePhotoAndSend}
          </button>
          {/* capture="environment" opens the back camera directly on phones */}
          <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(event) => void onPhoto(event.target.files?.[0])} />
        </div>
      ) : null}

      {message ? <p className={`odo-message ${busy ? "" : "text-danger"}`}>{message}</p> : null}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Back Office: compare the typed km with the photo, per stage          */
/* ------------------------------------------------------------------ */

export function OdometerReviewPanel({
  report,
  personName,
  onSaved
}: {
  report: DailyVehicleReport | undefined;
  personName: string;
  onSaved: (report: DailyVehicleReport) => void;
}) {
  const photos = useReportPhotos(report);
  const [preview, setPreview] = useState<string | null>(null);

  if (!report) {
    return (
      <section className="panel odo-stage">
        <div className="section-toolbar"><h2>Odometer</h2><StatusPill status="NOT_SUBMITTED" /></div>
        <div className="table-empty">{personName} has not sent any reading for this day.</div>
      </section>
    );
  }

  const km = report.closingOdometer != null ? Math.round((report.closingOdometer - report.openingOdometer) * 10) / 10 : null;
  return (
    <>
      <ReviewStage stage="OPENING" report={report} photo={photos.opening} onSaved={onSaved} onOpenPhoto={setPreview} />
      <ReviewStage stage="CLOSING" report={report} photo={photos.closing} onSaved={onSaved} onOpenPhoto={setPreview} />
      {km != null ? <p className="odo-total">Distance: <strong>{km.toLocaleString("en-IN")} km</strong></p> : null}
      {preview ? <PhotoViewer src={preview} onClose={() => setPreview(null)} /> : null}
    </>
  );
}

function ReviewStage({
  stage,
  report,
  photo,
  onSaved,
  onOpenPhoto
}: {
  stage: OdometerStage;
  report: DailyVehicleReport;
  photo: string | null;
  onSaved: (report: DailyVehicleReport) => void;
  onOpenPhoto: (src: string) => void;
}) {
  const confirm = useConfirm();
  const { session } = useActiveRole();
  const isOpening = stage === "OPENING";
  const status = (isOpening ? report.openingStatus : report.closingStatus) ?? "NOT_SUBMITTED";
  const reading = isOpening ? report.openingOdometer : report.closingOdometer;
  const verifiedBy = isOpening ? report.openingVerifiedByUsername : report.closingVerifiedByUsername;
  const savedNote = isOpening ? report.openingNote : report.closingNote;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function review(action: "VERIFY" | "REQUEST_CORRECTION") {
    if (!session) return;
    if (action === "REQUEST_CORRECTION" && !note.trim()) {
      setMessage("Write what is wrong, e.g. “km does not match photo”.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/daily-reports", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        // The verifier is read from the server session.
        body: JSON.stringify({ id: report.id, stage, action, note })
      });
      const payload = (await response.json().catch(() => ({}))) as { data?: DailyVehicleReport & { message?: string } };
      if (!response.ok || !payload.data?.id) throw new Error(payload.data?.message ?? "Could not save.");
      onSaved(payload.data);
      setNote("");
      confirm(action === "VERIFY" ? `${isOpening ? "Opening" : "Closing"} verified` : "Correction requested");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel odo-stage">
      <div className="section-toolbar">
        <h2>{isOpening ? "Opening reading" : "Closing reading"}</h2>
        <StatusPill status={status} />
      </div>
      {status === "NOT_SUBMITTED" ? (
        <p className="odo-hint">Not sent yet.</p>
      ) : (
        <>
          <div className="odo-compare">
            <div>
              <span>Typed by {report.displayName}</span>
              <strong>{reading != null ? `${reading.toLocaleString("en-IN")} km` : "—"}</strong>
              {status === "VERIFIED" ? <small className="verified-line"><Check size={14} aria-hidden="true" /> Verified by {verifiedBy}</small> : null}
              {status === "CORRECTION_REQUIRED" && savedNote ? <small className="text-danger">Sent back: {savedNote}</small> : null}
            </div>
            <Photo src={photo} label={isOpening ? "Opening" : "Closing"} onOpen={onOpenPhoto} />
          </div>
          {status === "PENDING" ? (
            <div className="odometer-review-actions no-print">
              <p className="odo-hint">Check that the km in the photo matches the typed km.</p>
              <label className="field">
                <span>If it does not match, write why</span>
                <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Photo shows 45,120" />
              </label>
              <div className="button-row">
                <button type="button" className="button secondary" onClick={() => void review("REQUEST_CORRECTION")} disabled={busy}><RotateCcw size={16} aria-hidden="true" /> Send back</button>
                <button type="button" className="button primary" onClick={() => void review("VERIFY")} disabled={busy}><Check size={16} aria-hidden="true" /> Matches · Verify</button>
              </div>
            </div>
          ) : null}
          {message ? <p className="odo-message text-danger">{message}</p> : null}
        </>
      )}
    </section>
  );
}

function PhotoViewer({ src, onClose }: { src: string; onClose: () => void }) {
  return (
    <Overlay>
    <div className="image-preview-backdrop" role="dialog" aria-modal="true" aria-label="Odometer photo" onClick={onClose}>
      <button type="button" className="image-preview-close" onClick={onClose} aria-label="Close photo"><X size={22} /></button>
      <img src={src} alt="Odometer photo" />
    </div>
    </Overlay>
  );
}

export type { Vehicle as OdometerVehicle };
