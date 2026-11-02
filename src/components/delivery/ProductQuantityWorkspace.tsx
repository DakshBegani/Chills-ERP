"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { useActiveRole } from "@/components/AppProviders";
import { useConfirm } from "@/components/Confirmation";
import { useErpStore } from "@/components/ErpStoreProvider";
import { copy } from "@/lib/content";
import { storageKeys } from "@/lib/local-erp";
import { displayPackSize, productMatchesCategory } from "@/lib/products";
import { useMasterData } from "@/lib/use-master-data";
import { CategoryScreen } from "@/components/catalog/CatalogFlow";

type ProductQuantityWorkspaceProps = {
  mode: "invoice" | "stock";
};

type QuantityMap = Record<string, number>;

type StockDraft = {
  vehicleId: string;
  quantities: QuantityMap;
  /** Signature of the stock the draft started from; if stock changed since (e.g. a sale), the draft is discarded. */
  base?: string;
};

function categorySlug(categoryId: string) {
  return categoryId.toLowerCase().replaceAll("_", "-");
}

function categoryIdFromSlug(slug: string) {
  return slug.toUpperCase().replaceAll("-", "_");
}

function readStockDraft(vehicleId: string, base: string): QuantityMap | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKeys.deliveryStockDraft);
    if (!raw) return null;
    const draft = JSON.parse(raw) as StockDraft;
    return draft.vehicleId === vehicleId && draft.base === base ? draft.quantities : null;
  } catch {
    return null;
  }
}

function writeStockDraft(vehicleId: string, quantities: QuantityMap, base: string) {
  try {
    window.localStorage.setItem(storageKeys.deliveryStockDraft, JSON.stringify({ vehicleId, quantities, base } satisfies StockDraft));
  } catch {
    // Draft saving is a convenience only.
  }
}

function stockSignature(items: { sku: string; boxes: number }[]) {
  return items.map((item) => `${item.sku}:${item.boxes}`).sort().join("|");
}

function clearStockDraft() {
  window.localStorage.removeItem(storageKeys.deliveryStockDraft);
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
  const base = useMemo(() => stockSignature(stockForVehicle), [stockForVehicle]);

  useEffect(() => {
    if (!isLoaded) return;
    const savedDraft = readStockDraft(activeDeliveryVehicleId, base);
    const nextQuantities = savedDraft ?? Object.fromEntries(stockForVehicle.map((item) => [item.sku, item.boxes]));
    setQuantities(nextQuantities);
    writeStockDraft(activeDeliveryVehicleId, nextQuantities, base);
    setIsReady(true);
  }, [activeDeliveryVehicleId, base, isLoaded, stockForVehicle]);

  function updateQuantity(sku: string, nextValue: number) {
    setQuantities((current) => {
      const next = { ...current, [sku]: Math.max(0, Math.floor(nextValue) || 0) };
      writeStockDraft(activeDeliveryVehicleId, next, base);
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
  const confirm = useConfirm();
  const { saveVehicleStock } = useErpStore();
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
    const items = Object.entries(quantities)
      .filter(([, boxes]) => boxes > 0)
      .map(([sku, boxes]) => ({ sku, boxes }));
    try {
      // Only this vehicle's stock is replaced; the server also records what was loaded for the daily report.
      await saveVehicleStock(activeDeliveryVehicleId, items);
      clearStockDraft();
      confirm("Stock updated", `${items.reduce((total, item) => total + item.boxes, 0)} boxes in vehicle`);
      router.replace("/" as Route);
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

export function ProductQuantityWorkspace({ mode }: ProductQuantityWorkspaceProps) {
  // Picking items for an invoice now uses the shared card flow (CategoryScreen mode="sale").
  if (mode === "stock") return <StockCategoryPickerWorkspace />;
  return <CategoryScreen mode="sale" />;
}
