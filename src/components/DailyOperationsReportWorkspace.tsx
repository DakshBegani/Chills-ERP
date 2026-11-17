"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Printer } from "lucide-react";
import { useActiveRole } from "@/components/AppProviders";
import { OdometerFieldPanel, OdometerReviewPanel } from "@/components/OdometerPanel";
import { CounterVisitsPanel } from "@/components/counter/CounterVisitsPanel";
import { AUTO_CLOSE_LABEL } from "@/lib/counter-visits";
import { DailyVehicleReport, localDateKey } from "@/lib/daily-reports";

type DsrProductRow = { sku: string; productName: string; loaded: number; removed: number; sold: number; soldAmount: number; inVehicle: number };
type DsrBillRow = {
  invoiceId: string;
  invoiceNumber: string;
  orderNumber: string | null;
  partyName: string;
  billAmount: number;
  receivedAmount: number;
  cashAmount: number;
  upiAmount: number;
  paymentModes: string | null;
  upiReference: string | null;
};
type Dsr = {
  date: string;
  vehicleId: string;
  orders: { id: string; orderNumber: string; partyName: string; partyNumber: string; totalAmount: number; status: string; createdAt: string }[];
  storesVisited: number;
  orderAmount: number;
  invoiceCount: number;
  soldAmount: number;
  collectedAmount: number;
  cashCollected: number;
  upiCollected: number;
  bills: DsrBillRow[];
  products: DsrProductRow[];
  totals: { loaded: number; sold: number; inVehicle: number };
};

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function DailyOperationsReportWorkspace() {
  const { role, session, activeDeliveryVehicleId, deliveryVehicles } = useActiveRole();
  const isFieldProfile = role === "MARKETING" || role === "DELIVERY";
  const today = localDateKey();
  const [date, setDate] = useState(today);
  const [reports, setReports] = useState<DailyVehicleReport[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState(isFieldProfile ? activeDeliveryVehicleId : deliveryVehicles[0]?.id ?? "");
  const [dsr, setDsr] = useState<Dsr | null>(null);
  const [isDsrLoading, setIsDsrLoading] = useState(true);
  const [message, setMessage] = useState("");
  const reportDate = isFieldProfile ? today : date;

  useEffect(() => {
    if (isFieldProfile) setSelectedVehicleId(activeDeliveryVehicleId);
  }, [activeDeliveryVehicleId, isFieldProfile]);

  const selectedVehicle = deliveryVehicles.find((vehicle) => vehicle.id === selectedVehicleId) ?? deliveryVehicles[0];
  const isMarketingVehicle = selectedVehicle?.kind === "MARKETING";

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/daily-reports?date=${reportDate}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        return ((await response.json()) as { data: DailyVehicleReport[] }).data;
      })
      .then((data) => {
        if (!cancelled) setReports(data);
      })
      .catch(() => {
        if (!cancelled) setMessage("Odometer readings could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [reportDate]);

  const loadDsr = useCallback(async () => {
    if (!selectedVehicle) return;
    setIsDsrLoading(true);
    try {
      const response = await fetch(`/api/reports/dsr?vehicleId=${encodeURIComponent(selectedVehicle.id)}&kind=${isMarketingVehicle ? "MARKETING" : "DELIVERY"}&date=${reportDate}`, { cache: "no-store" });
      if (!response.ok) throw new Error();
      setDsr(((await response.json()) as { data: Dsr }).data);
    } catch {
      setDsr(null);
    } finally {
      setIsDsrLoading(false);
    }
  }, [isMarketingVehicle, reportDate, selectedVehicle]);

  useEffect(() => {
    void loadDsr();
  }, [loadDsr]);

  /*
    A field profile's own report is matched on their username, not on the
    vehicle. The vehicle list lives in browser storage and the active vehicle is
    a local preference, so it can point at a vehicle that is not the one the
    server filed the reading under — and an admin previewing a field role has no
    vehicle of their own at all. Matching on the vehicle then handed this screen
    somebody else's report (or none), which is how "Close the day" appeared for
    a day the viewer never started.
  */
  const selectedReport = isFieldProfile
    ? reports.find((report) => report.username === session?.username)
    : reports.find((report) => report.vehicleId === selectedVehicle?.id);

  const reportedKm = selectedReport?.closingOdometer != null ? Math.round((selectedReport.closingOdometer - selectedReport.openingOdometer) * 10) / 10 : null;
  const pendingByVehicle = useMemo(
    () => new Map(reports.map((report) => [report.vehicleId, report.openingStatus === "PENDING" || report.closingStatus === "PENDING" ? "to verify" : report.status === "VERIFIED" ? "✓" : ""])),
    [reports]
  );

  function onReportSaved(saved: DailyVehicleReport) {
    setReports((current) => [saved, ...current.filter((report) => report.id !== saved.id)]);
  }

  if (!selectedVehicle) return <div className="panel empty-state">No vehicles configured.</div>;

  return (
    <div className="dsr-page">
      <header className="page-header page-header-compact">
        <div>
          <h1>{isFieldProfile ? "My Daily Report" : "Daily Stock Report"}</h1>
          <p>{new Date(`${reportDate}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</p>
        </div>
        <button type="button" className="button secondary icon-only no-print" onClick={() => void import("@/lib/native-files").then(({ printScreen }) => printScreen("Daily Stock Report")).catch((error: Error) => setMessage(error.message))} aria-label="Print report">
          <Printer size={17} aria-hidden="true" />
        </button>
      </header>

      {!isFieldProfile ? (
        <section className="panel dsr-filters no-print">
          <label className="field">
            <span>Vehicle</span>
            <select value={selectedVehicle.id} onChange={(event) => setSelectedVehicleId(event.target.value)}>
              {deliveryVehicles.map((vehicle) => {
                const flag = pendingByVehicle.get(vehicle.id);
                return (
                  <option value={vehicle.id} key={vehicle.id}>
                    {vehicle.number}{vehicle.driverName && vehicle.driverName !== vehicle.number ? ` · ${vehicle.driverName}` : ""}{flag ? ` • ${flag}` : ""}
                  </option>
                );
              })}
            </select>
          </label>
          <label className="field">
            <span>Date</span>
            <input type="date" value={date} max={today} onChange={(event) => setDate(event.target.value || today)} />
          </label>
        </section>
      ) : null}

      {message ? <div className="detail-toast" role="alert">{message}</div> : null}

      {selectedReport?.autoClosedAt ? (
        <div className="report-correction-alert" role="status">
          <span>
            <strong>Day closed automatically.</strong> No closing odometer reading was sent, so this
            day was shut at {AUTO_CLOSE_LABEL} and the distance for it is unknown.
          </span>
        </div>
      ) : null}

      {isFieldProfile ? <OdometerFieldPanel vehicle={selectedVehicle} report={selectedReport} onSaved={onReportSaved} /> : null}

      <section className="dsr-stats">
        <article><span>Kilometres</span><strong>{reportedKm != null ? `${reportedKm.toLocaleString("en-IN")} km` : "—"}</strong></article>
        {selectedReport?.helperName ? <article><span>Helper</span><strong>{selectedReport.helperName}</strong></article> : null}
        {!isMarketingVehicle ? (
          <>
            <article><span>Invoices</span><strong>{isDsrLoading ? "…" : dsr?.invoiceCount ?? 0}</strong></article>
            <article><span>Sales</span><strong>{isDsrLoading ? "…" : money(dsr?.soldAmount ?? 0)}</strong></article>
            <article><span>Cash collected</span><strong>{isDsrLoading ? "…" : money(dsr?.cashCollected ?? 0)}</strong></article>
            <article><span>UPI received</span><strong>{isDsrLoading ? "…" : money(dsr?.upiCollected ?? 0)}</strong></article>
            <article><span>Boxes left</span><strong>{isDsrLoading ? "…" : dsr?.totals.inVehicle ?? 0}</strong></article>
          </>
        ) : null}
      </section>

      {/*
        Bill-by-bill cash sheet: order, party, billed, received and the UPI
        reference — printed in the evening and verified against actual cash.
      */}
      {!isMarketingVehicle ? (
        <section className="panel dsr-bills-panel">
          <div className="section-toolbar">
            <h2>Bills &amp; collections</h2>
            <span className="muted-count">{dsr?.bills.length ?? 0} bills</span>
          </div>
          {isDsrLoading ? (
            <div className="table-empty">Loading…</div>
          ) : dsr?.bills.length ? (
            <table className="dsr-table dsr-bills-table">
              <thead>
                <tr><th>Order</th><th>Party</th><th>Bill ₹</th><th>Cash ₹</th><th>UPI ₹</th><th>UPI ref</th></tr>
              </thead>
              <tbody>
                {dsr.bills.map((bill) => (
                  <tr key={bill.invoiceId}>
                    <td>{bill.orderNumber ?? "—"}<small>{bill.invoiceNumber}</small></td>
                    <td>{bill.partyName}</td>
                    <td>{money(bill.billAmount)}</td>
                    <td>{bill.cashAmount ? money(bill.cashAmount) : "—"}</td>
                    <td>{bill.upiAmount ? money(bill.upiAmount) : "—"}</td>
                    <td>{bill.upiReference ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}><strong>Total</strong></td>
                  <td><strong>{money(dsr.bills.reduce((total, bill) => total + bill.billAmount, 0))}</strong></td>
                  <td><strong>{money(dsr.cashCollected)}</strong></td>
                  <td><strong>{money(dsr.upiCollected)}</strong></td>
                  <td />
                </tr>
              </tfoot>
            </table>
          ) : (
            <div className="table-empty">No bills on this day.</div>
          )}
        </section>
      ) : null}

      {/*
        The counter round is the day's real story — including the counters that
        declined, which the order-derived numbers above cannot show.
      */}
      <CounterVisitsPanel date={reportDate} username={isFieldProfile ? session?.username : selectedReport?.username} />

      {!isFieldProfile ? (
        <OdometerReviewPanel report={selectedReport} personName={selectedVehicle.driverName || selectedVehicle.number} onSaved={onReportSaved} />
      ) : null}

      {!isMarketingVehicle ? (
        <section className="panel dsr-stock-panel">
          <div className="section-toolbar">
            <h2>Stock</h2>
            <span className="muted-count">Loaded {dsr?.totals.loaded ?? 0} · Sold {dsr?.totals.sold ?? 0} · Left {dsr?.totals.inVehicle ?? 0}</span>
          </div>
          {isDsrLoading ? (
            <div className="table-empty">Loading…</div>
          ) : dsr?.products.length ? (
            <table className="dsr-table">
              <thead>
                <tr><th>Product</th><th>Loaded</th><th>Sold</th><th>Left</th></tr>
              </thead>
              <tbody>
                {dsr.products.map((row) => (
                  <tr key={row.sku}>
                    <td>{row.productName}{row.removed ? <small>{row.removed} taken off</small> : null}</td>
                    <td>{row.loaded}</td>
                    <td>{row.sold}</td>
                    <td>{reportDate === today ? row.inVehicle : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="table-empty">No stock loaded or sold on this day.</div>
          )}
        </section>
      ) : null}

    </div>
  );
}
