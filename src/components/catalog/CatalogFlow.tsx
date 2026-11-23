"use client";

import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { Camera, Search, ShoppingBag, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useActiveRole } from "@/components/AppProviders";
import { useConfirm } from "@/components/Confirmation";
import { Overlay } from "@/components/Overlay";
import { QrScanner } from "@/components/QrScanner";
import { useLabels } from "@/lib/use-labels";
import { useErpStore } from "@/components/ErpStoreProvider";
import { PaymentChoice, PaymentSheet } from "@/components/PaymentSheet";
import { createId } from "@/lib/id";
import { createOrderItem, LocalOrder, LocalOrderItem, makeNextOrderNumber, recalculateOrder } from "@/lib/local-erp";
import { deliveryUserForVehicle } from "@/lib/operations";
import { rankedPartyOptions } from "@/lib/party-search";
import { saveCounterVisit } from "@/lib/use-counter-day";
import { displayPackSize, ErpProduct, productMatchesCategory } from "@/lib/products";
import { useMasterData } from "@/lib/use-master-data";

/**
 * One screen-by-screen flow used for both:
 *  - "order": Marketing / Delivery take an order (delivered later)
 *  - "sale":  Ready Stock van sells on the spot and generates the invoice
 * Screens: 1. party (scan QR or search) → 2. category cards → 3. product cards, with a "View cart" bar on 2 and 3.
 */
export type FlowMode = "order" | "sale";

type FlowDraft = { partyNumber: string; quantities: Record<string, number> };

const paths = {
  order: { party: "/orders/new", categories: "/items", category: (slug: string) => `/items/${slug}` },
  sale: { party: "/delivery/invoice/new", categories: "/delivery/item-picker", category: (slug: string) => `/delivery/item-picker/${slug}` }
} as const;

const draftKey = (mode: FlowMode) => `chills.flow.${mode}.v2`;
const DRAFT_EVENT = "chills:flow-draft";

function readDraft(mode: FlowMode): FlowDraft {
  try {
    const raw = window.localStorage.getItem(draftKey(mode));
    if (raw) return JSON.parse(raw) as FlowDraft;
  } catch {
    // Draft is a convenience only.
  }
  return { partyNumber: "", quantities: {} };
}

function writeDraft(mode: FlowMode, draft: FlowDraft) {
  try {
    window.localStorage.setItem(draftKey(mode), JSON.stringify(draft));
  } catch {
    // Ignore storage errors (private mode, full storage).
  }
  window.dispatchEvent(new CustomEvent(DRAFT_EVENT, { detail: mode }));
}

export function clearFlowDraft(mode: FlowMode) {
  writeDraft(mode, { partyNumber: "", quantities: {} });
}


/*
 * The counters this phone used most recently.
 *
 * An empty search used to list every party, which on 1400+ counters is a wall
 * of names nobody scrolls — and in reverse-alphabetical order, so it opened on
 * the Z's. Field staff revisit the same few shops, so the resting state is now
 * their last five.
 */
const RECENT_KEY = "chills.recentCounters";
const RECENT_LIMIT = 5;

function readRecentCounters(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const parsed = raw ? (JSON.parse(raw) as string[]) : [];
    return Array.isArray(parsed) ? parsed.slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

function rememberCounter(partyNumber: string) {
  try {
    const next = [partyNumber, ...readRecentCounters().filter((item) => item !== partyNumber)].slice(0, RECENT_LIMIT);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // A forgotten shortcut list is not worth failing an order over.
  }
}

/** The counter currently selected in the flow, for screens outside the catalogue. */
export function readFlowParty(mode: FlowMode) {
  if (typeof window === "undefined") return "";
  return readDraft(mode).partyNumber;
}

/** Shared draft for the flow; every screen sees the same party and cart. */
function useFlowDraft(mode: FlowMode) {
  const [draft, setDraftState] = useState<FlowDraft>({ partyNumber: "", quantities: {} });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setDraftState(readDraft(mode));
    setReady(true);
    const sync = (event: Event) => {
      if ((event as CustomEvent).detail === mode) setDraftState(readDraft(mode));
    };
    window.addEventListener(DRAFT_EVENT, sync);
    return () => window.removeEventListener(DRAFT_EVENT, sync);
  }, [mode]);

  const update = useCallback((next: FlowDraft) => {
    setDraftState(next);
    writeDraft(mode, next);
  }, [mode]);

  return { draft, ready, update };
}

function categorySlug(categoryId: string) {
  return categoryId.toLowerCase().replaceAll("_", "-");
}

function categoryIdFromSlug(slug: string) {
  return slug.toUpperCase().replaceAll("-", "_");
}

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

/**
 * Marks the counter as visited with an order against it.
 *
 * Deliberately best-effort: the order or invoice is already committed, so a
 * failure here must not surface as a failed sale. Back Office can still see the
 * order; only the visit row would be missing.
 */
async function recordOrderVisit(
  party: { partyNumber: string; name: string },
  result: { orderId?: string; orderNumber?: string; orderAmount?: number; invoiceId?: string; invoiceNumber?: string }
) {
  try {
    await saveCounterVisit({ partyNumber: party.partyNumber, partyName: party.name, outcome: "ORDER", ...result });
  } catch (error) {
    console.error("Counter visit could not be recorded", error);
  }
}

function partyNumberFromQr(value: string) {
  const rawValue = value.trim();
  if (!rawValue) return "";
  try {
    const url = new URL(rawValue);
    const queryValue = url.searchParams.get("party") ?? url.searchParams.get("partyNumber") ?? url.searchParams.get("counter");
    if (queryValue) return decodeURIComponent(queryValue).trim();
    const finalPathSegment = url.pathname.split("/").filter(Boolean).at(-1);
    if (finalPathSegment) return decodeURIComponent(finalPathSegment).trim();
  } catch {
    // Plain party codes and chills:party:<code> are supported.
  }
  return rawValue.replace(/^chills:(?:party|counter):/i, "").trim();
}

/** Stock available for the signed-in van (only meaningful for Delivery / Ready Stock). */
function useVanStock(mode: FlowMode) {
  const { role, activeDeliveryVehicleId } = useActiveRole();
  const { stock } = useErpStore();
  const showStock = mode === "sale" || role === "DELIVERY";
  const stockBySku = useMemo(
    () => Object.fromEntries(stock.filter((item) => item.vehicleId === activeDeliveryVehicleId).map((item) => [item.sku, item.boxes])) as Record<string, number>,
    [activeDeliveryVehicleId, stock]
  );
  return { showStock, enforceStock: mode === "sale", stockBySku };
}

function useCart(mode: FlowMode) {
  const { draft, ready, update } = useFlowDraft(mode);
  const { products } = useMasterData();
  const items: LocalOrderItem[] = useMemo(() => {
    if (!products.length) return [];
    return Object.entries(draft.quantities)
      .filter(([sku, boxes]) => boxes > 0 && products.some((product) => product.sku === sku))
      .map(([sku, boxes]) => createOrderItem(sku, boxes, products));
  }, [draft.quantities, products]);
  const totalBoxes = items.reduce((total, item) => total + item.boxes, 0);
  const total = recalculateOrder(items);

  const setQuantity = useCallback((sku: string, boxes: number) => {
    const quantities = { ...readDraft(mode).quantities };
    const next = Math.max(0, Math.floor(Number.isFinite(boxes) ? boxes : 0));
    if (next > 0) quantities[sku] = next;
    else delete quantities[sku];
    update({ ...readDraft(mode), quantities });
  }, [mode, update]);

  return { draft, ready, update, items, totalBoxes, total, setQuantity };
}

/* ------------------------------------------------------------------ */
/* Screen 1: party                                                     */
/* ------------------------------------------------------------------ */

/**
 * `nextHref` lets the counter workflow reuse this picker: field staff choose the
 * counter here and then answer whether it placed an order, instead of dropping
 * straight into the product catalogue.
 */
export function PartyScreen({ mode, nextHref }: { mode: FlowMode; nextHref?: string }) {
  const router = useRouter();
  const { parties, isLoading } = useMasterData();
  const labels = useLabels();
  const { draft, update } = useFlowDraft(mode);
  const [search, setSearch] = useState("");
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerMessage, setScannerMessage] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => setRecent(readRecentCounters()), []);
  const isSearching = search.trim().length > 0;
  // Resting state is the last few counters; typing searches all of them.
  const partyOptions = useMemo(() => {
    if (isSearching) return rankedPartyOptions(parties, search, 30);
    const byNumber = new Map(parties.map((party) => [party.partyNumber, party]));
    return recent.map((partyNumber) => byNumber.get(partyNumber)).filter((party): party is NonNullable<typeof party> => Boolean(party));
  }, [isSearching, parties, recent, search]);
  const currentParty = parties.find((party) => party.partyNumber === draft.partyNumber);
  const itemCount = Object.values(draft.quantities).filter((value) => value > 0).length;

  const choose = useCallback((partyNumber: string) => {
    const current = readDraft(mode);
    // A different shop starts with an empty cart.
    update({ partyNumber, quantities: current.partyNumber === partyNumber ? current.quantities : {} });
    rememberCounter(partyNumber);
    router.push((nextHref ?? paths[mode].categories) as Route);
  }, [mode, nextHref, router, update]);

  const partiesRef = useRef(parties);
  partiesRef.current = parties;

  /**
   * One scanned sticker. Returning false means "not a shop we know" and leaves
   * the camera running so the next sticker can be tried.
   */
  const onCode = useCallback((value: string) => {
    const code = partyNumberFromQr(value).toLowerCase();
    const match = partiesRef.current.find((party) => party.isActive && party.partyNumber.toLowerCase() === code);
    if (!match) {
      setScannerMessage(labels.qrNotLinked);
      return false;
    }
    setIsScannerOpen(false);
    choose(match.partyNumber);
    return true;
  }, [choose, labels.qrNotLinked]);

  const openScanner = useCallback(() => {
    setScannerMessage("");
    setIsScannerOpen(true);
  }, []);

  return (
    <div className="flow-screen">
      <button type="button" className="scan-hero" onClick={openScanner}>
        <span className="scan-hero-icon"><Camera size={30} aria-hidden="true" /></span>
        <strong>{labels.scanShopQr}</strong>
        <small>{labels.scanShopQrHint}</small>
      </button>

      {currentParty && itemCount ? (
        <button type="button" className="selected-party-chip" onClick={() => router.push((nextHref ?? paths[mode].categories) as Route)}>
          <span>
            <strong>{labels.continueWith(currentParty.name)}</strong>
            <small>{labels.itemsInCart(itemCount)}</small>
          </span>
          <em>{labels.continueLabel}</em>
        </button>
      ) : null}

      <div className="party-picker-divider"><span>{labels.orSearchShop}</span></div>

      <div className="flow-search">
        <Search size={18} aria-hidden="true" />
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={labels.searchShopPlaceholder} aria-label={labels.searchShopPlaceholder} />
        {search ? <button type="button" onClick={() => setSearch("")} aria-label="Clear search"><X size={16} /></button> : null}
      </div>

      {!isSearching && partyOptions.length ? <p className="party-list-caption">{labels.recentCounters}</p> : null}

      <div className="party-result-list">
        {isLoading && !parties.length ? <div className="table-empty">{labels.loadingShops}</div> : null}
        {partyOptions.map((party) => (
          <button type="button" key={party.partyNumber} className={party.partyNumber === draft.partyNumber ? "active" : undefined} onClick={() => choose(party.partyNumber)}>
            <strong>{party.name}</strong>
            <span>{[party.routeCode, party.phone].filter(Boolean).join(" · ") || party.partyNumber}</span>
          </button>
        ))}
        {!isLoading && isSearching && !partyOptions.length ? <div className="table-empty">{labels.noShopMatch(search)}</div> : null}
        {!isLoading && !isSearching && !partyOptions.length ? <div className="table-empty">{labels.searchToSeeMore}</div> : null}
      </div>

      {/*
        A shop that is not in the master at all — a new one, or one the team
        just approached. Sits below the list so it is found by scrolling past
        the counters, not mistaken for one of them.
      */}
      <button type="button" className="add-counter-link" onClick={() => router.push("/counter/new" as Route)}>
        {labels.addNewCounter}
      </button>

      {isScannerOpen ? (
        <Overlay>
        <div className="scanner-backdrop" role="dialog" aria-modal="true" aria-label={labels.scanShopQr} onClick={() => setIsScannerOpen(false)}>
          {/* Tapping the card itself must not dismiss it — only the area around it. */}
          <div className="scanner-sheet" onClick={(event) => event.stopPropagation()}>
            <div className="scanner-sheet-toolbar">
              <div><strong>{labels.scanShopQr}</strong><small>{labels.scanHoldSteady}</small></div>
              <button type="button" className="icon-button" onClick={() => setIsScannerOpen(false)} aria-label="Close scanner"><X size={20} /></button>
            </div>
            <QrScanner onCode={onCode} onMessage={setScannerMessage} cameraFailedMessage={labels.cameraFailed} />
            {scannerMessage ? <p className="scanner-message">{scannerMessage}</p> : null}
            <button type="button" className="button secondary full-width" onClick={() => setIsScannerOpen(false)}>{labels.typeShopInstead}</button>
          </div>
        </div>
        </Overlay>
      ) : null}
    </div>
  );
}


/**
 * What a counter owes right now (opening balance + bills − payments).
 * Returns null until it is known, so nothing flashes a wrong number.
 */
function usePartyBalance(partyNumber: string) {
  const [balance, setBalance] = useState<number | null>(null);
  useEffect(() => {
    if (!partyNumber) {
      setBalance(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/parties/${encodeURIComponent(partyNumber)}/balance`, { cache: "no-store", credentials: "same-origin" })
      .then(async (response) => (response.ok ? ((await response.json()) as { data: { balance: number } }).data.balance : null))
      .then((value) => {
        if (!cancelled) setBalance(value);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [partyNumber]);
  return balance;
}

/* ------------------------------------------------------------------ */
/* Shared: selected party header, cart bar and cart sheet              */
/* ------------------------------------------------------------------ */

function PartyHeader({ mode }: { mode: FlowMode }) {
  const router = useRouter();
  const { parties } = useMasterData();
  const labels = useLabels();
  const { draft, ready } = useFlowDraft(mode);
  const party = parties.find((item) => item.partyNumber === draft.partyNumber);
  // What this shop already owes, kept in front of the employee while they
  // take the order — it is the moment to ask for it, not after the bill.
  const balance = usePartyBalance(draft.partyNumber);

  /*
   * The guard below is only for arriving here without a party at all (deep
   * link, reload). Once a party HAS been seen, the draft emptying means the
   * order was just saved and the app is navigating home — bouncing to the
   * party picker then fights that navigation, which is why finishing an order
   * used to leave you inside the flow needing two Backs to reach the
   * dashboard.
   */
  const hasHadParty = useRef(false);
  if (draft.partyNumber) hasHadParty.current = true;

  useEffect(() => {
    if (ready && !draft.partyNumber && !hasHadParty.current) router.replace(paths[mode].party as Route);
  }, [draft.partyNumber, mode, ready, router]);

  return (
    <Link href={paths[mode].party as Route} className="flow-party-bar">
      <span>
        <small>{mode === "sale" ? labels.invoiceFor : labels.orderFor}</small>
        <strong>{party?.name ?? "…"}</strong>
        {balance != null && balance !== 0 ? (
          <small className={balance > 0 ? "party-balance-due" : "party-balance-advance"}>
            {balance > 0 ? labels.oldBalance : labels.extraPaid}: ₹{Math.abs(balance).toLocaleString("en-IN")}
          </small>
        ) : null}
      </span>
      <em>{labels.change}</em>
    </Link>
  );
}

function CartBar({ mode, onOpen }: { mode: FlowMode; onOpen: () => void }) {
  const { items, totalBoxes, total } = useCart(mode);
  const labels = useLabels();
  return (
    <div className="cart-bar">
      <div>
        <span>{items.length} {labels.items} · {totalBoxes} {labels.boxes}</span>
        <strong>{money(total)}</strong>
      </div>
      <button type="button" className="button primary" onClick={onOpen} disabled={!items.length}>
        <ShoppingBag size={18} aria-hidden="true" /> {labels.viewCart}
      </button>
    </div>
  );
}

function Stepper({ value, max, onChange, label, disabled }: { value: number; max?: number; onChange: (value: number) => void; label: string; disabled?: boolean }) {
  return (
    <div className="quantity-stepper card-stepper" aria-label={`${label} boxes`}>
      <button type="button" disabled={disabled || value <= 0} onClick={() => onChange(value - 1)} aria-label={`Decrease ${label}`}>−</button>
      <input
        value={value}
        disabled={disabled}
        inputMode="numeric"
        onChange={(event) => {
          const next = Number(event.target.value.replace(/\D/g, "")) || 0;
          onChange(max != null ? Math.min(max, next) : next);
        }}
        aria-label={`${label} boxes`}
      />
      <button type="button" disabled={disabled || (max != null && value >= max)} onClick={() => onChange(value + 1)} aria-label={`Increase ${label}`}>+</button>
    </div>
  );
}

function CartSheet({ mode, onClose }: { mode: FlowMode; onClose: () => void }) {
  const router = useRouter();
  const confirm = useConfirm();
  const { role, session, activeDeliveryVehicleId, deliveryVehicles } = useActiveRole();
  const labels = useLabels();
  const { orders, saveOrder, createSale } = useErpStore();
  const { parties } = useMasterData();
  const { draft, items, totalBoxes, total, setQuantity } = useCart(mode);
  const { enforceStock, showStock, stockBySku } = useVanStock(mode);
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const party = parties.find((item) => item.partyNumber === draft.partyNumber);
  const vehicle = deliveryVehicles.find((item) => item.id === activeDeliveryVehicleId) ?? deliveryVehicles[0];
  // Only marketing and delivery walk a round of counters; back office does not.
  const isFieldStaff = role === "MARKETING" || role === "DELIVERY";
  const short = enforceStock ? items.find((item) => item.boxes > (stockBySku[item.sku] ?? 0)) : undefined;

  async function confirmOrder() {
    if (!party || !vehicle || !items.length || busy) return;
    setBusy(true);
    setMessage("");
    const deliveryPerson = deliveryUserForVehicle(vehicle.id, vehicle);
    const order: LocalOrder = {
      id: createId("order"),
      orderNumber: makeNextOrderNumber(orders), // replaced by the server's number
      partyNumber: party.partyNumber,
      partyName: party.name,
      phone: party.phone,
      routeCode: party.routeCode,
      assignedDeliveryPersonId: deliveryPerson.id,
      assignedDeliveryPersonName: deliveryPerson.name,
      source: role === "MARKETING" ? "MARKETING" : role === "DELIVERY" ? "READY_STOCK" : "BACK_OFFICE",
      createdByUsername: session?.username,
      createdByName: session?.displayName,
      submittedToBackOfficeAt: new Date().toISOString(),
      collectedVehicleId: activeDeliveryVehicleId,
      assignedVehicleId: vehicle.id,
      assignedVehicleNumber: vehicle.number,
      status: "CONFIRMED",
      createdAt: new Date().toISOString(),
      items,
      totalAmount: total
    };
    try {
      const saved = await saveOrder(order);
      if (isFieldStaff) {
        await recordOrderVisit(party, { orderId: saved.id, orderNumber: saved.orderNumber, orderAmount: saved.totalAmount });
      }
      clearFlowDraft(mode);
      confirm(role === "MARKETING" ? labels.orderSentToOffice : labels.orderPlaced, `${saved.orderNumber} · ${money(saved.totalAmount)}`);
      router.replace("/" as Route);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the order. Please try again.");
      setBusy(false);
    }
  }

  async function generateInvoice(payments: PaymentChoice[] | null) {
    if (!party || !vehicle || !items.length || busy) return;
    setBusy(true);
    setMessage("");
    const receivedNow = payments?.reduce((total, payment) => total + payment.amount, 0) ?? 0;
    try {
      const result = await createSale({
        newOrder: {
          id: createId("order"),
          partyNumber: party.partyNumber,
          assignedVehicleId: vehicle.id,
          assignedVehicleNumber: vehicle.number,
          createdByUsername: session?.username,
          createdByName: session?.displayName
        },
        items: items.map((item) => ({ sku: item.sku, boxes: item.boxes })),
        vehicleId: vehicle.id,
        vehicleNumber: vehicle.number,
        payments: payments ?? undefined
      });
      if (isFieldStaff) {
        await recordOrderVisit(party, {
          orderId: result.order?.id,
          orderNumber: result.order?.orderNumber,
          orderAmount: result.invoice?.totalAmount ?? total,
          invoiceId: result.invoice?.id,
          invoiceNumber: result.invoice?.invoiceNumber
        });
      }
      clearFlowDraft(mode);
      confirm(
        labels.invoiceGenerated,
        receivedNow ? `${result.invoice?.invoiceNumber ?? ""} · ${labels.received(money(receivedNow))}` : result.invoice?.invoiceNumber,
        result.invoice ? { label: labels.viewShareInvoice, href: `/invoices/${result.invoice.id}` } : undefined
      );
      router.replace("/" as Route);
    } catch (error) {
      setIsPaymentOpen(false);
      setMessage(error instanceof Error ? error.message : "Could not create the invoice. Please try again.");
      setBusy(false);
    }
  }

  return (
    <>
      <Overlay>
      <div className="order-cart-backdrop" role="presentation" onClick={onClose}>
        <section className="order-cart-sheet" role="dialog" aria-modal="true" aria-labelledby="cart-title" onClick={(event) => event.stopPropagation()}>
          <header>
            <div>
              <span>{labels.cart}</span>
              <h2 id="cart-title">{party?.name ?? "Cart"}</h2>
            </div>
            <button className="cart-close-button" type="button" onClick={onClose} aria-label="Close cart">×</button>
          </header>

          <div className="order-cart-lines">
            {items.length ? items.map((item) => {
              const available = stockBySku[item.sku] ?? 0;
              return (
                <article className="cart-line" key={item.sku}>
                  <div className="order-line-name">
                    <strong>{item.productName}</strong>
                    <span>
                      {money(item.rate)}/box · <b>{money(item.lineTotal)}</b>
                      {showStock ? <> · <em className={item.boxes > available ? "text-danger" : undefined}>{available} in van</em></> : null}
                    </span>
                  </div>
                  <Stepper value={item.boxes} max={enforceStock ? available : undefined} onChange={(value) => setQuantity(item.sku, value)} label={item.productName} />
                  <button className="order-cart-remove" type="button" onClick={() => setQuantity(item.sku, 0)}>Remove</button>
                </article>
              );
            }) : (
              <div className="order-cart-empty">
                <strong>Cart is empty</strong>
                <span>Add products, then come back here.</span>
              </div>
            )}
          </div>

          <footer>
            {message ? <span className="order-cart-message" role="alert">{message}</span> : null}
            {short ? <span className="order-cart-message" role="alert">Only {stockBySku[short.sku] ?? 0} boxes of {short.productName} in the van.</span> : null}
            <div className="order-cart-total">
              <span>Total · {totalBoxes} {totalBoxes === 1 ? "box" : "boxes"}</span>
              <strong>{money(total)}</strong>
            </div>
            {mode === "sale" ? (
              <button className="button primary" type="button" disabled={!items.length || Boolean(short) || busy} onClick={() => setIsPaymentOpen(true)}>
                Generate invoice
              </button>
            ) : (
              <button className="button primary" type="button" disabled={!items.length || busy} onClick={confirmOrder}>
                {busy ? "Saving…" : role === "MARKETING" ? "Send order to Back Office" : "Confirm order"}
              </button>
            )}
          </footer>
        </section>
      </div>
      </Overlay>
      {isPaymentOpen ? (
        <PaymentSheet total={total} partyName={party?.name ?? ""} busy={busy} confirmLabel={labels.generateInvoice} onClose={() => !busy && setIsPaymentOpen(false)} onConfirm={generateInvoice} />
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Screen 2: categories                                                */
/* ------------------------------------------------------------------ */

export function CategoryScreen({ mode, openCart = false }: { mode: FlowMode; openCart?: boolean }) {
  const { products, productCategoryTiles, isLoading } = useMasterData();
  const { showStock, stockBySku } = useVanStock(mode);
  const [isCartOpen, setIsCartOpen] = useState(openCart);

  const tiles = useMemo(() => {
    const withStock = productCategoryTiles.map((tile) => {
      const inCategory = products.filter((product) => productMatchesCategory(product, tile.id));
      const inStock = inCategory.filter((product) => (stockBySku[product.sku] ?? 0) > 0).length;
      return { ...tile, inStock };
    });
    // In the van, categories with nothing loaded go to the end.
    return showStock ? [...withStock].sort((a, b) => Number(b.inStock > 0) - Number(a.inStock > 0)) : withStock;
  }, [productCategoryTiles, products, showStock, stockBySku]);

  return (
    <div className="flow-screen">
      <PartyHeader mode={mode} />
      {!tiles.length ? (
        <div className="table-empty">{isLoading ? "Loading products…" : "Product list is empty."}</div>
      ) : (
        <div className="category-card-grid">
          {tiles.map((tile) => (
            <Link
              href={paths[mode].category(categorySlug(tile.id)) as Route}
              key={tile.id}
              className={`category-card category-${tile.tone} ${showStock && !tile.inStock ? "is-empty" : ""}`}
            >
              <strong>{tile.label}</strong>
              <small>{showStock ? (tile.inStock ? `${tile.inStock} of ${tile.count} in van` : "No stock") : `${tile.count} flavours`}</small>
            </Link>
          ))}
        </div>
      )}
      <CartBar mode={mode} onOpen={() => setIsCartOpen(true)} />
      {isCartOpen ? <CartSheet mode={mode} onClose={() => setIsCartOpen(false)} /> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Screen 3: products as cards                                         */
/* ------------------------------------------------------------------ */

export function ProductScreen({ mode, categoryId }: { mode: FlowMode; categoryId: string }) {
  const { products, productCategoryTiles, isLoading } = useMasterData();
  const { draft, setQuantity } = useCart(mode);
  const { showStock, enforceStock, stockBySku } = useVanStock(mode);
  const [query, setQuery] = useState("");
  const [isCartOpen, setIsCartOpen] = useState(false);
  const selectedCategory = productCategoryTiles.find((category) => category.id === categoryIdFromSlug(categoryId)) ?? productCategoryTiles[0];

  const visible = useMemo(() => {
    const search = query.trim().toLowerCase();
    const list = products.filter((product: ErpProduct) => {
      const inCategory = search ? true : productMatchesCategory(product, selectedCategory?.id ?? "ALL");
      return inCategory && (!search || [product.name, product.invoicePrintName, product.sku].some((value) => value.toLowerCase().includes(search)));
    });
    // Items that are not in the van are shown last, greyed out.
    return showStock ? [...list].sort((a, b) => Number((stockBySku[b.sku] ?? 0) > 0) - Number((stockBySku[a.sku] ?? 0) > 0)) : list;
  }, [products, query, selectedCategory?.id, showStock, stockBySku]);

  return (
    <div className="flow-screen">
      <PartyHeader mode={mode} />
      <nav className="product-category-nav" aria-label="Categories">
        {productCategoryTiles.map((category) => (
          <Link href={paths[mode].category(categorySlug(category.id)) as Route} key={category.id} className={category.id === selectedCategory?.id ? "active" : undefined}>
            {category.label}
          </Link>
        ))}
      </nav>
      <div className="flow-search">
        <Search size={18} aria-hidden="true" />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search all products" aria-label="Search products" />
        {query ? <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><X size={16} /></button> : null}
      </div>

      {!visible.length ? (
        <div className="table-empty">{isLoading ? "Loading products…" : "No products found."}</div>
      ) : (
        <div className="product-card-grid">
          {visible.map((product) => {
            const quantity = draft.quantities[product.sku] ?? 0;
            const available = stockBySku[product.sku] ?? 0;
            const noStock = showStock && available <= 0;
            const blocked = enforceStock && noStock;
            return (
              <article className={`product-card ${quantity > 0 ? "selected" : ""} ${noStock ? "no-stock" : ""}`} key={product.sku}>
                <div className="product-card-image">
                  <img src="/brand/chills-logo-invoice.png" alt="" aria-hidden="true" />
                  {noStock ? <span className="no-stock-label">No stock</span> : showStock ? <span className="stock-label">{available} in van</span> : null}
                </div>
                <strong className="product-card-name">{product.invoicePrintName}</strong>
                <span className="product-card-meta">{displayPackSize(product)} · <b>{money(product.defaultPricePerBox)}</b></span>
                <Stepper
                  value={quantity}
                  max={enforceStock ? available : undefined}
                  disabled={blocked && quantity === 0}
                  onChange={(value) => setQuantity(product.sku, value)}
                  label={product.invoicePrintName}
                />
              </article>
            );
          })}
        </div>
      )}
      <CartBar mode={mode} onOpen={() => setIsCartOpen(true)} />
      {isCartOpen ? <CartSheet mode={mode} onClose={() => setIsCartOpen(false)} /> : null}
    </div>
  );
}
