"use client";

import Link from "next/link";
import type { Route } from "next";
import { useEffect, useMemo, useState } from "react";
import { useActiveRole } from "@/components/AppProviders";
import { useErpStore } from "@/components/ErpStoreProvider";
import { copy } from "@/lib/content";
import { createId } from "@/lib/id";
import { displayPackSize, productMatchesCategory } from "@/lib/products";
import { deliveryUserForVehicle } from "@/lib/operations";
import { ensureSelectedPartyOption, rankedPartyOptions } from "@/lib/party-search";
import { useMasterData } from "@/lib/use-master-data";
import {
  LocalOrder,
  createOrderItem,
  makeNextOrderNumber,
  recalculateOrder
} from "@/lib/local-erp";

type DraftOrderLine = {
  id: string;
  sku: string;
  boxes: number;
};

let draftLineCounter = 0;

function createDraftLine(sku = ""): DraftOrderLine {
  draftLineCounter += 1;
  return {
    id: `draft-line-${draftLineCounter}`,
    sku,
    boxes: 1
  };
}

function OrderCardList({
  orders,
  invoices,
  emptyText,
  showSource = false
}: {
  orders: LocalOrder[];
  invoices: ReturnType<typeof useErpStore>["invoices"];
  emptyText: string;
  showSource?: boolean;
}) {
  if (!orders.length) return <div className="table-empty">{emptyText}</div>;

  return (
    <div className="order-card-list">
      {orders.map((order) => {
        const invoice = invoices.find((item) => item.orderId === order.id || item.orderNumber === order.orderNumber);
        const href = order.status === "BILLED" && invoice
          ? `/invoices/${invoice.id}/edit`
          : `/order-details/${order.id}`;

        return (
          <Link href={href as Route} className="active-order-card" key={order.id}>
            <div className="active-order-main">
              <strong>{order.partyName}</strong>
              <span className={`status status-${order.status.toLowerCase()}`}>{order.status}</span>
              {showSource ? (
                <small className={`order-source source-${(order.source ?? "READY_STOCK").toLowerCase().replace("_", "-")}`}>
                  {order.source === "MARKETING" ? "Marketing" : order.source === "BACK_OFFICE" ? "Back Office" : "Ready Stock"}
                  {order.createdByName ? ` · ${order.createdByName}` : ""}
                </small>
              ) : null}
            </div>
            <strong className="active-order-price">₹{order.totalAmount.toLocaleString("en-IN")}</strong>
          </Link>
        );
      })}
    </div>
  );
}

export function OrderWorkspace() {
  const { parties, products, productCategoryTiles, starterParty, starterProduct, isLoading: isMasterDataLoading } = useMasterData();
  const { role, session, activeDeliveryVehicleId, deliveryVehicles } = useActiveRole();
  const { orders, invoices, setOrders } = useErpStore();
  const [isOpen, setIsOpen] = useState(false);
  const [partyNumber, setPartyNumber] = useState("");
  const [lines, setLines] = useState<DraftOrderLine[]>([]);
  const [search, setSearch] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [selectedProductCategory, setSelectedProductCategory] = useState("ALL");
  const [assignedVehicleId, setAssignedVehicleId] = useState(deliveryVehicles[0]?.id ?? activeDeliveryVehicleId);
  const [vehicleFilter, setVehicleFilter] = useState("ALL");

  const partyOptions = useMemo(() => {
    const selected = parties.find((party) => party.partyNumber === partyNumber);
    return ensureSelectedPartyOption(rankedPartyOptions(parties, search), selected);
  }, [parties, partyNumber, search]);

  useEffect(() => {
    if (!partyNumber && starterParty) setPartyNumber(starterParty.partyNumber);
  }, [partyNumber, starterParty]);

  const selectedParty = parties.find((party) => party.partyNumber === partyNumber) ?? starterParty;
  const productOptions = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    const source = products.filter((product) => productMatchesCategory(product, selectedProductCategory));

    return source
      .filter((product) =>
        query
          ? [product.name, product.invoicePrintName, product.sku, product.category].some((value) => value.toLowerCase().includes(query))
          : true
      )
      .slice(0, 120);
  }, [products, productSearch, selectedProductCategory]);
  const previewItems = products.length
    ? lines
      .filter((line) => line.boxes > 0)
      .map((line) => createOrderItem(line.sku, line.boxes, products))
    : [];
  const previewTotal = recalculateOrder(previewItems);
  const totalBoxes = lines.reduce((total, line) => total + line.boxes, 0);
  const selectedCategory = productCategoryTiles.find((category) => category.id === selectedProductCategory) ?? productCategoryTiles[0];
  const isSalesDelivery = role === "DELIVERY";
  const isMarketing = role === "MARKETING";
  const isBackOfficeView = role === "BACK_OFFICE" || role === "ADMIN";
  const effectiveAssignedVehicleId = isSalesDelivery || isMarketing ? activeDeliveryVehicleId : assignedVehicleId;
  const assignedVehicle = deliveryVehicles.find((vehicle) => vehicle.id === effectiveAssignedVehicleId) ?? deliveryVehicles[0];
  const assignedDeliveryPerson = assignedVehicle ? deliveryUserForVehicle(assignedVehicle.id, assignedVehicle) : null;
  const scopedOrders = orders.filter((order) => {
    if (isSalesDelivery) return order.assignedVehicleId === activeDeliveryVehicleId;
    if (isMarketing) {
      return order.source === "MARKETING" && (order.createdByUsername === session?.username || order.assignedVehicleId === activeDeliveryVehicleId);
    }
    if (vehicleFilter === "ALL") return true;
    return order.assignedVehicleId === vehicleFilter;
  });
  const pendingStatuses = new Set<LocalOrder["status"]>(["DRAFT", "CONFIRMED", "DISPATCHED"]);
  const pendingMarketingOrders = scopedOrders.filter((order) => order.source === "MARKETING" && pendingStatuses.has(order.status));
  const pendingReadyStockOrders = scopedOrders.filter((order) => order.source !== "MARKETING" && pendingStatuses.has(order.status));
  const deliveredOrders = scopedOrders.filter((order) => order.status === "DELIVERED" || order.status === "BILLED");

  function saveOrder() {
    const items = previewItems;
    if (!items.length || !selectedParty || !assignedVehicle || !assignedDeliveryPerson) return;

    const nextOrder: LocalOrder = {
      id: createId("order"),
      orderNumber: makeNextOrderNumber(orders),
      partyNumber: selectedParty.partyNumber,
      partyName: selectedParty.name,
      phone: selectedParty.phone,
      routeCode: selectedParty.routeCode,
      assignedDeliveryPersonId: assignedDeliveryPerson.id,
      assignedDeliveryPersonName: assignedDeliveryPerson.name,
      source: isMarketing ? "MARKETING" : isSalesDelivery ? "READY_STOCK" : "BACK_OFFICE",
      createdByUsername: session?.username,
      createdByName: session?.displayName,
      submittedToBackOfficeAt: new Date().toISOString(),
      assignedVehicleId: assignedVehicle.id,
      assignedVehicleNumber: assignedVehicle.number,
      status: "CONFIRMED",
      createdAt: new Date().toISOString(),
      items,
      totalAmount: recalculateOrder(items)
    };

    const nextOrders = [nextOrder, ...orders];
    setOrders(nextOrders);
    setIsOpen(false);
    setLines([]);
  }

  function quantityForProduct(sku: string) {
    return lines.find((line) => line.sku === sku)?.boxes ?? 0;
  }

  function setProductQuantity(sku: string, boxes: number) {
    const nextBoxes = Math.max(0, Number.isFinite(boxes) ? boxes : 0);
    setLines((currentLines) => {
      const cleanLines = currentLines.filter((line) => line.boxes > 0);
      if (cleanLines.some((line) => line.sku === sku)) {
        return cleanLines
          .map((line) => (line.sku === sku ? { ...line, boxes: nextBoxes } : line))
          .filter((line) => line.boxes > 0);
      }
      if (nextBoxes <= 0) return cleanLines;
      return [...cleanLines, { id: createDraftLine(starterProduct?.sku).id, sku, boxes: nextBoxes }];
    });
  }

  if (!selectedParty || !assignedVehicle || !assignedDeliveryPerson) {
    return <div className="panel empty-state">{isMasterDataLoading ? copy.common.loading : "Party or delivery vehicle master is empty."}</div>;
  }

  return (
    <>
      <header className="page-header hero-panel">
        <div>
          <p className="eyebrow">{isBackOfficeView ? "Back Office" : isMarketing ? "Marketing" : copy.orders.eyebrow}</p>
          <h1>{isBackOfficeView ? "Order Desk" : isMarketing ? "Collected Orders" : copy.orders.title}</h1>
        </div>
        {role !== "BACK_OFFICE" ? (
          <Link className="button primary glow" href="/orders/new">
            {isMarketing ? "Add Order" : copy.orders.newOrder}
          </Link>
        ) : null}
      </header>

      {isBackOfficeView ? (
        <section className="order-queue-stack">
          <div className="panel elevated order-queue-panel">
            <div className="section-toolbar">
              <div><p className="eyebrow">Pending Order List</p><h2>Marketing</h2></div>
              <span className="queue-count">{pendingMarketingOrders.length}</span>
            </div>
            <OrderCardList orders={pendingMarketingOrders} invoices={invoices} emptyText="No pending Marketing orders." showSource />
          </div>
          <div className="panel elevated order-queue-panel">
            <div className="section-toolbar">
              <div><p className="eyebrow">Pending Order List</p><h2>Ready Stock</h2></div>
              <span className="queue-count">{pendingReadyStockOrders.length}</span>
            </div>
            <OrderCardList orders={pendingReadyStockOrders} invoices={invoices} emptyText="No pending Ready Stock orders." showSource />
          </div>
          <div className="panel elevated order-queue-panel">
            <div className="section-toolbar">
              <div><p className="eyebrow">Completed</p><h2>Delivered Order List</h2></div>
              <span className="queue-count">{deliveredOrders.length}</span>
            </div>
            <OrderCardList orders={deliveredOrders} invoices={invoices} emptyText="No delivered orders yet." showSource />
          </div>
        </section>
      ) : (
        <section className="grid content-grid table-first-layout">
          <div className="panel elevated">
            <div className="section-toolbar">
              <h2>{isMarketing ? "Orders sent to Back Office" : copy.orders.activeOrders}</h2>
            </div>
            <OrderCardList orders={scopedOrders} invoices={invoices} emptyText={isMarketing ? "No Marketing orders collected yet." : copy.orders.noOrders} />
          </div>
        </section>
      )}

      {isOpen ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card order-modal-card">
            <header>
              <div>
                <p className="eyebrow">{copy.orders.newOrder}</p>
                <h2>{copy.orders.createPartyOrder}</h2>
                <p>{copy.orders.choosePartyFirst}</p>
              </div>
              <button className="icon-button" onClick={() => setIsOpen(false)} aria-label={copy.orders.closeOrderModal}>
                ×
              </button>
            </header>

            <div className="order-modal-layout">
              <section className="order-party-panel">
                <p className="eyebrow">{copy.orders.partyDetails}</p>
                <div className="field">
                  <label>{copy.orders.searchParty}</label>
                  <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={copy.orders.searchPlaceholder} />
                </div>
                <div className="field">
                  <label>{copy.orders.party}</label>
                  <select value={partyNumber} onChange={(event) => setPartyNumber(event.target.value)}>
                    {partyOptions.map((party) => (
                      <option key={party.partyNumber} value={party.partyNumber}>
                        {party.name} ({party.routeCode})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="party-quick-list" aria-label={copy.orders.matchingParties}>
                  {partyOptions.slice(0, 6).map((party) => (
                    <button
                      type="button"
                      key={party.partyNumber}
                      className={party.partyNumber === partyNumber ? "active" : undefined}
                      onClick={() => setPartyNumber(party.partyNumber)}
                    >
                      <strong>{party.name}</strong>
                      <span>{party.partyNumber} · {party.routeCode || copy.common.missing} · {party.phone || copy.common.missing}</span>
                    </button>
                  ))}
                </div>
                <div className="party-selected-card">
                  <strong>{selectedParty.name}</strong>
                  <span>{copy.orders.beat}: {selectedParty.routeCode}</span>
                  <span>{copy.orders.phone}: {selectedParty.phone || copy.common.missing}</span>
                </div>
                {isSalesDelivery ? (
                  <div className="party-selected-card">
                    <strong>{assignedVehicle.number}</strong>
                    <span>{copy.orders.salesLockedDelivery}</span>
                  </div>
                ) : (
                  <div className="field">
                    <label>{copy.orders.vehicle}</label>
                    <select value={assignedVehicleId} onChange={(event) => setAssignedVehicleId(event.target.value)}>
                      {deliveryVehicles.map((vehicle) => (
                        <option key={vehicle.id} value={vehicle.id}>
                          {vehicle.number}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </section>

              <section className="order-lines-panel">
                <div className="order-lines-heading">
                  <div>
                    <p className="eyebrow">{copy.orders.itemLines}</p>
                    <h3>{copy.orders.itemLinesHelp}</h3>
                  </div>
                  <div className="catalog-estimate">
                    <span>{copy.orders.estimatedTotal}</span>
                    <strong>₹{previewTotal.toLocaleString("en-IN")}</strong>
                  </div>
                </div>

                <div className="category-tile-grid order-category-grid" aria-label="Product categories">
                  {productCategoryTiles.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      className={`category-tile category-${item.tone} ${selectedProductCategory === item.id ? "active" : ""}`}
                      onClick={() => setSelectedProductCategory(item.id)}
                    >
                      <span>{item.label}</span>
                      <small>{item.count} {copy.orders.totalItems.toLowerCase()}</small>
                    </button>
                  ))}
                </div>

                <div className="field product-search-field">
                  <label>{copy.orders.searchProduct} · {selectedCategory.label}</label>
                  <input value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder={copy.orders.searchProductPlaceholder} />
                </div>

                <div className="catalog-product-list">
                  {productOptions.map((product) => {
                    const quantity = quantityForProduct(product.sku);
                    const item = createOrderItem(product.sku, quantity, products);

                    return (
                      <article className={`catalog-product-row ${quantity > 0 ? "selected" : ""}`} key={product.sku}>
                        <div className="catalog-product-copy">
                          <strong>{product.invoicePrintName}</strong>
                          <span>
                            {displayPackSize(product)} · ₹{product.defaultPricePerBox.toLocaleString("en-IN")} {copy.common.perBox}
                          </span>
                        </div>
                        <div className="quantity-stepper">
                          <button type="button" onClick={() => setProductQuantity(product.sku, quantity - 1)} aria-label={copy.orders.decreaseBoxes}>−</button>
                          <input value={quantity} min={0} inputMode="numeric" onChange={(event) => setProductQuantity(product.sku, Number(event.target.value) || 0)} />
                          <button type="button" onClick={() => setProductQuantity(product.sku, quantity + 1)} aria-label={copy.orders.increaseBoxes}>+</button>
                        </div>
                        <strong className="catalog-line-total">₹{item.lineTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
                      </article>
                    );
                  })}
                </div>
              </section>
            </div>

            <footer className="modal-actions">
              <div className="order-summary-bar">
                <span>{copy.orders.orderSummary}</span>
                <strong>{copy.orders.estimatedTotal}: ₹{previewTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
                <span>{lines.length} {copy.orders.totalItems} · {totalBoxes} {copy.orders.totalBoxes}</span>
                {!previewItems.length ? <em>{copy.orders.emptyLineWarning}</em> : null}
              </div>
              <div className="modal-action-buttons">
                <button className="button secondary" onClick={() => setIsOpen(false)}>{copy.common.cancel}</button>
                <button className="button primary" onClick={saveOrder} disabled={!previewItems.length}>{copy.orders.saveOrder}</button>
              </div>
            </footer>
          </div>
        </div>
      ) : null}
    </>
  );
}
