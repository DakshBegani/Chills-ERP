"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useActiveRole } from "@/components/AppProviders";
import { useErpStore } from "@/components/ErpStoreProvider";
import { copy } from "@/lib/content";
import { createOrderItem, DeliveryInvoiceDraft, recalculateOrder, storageKeys } from "@/lib/local-erp";
import { displayPackSize, productMatchesCategory } from "@/lib/products";
import { useMasterData } from "@/lib/use-master-data";

type ProductQuantityWorkspaceProps = {
  mode: "invoice" | "stock";
};

type QuantityMap = Record<string, number>;

function readDraft(): DeliveryInvoiceDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKeys.deliveryInvoiceDraft);
    return raw ? (JSON.parse(raw) as DeliveryInvoiceDraft) : null;
  } catch {
    return null;
  }
}

export function ProductQuantityWorkspace({ mode }: ProductQuantityWorkspaceProps) {
  const router = useRouter();
  const { activeDeliveryVehicleId } = useActiveRole();
  const { stock, setStock, isLoaded } = useErpStore();
  const { parties, products, productCategoryTiles, starterParty, isLoading: isMasterDataLoading } = useMasterData();
  const [category, setCategory] = useState("ALL");
  const [query, setQuery] = useState("");
  const stockForVehicle = useMemo(() => stock.filter((item) => item.vehicleId === activeDeliveryVehicleId), [activeDeliveryVehicleId, stock]);
  const [quantities, setQuantities] = useState<QuantityMap>(() => {
    if (mode === "stock") {
      return Object.fromEntries(stockForVehicle.map((item) => [item.sku, item.boxes]));
    }
    const draft = readDraft();
    return Object.fromEntries((draft?.items ?? []).map((item) => [item.sku, item.boxes]));
  });
  const stockBySku = useMemo(() => Object.fromEntries(stockForVehicle.map((item) => [item.sku, item.boxes])), [stockForVehicle]);

  useEffect(() => {
    if (!isLoaded || mode !== "stock") return;
    setQuantities(Object.fromEntries(stockForVehicle.map((item) => [item.sku, item.boxes])));
  }, [isLoaded, mode, stockForVehicle]);

  const filteredProducts = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return products.filter((product) => {
      const matchesCategory = productMatchesCategory(product, category);
      const matchesQuery = !normalizedQuery || [product.name, product.invoicePrintName, product.sku].some((value) => value.toLowerCase().includes(normalizedQuery));
      return matchesCategory && matchesQuery;
    });
  }, [category, products, query]);

  const estimatedItems = products.length
    ? Object.entries(quantities)
      .filter(([, boxes]) => boxes > 0)
      .map(([sku, boxes]) => createOrderItem(sku, boxes, products))
    : [];

  function updateQuantity(sku: string, nextValue: number) {
    setQuantities((current) => ({ ...current, [sku]: Math.max(0, nextValue || 0) }));
  }

  function save() {
    if (mode === "stock") {
      const nextForVehicle = Object.entries(quantities)
        .filter(([, boxes]) => boxes > 0)
        .map(([sku, boxes]) => ({
          vehicleId: activeDeliveryVehicleId,
          sku,
          boxes,
          updatedAt: new Date().toISOString()
        }));
      setStock([...stock.filter((item) => item.vehicleId !== activeDeliveryVehicleId), ...nextForVehicle]);
      router.push("/delivery/stock");
      return;
    }

    const draft = readDraft();
    const fallbackParty = draft?.partyNumber || "";
    const items = Object.entries(quantities)
      .filter(([, boxes]) => boxes > 0)
      .map(([sku, boxes]) => createOrderItem(sku, boxes, products));

    window.localStorage.setItem(
      storageKeys.deliveryInvoiceDraft,
      JSON.stringify({
        partyNumber: fallbackParty,
        vehicleId: activeDeliveryVehicleId,
        items
      } satisfies DeliveryInvoiceDraft)
    );
    router.push("/delivery/invoice/new");
  }

  const selectedCount = Object.values(quantities).filter((value) => value > 0).length;
  const totalBoxes = Object.values(quantities).reduce((sum, value) => sum + value, 0);
  const estimatedTotal = recalculateOrder(estimatedItems);
  const selectedCategory = productCategoryTiles.find((item) => item.id === category) ?? productCategoryTiles[0];

  if (!selectedCategory || !products.length) {
    return <div className="panel empty-state">{isMasterDataLoading ? copy.common.loading : "Product master is empty."}</div>;
  }

  return (
    <>
      <header className="detail-hero mobile-invoice-hero">
        <div>
          <button className="detail-back-link" onClick={() => router.back()}>{copy.common.back}</button>
          <p className="eyebrow">{mode === "stock" ? copy.delivery.stockEyebrow : copy.delivery.invoiceEyebrow}</p>
          <h1>{mode === "stock" ? copy.delivery.editStock : copy.delivery.addItems}</h1>
        </div>
        <div className="detail-hero-metrics">
          <span>{copy.orders.totalItems}<strong>{selectedCount}</strong></span>
          <span>{copy.orders.totalBoxes}<strong>{totalBoxes}</strong></span>
        </div>
      </header>

      <section className="product-picker-shell">
        <div className="category-tile-grid">
          {productCategoryTiles.map((item) => (
            <button
              key={item.id}
              className={`category-tile category-${item.tone} ${category === item.id ? "active" : ""}`}
              onClick={() => setCategory(item.id)}
            >
              <span>{item.label}</span>
              <small>{item.count} {copy.orders.totalItems.toLowerCase()}</small>
            </button>
          ))}
        </div>

        <div className="field product-search-field">
          <label>{selectedCategory.label}</label>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={copy.orders.searchProductPlaceholder} />
        </div>

        <div className="product-quantity-list">
          {filteredProducts.map((product) => {
            const quantity = quantities[product.sku] ?? 0;
            const availableStock = stockBySku[product.sku] ?? 0;
            return (
              <article className="product-quantity-row" key={product.sku}>
                <div>
                  <strong>{product.invoicePrintName}</strong>
                  <span>
                    {product.category} | {displayPackSize(product)} | ₹{product.defaultPricePerBox.toLocaleString("en-IN")}
                    {mode === "invoice" ? ` | Stock ${availableStock}` : ""}
                  </span>
                </div>
                <div className="quantity-stepper">
                  <button type="button" onClick={() => updateQuantity(product.sku, quantity - 1)} aria-label={copy.orders.decreaseBoxes}>−</button>
                  <input value={quantity} inputMode="numeric" onChange={(event) => updateQuantity(product.sku, Number(event.target.value))} />
                  <button type="button" onClick={() => updateQuantity(product.sku, quantity + 1)} aria-label={copy.orders.increaseBoxes}>+</button>
                </div>
                {mode === "invoice" && quantity > availableStock ? (
                  <small className="stock-warning">Only {availableStock} boxes loaded</small>
                ) : null}
                {mode === "invoice" ? (
                  <strong className="product-row-price">₹{createOrderItem(product.sku, quantity, products).lineTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
                ) : null}
              </article>
            );
          })}
        </div>
      </section>

      <div className="mobile-sticky-action">
        <div className="sticky-estimate">
          <span>{mode === "stock" ? copy.orders.totalBoxes : copy.orders.estimatedTotal}</span>
          <strong>{mode === "stock" ? totalBoxes : `₹${estimatedTotal.toLocaleString("en-IN")}`}</strong>
          <small>{selectedCount} {copy.orders.totalItems.toLowerCase()} | {totalBoxes} {copy.orders.totalBoxes.toLowerCase()}</small>
        </div>
        <button className="button primary glow" onClick={save}>{mode === "stock" ? copy.delivery.saveStock : copy.delivery.saveItems}</button>
      </div>
    </>
  );
}
