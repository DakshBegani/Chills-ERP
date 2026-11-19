/**
 * Generates one printable QR sticker per party.
 *
 * The QR encodes the bare party number (e.g. "CL-00042") and nothing else.
 * That is deliberate:
 *   · it stays valid if the domain ever changes — no URL baked into a sticker
 *     that is physically glued inside a shop;
 *   · it keeps the code low-density, so it scans fast from a crumpled sticker
 *     in bad light, which is the actual field condition.
 * The scanner also accepts URLs and a `chills:party:` prefix (see
 * partyNumberFromQr in CatalogFlow), so older stickers keep working.
 *
 *   npm run qr:generate            # every active party
 *   npm run qr:generate -- --limit 20   # a small batch for testing
 *
 * Output lands in qr-codes/ :
 *   png/<PARTY>.png     one sticker image per party
 *   parties-qr.csv      index, opens in Excel
 *   print-sheet.html    A4 sheet of labels — open and print
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import QRCode from "qrcode";

const prisma = new PrismaClient();

const OUT_DIR = path.resolve(process.cwd(), "qr-codes");
const PNG_DIR = path.join(OUT_DIR, "png");

type Row = {
  partyNumber: string;
  name: string;
  routeCode: string;
  phone: string;
  area: string;
  file: string;
};

function csvCell(value: string) {
  const text = String(value ?? "");
  // Excel needs quoting for commas, quotes and newlines.
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function escapeHtml(value: string) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Safe for a filename on every OS. */
function safeName(value: string) {
  return value.replace(/[^A-Za-z0-9._-]+/g, "_");
}

async function main() {
  const limitArg = process.argv.indexOf("--limit");
  const limit = limitArg > -1 ? Number(process.argv[limitArg + 1]) : undefined;
  const includeInactive = process.argv.includes("--all");

  // `--numbers <file>` restricts output to the party numbers listed in that
  // file, one per line. The party table carries far more rows than the business
  // actually trades with, and a sticker per dead shop is paid for twice: once
  // at the printer, and again by a delivery hand scrolling past it.
  const numbersArg = process.argv.indexOf("--numbers");
  let only: string[] | undefined;
  if (numbersArg > -1) {
    const file = process.argv[numbersArg + 1];
    const raw = await readFile(file, "utf8");
    only = raw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    console.log(`Restricting to ${only.length} party numbers from ${file}`);
  }

  const parties = await prisma.party.findMany({
    where: {
      ...(includeInactive ? {} : { isActive: true }),
      ...(only ? { partyNumber: { in: only } } : {})
    },
    include: { route: { select: { code: true } } },
    orderBy: { partyNumber: "asc" },
    ...(Number.isFinite(limit) && limit ? { take: limit } : {})
  });

  if (!parties.length) {
    console.log("No parties found. Run `npm run import:masters` first.");
    return;
  }

  if (only && parties.length !== only.length) {
    // Loud, because a silently short run means missing stickers that nobody
    // notices until a counter cannot be scanned.
    console.warn(`WARNING: asked for ${only.length} parties, matched ${parties.length}.`);
  }

  await mkdir(PNG_DIR, { recursive: true });

  const rows: Row[] = [];

  for (const party of parties) {
    const file = `${safeName(party.partyNumber)}.png`;

    await QRCode.toFile(path.join(PNG_DIR, file), party.partyNumber, {
      type: "png",
      // Level M survives a scuffed sticker without bloating the code.
      errorCorrectionLevel: "M",
      width: 600,
      margin: 2,
      color: { dark: "#1A1A1A", light: "#FFFFFF" }
    });

    rows.push({
      partyNumber: party.partyNumber,
      name: party.name,
      routeCode: party.route?.code ?? party.beatCode ?? "",
      phone: party.phone ?? "",
      area: party.billingAddress ?? "",
      file: `png/${file}`
    });
  }

  // ── Index (opens directly in Excel) ──
  const header = ["Party number", "Party name", "Route", "Phone", "Area", "QR image", "QR encodes"];
  const csv = [
    header.join(","),
    ...rows.map((row) =>
      [row.partyNumber, row.name, row.routeCode, row.phone, row.area, row.file, row.partyNumber]
        .map(csvCell)
        .join(",")
    )
  ].join("\n");
  // BOM so Excel reads the UTF-8 party names correctly.
  await writeFile(path.join(OUT_DIR, "parties-qr.csv"), `﻿${csv}`, "utf8");

  // ── Printable label sheets, one per beat ──
  //
  // Sized 12.5in x 18.8in because that is the sheet the press runs; A4 meant
  // re-cutting every batch. One file per beat (Dalli, BT1, …) so a beat can be
  // printed on its own when a route changes, plus an all-beats file.
  const byBeat = new Map<string, Row[]>();
  for (const row of rows) {
    const beat = row.routeCode || "UNASSIGNED";
    byBeat.set(beat, [...(byBeat.get(beat) ?? []), row]);
  }
  const beats = [...byBeat.keys()].sort((a, b) => a.localeCompare(b, "en"));

  const labelsFor = (list: Row[]) =>
    list
      .map(
        (row) => `
      <figure class="label">
        <img src="${row.file}" alt="QR for ${escapeHtml(row.partyNumber)}" />
        <figcaption>
          <strong>${escapeHtml(row.name)}</strong>
          <span>${escapeHtml(row.partyNumber)}${row.routeCode ? ` · ${escapeHtml(row.routeCode)}` : ""}</span>
        </figcaption>
      </figure>`
      )
      .join("");

  const sheetCss = `
  /* The press sheet. Declared in inches so the printer driver does not
     re-scale it to a paper size we did not ask for. */
  @page { size: 12.5in 18.8in; margin: 0.4in; }
  body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #1A1A1A; }
  /* 5 across fits the 12.5in width with the gaps and still leaves the QR big
     enough to scan from a sticker in poor light. */
  .sheet { display: grid; grid-template-columns: repeat(5, 1fr); gap: 0.22in; }
  .label {
    margin: 0; padding: 0.12in; border: 1px solid #E8E4DF; border-radius: 0.08in;
    display: grid; justify-items: center; gap: 0.06in; break-inside: avoid;
  }
  .label img { width: 100%; max-width: 1.75in; height: auto; display: block; }
  figcaption { text-align: center; display: grid; gap: 0.03in; }
  figcaption strong { font-size: 10pt; line-height: 1.15; }
  figcaption span { font-size: 8pt; color: #6B6B6B; }
  h1 { font-size: 15pt; margin: 0 0 0.06in; }
  .beat-head { padding: 0 0 0.18in; break-after: avoid; }
  .beat-head p { font-size: 9pt; color: #6B6B6B; margin: 0; }
  .beat-section { break-before: page; }
  .beat-section:first-of-type { break-before: auto; }`;

  const page = (title: string, bodyHtml: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>${sheetCss}</style></head>
<body>${bodyHtml}</body></html>`;

  const SHEETS_DIR = path.join(OUT_DIR, "print-sheets");
  await mkdir(SHEETS_DIR, { recursive: true });

  for (const beat of beats) {
    const list = byBeat.get(beat)!;
    // Images live one level up from print-sheets/.
    const html = page(
      `Chills ERP · ${beat} counter QR`,
      `<div class="beat-head"><h1>${escapeHtml(beat)} — ${list.length} ${list.length === 1 ? "counter" : "counters"}</h1>
       <p>12.5in x 18.8in sheet. Print, cut, stick one inside each shop.</p></div>
       <div class="sheet">${labelsFor(list).replaceAll('src="png/', 'src="../png/')}</div>`
    );
    await writeFile(path.join(SHEETS_DIR, `${safeName(beat)}.html`), html, "utf8");
  }

  // Every beat in one file, each starting on a fresh sheet.
  const allSections = beats
    .map((beat) => {
      const list = byBeat.get(beat)!;
      return `<section class="beat-section">
        <div class="beat-head"><h1>${escapeHtml(beat)} — ${list.length} ${list.length === 1 ? "counter" : "counters"}</h1></div>
        <div class="sheet">${labelsFor(list)}</div>
      </section>`;
    })
    .join("");
  const html = page(`Chills ERP · counter QR stickers, beat-wise`, allSections);

  await writeFile(path.join(OUT_DIR, "print-sheet.html"), html, "utf8");

  console.log(`Generated ${rows.length} QR code${rows.length === 1 ? "" : "s"} in qr-codes/`);
  console.log("  png/                  one image per counter");
  console.log("  parties-qr.csv        index (opens in Excel)");
  console.log("  print-sheet.html      every beat, each on a fresh 12.5x18.8in sheet");
  console.log(`  print-sheets/<beat>.html   one file per beat (${beats.length} beats)`);
  console.log(`\nEach QR encodes the bare party number, e.g. ${rows[0].partyNumber}`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
