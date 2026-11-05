"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { dayStateFrom, summarizeVisits, type CounterVisit } from "@/lib/counter-visits";
import { localDateKey, type DailyVehicleReport } from "@/lib/daily-reports";

/**
 * The signed-in field employee's day: their odometer report, the counters they
 * have recorded, and what the UI should let them do next.
 *
 * Both halves come from the server on every mount rather than from local state,
 * because a phone that was offline mid-round must not show a stale day.
 *
 * `username` is who the day belongs to. Both endpoints narrow to the caller for
 * MARKETING and DELIVERY logins, but they narrow on the *real* session role, so
 * an admin previewing a field role gets the whole day back — every employee's
 * report and every employee's counters. Picking the first row then showed a day
 * the viewer never started, which is why the app offered to close it. Matching
 * on the username keeps the hook honest whoever is looking.
 */
export function useCounterDay(date = localDateKey(), enabled = true, username?: string) {
  const [report, setReport] = useState<DailyVehicleReport | undefined>();
  const [visits, setVisits] = useState<CounterVisit[]>([]);
  const [isLoading, setIsLoading] = useState(enabled);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!enabled) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const [reportResponse, visitResponse] = await Promise.all([
        fetch(`/api/daily-reports?date=${date}`, { cache: "no-store", credentials: "same-origin" }),
        fetch(`/api/counter-visits?date=${date}`, { cache: "no-store", credentials: "same-origin" })
      ]);

      if (!reportResponse.ok || !visitResponse.ok) throw new Error("Could not load your day.");

      const reports = ((await reportResponse.json()) as { data: DailyVehicleReport[] }).data;
      const loadedVisits = ((await visitResponse.json()) as { data: CounterVisit[] }).data;

      setReport(username ? reports.find((row) => row.username === username) : reports[0]);
      setVisits(username ? loadedVisits.filter((visit) => visit.username === username) : loadedVisits);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load your day.");
    } finally {
      setIsLoading(false);
    }
  }, [date, enabled, username]);

  useEffect(() => {
    void load();
  }, [load]);

  const dayState = dayStateFrom(report);
  const summary = useMemo(() => summarizeVisits(visits), [visits]);
  const visitedPartyNumbers = useMemo(() => new Set(visits.map((visit) => visit.partyNumber)), [visits]);

  const applyReport = useCallback((saved: DailyVehicleReport) => setReport(saved), []);

  const applyVisit = useCallback((saved: CounterVisit) => {
    setVisits((current) => [...current.filter((visit) => visit.id !== saved.id), saved].sort((a, b) => a.visitedAt.localeCompare(b.visitedAt)));
  }, []);

  const removeVisit = useCallback((id: string) => {
    setVisits((current) => current.filter((visit) => visit.id !== id));
  }, []);

  return {
    date,
    report,
    visits,
    dayState,
    summary,
    visitedPartyNumbers,
    isLoading,
    error,
    reload: load,
    applyReport,
    applyVisit,
    removeVisit
  };
}

/** Records a counter visit. Returns the saved row so callers can update state. */
export async function saveCounterVisit(body: {
  date?: string;
  partyNumber: string;
  partyName: string;
  outcome: CounterVisit["outcome"];
  noOrderReason?: CounterVisit["noOrderReason"];
  noOrderNote?: string;
  orderId?: string;
  orderNumber?: string;
  orderAmount?: number;
  invoiceId?: string;
  invoiceNumber?: string;
}) {
  const response = await fetch("/api/counter-visits", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });

  const payload = (await response.json().catch(() => ({}))) as { data?: CounterVisit; message?: string };
  if (!response.ok || !payload.data) throw new Error(payload.message ?? "Could not record this counter.");
  return payload.data;
}
