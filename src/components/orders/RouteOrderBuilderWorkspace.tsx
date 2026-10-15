"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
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
  primaryHref?: "/orders/new" | "/orders/new/items";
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
  const { parties, productCategoryTiles, isLoading } = useMasterData();
  const { role, activeDeliveryVehicleId, deliveryVehicles } = useActiveRole();
  const [partyNumber, setPartyNumber] = useState("");
  const [assignedVehicleId, setAssignedVehicleId] = useState(deliveryVehicles[0]?.id ?? activeDeliveryVehicleId);
  const [search, setSearch] = useState("");
  const [isPartySearchOpen, setIsPartySearchOpen] = useState(false);
  const [items, setItems] = useState<LocalOrderItem[]>([]);
  const isSalesDelivery = role === "SALES_DELIVERY";

  useEffect(() => {
    const draft = readOrderDraft();
    if (!draft) return;
    if (draft.partyNumber && draft.items?.length) setPartyNumber(draft.partyNumber);
    if (draft.vehicleId) setAssignedVehicleId(draft.vehicleId);
    setItems(draft.items ?? []);
  }, []);

  const partyOptions = useMemo(() => {
    return rankedPartyOptions(parties, search, 12);
  }, [parties, search]);

  const selectedParty = parties.find((party) => party.partyNumber === partyNumber);
  const effectiveVehicleId = isSalesDelivery ? activeDeliveryVehicleId : assignedVehicleId;
  const assignedVehicle = deliveryVehicles.find((vehicle) => vehicle.id === effectiveVehicleId) ?? deliveryVehicles[0];

  if (!assignedVehicle) {
    return <div className="panel empty-state">{isLoading ? copy.common.loading : "Delivery vehicle master is empty."}</div>;
  }

  function persistDraft(nextItems = items) {
    if (!selectedParty) return;
    writeOrderDraft({
      partyNumber: selectedParty.partyNumber,
      vehicleId: assignedVehicle.id,
      items: nextItems
    });
  }

  function selectParty(nextPartyNumber: string) {
    setPartyNumber(nextPartyNumber);
    setSearch("");
    setIsPartySearchOpen(false);
  }

  function openCategory(categoryId: string) {
    if (!selectedParty) return;
    persistDraft();
    router.push(`/orders/new/category/${categoryId}`);
  }

  return (
    <>
      <header className="detail-hero mobile-invoice-hero route-order-hero">
        <div>
          <Link className="detail-back-link" href="/orders">{copy.common.back}</Link>
          <p className="eyebrow">{copy.orders.newOrder}</p>
          <h1>{copy.orders.createPartyOrder}</h1>
          <p>Select party, then choose categories to add products into the bill.</p>
        </div>
      </header>

      <section className="route-order-shell">
        <div className="panel order-party-panel route-party-panel">
          <div className="route-party-head">
            <div>
              <p className="eyebrow">{copy.orders.partyDetails}</p>
              <h2>{selectedParty ? selectedParty.name : "No party selected"}</h2>
            </div>
            <span>{selectedParty ? selectedParty.routeCode : "Select"}</span>
          </div>
          <div className="route-party-selected">
            <span>{copy.orders.phone}: <strong>{selectedParty?.phone || copy.common.missing}</strong></span>
            <span>{copy.orders.vehicle}: <strong>{assignedVehicle.number}</strong></span>
          </div>
          <div className="field route-party-search">
            <label>{copy.orders.searchParty}</label>
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setIsPartySearchOpen(true);
              }}
              onFocus={() => setIsPartySearchOpen(true)}
              placeholder={copy.orders.searchPlaceholder}
            />
          </div>
          {isPartySearchOpen || search ? (
            <div className="route-party-results" aria-label={copy.orders.matchingParties}>
              {partyOptions.slice(0, 8).map((party) => (
                <button
                  type="button"
                  key={party.partyNumber}
                  className={party.partyNumber === partyNumber ? "active" : undefined}
                  onClick={() => selectParty(party.partyNumber)}
                >
                  <strong>{party.name}</strong>
                  <span>{party.partyNumber} · {party.routeCode || copy.common.missing} · {party.phone || copy.common.missing}</span>
                </button>
              ))}
            </div>
          ) : null}
          {!isSalesDelivery ? (
            <div className="field route-vehicle-field">
              <label>{copy.orders.vehicle}</label>
              <select value={assignedVehicleId} onChange={(event) => setAssignedVehicleId(event.target.value)}>
                {deliveryVehicles.map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>
                    {vehicle.number}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>

        <div className="route-section-heading">
          <p className="eyebrow">Choose Category</p>
          <h2>Pick an ice cream family</h2>
        </div>
        <div className="category-tile-grid route-category-grid">
          {productCategoryTiles.map((item) => (
            <button type="button" key={item.id} className={`category-tile category-${item.tone}`} onClick={() => openCategory(item.id)} disabled={!selectedParty}>
              <span>{item.label}</span>
              <small>{item.count} {copy.orders.totalItems.toLowerCase()}</small>
            </button>
          ))}
        </div>
      </section>

      <DraftStickySummary items={items} />
    </>
  );
}

export function RouteOrderCategoryWorkspace({ categoryId }: { categoryId: string }) {
  const router = useRouter();
  const { activeDeliveryVehicleId } = useActiveRole();
  const { products: masterProducts, productCategoryTiles, starterParty, isLoading } = useMasterData();
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<OrderDraft | null>(null);
  const [quantities, setQuantities] = useState<QuantityMap>({});

  useEffect(() => {
    const currentDraft = readOrderDraft() ?? { partyNumber: starterParty?.partyNumber ?? "", vehicleId: activeDeliveryVehicleId, items: [] };
    setDraft(currentDraft);
    setQuantities(mapItemsToQuantities(currentDraft.items ?? []));
  }, [activeDeliveryVehicleId, starterParty]);

  const selectedCategory = productCategoryTiles.find((category) => category.id === categoryId) ?? productCategoryTiles[0];
  const products = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return masterProducts.filter((product) => {
      const matchesCategory = productMatchesCategory(product, selectedCategory?.id ?? "ALL");
      const matchesQuery = !normalizedQuery || [product.name, product.invoicePrintName, product.sku].some((value) => value.toLowerCase().includes(normalizedQuery));
      return matchesCategory && matchesQuery;
    });
  }, [masterProducts, query, selectedCategory?.id]);

  const items = mapQuantitiesToItems(quantities, masterProducts);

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

  return (
    <>
      <header className="detail-hero mobile-invoice-hero route-order-hero">
        <div>
          <button className="detail-back-link" onClick={() => router.push("/orders/new")}>{copy.common.back}</button>
          <p className="eyebrow">Add Products</p>
          <h1>{selectedCategory.label}</h1>
          <p>Set box quantity. Added products stay in your bill while you move across categories.</p>
        </div>
        <Link className="button secondary" href="/orders/new/items">Added Items</Link>
      </header>

      <section className="route-order-shell product-picker-shell">
        <div className="field product-search-field">
          <label>{copy.orders.searchProduct}</label>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={copy.orders.searchProductPlaceholder} />
        </div>

        <div className="product-quantity-list">
          {products.map((product) => {
            const quantity = quantities[product.sku] ?? 0;
            return (
              <article className={`product-quantity-row ${quantity > 0 ? "selected" : ""}`} key={product.sku}>
                <div>
                  <strong>{product.invoicePrintName}</strong>
                  <span>{displayPackSize(product)} | ₹{product.defaultPricePerBox.toLocaleString("en-IN")} {copy.common.perBox}</span>
                </div>
                <div className="quantity-stepper">
                  <button type="button" onClick={() => updateQuantity(product.sku, quantity - 1)} aria-label={copy.orders.decreaseBoxes}>−</button>
                  <input value={quantity} inputMode="numeric" onChange={(event) => updateQuantity(product.sku, Number(event.target.value))} />
                  <button type="button" onClick={() => updateQuantity(product.sku, quantity + 1)} aria-label={copy.orders.increaseBoxes}>+</button>
                </div>
                <strong className="product-row-price">₹{createOrderItem(product.sku, quantity, masterProducts).lineTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
              </article>
            );
          })}
        </div>
      </section>

      <DraftStickySummary items={items} primaryHref="/orders/new" primaryLabel="Choose More" />
    </>
  );
}

export function RouteOrderAddedItemsWorkspace() {
  const router = useRouter();
  const { parties, starterParty, isLoading } = useMasterData();
  const { role, activeDeliveryVehicleId, deliveryVehicles } = useActiveRole();
  const { orders, saveOrder } = useErpStore();
  const [draft, setDraft] = useState<OrderDraft | null>(null);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [message, setMessage] = useState("");
  const isSalesDelivery = role === "SALES_DELIVERY";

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
      router.push(`/orders/${savedOrder.id}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not finalize this order. Please try again.");
      setIsFinalizing(false);
    }
  }

  return (
    <>
      <header className="detail-hero mobile-invoice-hero route-order-hero">
        <div>
          <button className="detail-back-link" onClick={() => router.push("/orders/new")}>{copy.common.back}</button>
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
            <Link className="button secondary" href="/orders/new">Add More</Link>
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
