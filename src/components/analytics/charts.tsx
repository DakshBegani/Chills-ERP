"use client";

import { useId, useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Minus, Table2 } from "lucide-react";

/* ------------------------------------------------------------------ *
 * Shared chart pieces.
 *
 * Every chart here plots ONE series, so colour carries no identity and
 * each mark takes the same validated brand hue (--viz-series-1) rather
 * than a value ramp. Values are always readable without hovering —
 * either direct-labelled on the mark or through the table view — so no
 * number is gated behind a tooltip.
 * ------------------------------------------------------------------ */

export function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

/** 12.9K / 4.2L — Indian short scale, for tight stat tiles. */
export function compact(value: number) {
  if (Math.abs(value) >= 10_000_000) return `${(value / 10_000_000).toFixed(1)}Cr`;
  if (Math.abs(value) >= 100_000) return `${(value / 100_000).toFixed(1)}L`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(Math.round(value));
}

/* ── Stat tile ─────────────────────────────────────────────────────── */

export function StatTile({
  label,
  value,
  delta,
  deltaLabel,
  tone = "neutral"
}: {
  label: string;
  value: string;
  delta?: number | null;
  deltaLabel?: string;
  tone?: "neutral" | "accent";
}) {
  const direction = delta == null ? null : delta > 0 ? "up" : delta < 0 ? "down" : "flat";
  const Icon = direction === "up" ? ArrowUpRight : direction === "down" ? ArrowDownRight : Minus;

  return (
    <article className={`viz-tile ${tone === "accent" ? "is-accent" : ""}`}>
      <span className="viz-tile-label">{label}</span>
      <strong className="viz-tile-value">{value}</strong>
      {direction ? (
        // Icon + text, never colour alone.
        <span className={`viz-tile-delta is-${direction}`}>
          <Icon size={13} aria-hidden="true" />
          {Math.abs(delta ?? 0)}% {deltaLabel ?? ""}
        </span>
      ) : deltaLabel ? (
        <span className="viz-tile-delta is-muted">{deltaLabel}</span>
      ) : null}
    </article>
  );
}

/* ── Horizontal bar list ───────────────────────────────────────────── */

export type BarDatum = { key: string; label: string; value: number; sublabel?: string };

/**
 * Magnitude comparison for a single nominal series.
 * The value rides the bar tip, so the bar never has to be measured by eye.
 */
export function BarList({
  data,
  format = (value: number) => value.toLocaleString("en-IN"),
  emptyMessage = "Nothing in this period."
}: {
  data: BarDatum[];
  format?: (value: number) => string;
  emptyMessage?: string;
}) {
  const max = Math.max(...data.map((row) => row.value), 1);

  if (!data.length) return <div className="table-empty">{emptyMessage}</div>;

  return (
    <ul className="viz-bars">
      {data.map((row) => (
        <li className="viz-bar-row" key={row.key}>
          <span className="viz-bar-label" title={row.label}>
            {row.label}
            {row.sublabel ? <small>{row.sublabel}</small> : null}
          </span>
          <span className="viz-bar-track">
            <span
              className="viz-bar-fill"
              style={{ width: `${Math.max((row.value / max) * 100, row.value > 0 ? 2 : 0)}%` }}
            />
          </span>
          <strong className="viz-bar-value">{format(row.value)}</strong>
        </li>
      ))}
    </ul>
  );
}

/* ── Meter (a single ratio) ────────────────────────────────────────── */

export function Meter({
  label,
  percent,
  caption
}: {
  label: string;
  percent: number;
  caption?: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div className="viz-meter">
      <div className="viz-meter-head">
        <span>{label}</span>
        <strong>{clamped}%</strong>
      </div>
      {/* Track is a lighter step of the fill's own ramp. */}
      <div
        className="viz-meter-track"
        role="meter"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div className="viz-meter-fill" style={{ width: `${clamped}%` }} />
      </div>
      {caption ? <small className="viz-meter-caption">{caption}</small> : null}
    </div>
  );
}

/* ── Trend line ────────────────────────────────────────────────────── */

export type TrendDatum = { date: string; value: number };

const VIEW_WIDTH = 720;
const PLOT_HEIGHT = 170;
const AXIS_BAND = 26;
const PAD_LEFT = 54;
const PAD_RIGHT = 16;
const PAD_TOP = 14;

function niceCeiling(value: number) {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  return Math.ceil(value / magnitude) * magnitude;
}

function shortDate(iso: string) {
  const date = new Date(`${iso}T00:00:00`);
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

/**
 * Single-series trend. One hue, 2px line, hairline solid grid, endpoint
 * direct-labelled; a crosshair and tooltip follow the pointer, and the
 * table view below carries every value for anyone not hovering.
 */
export function TrendChart({
  data,
  format = money,
  valueLabel = "Revenue"
}: {
  data: TrendDatum[];
  format?: (value: number) => string;
  valueLabel?: string;
}) {
  const titleId = `trend-${useId().replaceAll(":", "")}`;
  const [active, setActive] = useState<number | null>(null);

  const geometry = useMemo(() => {
    const top = niceCeiling(Math.max(...data.map((row) => row.value), 1));
    const innerWidth = VIEW_WIDTH - PAD_LEFT - PAD_RIGHT;
    const innerHeight = PLOT_HEIGHT - PAD_TOP;
    const stepX = data.length > 1 ? innerWidth / (data.length - 1) : 0;

    const points = data.map((row, index) => ({
      ...row,
      x: PAD_LEFT + (data.length > 1 ? index * stepX : innerWidth / 2),
      y: PAD_TOP + innerHeight - (row.value / top) * innerHeight
    }));

    return { top, points, innerWidth, innerHeight };
  }, [data]);

  if (!data.length) return <div className="table-empty">No sales in this period.</div>;

  const { top, points } = geometry;
  const linePath = points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x} ${point.y}`).join(" ");
  const areaPath = `${linePath} L${points.at(-1)!.x} ${PAD_TOP + geometry.innerHeight} L${points[0].x} ${PAD_TOP + geometry.innerHeight} Z`;
  const ticks = [0, 0.5, 1].map((fraction) => ({
    value: top * fraction,
    y: PAD_TOP + geometry.innerHeight - fraction * geometry.innerHeight
  }));
  const last = points.at(-1)!;
  const shown = active != null ? points[active] : null;

  // Only a few x labels, and never one so close to the final label that the two
  // collide — the last point is always labelled, so a neighbour must give way.
  const labelEvery = Math.max(1, Math.ceil(points.length / 6));
  const lastIndex = points.length - 1;
  const minGap = Math.max(1, Math.round(labelEvery * 0.6));
  const showXLabel = (index: number) =>
    index === lastIndex || (index % labelEvery === 0 && lastIndex - index >= minGap);

  function onMove(event: React.PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * VIEW_WIDTH;
    let nearest = 0;
    let best = Infinity;
    points.forEach((point, index) => {
      const distance = Math.abs(point.x - x);
      if (distance < best) {
        best = distance;
        nearest = index;
      }
    });
    setActive(nearest);
  }

  return (
    <div className="viz-trend">
      <svg
        viewBox={`0 0 ${VIEW_WIDTH} ${PLOT_HEIGHT + AXIS_BAND}`}
        className="viz-trend-svg"
        role="img"
        aria-labelledby={titleId}
        onPointerMove={onMove}
        onPointerLeave={() => setActive(null)}
      >
        <title id={titleId}>{valueLabel} per day</title>

        {ticks.map((tick) => (
          <g key={tick.y}>
            <line className="viz-grid" x1={PAD_LEFT} y1={tick.y} x2={VIEW_WIDTH - PAD_RIGHT} y2={tick.y} />
            <text className="viz-tick viz-tick-y" x={PAD_LEFT - 8} y={tick.y + 4} textAnchor="end">
              {compact(tick.value).replace(".0", "")}
            </text>
          </g>
        ))}

        <path className="viz-area" d={areaPath} />
        <path className="viz-line" d={linePath} vectorEffect="non-scaling-stroke" />

        {shown ? (
          <>
            <line className="viz-crosshair" x1={shown.x} y1={PAD_TOP} x2={shown.x} y2={PAD_TOP + geometry.innerHeight} />
            <circle className="viz-dot" cx={shown.x} cy={shown.y} r={5} />
          </>
        ) : null}

        {/* Endpoint carries the direct label when nothing is hovered. */}
        {!shown && points.length > 1 ? <circle className="viz-dot" cx={last.x} cy={last.y} r={5} /> : null}

        {points.map((point, index) =>
          showXLabel(index) ? (
            <text
              className="viz-tick"
              key={point.date}
              x={point.x}
              y={PLOT_HEIGHT + 18}
              textAnchor={index === lastIndex ? "end" : index === 0 ? "start" : "middle"}
            >
              {shortDate(point.date)}
            </text>
          ) : null
        )}
      </svg>

      <div className="viz-trend-readout" aria-live="polite">
        {shown ? (
          <>
            <span>{shortDate(shown.date)}</span>
            <strong>{format(shown.value)}</strong>
          </>
        ) : (
          <>
            <span>Latest · {shortDate(last.date)}</span>
            <strong>{format(last.value)}</strong>
          </>
        )}
      </div>
    </div>
  );
}

/* ── Table view twin ──────────────────────────────────────────────── */

/** Every chart ships one of these so no value is reachable only by hovering. */
export function TableView({
  columns,
  rows,
  label = "Show numbers"
}: {
  columns: string[];
  rows: (string | number)[][];
  label?: string;
}) {
  const [open, setOpen] = useState(false);

  if (!rows.length) return null;

  return (
    <div className="viz-table-view no-print">
      <button type="button" className="text-button viz-table-toggle" onClick={() => setOpen((value) => !value)}>
        <Table2 size={14} aria-hidden="true" /> {open ? "Hide numbers" : label}
      </button>
      {open ? (
        <div className="viz-table-scroll">
          <table className="dsr-table">
            <thead>
              <tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
