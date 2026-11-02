import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from "pdf-lib";
import { company, copy } from "@/lib/content";
import { roundMoney } from "@/lib/finance";
import { LocalInvoice, normalizeInvoice } from "@/lib/local-erp";

// A5 width keeps the bill readable on a phone and prints cleanly on A4/A5.
const PAGE_WIDTH = 420;
const MARGIN = 26;
const INK = rgb(0.1, 0.1, 0.1);
const MUTED = rgb(0.42, 0.42, 0.42);
const LINE = rgb(0.82, 0.8, 0.77);
const ACCENT = rgb(0.72, 0.53, 0.04);

// Standard PDF fonts cannot draw "₹", so amounts use "Rs." — always readable, no font download needed.
function rupees(value: number) {
  return `Rs. ${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function plain(value: number) {
  return value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Removes characters the built-in PDF font cannot encode (emoji, Devanagari, etc.). */
function safe(text: string) {
  return text.replace(/₹/g, "Rs.").replace(/[^\x20-\x7E -ÿ]/g, "").trim();
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number) {
  const words = safe(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= maxWidth) line = next;
    else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

type Fonts = { regular: PDFFont; bold: PDFFont };

class Writer {
  y: number;
  constructor(public page: PDFPage, public fonts: Fonts, height: number) {
    this.y = height - MARGIN;
  }
  text(value: string, x: number, options: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; align?: "left" | "right" | "center"; width?: number } = {}) {
    const size = options.size ?? 9;
    const font = options.bold ? this.fonts.bold : this.fonts.regular;
    const content = safe(value);
    const textWidth = font.widthOfTextAtSize(content, size);
    let drawX = x;
    if (options.align === "right") drawX = x - textWidth;
    if (options.align === "center") drawX = x + ((options.width ?? 0) - textWidth) / 2;
    this.page.drawText(content, { x: drawX, y: this.y, size, font, color: options.color ?? INK });
  }
  rule(thickness = 0.6, color = LINE) {
    this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: PAGE_WIDTH - MARGIN, y: this.y }, thickness, color });
  }
  down(amount: number) {
    this.y -= amount;
  }
}

/** Builds the invoice/challan PDF in the browser (no server round trip, works on Android & iOS). */
export async function buildInvoicePdf(input: LocalInvoice, logoPng?: ArrayBuffer | null) {
  const invoice = normalizeInvoice(input);
  const doc = await PDFDocument.create();
  doc.setTitle(`${copy.invoices.challanTitle} ${invoice.invoiceNumber}`);
  doc.setAuthor(company.name);
  doc.setCreator("Chills ERP");
  const fonts = { regular: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) };

  const colItem = MARGIN;
  const colQty = 250;
  const colRate = 318;
  const colAmount = PAGE_WIDTH - MARGIN;
  const itemWidth = colQty - colItem - 34;

  const itemRows = invoice.items.map((item) => ({ item, lines: wrap(item.productName, fonts.regular, 8.5, itemWidth) }));
  const itemsHeight = itemRows.reduce((total, row) => total + row.lines.length * 11 + 13, 0);
  const addressLines = invoice.billingAddress ? wrap(invoice.billingAddress, fonts.regular, 8.5, PAGE_WIDTH - 2 * MARGIN) : [];
  const height = Math.max(520, 400 + itemsHeight + addressLines.length * 11);

  const page = doc.addPage([PAGE_WIDTH, height]);
  const w = new Writer(page, fonts, height);

  // Header
  if (logoPng) {
    try {
      const logo = await doc.embedPng(logoPng);
      const scaled = logo.scaleToFit(64, 34);
      page.drawImage(logo, { x: MARGIN, y: w.y - scaled.height + 8, width: scaled.width, height: scaled.height });
    } catch {
      // A broken logo must never block the invoice.
    }
  }
  w.text(copy.invoices.challanTitle, PAGE_WIDTH - MARGIN, { size: 14, bold: true, align: "right" });
  w.down(14);
  w.text(company.name, PAGE_WIDTH - MARGIN, { size: 9, bold: true, align: "right", color: ACCENT });
  if (company.address) {
    w.down(11);
    w.text(company.address, PAGE_WIDTH - MARGIN, { size: 7.5, align: "right", color: MUTED });
  }
  if (company.phone || company.gstin) {
    w.down(10);
    w.text([company.phone && `Ph ${company.phone}`, company.gstin && `GSTIN ${company.gstin}`].filter(Boolean).join("  ·  "), PAGE_WIDTH - MARGIN, { size: 7.5, align: "right", color: MUTED });
  }
  w.down(16);
  w.text(copy.invoices.invocation, MARGIN, { size: 7.5, color: MUTED, align: "center", width: PAGE_WIDTH - 2 * MARGIN });
  w.down(10);
  w.rule(1, INK);

  // Meta row
  w.down(16);
  const date = new Date(invoice.invoiceDate);
  w.text(copy.invoices.challanNo, MARGIN, { size: 7.5, color: MUTED });
  w.text(copy.invoices.date, PAGE_WIDTH - MARGIN, { size: 7.5, color: MUTED, align: "right" });
  w.down(12);
  w.text(invoice.invoiceNumber, MARGIN, { size: 10, bold: true });
  w.text(date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }), PAGE_WIDTH - MARGIN, { size: 10, bold: true, align: "right" });

  // Party block
  w.down(20);
  w.text("Bill to", MARGIN, { size: 7.5, color: MUTED });
  w.down(12);
  w.text(invoice.partyName, MARGIN, { size: 11, bold: true });
  for (const line of addressLines) {
    w.down(11);
    w.text(line, MARGIN, { size: 8.5, color: MUTED });
  }
  w.down(12);
  w.text([invoice.phone && `Ph ${invoice.phone}`, invoice.gstNumber && `GSTIN ${invoice.gstNumber}`, invoice.routeCode && `Beat ${invoice.routeCode}`].filter(Boolean).join("   ·   "), MARGIN, { size: 8.5, color: MUTED });
  w.down(12);
  w.text([invoice.assignedVehicleNumber && `Vehicle ${invoice.assignedVehicleNumber}`, invoice.orderNumber && `Order ${invoice.orderNumber}`].filter(Boolean).join("   ·   "), MARGIN, { size: 8.5, color: MUTED });

  // Items table
  w.down(18);
  w.rule();
  w.down(12);
  w.text(copy.invoices.itemDescription, colItem, { size: 7.5, bold: true, color: MUTED });
  w.text("Boxes", colQty, { size: 7.5, bold: true, color: MUTED, align: "right" });
  w.text(copy.invoices.rate, colRate + 18, { size: 7.5, bold: true, color: MUTED, align: "right" });
  w.text(copy.invoices.amount, colAmount, { size: 7.5, bold: true, color: MUTED, align: "right" });
  w.down(7);
  w.rule();

  for (const { item, lines } of itemRows) {
    w.down(13);
    lines.forEach((line, index) => {
      if (index) w.down(11);
      w.text(line, colItem, { size: 8.5, bold: index === 0 });
    });
    const rowTop = w.y + (lines.length - 1) * 11;
    page.drawText(String(item.boxes), { x: colQty - fonts.regular.widthOfTextAtSize(String(item.boxes), 8.5), y: rowTop, size: 8.5, font: fonts.regular, color: INK });
    const rate = plain(item.rate);
    page.drawText(rate, { x: colRate + 18 - fonts.regular.widthOfTextAtSize(rate, 8.5), y: rowTop, size: 8.5, font: fonts.regular, color: INK });
    const amount = plain(item.lineTotal);
    page.drawText(amount, { x: colAmount - fonts.bold.widthOfTextAtSize(amount, 8.5), y: rowTop, size: 8.5, font: fonts.bold, color: INK });
    w.down(9);
    w.text(`${item.unitsPerBox} per box  ·  GST ${item.gstRate}%`, colItem, { size: 7, color: MUTED });
    w.down(4);
    page.drawLine({ start: { x: MARGIN, y: w.y - 2 }, end: { x: PAGE_WIDTH - MARGIN, y: w.y - 2 }, thickness: 0.3, color: LINE });
  }

  // Totals
  const totalBoxes = invoice.items.reduce((total, item) => total + item.boxes, 0);
  const totalsX = 196;
  const row = (label: string, value: string, options: { bold?: boolean; size?: number; color?: ReturnType<typeof rgb> } = {}) => {
    w.down(options.size && options.size > 10 ? 17 : 13);
    w.text(label, totalsX, { size: options.size ?? 8.5, bold: options.bold, color: options.color ?? MUTED });
    w.text(value, colAmount, { size: options.size ?? 8.5, bold: options.bold, align: "right", color: options.color ?? INK });
  };
  w.down(16);
  w.text(`${totalBoxes} boxes  ·  ${invoice.items.length} items`, MARGIN, { size: 8.5, color: MUTED });
  w.down(-13);
  row("Taxable value", rupees(invoice.subtotalAmount));
  row("GST (included)", rupees(invoice.gstAmount));
  w.down(7);
  page.drawLine({ start: { x: totalsX, y: w.y }, end: { x: colAmount, y: w.y }, thickness: 0.8, color: INK });
  row(copy.invoices.finalBillAmount, rupees(invoice.totalAmount), { bold: true, size: 11, color: INK });
  row(copy.invoices.oldBalanceAmount, rupees(invoice.oldBalance));
  row("Paid", `- ${rupees(invoice.paidAmount)}`);
  w.down(7);
  page.drawLine({ start: { x: totalsX, y: w.y }, end: { x: colAmount, y: w.y }, thickness: 0.8, color: INK });
  row(copy.invoices.totalBalanceDue, rupees(roundMoney(invoice.totalBalanceDue)), { bold: true, size: 11, color: ACCENT });

  // Footer
  w.y = MARGIN + 18;
  w.rule();
  w.down(12);
  w.text("Prices are inclusive of GST. This is a computer generated bill.", MARGIN, { size: 7, color: MUTED });
  w.text("Receiver's signature", PAGE_WIDTH - MARGIN, { size: 7, color: MUTED, align: "right" });

  return doc.save();
}

async function loadLogo() {
  try {
    const response = await fetch("/brand/chills-logo-invoice.png", { cache: "force-cache" });
    return response.ok ? await response.arrayBuffer() : null;
  } catch {
    return null;
  }
}

export function invoicePdfFileName(invoice: Pick<LocalInvoice, "invoiceNumber" | "partyName">) {
  return `${invoice.invoiceNumber}-${invoice.partyName}`.replace(/[^a-zA-Z0-9-]+/g, "-").replace(/-+/g, "-").slice(0, 80) + ".pdf";
}

/** Builds the invoice PDF in the browser / app. */
export async function invoicePdfBlob(invoice: LocalInvoice) {
  const bytes = await buildInvoicePdf(invoice, await loadLogo());
  return new Blob([bytes as BlobPart], { type: "application/pdf" });
}

/** Share = share sheet (WhatsApp etc.); otherwise save to Downloads. Works in the Android app and in browsers. */
export async function downloadOrShareInvoicePdf(invoice: LocalInvoice, share = false) {
  const { saveFile, shareFile } = await import("@/lib/native-files");
  const blob = await invoicePdfBlob(invoice);
  const fileName = invoicePdfFileName(invoice);
  if (share) return shareFile(blob, fileName, `${copy.invoices.challanTitle} ${invoice.invoiceNumber}`);
  await saveFile(blob, fileName);
  return "downloaded" as const;
}
