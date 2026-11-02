"use client";

import { CategoryScreen, PartyScreen, ProductScreen } from "@/components/catalog/CatalogFlow";

/** Taking an order (Marketing / Delivery): shop → categories → products → cart. */
export function RouteOrderStartWorkspace() {
  return <PartyScreen mode="order" />;
}

export function RouteOrderItemsWorkspace() {
  return <CategoryScreen mode="order" />;
}

export function RouteOrderCategoryWorkspace({ categoryId }: { categoryId: string }) {
  return <ProductScreen mode="order" categoryId={categoryId} />;
}

/** Old "added items" page: now simply opens the cart. */
export function RouteOrderAddedItemsWorkspace() {
  return <CategoryScreen mode="order" openCart />;
}
