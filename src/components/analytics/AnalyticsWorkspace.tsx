"use client";

import { useCallback, useEffect, useState } from "react";
import { useActiveRole } from "@/components/AppProviders";
import {
  BarList,
  Meter,
  money,
  StatTile,
  TableView,
  TrendChart,
  compact
} from "@/components/analytics/charts";
import { analyticsPeriods, type AnalyticsPayload, type AnalyticsPeriod } from "@/lib/analytics";

export function AnalyticsWorkspace() {
  const { role } = useActiveRole();
  const [period, setPeriod] = useState<AnalyticsPeriod>("month");
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (next: AnalyticsPeriod) => {
    setIsLoading(true);
    try {
      const response = await fetch(`/api/admin/analytics?period=${next}`, {
        cache: "no-store",
        credentials: "same-origin"
      });
      const payload = (await response.json().catch(() => ({}))) as { data?: AnalyticsPayload; message?: string };
      if (!response.ok || !payload.data) throw new Error(payload.message ?? "Could not load analytics.");
      setData(payload.data);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load analytics.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (role === "ADMIN") void load(period);
  }, [load, period, role]);

  if (role !== "ADMIN") {
    return <div className="panel empty-state">Only the admin can see business analytics.</div>;
  }

  const periodLabel = analyticsPeriods.find((entry) => entry.value === period)?.label ?? "";

  return (
    // Held at reduced opacity while refetching so the page never jumps.
    <div className={`analytics-page ${isLoading && data ? "is-refetching" : ""}`}>
      <header className="page-header page-header-compact">
        <div>
          <h1>Analytics</h1>
          <p>How the business is moving, {periodLabel.toLowerCase()}</p>
        </div>
      </header>

      {/* One filter row, above everything it scopes. */}
      <div className="analytics-filters no-print" role="group" aria-label="Period">
        {analyticsPeriods.map((entry) => (
          <button
            type="button"
            key={entry.value}
            className={`analytics-filter ${period === entry.value ? "is-selected" : ""}`}
            aria-pressed={period === entry.value}
            onClick={() => setPeriod(entry.value)}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {error ? <div className="warning">{error}</div> : null}

      {!data ? (
        <div className="panel empty-state">{isLoading ? "Loading analytics…" : "No data yet."}</div>
      ) : (
        <>
          <section className="viz-tile-row" aria-label="Headline numbers">
            <StatTile
              label="Sales"
              value={money(data.headline.revenue)}
              delta={data.headline.revenueChangePercent}
              deltaLabel="vs previous"
              tone="accent"
            />
            <StatTile label="Invoices" value={compact(data.headline.invoiceCount)} />
            <StatTile label="Boxes sold" value={compact(data.headline.boxesSold)} />
            <StatTile label="Counters billed" value={compact(data.headline.activeParties)} />
            <StatTile label="Average bill" value={money(data.headline.averageInvoiceValue)} />
            <StatTile label="Collected" value={money(data.headline.collected)} />
            <StatTile label="Still to collect" value={money(data.headline.outstanding)} />
          </section>

          <section className="panel viz-panel">
            <div className="section-toolbar">
              <h2>Sales trend</h2>
              <span className="muted-count">{periodLabel}</span>
            </div>
            <TrendChart data={data.trend.map((point) => ({ date: point.date, value: point.revenue }))} />
            <TableView
              columns={["Date", "Sales", "Invoices", "Boxes"]}
              rows={data.trend.map((point) => [point.date, money(point.revenue), point.invoices, point.boxes])}
            />
          </section>

          <div className="analytics-grid">
            <section className="panel viz-panel">
              <div className="section-toolbar">
                <h2>Most requested</h2>
                <span className="muted-count">by boxes</span>
              </div>
              <BarList
                data={data.topProducts.map((product) => ({
                  key: product.sku,
                  label: product.name,
                  sublabel: product.category,
                  value: product.boxes
                }))}
              />
              <TableView
                columns={["Product", "Category", "Boxes", "Sales", "Bills"]}
                rows={data.topProducts.map((product) => [
                  product.name,
                  product.category,
                  product.boxes,
                  money(product.revenue),
                  product.invoiceCount
                ])}
              />
            </section>

            <section className="panel viz-panel">
              <div className="section-toolbar">
                <h2>Top counters</h2>
                <span className="muted-count">by sales</span>
              </div>
              <BarList
                data={data.topParties.map((party) => ({
                  key: party.partyNumber,
                  label: party.name,
                  sublabel: party.category,
                  value: party.revenue
                }))}
                format={money}
              />
              <TableView
                columns={["Counter", "Sales", "Boxes", "Bills", "Still to collect"]}
                rows={data.topParties.map((party) => [
                  party.name,
                  money(party.revenue),
                  party.boxes,
                  party.invoiceCount,
                  money(party.outstanding)
                ])}
              />
            </section>

            <section className="panel viz-panel">
              <div className="section-toolbar">
                <h2>By category</h2>
                <span className="muted-count">boxes</span>
              </div>
              <BarList
                data={data.categories.map((row) => ({ key: row.category, label: row.category, value: row.boxes }))}
              />
              <TableView
                columns={["Category", "Boxes", "Sales"]}
                rows={data.categories.map((row) => [row.category, row.boxes, money(row.revenue)])}
              />
            </section>

            {/*
              Slow movers are mostly zeros, and a row of zero-length bars shows
              nothing — the numbers themselves are the point here.
            */}
            <section className="panel viz-panel">
              <div className="section-toolbar">
                <h2>Slowest movers</h2>
                <span className="muted-count">least ordered</span>
              </div>
              {data.slowProducts.length ? (
                <div className="viz-table-scroll">
                  <table className="dsr-table">
                    <thead>
                      <tr><th>Product</th><th>Category</th><th>Boxes</th><th>Sales</th></tr>
                    </thead>
                    <tbody>
                      {data.slowProducts.map((product) => (
                        <tr key={product.sku} className={product.boxes === 0 ? "is-zero" : ""}>
                          <td>{product.name}</td>
                          <td>{product.category}</td>
                          <td>{product.boxes}</td>
                          <td>{money(product.revenue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="table-empty">No products to show.</div>
              )}
            </section>
          </div>

          <section className="panel viz-panel">
            <div className="section-toolbar">
              <h2>Counter conversion</h2>
              <span className="muted-count">{data.counters.visited} visited</span>
            </div>
            <Meter
              label="Counters that placed an order"
              percent={data.counters.conversionPercent}
              caption={`${data.counters.withOrder} of ${data.counters.visited} counters visited in this period`}
            />
            {data.declineReasons.length ? (
              <>
                <h3 className="viz-subhead">Why the rest did not order</h3>
                <BarList
                  data={data.declineReasons.map((row) => ({ key: row.reason, label: row.label, value: row.count }))}
                />
              </>
            ) : null}
          </section>

          {data.staff.length ? (
            <section className="panel viz-panel">
              <div className="section-toolbar">
                <h2>Field performance</h2>
                <span className="muted-count">{periodLabel}</span>
              </div>
              <div className="viz-table-scroll">
                <table className="dsr-table">
                  <thead>
                    <tr><th>Person</th><th>Counters</th><th>Orders</th><th>Strike rate</th><th>Order value</th></tr>
                  </thead>
                  <tbody>
                    {data.staff.map((person) => (
                      <tr key={person.username}>
                        <td>{person.displayName}<small>{person.roleCode === "MARKETING" ? "Marketing" : "Delivery"}</small></td>
                        <td>{person.counters}</td>
                        <td>{person.orders}</td>
                        <td>{person.conversionPercent}%</td>
                        <td>{money(person.orderValue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
