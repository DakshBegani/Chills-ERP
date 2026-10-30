"use client";

import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from "react";
import { Camera, Check, FileCheck2, RotateCcw, X } from "lucide-react";
import { useActiveRole } from "@/components/AppProviders";
import { useErpStore } from "@/components/ErpStoreProvider";
import { DailyVehicleReport, localDateKey } from "@/lib/daily-reports";

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

const reportStatusLabels: Record<DailyVehicleReport["status"], string> = {
  DRAFT: "Draft",
  OPENING_SUBMITTED: "Opening submitted",
  AWAITING_VERIFICATION: "Awaiting verification",
  CORRECTION_REQUIRED: "Correction required",
  VERIFIED: "Verified"
};

async function compressOdometerImage(file: File) {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image from the camera or gallery.");
  const imageUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Could not read this image."));
      image.src = imageUrl;
    });
    const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
    const result = canvas.toDataURL("image/jpeg", 0.72);
    if (result.length > 1_500_000) throw new Error("Photo is too large. Retake it closer to the odometer.");
    return result;
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

export function DailyOperationsReportWorkspace() {
  const { role, session, activeDeliveryVehicleId, deliveryVehicles } = useActiveRole();
  const { orders, stock, isLoaded } = useErpStore();
  const date = localDateKey();
  const isFieldProfile = role === "MARKETING" || role === "DELIVERY";
  const [reports, setReports] = useState<DailyVehicleReport[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState(activeDeliveryVehicleId || deliveryVehicles[0]?.id || "");
  const [openingOdometer, setOpeningOdometer] = useState("");
  const [closingOdometer, setClosingOdometer] = useState("");
  const [openingImageData, setOpeningImageData] = useState<string | null>(null);
  const [closingImageData, setClosingImageData] = useState<string | null>(null);
  const [correctionNote, setCorrectionNote] = useState("");
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isFieldProfile) setSelectedVehicleId(activeDeliveryVehicleId);
  }, [activeDeliveryVehicleId, isFieldProfile]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/daily-reports?date=${date}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load daily reports.");
        return (await response.json()) as { data: DailyVehicleReport[] };
      })
      .then((payload) => {
        if (!cancelled) setReports(payload.data);
      })
      .catch(() => {
        if (!cancelled) setMessage("Daily readings are temporarily unavailable.");
      });
    return () => {
      cancelled = true;
    };
  }, [date]);

  const selectedVehicle = deliveryVehicles.find((vehicle) => vehicle.id === selectedVehicleId) ?? deliveryVehicles[0];
  const selectedReport = reports.find((report) => report.vehicleId === selectedVehicle?.id);

  useEffect(() => {
    setOpeningOdometer(selectedReport ? String(selectedReport.openingOdometer) : "");
    setClosingOdometer(selectedReport?.closingOdometer != null ? String(selectedReport.closingOdometer) : "");
    setOpeningImageData(selectedReport?.openingImageData ?? null);
    setClosingImageData(selectedReport?.closingImageData ?? null);
    setCorrectionNote(selectedReport?.verificationNote ?? "");
    setMessage("");
  }, [selectedReport?.id, selectedReport?.openingOdometer, selectedReport?.closingOdometer, selectedVehicleId]);

  const activityOrders = useMemo(() => {
    if (!selectedVehicle) return [];
    const today = new Date().toDateString();
    return orders.filter((order) => {
      if (new Date(order.createdAt).toDateString() !== today) return false;
      if (order.assignedVehicleId !== selectedVehicle.id) return false;
      return selectedVehicle.kind === "MARKETING" ? order.source === "MARKETING" : order.source !== "MARKETING";
    });
  }, [orders, selectedVehicle]);

  if (!selectedVehicle) return <div className="panel empty-state">No operational vehicles configured.</div>;

  const opening = Number(openingOdometer) || 0;
  const closing = Number(closingOdometer) || 0;
  const kilometers = closing >= opening && closing > 0 ? closing - opening : 0;
  const storesVisited = new Set(activityOrders.map((order) => order.partyNumber)).size;
  const orderAmount = activityOrders.reduce((total, order) => total + order.totalAmount, 0);
  const stockBoxes = stock.filter((item) => item.vehicleId === selectedVehicle.id).reduce((total, item) => total + item.boxes, 0);

  async function chooseOdometerPhoto(event: ChangeEvent<HTMLInputElement>, kind: "opening" | "closing") {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      setMessage("Preparing photo...");
      const imageData = await compressOdometerImage(file);
      if (kind === "opening") setOpeningImageData(imageData);
      else setClosingImageData(imageData);
      setMessage(`${kind === "opening" ? "Opening" : "Closing"} photo ready.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not prepare this photo.");
    }
  }

  async function saveReadings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !openingOdometer) return;
    if (!openingImageData) {
      setMessage("Upload the opening odometer photo.");
      return;
    }
    if (closingOdometer && !closingImageData) {
      setMessage("Upload the closing odometer photo.");
      return;
    }
    if (closingOdometer && Number(closingOdometer) < Number(openingOdometer)) {
      setMessage("Closing reading cannot be lower than the opening reading.");
      return;
    }

    setIsSaving(true);
    setMessage("Saving readings...");
    try {
      const response = await fetch("/api/daily-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date,
          username: session.username,
          displayName: session.displayName,
          roleCode: role,
          vehicleId: selectedVehicle.id,
          vehicleName: selectedVehicle.number,
          openingOdometer: Number(openingOdometer),
          closingOdometer: closingOdometer ? Number(closingOdometer) : null,
          openingImageData,
          closingImageData: closingOdometer ? closingImageData : null
        })
      });
      const payload = (await response.json()) as { data: DailyVehicleReport | { message?: string } };
      if (!response.ok) throw new Error("message" in payload.data ? payload.data.message ?? "Could not save readings." : "Could not save readings.");
      const savedReport = payload.data as DailyVehicleReport;
      setReports((current) => [savedReport, ...current.filter((report) => report.id !== savedReport.id)]);
      setMessage(savedReport.status === "AWAITING_VERIFICATION" ? "Submitted to Back Office for verification." : "Opening reading saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save readings.");
    } finally {
      setIsSaving(false);
    }
  }

  async function reviewReport(action: "VERIFY" | "REQUEST_CORRECTION") {
    if (!selectedReport || !session) return;
    if (action === "REQUEST_CORRECTION" && !correctionNote.trim()) {
      setMessage("Add a correction reason first.");
      return;
    }
    setIsSaving(true);
    setMessage(action === "VERIFY" ? "Verifying report..." : "Sending correction request...");
    try {
      const response = await fetch("/api/daily-reports", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedReport.id,
          action,
          verifierUsername: session.username,
          note: correctionNote
        })
      });
      const payload = (await response.json()) as { data: DailyVehicleReport | { message?: string } };
      if (!response.ok) throw new Error("message" in payload.data ? payload.data.message ?? "Could not review report." : "Could not review report.");
      const savedReport = payload.data as DailyVehicleReport;
      setReports((current) => [savedReport, ...current.filter((report) => report.id !== savedReport.id)]);
      setMessage(action === "VERIFY" ? "Readings verified. DSR is ready." : "Correction requested from the employee.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not review report.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <header className="page-header compact-page-header">
        <div>
          <p className="eyebrow">{isFieldProfile ? "Daily Activity" : "Back Office"}</p>
          <h1>{isFieldProfile ? "My Daily Report" : "Daily Stock Report"}</h1>
        </div>
        <span className="report-date-pill">{new Date().toLocaleDateString("en-IN", { dateStyle: "medium" })}</span>
      </header>

      <section className="daily-report-toolbar panel">
        <div className="field">
          <label>Vehicle / profile</label>
          <select value={selectedVehicle.id} onChange={(event) => setSelectedVehicleId(event.target.value)} disabled={isFieldProfile}>
            {deliveryVehicles.map((vehicle) => (
              <option value={vehicle.id} key={vehicle.id}>{vehicle.number}</option>
            ))}
          </select>
        </div>
        <div className="daily-report-person">
          <span>{selectedVehicle.kind === "MARKETING" ? "Marketing" : "Delivery"}</span>
          <strong>{selectedReport?.displayName ?? selectedVehicle.driverName}</strong>
          <small>{selectedReport ? reportStatusLabels[selectedReport.status] : "Waiting for today’s readings"}</small>
        </div>
      </section>

      {isFieldProfile ? (
        <form className="odometer-form panel" onSubmit={saveReadings}>
          <div className="section-toolbar">
            <div><p className="eyebrow">Vehicle Reading</p><h2>Odometer</h2></div>
            <strong>{kilometers.toLocaleString("en-IN")} km</strong>
          </div>
          <div className="odometer-fields">
            <div className="field odometer-reading-field">
              <label>Opening reading</label>
              <input type="number" min="0" step="0.1" value={openingOdometer} onChange={(event) => setOpeningOdometer(event.target.value)} placeholder="Start of day" required />
              <label className={`odometer-photo-control ${openingImageData ? "has-photo" : ""}`}>
                <Camera size={17} aria-hidden="true" />
                <span>{openingImageData ? "Replace opening photo" : "Take opening photo"}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => void chooseOdometerPhoto(event, "opening")} />
              </label>
              {openingImageData ? <button type="button" className="odometer-thumbnail" onClick={() => setPreviewImage(openingImageData)}><img src={openingImageData} alt="Opening odometer evidence" /></button> : null}
            </div>
            <div className="field odometer-reading-field">
              <label>Closing reading</label>
              <input type="number" min="0" step="0.1" value={closingOdometer} onChange={(event) => setClosingOdometer(event.target.value)} placeholder="End of day" />
              <label className={`odometer-photo-control ${closingImageData ? "has-photo" : ""}`}>
                <Camera size={17} aria-hidden="true" />
                <span>{closingImageData ? "Replace closing photo" : "Take closing photo"}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => void chooseOdometerPhoto(event, "closing")} />
              </label>
              {closingImageData ? <button type="button" className="odometer-thumbnail" onClick={() => setPreviewImage(closingImageData)}><img src={closingImageData} alt="Closing odometer evidence" /></button> : null}
            </div>
          </div>
          {selectedReport?.status === "CORRECTION_REQUIRED" ? <div className="report-correction-alert"><RotateCcw size={16} /><span><strong>Correction requested</strong>{selectedReport.verificationNote}</span></div> : null}
          <div className="odometer-actions">
            {message ? <span>{message}</span> : <span>Opening can be saved first; add closing at the end of the day.</span>}
            <button className="button primary" type="submit" disabled={isSaving}>{isSaving ? "Saving..." : "Save readings"}</button>
          </div>
        </form>
      ) : null}

      {!isFieldProfile && selectedReport ? (
        <section className="panel odometer-review-panel">
          <div className="section-toolbar">
            <div><h2>Odometer verification</h2><p>{selectedReport.displayName} · {selectedReport.vehicleName}</p></div>
            <span className={`report-status report-status-${selectedReport.status.toLowerCase()}`}>{reportStatusLabels[selectedReport.status]}</span>
          </div>
          <div className="odometer-evidence-grid">
            <article>
              <div><span>Opening</span><strong>{selectedReport.openingOdometer.toLocaleString("en-IN")}</strong></div>
              {selectedReport.openingImageData ? <button type="button" onClick={() => setPreviewImage(selectedReport.openingImageData)}><img src={selectedReport.openingImageData} alt="Opening odometer" /></button> : <div className="missing-evidence">Photo missing</div>}
            </article>
            <article>
              <div><span>Closing</span><strong>{selectedReport.closingOdometer?.toLocaleString("en-IN") ?? "—"}</strong></div>
              {selectedReport.closingImageData ? <button type="button" onClick={() => setPreviewImage(selectedReport.closingImageData)}><img src={selectedReport.closingImageData} alt="Closing odometer" /></button> : <div className="missing-evidence">Photo pending</div>}
            </article>
          </div>
          {selectedReport.status !== "VERIFIED" ? (
            <div className="odometer-review-actions">
              <div className="field"><label>Correction reason</label><input value={correctionNote} onChange={(event) => setCorrectionNote(event.target.value)} placeholder="Required only when requesting correction" /></div>
              <button type="button" className="button secondary" onClick={() => void reviewReport("REQUEST_CORRECTION")} disabled={isSaving || selectedReport.status !== "AWAITING_VERIFICATION"}><RotateCcw size={16} /> Request correction</button>
              <button type="button" className="button primary" onClick={() => void reviewReport("VERIFY")} disabled={isSaving || selectedReport.status !== "AWAITING_VERIFICATION"}><Check size={16} /> Verify readings</button>
            </div>
          ) : (
            <div className="verified-dsr-actions">
              <span><FileCheck2 size={18} /><strong>Verified by {selectedReport.verifiedByUsername}</strong></span>
              <button type="button" className="button primary" onClick={() => window.print()}>Generate / Print DSR</button>
            </div>
          )}
          {message ? <p className="review-message">{message}</p> : null}
        </section>
      ) : null}

      <section className="daily-report-stats">
        <article><span>Kilometres travelled</span><strong>{selectedReport?.closingOdometer != null ? `${kilometers.toLocaleString("en-IN")} km` : "—"}</strong></article>
        <article><span>Stores visited</span><strong>{isLoaded ? storesVisited : "—"}</strong></article>
        <article><span>Orders collected</span><strong>{isLoaded ? activityOrders.length : "—"}</strong></article>
        <article><span>Order amount</span><strong>{isLoaded ? money(orderAmount) : "—"}</strong></article>
        <article><span>Current stock</span><strong>{selectedVehicle.kind === "MARKETING" ? "No stock" : `${stockBoxes} boxes`}</strong></article>
      </section>

      <section className="panel daily-order-summary">
        <div className="section-toolbar">
          <div><p className="eyebrow">Today’s Work</p><h2>{selectedVehicle.number}</h2></div>
          <strong>{activityOrders.length} orders</strong>
        </div>
        {activityOrders.length ? (
          <div className="daily-order-list">
            {activityOrders.map((order) => (
              <article key={order.id}>
                <div><strong>{order.partyName}</strong><span>{order.orderNumber}</span></div>
                <strong>{money(order.totalAmount)}</strong>
              </article>
            ))}
          </div>
        ) : <div className="table-empty">No orders recorded for this profile today.</div>}
      </section>

      {previewImage ? (
        <div className="image-preview-backdrop" role="dialog" aria-modal="true" aria-label="Odometer photo">
          <button type="button" className="image-preview-close" onClick={() => setPreviewImage(null)} aria-label="Close photo"><X size={22} /></button>
          <img src={previewImage} alt="Odometer evidence preview" />
        </div>
      ) : null}
    </>
  );
}
