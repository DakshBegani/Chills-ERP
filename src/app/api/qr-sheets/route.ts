import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { requireRole } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Printable counter QR stickers, beat by beat, straight from the live counter
 * list — so the office can reprint a beat whenever counters are added, without
 * anyone running a script.
 *
 *   /api/qr-sheets                 which beats exist, with counts and links
 *   /api/qr-sheets?beat=BT1        that beat's stickers, ready to print
 *   /api/qr-sheets?beat=ALL        every beat, each starting on a fresh sheet
 *   &paper=a4                      A4 instead of the 12.5 x 18.8 in press sheet
 *
 * Each QR encodes the bare party number (e.g. CL-00042), same as the stickers
 * the scanner already reads (see scripts/generate-party-qr.ts for why).
 */

type Counter = { partyNumber: string; name: string; beat: string; beatName: string };

const UNASSIGNED = "No beat";

function escapeHtml(value: string) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function activeCounters(): Promise<Counter[]> {
  const parties = await prisma.party.findMany({
    where: { isActive: true },
    select: { partyNumber: true, name: true, beatCode: true, route: { select: { code: true, name: true } } },
    orderBy: { name: "asc" }
  });
  return parties.map((party) => {
    const beat = party.route?.code || party.beatCode?.trim() || UNASSIGNED;
    return { partyNumber: party.partyNumber, name: party.name, beat, beatName: party.route?.name ?? "" };
  });
}

function groupByBeat(counters: Counter[]) {
  const byBeat = new Map<string, Counter[]>();
  for (const counter of counters) byBeat.set(counter.beat, [...(byBeat.get(counter.beat) ?? []), counter]);
  // Real beats alphabetically; shops with no beat last.
  return [...byBeat.entries()].sort(([a], [b]) => (a === UNASSIGNED ? 1 : b === UNASSIGNED ? -1 : a.localeCompare(b, "en")));
}

function page(title: string, css: string, body: string) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #1A1A1A; background: #fff; }
  a { color: #7A3E9D; }
  .toolbar { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 12px 16px; border-bottom: 1px solid #E8E4DF; }
  .toolbar button { font: inherit; font-weight: 700; padding: 8px 16px; border-radius: 8px; border: 0; background: #1A1A1A; color: #fff; cursor: pointer; }
  @media print { .toolbar { display: none; } }
  ${css}
</style></head><body>${body}</body></html>`;
}

function html(content: string) {
  return new NextResponse(content, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function GET(request: NextRequest) {
  try {
    await requireRole(request, "ADMIN", "BACK_OFFICE");
  } catch {
    return html(page("Sign in", "", `<p style="padding:24px">Sign in as the office or the owner to print QR sheets.</p>`));
  }

  const params = request.nextUrl.searchParams;
  const beatParam = params.get("beat");
  const a4 = params.get("paper") === "a4";
  const beats = groupByBeat(await activeCounters());

  if (!beatParam) {
    const total = beats.reduce((sum, [, list]) => sum + list.length, 0);
    const rows = beats
      .map(([beat, list]) => {
        const href = `?beat=${encodeURIComponent(beat)}`;
        return `<tr><td><strong>${escapeHtml(beat)}</strong>${list[0]?.beatName && list[0].beatName !== beat ? `<br><small>${escapeHtml(list[0].beatName)}</small>` : ""}</td>
          <td class="num">${list.length}</td>
          <td><a href="${href}">Press sheet</a> · <a href="${href}&paper=a4">A4</a></td></tr>`;
      })
      .join("");
    return html(
      page(
        "Counter QR sheets",
        `main { padding: 16px; max-width: 720px; }
         table { width: 100%; border-collapse: collapse; }
         th, td { text-align: left; padding: 8px 6px; border-bottom: 1px solid #E8E4DF; vertical-align: top; }
         small { color: #6B6B6B; }
         .num { text-align: right; font-variant-numeric: tabular-nums; }`,
        `<main><h1>Counter QR sheets, beat-wise</h1>
         <p>${total} active counters in ${beats.length} beats. Open a beat, then print. Every beat at once:
           <a href="?beat=ALL">press sheet</a> · <a href="?beat=ALL&paper=a4">A4</a></p>
         <table><thead><tr><th>Beat</th><th class="num">Counters</th><th>Print</th></tr></thead><tbody>${rows}</tbody></table></main>`
      )
    );
  }

  const chosen = beatParam === "ALL" ? beats : beats.filter(([beat]) => beat === beatParam);
  if (!chosen.length) return html(page("Beat not found", "", `<p style="padding:24px">No active counters in beat “${escapeHtml(beatParam)}”. <a href="?">All beats</a></p>`));

  const sections: string[] = [];
  for (const [beat, list] of chosen) {
    const labels: string[] = [];
    for (const counter of list) {
      // Level M survives a scuffed sticker without making the code dense.
      const svg = await QRCode.toString(counter.partyNumber, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#1A1A1A", light: "#FFFFFF" } });
      labels.push(`<figure class="label">${svg}<figcaption><strong>${escapeHtml(counter.name)}</strong><span>${escapeHtml(counter.partyNumber)} · ${escapeHtml(beat)}</span></figcaption></figure>`);
    }
    sections.push(`<section class="beat-section">
      <div class="beat-head"><h1>${escapeHtml(beat)}${list[0]?.beatName && list[0].beatName !== beat ? ` · ${escapeHtml(list[0].beatName)}` : ""} — ${list.length} ${list.length === 1 ? "counter" : "counters"}</h1></div>
      <div class="sheet">${labels.join("")}</div></section>`);
  }

  // Press sheet: 12.5 x 18.8 in, 5 across (the size the press runs). A4: 4 across.
  const css = `
    @page { size: ${a4 ? "A4" : "12.5in 18.8in"}; margin: ${a4 ? "10mm" : "0.4in"}; }
    .sheets { padding: 16px; }
    @media print { .sheets { padding: 0; } }
    .sheet { display: grid; grid-template-columns: repeat(${a4 ? 4 : 5}, 1fr); gap: ${a4 ? "4mm" : "0.22in"}; }
    .label { margin: 0; padding: ${a4 ? "2.5mm" : "0.12in"}; border: 1px solid #D9D4CE; border-radius: 2mm;
             display: grid; justify-items: center; gap: 1.5mm; break-inside: avoid; }
    .label svg { width: 100%; max-width: ${a4 ? "40mm" : "1.75in"}; height: auto; display: block; }
    figcaption { text-align: center; display: grid; gap: 0.5mm; }
    figcaption strong { font-size: ${a4 ? "8.5pt" : "10pt"}; line-height: 1.15; overflow-wrap: break-word; }
    figcaption span { font-size: ${a4 ? "7pt" : "8pt"}; color: #6B6B6B; }
    h1 { font-size: 15pt; margin: 0 0 4mm; }
    .beat-section { break-before: page; }
    .beat-section:first-of-type { break-before: auto; }`;
  const count = chosen.reduce((sum, [, list]) => sum + list.length, 0);
  return html(
    page(
      `QR · ${beatParam === "ALL" ? "all beats" : beatParam}`,
      css,
      `<div class="toolbar"><a href="?">← All beats</a><span>${count} stickers · ${a4 ? "A4" : "12.5 × 18.8 in press sheet"}</span><button type="button" onclick="window.print()">Print</button></div>
       <div class="sheets">${sections.join("")}</div>`
    )
  );
}
