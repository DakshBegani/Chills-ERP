"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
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

type StockDraft = {
  vehicleId: string;
  quantities: QuantityMap;
};

function categorySlug(categoryId: string) {
  return categoryId.toLowerCase().replaceAll("_", "-");
}

function categoryIdFromSlug(slug: string) {
  return slug.toUpperCase().replaceAll("-", "_");
}

function readStockDraft(vehicleId: string): QuantityMap | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKeys.deliveryStockDraft);
    if (!raw) return null;
    const draft = JSON.parse(raw) as StockDraft;
    return draft.vehicleId === vehicleId ? draft.quantities : null;
  } catch {
    return null;
  }
}

function writeStockDraft(vehicleId: string, quantities: QuantityMap) {
  window.localStorage.setItem(storageKeys.deliveryStockDraft, JSON.stringify({ vehicleId, quantities } satisfies StockDraft));
}

function clearStockDraft() {
  window.localStorage.removeItem(storageKeys.deliveryStockDraft);
}

function readDraft(): DeliveryInvoiceDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKeys.deliveryInvoiceDraft);
    return raw ? (JSON.parse(raw) as DeliveryInvoiceDraft) : null;
  } catch {
    return null;
  }
}

function useStockDraftQuantities() {
  const { activeDeliveryVehicleId } = useActiveRole();
  const { stock, isLoaded } = useErpStore();
  const stockForVehicle = useMemo(
    () => stock.filter((item) => item.vehicleId === activeDeliveryVehicleId),
    [activeDeliveryVehicleId, stock]
  );
  const [quantities, setQuantities] = useState<QuantityMap>({});
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    if (!isLoaded) return;
    const savedDraft = readStockDraft(activeDeliveryVehicleId);
    const nextQuantities = savedDraft ?? Object.fromEntries(stockForVehicle.map((item) => [item.sku, item.boxes]));
    setQuantities(nextQuantities);
    writeStockDraft(activeDeliveryVehicleId, nextQuantities);
    setIsReady(true);
  }, [activeDeliveryVehicleId, isLoaded, stockForVehicle]);

  function updateQuantity(sku: string, nextValue: number) {
    setQuantities((current) => {
      const next = { ...current, [sku]: Math.max(0, nextValue || 0) };
      writeStockDraft(activeDeliveryVehicleId, next);
      return next;
    });
  }

  return { activeDeliveryVehicleId, quantities, updateQuantity, isReady };
}

function StockCategoryPickerWorkspace() {
  const { productCategoryTiles, isLoading } = useMasterData();
  const { quantities, isReady } = useStockDraftQuantities();
  const visibleCategories = productCategoryTiles.filter((item) => item.id !== "ALL");
  const selectedCount = Object.values(quantities).filter((value) => value > 0).length;
  const totalBoxes = Object.values(quantities).reduce((sum, value) => sum + value, 0);

  if (!visibleCategories.length || !isReady) {
    return <div className="panel empty-state">{isLoading || !isReady ? copy.common.loading : "Product category master is empty."}</div>;
  }

  return (
    <>
      <header className="detail-hero mobile-invoice-hero route-order-hero item-category-hero">
        <div>
          <Link className="detail-back-link" href="/delivery/stock">{copy.common.back}</Link>
          <h1>{copy.delivery.editStock}</h1>
        </div>
      </header>

      <section className="route-order-shell item-category-shell">
        <div className="category-tile-grid route-category-grid">
          {visibleCategories.map((item) => (
            <Link
              href={`/delivery/stock/edit/${categorySlug(item.id)}` as Route}
              key={item.id}
              className={`category-tile category-${item.tone}`}
            >
              <span>{item.label}</span>
              <small>{item.count} flavours</small>
            </Link>
          ))}
        </div>
      </section>

      <div className="shop-cart-bar stock-cart-bar">
        <div>
          <span>Vehicle stock</span>
          <strong>{totalBoxes} boxes · {selectedCount} items</strong>
        </div>
        <Link className="button primary glow" href={`/delivery/stock/edit/${categorySlug(visibleCategories[0].id)}` as Route}>
          View stock
        </Link>
      </div>
    </>
  );
}

export function StockCategoryWorkspace({ categoryId }: { categoryId: string }) {
  const router = useRouter();
  const { stock, saveStock } = useErpStore();
  const { products, productCategoryTiles, isLoading } = useMasterData();
  const { activeDeliveryVehicleId, quantities, updateQuantity, isReady } = useStockDraftQuantities();
  const [query, setQuery] = useState("");
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState("");
  const visibleCategories = productCategoryTiles.filter((item) => item.id !== "ALL");
  const selectedCategory = visibleCategories.find((item) => item.id === categoryIdFromSlug(categoryId));
  const filteredProducts = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return products.filter((product) => {
      const matchesCategory = productMatchesCategory(product, selectedCategory?.id ?? "");
      const matchesQuery = !normalizedQuery || [product.name, product.invoicePrintName, product.sku]
        .some((value) => value.toLowerCase().includes(normalizedQuery));
      return matchesCategory && matchesQuery;
    });
  }, [products, query, selectedCategory?.id]);
  const selectedProducts = products.filter((product) => (quantities[product.sku] ?? 0) > 0);
  const selectedCount = selectedProducts.length;
  const totalBoxes = selectedProducts.reduce((sum, product) => sum + (quantities[product.sku] ?? 0), 0);

  useEffect(() => {
    if (isReady && !selectedCategory && visibleCategories[0]) {
      router.replace(`/delivery/stock/edit/${categorySlug(visibleCategories[0].id)}`);
    }
  }, [isReady, router, selectedCategory, visibleCategories]);

  async function save() {
    if (isSaving) return;
    setIsSaving(true);
    setMessage("Saving stock...");
    const nextForVehicle = Object.entries(quantities)
      .filter(([, boxes]) => boxes > 0)
      .map(([sku, boxes]) => ({ vehicleId: activeDeliveryVehicleId, sku, boxes, updatedAt: new Date().toISOString() }));
    try {
      await saveStock([...stock.filter((item) => item.vehicleId !== activeDeliveryVehicleId), ...nextForVehicle]);
      clearStockDraft();
      router.push("/delivery/stock");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save stock. Please try again.");
      setIsSaving(false);
    }
  }

  if (!selectedCategory || !isReady) {
    return <div className="panel empty-state">{isLoading || !isReady ? copy.common.loading : "Product category master is empty."}</div>;
  }

  return (
    <>
      <section className="route-order-shell product-picker-shell stock-category-page">
        <nav className="product-category-nav" aria-label="Product categories">
          {visibleCategories.map((category) => (
            <Link
              href={`/delivery/stock/edit/${categorySlug(category.id)}` as Route}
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
          {filteredProducts.map((product) => {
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

      <div className="shop-cart-bar stock-cart-bar">
        <div>
          <span>Vehicle stock</span>
          <strong>{totalBoxes} boxes · {selectedCount} items</strong>
        </div>
        <button className="button primary glow" type="button" onClick={() => setIsCartOpen(true)}>View stock</button>
      </div>

      {isCartOpen ? (
        <div className="order-cart-backdrop" role="presentation" onClick={() => setIsCartOpen(false)}>
          <section className="order-cart-sheet" role="dialog" aria-modal="true" aria-labelledby="stock-cart-title" onClick={(event) => event.stopPropagation()}>
            <header>
              <div><span>Current selection</span><h2 id="stock-cart-title">Vehicle stock</h2></div>
              <button className="cart-close-button" type="button" onClick={() => setIsCartOpen(false)} aria-label="Close stock review">×</button>
            </header>
            <div className="order-cart-lines">
              {selectedProducts.length ? selectedProducts.map((product) => {
                const quantity = quantities[product.sku] ?? 0;
                return (
                  <article className="order-cart-line" key={product.sku}>
                    <div className="order-cart-product"><strong>{product.invoicePrintName}</strong><span>{displayPackSize(product)}</span></div>
                    <div className="quantity-stepper cart-line-stepper">
                      <button type="button" onClick={() => updateQuantity(product.sku, quantity - 1)}>−</button>
                      <input value={quantity} inputMode="numeric" onChange={(event) => updateQuantity(product.sku, Number(event.target.value))} />
                      <button type="button" onClick={() => updateQuantity(product.sku, quantity + 1)}>+</button>
                    </div>
                    <button className="order-cart-remove" type="button" onClick={() => updateQuantity(product.sku, 0)}>Remove</button>
                  </article>
                );
              }) : <div className="order-cart-empty"><strong>No stock selected</strong><span>Add products, then return here to save.</span></div>}
            </div>
            <footer>
              {message ? <span className="order-cart-message">{message}</span> : null}
              <div className="order-cart-total"><span>Total stock</span><strong>{totalBoxes} boxes</strong></div>
              <button className="button primary glow" type="button" onClick={save} disabled={isSaving}>
                {isSaving ? "Saving..." : copy.delivery.saveStock}
              </button>
            </footer>
          </section>
        </div>
      ) : null}
    </>
  );
}

function LegacyProductQuantityWorkspace({ mode }: ProductQuantityWorkspaceProps) {
  const router = useRouter();
  const { activeDeliveryVehicleId } = useActiveRole();
  const { stock, setStock, isLoaded } = useErpStore();
  const { parties, products, productCategoryTiles, starterParty, isLoading: isMasterDataLoading } = useMasterData();
  const [category, setCategory] = useState(mode === "stock" ? "" : "ALL");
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
  const visibleCategoryTiles = mode === "stock"
    ? productCategoryTiles.filter((item) => item.id !== "ALL")
    : productCategoryTiles;
  const selectedCategory = productCategoryTiles.find((item) => item.id === category);

  if (!productCategoryTiles.length || !products.length) {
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
        {mode === "invoice" ? (
          <div className="detail-hero-metrics">
            <span>{copy.orders.totalItems}<strong>{selectedCount}</strong></span>
            <span>{copy.orders.totalBoxes}<strong>{totalBoxes}</strong></span>
          </div>
        ) : null}
      </header>

      <section className={`product-picker-shell ${mode === "stock" ? "stock-product-picker" : ""}`}>
        <div className="category-tile-grid">
          {visibleCategoryTiles.map((item) => (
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

        {selectedCategory ? (
          <>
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
                <div className="product-row-main">
                  <div className="product-row-thumbnail" aria-hidden="true">
                    <img src="/brand/chills-logo.png" alt="" />
                  </div>
                  <div className="product-row-copy">
                    <strong>{product.invoicePrintName}</strong>
                    <span>
                      {product.category} | {displayPackSize(product)} | ₹{product.defaultPricePerBox.toLocaleString("en-IN")}
                      {mode === "invoice" ? ` | Stock ${availableStock}` : ""}
                    </span>
                  </div>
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
          </>
        ) : null}
      </section>

      <div className={`mobile-sticky-action ${mode === "stock" ? "stock-action-bar" : ""}`}>
        {mode === "stock" ? (
          <button className="button secondary" onClick={() => router.push("/delivery/stock")}>View Stock</button>
        ) : (
          <div className="sticky-estimate">
            <span>{copy.orders.estimatedTotal}</span>
            <strong>₹{estimatedTotal.toLocaleString("en-IN")}</strong>
            <small>{selectedCount} {copy.orders.totalItems.toLowerCase()} | {totalBoxes} {copy.orders.totalBoxes.toLowerCase()}</small>
          </div>
        )}
        <button className="button primary glow" onClick={save}>{mode === "stock" ? copy.delivery.saveStock : copy.delivery.saveItems}</button>
      </div>
    </>
  );
}

export function ProductQuantityWorkspace({ mode }: ProductQuantityWorkspaceProps) {
  if (mode === "stock") return <StockCategoryPickerWorkspace />;
  return <LegacyProductQuantityWorkspace mode={mode} />;
}
