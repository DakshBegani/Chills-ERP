"use client";

import { PartyScreen } from "@/components/catalog/CatalogFlow";

/** Counter sale (Ready Stock): shop → categories → products → cart → payment → invoice. */
export function DeliveryInvoiceWorkspace() {
  return <PartyScreen mode="sale" />;
}
