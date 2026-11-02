"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useState } from "react";
import { Check, ChevronRight, XCircle } from "lucide-react";
import { noOrderReasonLabels, summarizeVisits, type CounterVisit } from "@/lib/counter-visits";

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

function time(value: string) {
  return new Date(value).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
}

/**
 * The counter round for one person and day.
 *
 * `username` is only meaningful for Back Office and Admin; field staff always
 * get their own visits back regardless of what is asked for.
 */
export function CounterVisitsPanel({ date, username }: { date: string; username?: string }) {
  const [visits, setVisits] = useState<CounterVisit[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);

    const query = new URLSearchParams({ date });
    if (username) query.set("username", username);

    fetch(`/api/counter-visits?${query.toString()}`, { cache: "no-store", credentials: "same-origin" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Counter visits could not be loaded.");
        return ((await response.json()) as { data: CounterVisit[] }).data;
      })
      .then((data) => {
        if (cancelled) return;
        setVisits(data);
        setError("");
      })
      .catch((loadError: Error) => {
        if (!cancelled) setError(loadError.message);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [date, username]);

  const summary = summarizeVisits(visits);

  return (
    <>
      <section className="dsr-stats counter-report-stats">
        <article><span>Counters visited</span><strong>{isLoading ? "…" : summary.visited}</strong></article>
        <article><span>Gave an order</span><strong>{isLoading ? "…" : summary.withOrder}</strong></article>
        <article><span>No order</span><strong>{isLoading ? "…" : summary.withoutOrder}</strong></article>
        <article><span>Strike rate</span><strong>{isLoading ? "…" : `${summary.conversionPercent}%`}</strong></article>
        <article><span>Order value</span><strong>{isLoading ? "…" : money(summary.orderValue)}</strong></article>
      </section>

      {summary.reasonCounts.length ? (
        <section className="panel counter-reason-panel">
          <div className="section-toolbar">
            <h2>Why counters did not order</h2>
            <span className="muted-count">{summary.withoutOrder}</span>
          </div>
          <div className="counter-reason-bars">
            {summary.reasonCounts.map((row) => (
              <div className="counter-reason-bar" key={row.reason}>
                <span className="counter-reason-bar-label">{row.label}</span>
                <span className="counter-reason-bar-track" aria-hidden="true">
                  <i style={{ width: `${Math.round((row.count / summary.withoutOrder) * 100)}%` }} />
                </span>
                <strong>{row.count}</strong>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="panel counter-visit-log">
        <div className="section-toolbar">
          <h2>Counters visited</h2>
          <span className="muted-count">{visits.length}</span>
        </div>

        {error ? <div className="warning">{error}</div> : null}

        {visits.length ? (
          <div className="counter-visit-list">
            {visits.map((visit) => (
              <article className={`counter-visit-row is-${visit.outcome === "ORDER" ? "order" : "no-order"}`} key={visit.id}>
                <span className="counter-visit-mark">
                  {visit.outcome === "ORDER" ? <Check size={16} aria-hidden="true" /> : <XCircle size={16} aria-hidden="true" />}
                </span>
                <div className="counter-visit-main">
                  <strong>{visit.partyName}</strong>
                  <small>
                    {visit.outcome === "ORDER"
                      ? `${visit.invoiceNumber ?? visit.orderNumber ?? "Order"}${visit.orderAmount ? ` · ${money(visit.orderAmount)}` : ""}`
                      : visit.noOrderReason
                        ? noOrderReasonLabels[visit.noOrderReason]
                        : "No order"}
                    {" · "}{time(visit.visitedAt)}
                  </small>
                  {visit.noOrderNote ? <small className="muted">“{visit.noOrderNote}”</small> : null}
                </div>
                {visit.outcome === "ORDER" && (visit.invoiceId || visit.orderId) ? (
                  <Link
                    className="counter-visit-link no-print"
                    href={(visit.invoiceId ? `/invoices/${visit.invoiceId}` : `/order-details/${visit.orderId}`) as Route}
                    aria-label={`Open ${visit.partyName}`}
                  >
                    <ChevronRight size={18} aria-hidden="true" />
                  </Link>
                ) : null}
              </article>
            ))}
          </div>
        ) : (
          <div className="table-empty">{isLoading ? "Loading…" : "No counters recorded on this day."}</div>
        )}
      </section>
    </>
  );
}
