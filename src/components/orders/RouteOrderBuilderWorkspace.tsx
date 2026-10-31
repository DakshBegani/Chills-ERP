"use client";

import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { Camera, Search, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useActiveRole } from "@/components/AppProviders";
import { useErpStore } from "@/components/ErpStoreProvider";
import { copy } from "@/lib/content";
import { createId } from "@/lib/id";
import {
  LocalOrder,
  LocalOrderItem,
  OrderDraft,
  createOrderItem,
  makeNextOrderNumber,
  recalculateOrder,
  storageKeys
} from "@/lib/local-erp";
import { deliveryUserForVehicle } from "@/lib/operations";
import { rankedPartyOptions } from "@/lib/party-search";
import { displayPackSize, productMatchesCategory } from "@/lib/products";
import { useMasterData } from "@/lib/use-master-data";

type QuantityMap = Record<string, number>;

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
    // Plain party codes and chills:party: codes are supported for the initial rollout.
  }

  return rawValue.replace(/^chills:(?:party|counter):/i, "").trim();
}

function categorySlug(categoryId: string) {
  return categoryId.toLowerCase().replaceAll("_", "-");
}

function categoryIdFromSlug(slug: string) {
  return slug.toUpperCase().replaceAll("-", "_");
}

function readOrderDraft(): OrderDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKeys.orderDraft);
    return raw ? (JSON.parse(raw) as OrderDraft) : null;
  } catch {
    return null;
  }
}

function writeOrderDraft(draft: OrderDraft) {
  window.localStorage.setItem(storageKeys.orderDraft, JSON.stringify(draft));
}

function clearOrderDraft() {
  window.localStorage.removeItem(storageKeys.orderDraft);
}

async function waitForOrder(orderId: string) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const response = await fetch(`/api/local/orders/${encodeURIComponent(orderId)}`, { cache: "no-store" });
    if (response.ok) return;
    await new Promise((resolve) => window.setTimeout(resolve, 600));
  }

  throw new Error("Order saved, but it is still loading. Open Orders in a moment to view it.");
}

function mapItemsToQuantities(items: LocalOrderItem[]): QuantityMap {
  return Object.fromEntries(items.map((item) => [item.sku, item.boxes]));
}

function mapQuantitiesToItems(quantities: QuantityMap, products = [] as Parameters<typeof createOrderItem>[2]) {
  if (!products.length) return [];
  return Object.entries(quantities)
    .filter(([, boxes]) => boxes > 0)
    .map(([sku, boxes]) => createOrderItem(sku, boxes, products));
}

function useDraftTotals(items: LocalOrderItem[]) {
  const selectedCount = items.length;
  const totalBoxes = items.reduce((total, item) => total + item.boxes, 0);
  const estimatedTotal = recalculateOrder(items);
  return { selectedCount, totalBoxes, estimatedTotal };
}

function DraftStickySummary({
  items,
  primaryHref,
  primaryLabel
}: {
  items: LocalOrderItem[];
  primaryHref?: "/orders/new" | "/orders/new/items" | "/items";
  primaryLabel?: string;
}) {
  const { selectedCount, totalBoxes, estimatedTotal } = useDraftTotals(items);

  return (
    <div className="mobile-sticky-action route-order-sticky">
      <Link className="sticky-estimate added-items-link" href="/orders/new/items">
        <span>Added Items</span>
        <strong>₹{estimatedTotal.toLocaleString("en-IN")}</strong>
        <small>{selectedCount} {copy.orders.totalItems.toLowerCase()} | {totalBoxes} {copy.orders.totalBoxes.toLowerCase()}</small>
      </Link>
      {primaryHref && primaryLabel ? (
        <Link className="button primary glow" href={primaryHref}>
          {primaryLabel}
        </Link>
      ) : null}
    </div>
  );
}

export function RouteOrderStartWorkspace() {
  const router = useRouter();
  const { parties, isLoading } = useMasterData();
  const { role, activeDeliveryVehicleId, deliveryVehicles } = useActiveRole();
  const [partyNumber, setPartyNumber] = useState("");
  const [assignedVehicleId, setAssignedVehicleId] = useState(deliveryVehicles[0]?.id ?? activeDeliveryVehicleId);
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<LocalOrderItem[]>([]);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerMessage, setScannerMessage] = useState("");
  const scannerId = `counter-scanner-${useId().replaceAll(":", "")}`;
  const scannerRef = useRef<import("html5-qrcode").Html5Qrcode | null>(null);
  const isVehicleLocked = role === "DELIVERY" || role === "MARKETING";

  useEffect(() => {
    const draft = readOrderDraft();
    if (!draft) return;
    if (draft.partyNumber) setPartyNumber(draft.partyNumber);
    if (draft.vehicleId) setAssignedVehicleId(draft.vehicleId);
    setItems(draft.items ?? []);
  }, []);

  const partyOptions = useMemo(() => {
    return rankedPartyOptions(parties, search, 12);
  }, [parties, search]);

  const effectiveVehicleId = isVehicleLocked ? activeDeliveryVehicleId : assignedVehicleId;
  const assignedVehicle = deliveryVehicles.find((vehicle) => vehicle.id === effectiveVehicleId) ?? deliveryVehicles[0];

  if (!assignedVehicle) {
    return <div className="panel empty-state">{isLoading ? copy.common.loading : "Delivery vehicle master is empty."}</div>;
  }

  function selectParty(nextPartyNumber: string) {
    const nextParty = parties.find((party) => party.partyNumber === nextPartyNumber);
    if (!nextParty) return;
    setPartyNumber(nextPartyNumber);
    setSearch("");
    writeOrderDraft({
      partyNumber: nextParty.partyNumber,
      vehicleId: assignedVehicle.id,
      items
    });
    router.push("/items");
  }

  function selectScannedParty(decodedText: string) {
    const scannedPartyNumber = partyNumberFromQr(decodedText);
    const matchedParty = parties.find(
      (party) => party.isActive && party.partyNumber.toLowerCase() === scannedPartyNumber.toLowerCase()
    );

    if (!matchedParty) {
      setScannerMessage("This QR does not match an active party. Use party search below.");
      return;
    }

    setScannerMessage(`Counter found: ${matchedParty.name}`);
    void scannerRef.current?.stop().catch(() => undefined).finally(() => {
      scannerRef.current?.clear();
      scannerRef.current = null;
      setIsScannerOpen(false);
      selectParty(matchedParty.partyNumber);
    });
  }

  useEffect(() => {
    if (!isScannerOpen) return;
    let cancelled = false;

    async function startScanner() {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (cancelled) return;
        const scanner = new Html5Qrcode(scannerId, false);
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 230, height: 230 }, aspectRatio: 1 },
          selectScannedParty,
          () => undefined
        );
      } catch (error) {
        if (!cancelled) {
          setScannerMessage(error instanceof Error ? "Camera could not start. Allow camera access or use party search." : "Camera is unavailable. Use party search.");
        }
      }
    }

    void startScanner();
    return () => {
      cancelled = true;
      const scanner = scannerRef.current;
      scannerRef.current = null;
      if (scanner?.isScanning) void scanner.stop().catch(() => undefined).finally(() => scanner.clear());
      else scanner?.clear();
    };
  }, [isScannerOpen, scannerId, parties]);

  return (
    <>
      <header className="detail-hero mobile-invoice-hero route-order-hero party-select-hero">
        <div>
          <Link className="detail-back-link" href="/orders">{copy.common.back}</Link>
          <h1>{copy.orders.createPartyOrder}</h1>
        </div>
      </header>

      <section className="route-order-shell">
        <div className="panel order-party-panel route-party-panel party-selection-panel">
          <button type="button" className="counter-scan-action" onClick={() => {
            setScannerMessage("");
            setIsScannerOpen(true);
          }}>
            <span><Camera size={22} aria-hidden="true" /></span>
            <strong>Scan counter QR</strong>
            <small>Point the camera at the sticker on the ice cream machine</small>
          </button>

          <div className="party-picker-divider"><span>or search party</span></div>

          <div className="field route-party-search">
            <label>{copy.orders.searchParty}</label>
            <div className="party-search-input">
              <Search size={17} aria-hidden="true" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Party name, code or phone"
              />
            </div>
          </div>
          <div className="route-party-results" aria-label={copy.orders.matchingParties}>
            {partyOptions.slice(0, 12).map((party) => (
              <button
                type="button"
                key={party.partyNumber}
                className={party.partyNumber === partyNumber ? "active" : undefined}
                onClick={() => selectParty(party.partyNumber)}
              >
                <strong>{party.name}</strong>
                <span>{party.routeCode || copy.common.missing} · {party.phone || copy.common.missing}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {isScannerOpen ? (
        <div className="scanner-backdrop" role="dialog" aria-modal="true" aria-label="Scan counter QR">
          <div className="scanner-sheet">
            <div className="scanner-sheet-toolbar">
              <div><strong>Scan counter QR</strong><small>The counter will be confirmed before order entry.</small></div>
              <button type="button" className="icon-button" onClick={() => setIsScannerOpen(false)} aria-label="Close scanner"><X size={20} /></button>
            </div>
            <div id={scannerId} className="counter-qr-reader" />
            {scannerMessage ? <p className="scanner-message">{scannerMessage}</p> : null}
            <button type="button" className="button secondary scanner-search-fallback" onClick={() => setIsScannerOpen(false)}>Use party search</button>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function RouteOrderItemsWorkspace() {
  const router = useRouter();
  const { productCategoryTiles, isLoading } = useMasterData();

  useEffect(() => {
    const draft = readOrderDraft();
    if (!draft?.partyNumber) router.replace("/orders/new");
  }, [router]);

  if (!productCategoryTiles.length) {
    return <div className="panel empty-state">{isLoading ? copy.common.loading : "Product category master is empty."}</div>;
  }

  return (
    <>
      <header className="detail-hero mobile-invoice-hero route-order-hero item-category-hero">
        <div>
          <Link className="detail-back-link" href="/orders/new">{copy.common.back}</Link>
          <h1>Choose items</h1>
        </div>
      </header>

      <section className="route-order-shell item-category-shell">
        <div className="category-tile-grid route-category-grid">
          {productCategoryTiles.map((item) => (
            <Link href={`/items/${categorySlug(item.id)}` as Route} key={item.id} className={`category-tile category-${item.tone}`}>
              <span>{item.label}</span>
              <small>{item.count} flavours</small>
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}

export function RouteOrderCategoryWorkspace({ categoryId }: { categoryId: string }) {
  const router = useRouter();
  const { role, session, activeDeliveryVehicleId, deliveryVehicles } = useActiveRole();
  const { orders, saveOrder } = useErpStore();
  const { parties, products: masterProducts, productCategoryTiles, starterParty, isLoading } = useMasterData();
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<OrderDraft | null>(null);
  const [quantities, setQuantities] = useState<QuantityMap>({});
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [message, setMessage] = useState("");
  const isSalesDelivery = role === "DELIVERY";

  useEffect(() => {
    const currentDraft = readOrderDraft() ?? { partyNumber: starterParty?.partyNumber ?? "", vehicleId: activeDeliveryVehicleId, items: [] };
    setDraft(currentDraft);
    setQuantities(mapItemsToQuantities(currentDraft.items ?? []));
  }, [activeDeliveryVehicleId, starterParty]);

  const selectedCategory = productCategoryTiles.find((category) => category.id === categoryIdFromSlug(categoryId)) ?? productCategoryTiles[0];
  const products = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return masterProducts.filter((product) => {
      const matchesCategory = productMatchesCategory(product, selectedCategory?.id ?? "ALL");
      const matchesQuery = !normalizedQuery || [product.name, product.invoicePrintName, product.sku].some((value) => value.toLowerCase().includes(normalizedQuery));
      return matchesCategory && matchesQuery;
    });
  }, [masterProducts, query, selectedCategory?.id]);

  const items = mapQuantitiesToItems(quantities, masterProducts);
  const { selectedCount, totalBoxes, estimatedTotal } = useDraftTotals(items);
  const party = parties.find((item) => item.partyNumber === draft?.partyNumber) ?? starterParty;
  const effectiveVehicleId = isSalesDelivery ? activeDeliveryVehicleId : draft?.vehicleId ?? deliveryVehicles[0]?.id;
  const vehicle = deliveryVehicles.find((item) => item.id === effectiveVehicleId) ?? deliveryVehicles[0];
  const deliveryPerson = vehicle ? deliveryUserForVehicle(vehicle.id, vehicle) : null;

  if (!selectedCategory) {
    return <div className="panel empty-state">{isLoading ? copy.common.loading : "Product category master is empty."}</div>;
  }

  function updateQuantity(sku: string, nextValue: number) {
    const nextQuantities = { ...quantities, [sku]: Math.max(0, nextValue || 0) };
    setQuantities(nextQuantities);
    const nextItems = mapQuantitiesToItems(nextQuantities, masterProducts);
    if (draft) {
      const nextDraft = { ...draft, items: nextItems };
      setDraft(nextDraft);
      writeOrderDraft(nextDraft);
    }
  }

  async function finalizeOrder() {
    if (!draft || !items.length || !party || !vehicle || !deliveryPerson || isFinalizing) return;

    setIsFinalizing(true);
    setMessage("Saving order...");

    const nextOrder: LocalOrder = {
      id: createId("order"),
      orderNumber: makeNextOrderNumber(orders),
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
      assignedVehicleId: vehicle.id,
      assignedVehicleNumber: vehicle.number,
      status: "CONFIRMED",
      createdAt: new Date().toISOString(),
      items,
      totalAmount: estimatedTotal
    };

    try {
      const savedOrder = await saveOrder(nextOrder);
      await waitForOrder(savedOrder.id);
      clearOrderDraft();
      router.push(`/order-details/${savedOrder.id}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not confirm this order. Please try again.");
      setIsFinalizing(false);
    }
  }

  return (
    <>
      <header className="detail-hero mobile-invoice-hero route-order-hero product-category-hero">
        <div>
          <button className="detail-back-link" onClick={() => router.push("/items")}>{copy.common.back}</button>
          <h1>{selectedCategory.label}</h1>
        </div>
      </header>

      <section className="route-order-shell product-picker-shell">
        <nav className="product-category-nav" aria-label="Product categories">
          {productCategoryTiles.map((category) => (
            <Link
              href={`/items/${categorySlug(category.id)}` as Route}
              key={category.id}
              className={category.id === selectedCategory.id ? "active" : undefined}
            >
              {category.label}
            </Link>
          ))}
        </nav>

        <div className="product-search-field compact-product-search">
          <Search size={17} aria-hidden="true" />
          <input aria-label="Search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search" />
        </div>

        <div className="product-catalog-grid">
          {products.map((product) => {
            const quantity = quantities[product.sku] ?? 0;
            return (
              <article className={`product-catalog-card ${quantity > 0 ? "selected" : ""}`} key={product.sku}>
                <div className="product-placeholder-image">
                  <img src="/brand/chills-logo.png" alt="" aria-hidden="true" />
                </div>
                <div className="product-catalog-copy">
                  <strong className="product-catalog-name">{product.invoicePrintName}</strong>
                  <span className="product-catalog-meta">
                    <span>{displayPackSize(product)}</span>
                    <strong>₹{product.defaultPricePerBox.toLocaleString("en-IN")}</strong>
                  </span>
                </div>
                <div className="quantity-stepper product-card-stepper">
                  <button type="button" onClick={() => updateQuantity(product.sku, quantity - 1)} aria-label={copy.orders.decreaseBoxes}>−</button>
                  <input value={quantity} inputMode="numeric" onChange={(event) => updateQuantity(product.sku, Number(event.target.value))} />
                  <button type="button" onClick={() => updateQuantity(product.sku, quantity + 1)} aria-label={copy.orders.increaseBoxes}>+</button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <div className="shop-cart-bar">
        <div>
          <span>{totalBoxes} {totalBoxes === 1 ? "box" : "boxes"} · {selectedCount} {selectedCount === 1 ? "item" : "items"}</span>
          <strong>₹{estimatedTotal.toLocaleString("en-IN")}</strong>
        </div>
        <button className="button primary glow" type="button" onClick={() => setIsCartOpen(true)}>
          View order
        </button>
      </div>

      {isCartOpen ? (
        <div className="order-cart-backdrop" role="presentation" onClick={() => setIsCartOpen(false)}>
          <section className="order-cart-sheet" role="dialog" aria-modal="true" aria-labelledby="order-cart-title" onClick={(event) => event.stopPropagation()}>
            <header>
              <div>
                <span>Your order</span>
                <h2 id="order-cart-title">{party?.name ?? "Order cart"}</h2>
              </div>
              <button className="cart-close-button" type="button" onClick={() => setIsCartOpen(false)} aria-label="Close order cart">×</button>
            </header>

            <div className="order-cart-lines">
              {items.length ? items.map((item) => (
                <article className="order-cart-line" key={item.sku}>
                  <div className="order-cart-product">
                    <strong>{item.productName}</strong>
                    <span>{item.unitsPerBox} {copy.common.perBox} · ₹{item.rate.toLocaleString("en-IN")}</span>
                  </div>
                  <div className="quantity-stepper cart-line-stepper">
                    <button type="button" onClick={() => updateQuantity(item.sku, item.boxes - 1)} aria-label={`Decrease ${item.productName}`}>−</button>
                    <input value={item.boxes} inputMode="numeric" onChange={(event) => updateQuantity(item.sku, Number(event.target.value))} aria-label={`${item.productName} boxes`} />
                    <button type="button" onClick={() => updateQuantity(item.sku, item.boxes + 1)} aria-label={`Increase ${item.productName}`}>+</button>
                  </div>
                  <strong className="order-cart-line-total">₹{item.lineTotal.toLocaleString("en-IN")}</strong>
                  <button className="order-cart-remove" type="button" onClick={() => updateQuantity(item.sku, 0)}>Remove</button>
                </article>
              )) : (
                <div className="order-cart-empty">
                  <strong>Your order is empty</strong>
                  <span>Add products, then return here to confirm.</span>
                </div>
              )}
            </div>

            <footer>
              {message ? <span className="order-cart-message">{message}</span> : null}
              <div className="order-cart-total">
                <span>Total · {totalBoxes} {totalBoxes === 1 ? "box" : "boxes"}</span>
                <strong>₹{estimatedTotal.toLocaleString("en-IN")}</strong>
              </div>
              <button
                className="button primary glow"
                type="button"
                onClick={finalizeOrder}
                disabled={!items.length || !party || !vehicle || !deliveryPerson || isFinalizing}
              >
                {isFinalizing ? "Confirming..." : role === "MARKETING" ? "Confirm & send to Back Office" : "Confirm order"}
              </button>
            </footer>
          </section>
        </div>
      ) : null}
    </>
  );
}

export function RouteOrderAddedItemsWorkspace() {
  const router = useRouter();
  const { parties, starterParty, isLoading } = useMasterData();
  const { role, session, activeDeliveryVehicleId, deliveryVehicles } = useActiveRole();
  const { orders, saveOrder } = useErpStore();
  const [draft, setDraft] = useState<OrderDraft | null>(null);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [message, setMessage] = useState("");
  const isSalesDelivery = role === "DELIVERY";

  useEffect(() => {
    const currentDraft = readOrderDraft();
    setDraft(currentDraft);
  }, []);

  const items = draft?.items ?? [];
  const { selectedCount, totalBoxes, estimatedTotal } = useDraftTotals(items);
  const party = parties.find((item) => item.partyNumber === draft?.partyNumber) ?? starterParty;
  const effectiveVehicleId = isSalesDelivery ? activeDeliveryVehicleId : draft?.vehicleId ?? deliveryVehicles[0]?.id;
  const vehicle = deliveryVehicles.find((item) => item.id === effectiveVehicleId) ?? deliveryVehicles[0];
  const deliveryPerson = vehicle ? deliveryUserForVehicle(vehicle.id, vehicle) : null;

  if (!party || !vehicle || !deliveryPerson) {
    return <div className="panel empty-state">{isLoading ? copy.common.loading : "Order draft is missing party or vehicle details."}</div>;
  }

  function removeItem(sku: string) {
    if (!draft) return;
    const nextDraft = { ...draft, items: draft.items.filter((item) => item.sku !== sku) };
    setDraft(nextDraft);
    writeOrderDraft(nextDraft);
  }

  async function finalizeOrder() {
    if (!draft || !items.length || isFinalizing) return;
    if (!party) return;
    if (!vehicle || !deliveryPerson) return;

    setIsFinalizing(true);
    setMessage("Saving order...");

    const nextOrder: LocalOrder = {
      id: createId("order"),
      orderNumber: makeNextOrderNumber(orders),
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
      assignedVehicleId: vehicle.id,
      assignedVehicleNumber: vehicle.number,
      status: "CONFIRMED",
      createdAt: new Date().toISOString(),
      items,
      totalAmount: recalculateOrder(items)
    };

    try {
      const savedOrder = await saveOrder(nextOrder);
      await waitForOrder(savedOrder.id);
      clearOrderDraft();
      router.push(`/order-details/${savedOrder.id}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not finalize this order. Please try again.");
      setIsFinalizing(false);
    }
  }

  return (
    <>
      <header className="detail-hero mobile-invoice-hero route-order-hero">
        <div>
          <button className="detail-back-link" onClick={() => router.push("/items")}>{copy.common.back}</button>
          <p className="eyebrow">Added Items</p>
          <h1>Review bill</h1>
          <p>{party.name} · {vehicle.number}</p>
        </div>
        <div className="detail-hero-metrics review-hero-metrics">
          <span>{copy.orders.totalItems}<strong>{selectedCount}</strong></span>
          <span>{copy.orders.totalBoxes}<strong>{totalBoxes}</strong></span>
          <span>{copy.orders.estimatedTotal}<strong>₹{estimatedTotal.toLocaleString("en-IN")}</strong></span>
        </div>
      </header>

      <section className="route-order-shell">
        {message ? <div className="detail-toast">{message}</div> : null}
        <div className="panel added-items-panel">
          <div className="section-toolbar">
            <div>
              <p className="eyebrow">Bill items</p>
              <h2>{items.length ? `${items.length} selected` : "No items yet"}</h2>
            </div>
            <Link className="button secondary" href="/items">Add More</Link>
          </div>

          {items.length ? (
            <div className="added-items-list">
              {items.map((item) => (
                <article className="added-item-row" key={item.sku}>
                  <div>
                    <strong>{item.productName}</strong>
                    <span>{item.unitsPerBox} {copy.common.perBox} · ₹{item.rate.toLocaleString("en-IN")}</span>
                  </div>
                  <strong>{item.boxes} boxes</strong>
                  <strong>₹{item.lineTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
                  <button className="icon-button danger-button" onClick={() => removeItem(item.sku)} aria-label={copy.orders.removeLine}>×</button>
                </article>
              ))}
            </div>
          ) : (
            <p className="empty-state">{copy.delivery.emptyDraft}</p>
          )}
        </div>
      </section>

      <div className="mobile-sticky-action route-order-sticky">
        <div className="sticky-estimate">
          <span>{copy.orders.estimatedTotal}</span>
          <strong>₹{estimatedTotal.toLocaleString("en-IN")}</strong>
          <small>{selectedCount} {copy.orders.totalItems.toLowerCase()} | {totalBoxes} {copy.orders.totalBoxes.toLowerCase()}</small>
        </div>
        <button className="button primary glow" onClick={finalizeOrder} disabled={!items.length || isFinalizing}>
          {isFinalizing ? "Finalizing..." : "Finalize Order"}
        </button>
      </div>
    </>
  );
}
