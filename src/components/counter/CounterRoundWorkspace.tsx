"use client";

import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BarChart3, Check, ChevronRight, Store, Sunrise, Trash2, XCircle } from "lucide-react";
import { useActiveRole } from "@/components/AppProviders";
import { useConfirm } from "@/components/Confirmation";
import { PartyScreen, type FlowMode } from "@/components/catalog/CatalogFlow";
import { noOrderReasonLabels } from "@/lib/counter-visits";
import { useCounterDay } from "@/lib/use-counter-day";

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

function time(value: string) {
  return new Date(value).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
}

/**
 * The counter round: the one screen field staff work from between starting and
 * closing their day. Shows what they have covered so far and lets them add the
 * next counter.
 */
export function CounterRoundWorkspace() {
  const router = useRouter();
  const confirm = useConfirm();
  const { role } = useActiveRole();
  const day = useCounterDay();
  const mode: FlowMode = role === "DELIVERY" ? "sale" : "order";
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  async function removeVisit(id: string) {
    setRemovingId(id);
    setMessage("");
    try {
      const response = await fetch(`/api/counter-visits?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "same-origin"
      });
      const payload = (await response.json().catch(() => ({}))) as { message?: string };
      if (!response.ok) throw new Error(payload.message ?? "Could not remove this counter.");
      day.removeVisit(id);
      confirm("Counter removed");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not remove this counter.");
    } finally {
      setRemovingId(null);
    }
  }

  if (day.isLoading) {
    return <div className="panel empty-state">Loading your day…</div>;
  }

  if (day.dayState === "NOT_STARTED") {
    return (
      <div className="day-gate">
        <span className="day-gate-icon"><Sunrise size={30} aria-hidden="true" /></span>
        <h2>Start your day first</h2>
        <p>Send the opening odometer reading and photo, then you can start entering counters.</p>
        <button type="button" className="button primary" onClick={() => router.replace("/daily-report" as Route)}>
          Start your day
        </button>
      </div>
    );
  }

  if (day.dayState === "CLOSED") {
    return (
      <div className="day-gate">
        <span className="day-gate-icon is-done"><Check size={30} aria-hidden="true" /></span>
        <h2>Your day is closed</h2>
        <p>
          You covered {day.summary.visited} {day.summary.visited === 1 ? "counter" : "counters"} today
          {day.summary.withOrder ? ` and got ${day.summary.withOrder} ${day.summary.withOrder === 1 ? "order" : "orders"}` : ""}.
        </p>
        <Link className="button primary" href={"/daily-report" as Route}>
          <BarChart3 size={17} aria-hidden="true" /> See my day report
        </Link>
      </div>
    );
  }

  return (
    <div className="counter-round">
      <section className="counter-round-summary" aria-label="Today so far">
        <article><span>Counters</span><strong>{day.summary.visited}</strong></article>
        <article><span>Orders</span><strong>{day.summary.withOrder}</strong></article>
        <article><span>No order</span><strong>{day.summary.withoutOrder}</strong></article>
        <article><span>Order value</span><strong>{money(day.summary.orderValue)}</strong></article>
      </section>

      {message ? <div className="warning">{message}</div> : null}

      <section className="panel counter-round-picker">
        <div className="section-toolbar">
          <h2>Enter counter</h2>
          {day.summary.visited ? <span className="muted-count">{day.summary.visited} done</span> : null}
        </div>
        {/* The picker is shared with the order flow; it hands off to the outcome step. */}
        <PartyScreen mode={mode} nextHref="/counter/outcome" />
      </section>

      {day.visits.length ? (
        <section className="panel counter-visit-log">
          <div className="section-toolbar">
            <h2>Counters today</h2>
            <span className="muted-count">{day.visits.length}</span>
          </div>
          <div className="counter-visit-list">
            {[...day.visits].reverse().map((visit) => (
              <article className={`counter-visit-row is-${visit.outcome === "ORDER" ? "order" : "no-order"}`} key={visit.id}>
                <span className="counter-visit-mark">
                  {visit.outcome === "ORDER" ? <Check size={16} aria-hidden="true" /> : <XCircle size={16} aria-hidden="true" />}
                </span>
                <div className="counter-visit-main">
                  <strong>{visit.partyName}</strong>
                  <small>
                    {visit.outcome === "ORDER"
                      ? `${visit.orderNumber ?? "Order"}${visit.orderAmount ? ` · ${money(visit.orderAmount)}` : ""}`
                      : visit.noOrderReason
                        ? noOrderReasonLabels[visit.noOrderReason]
                        : "No order"}
                    {" · "}{time(visit.visitedAt)}
                  </small>
                  {visit.noOrderNote ? <small className="muted">“{visit.noOrderNote}”</small> : null}
                </div>
                {visit.outcome === "ORDER" && visit.orderId ? (
                  <Link className="counter-visit-link" href={`/order-details/${visit.orderId}` as Route} aria-label={`Open ${visit.partyName} order`}>
                    <ChevronRight size={18} aria-hidden="true" />
                  </Link>
                ) : (
                  <button
                    type="button"
                    className="counter-visit-remove"
                    onClick={() => void removeVisit(visit.id)}
                    disabled={removingId === visit.id}
                    aria-label={`Remove ${visit.partyName}`}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                )}
              </article>
            ))}
          </div>
        </section>
      ) : (
        <section className="panel">
          <div className="table-empty">
            <Store size={20} aria-hidden="true" /> No counters entered yet. Scan or search a counter above to begin.
          </div>
        </section>
      )}

      <Link className="button secondary full-width counter-close-day" href={"/daily-report" as Route}>
        Close the day
      </Link>
    </div>
  );
}
