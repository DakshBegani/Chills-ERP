"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useActiveRole } from "@/components/AppProviders";
import { DataTable } from "@/components/DataTable";
import { useErpStore } from "@/components/ErpStoreProvider";
import { copy } from "@/lib/content";
import { createId } from "@/lib/id";
import { deliveryUserForVehicle } from "@/lib/operations";
import { rankedPartyOptions } from "@/lib/party-search";
import { useMasterData } from "@/lib/use-master-data";
import {
  DeliveryInvoiceDraft,
  LocalOrder,
  createInvoiceFromOrder,
  deductStockForInvoice,
  makeNextOrderNumber,
  recalculateOrder,
  stockShortages,
  storageKeys
} from "@/lib/local-erp";

function readDraft(): DeliveryInvoiceDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKeys.deliveryInvoiceDraft);
    return raw ? (JSON.parse(raw) as DeliveryInvoiceDraft) : null;
  } catch {
    return null;
  }
}

function writeDraft(draft: DeliveryInvoiceDraft) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(storageKeys.deliveryInvoiceDraft, JSON.stringify(draft));
}

export function DeliveryInvoiceWorkspace() {
  const router = useRouter();
  const { parties, isLoading: isMasterDataLoading } = useMasterData();
  const { activeDeliveryVehicleId, deliveryVehicles } = useActiveRole();
  const { orders, invoices, stock, setOrders, setInvoices, setStock, isLoaded } = useErpStore();
  const [draft, setDraft] = useState<DeliveryInvoiceDraft>(() => ({
    partyNumber: "",
    vehicleId: activeDeliveryVehicleId,
    items: []
  }));
  const [partySearch, setPartySearch] = useState("");
  const [isPartySearchOpen, setIsPartySearchOpen] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const savedDraft = readDraft();
    if (savedDraft) {
      setDraft({
        ...savedDraft,
        partyNumber: savedDraft.items?.length ? savedDraft.partyNumber : "",
        vehicleId: activeDeliveryVehicleId
      });
      return;
    }
    setDraft({
      partyNumber: "",
      vehicleId: activeDeliveryVehicleId,
      items: []
    });
  }, [activeDeliveryVehicleId]);

  useEffect(() => {
    function handlePartyCreated(event: Event) {
      const party = (event as CustomEvent<{ partyNumber?: string }>).detail;
      if (!party?.partyNumber) return;
      const nextDraft = { ...draft, partyNumber: party.partyNumber, vehicleId: activeDeliveryVehicleId };
      setDraft(nextDraft);
      writeDraft(nextDraft);
    }

    window.addEventListener("chills:party-created", handlePartyCreated);
    return () => window.removeEventListener("chills:party-created", handlePartyCreated);
  }, [activeDeliveryVehicleId, draft]);

  const partyOptions = useMemo(() => {
    return rankedPartyOptions(parties, partySearch, 12);
  }, [parties, partySearch]);

  const selectedParty = parties.find((party) => party.partyNumber === draft.partyNumber);
  const activeVehicle = deliveryVehicles.find((vehicle) => vehicle.id === activeDeliveryVehicleId) ?? deliveryVehicles[0];
  if (!activeVehicle) {
    return <div className="panel empty-state">{isMasterDataLoading ? copy.common.loading : "Delivery vehicle master is empty."}</div>;
  }
  const assignedDeliveryPerson = deliveryUserForVehicle(activeVehicle.id, activeVehicle);
  const totalBoxes = draft.items.reduce((sum, item) => sum + item.boxes, 0);
  const totalAmount = recalculateOrder(draft.items);

  function updateParty(partyNumber: string) {
    const nextDraft = { ...draft, partyNumber, vehicleId: activeDeliveryVehicleId };
    setMessage("");
    setDraft(nextDraft);
    writeDraft(nextDraft);
    setPartySearch("");
    setIsPartySearchOpen(false);
  }

  function saveOrder() {
    if (!draft.items.length) return;
    if (!selectedParty) {
      setMessage(copy.orders.choosePartyFirst);
      return;
    }
    const shortages = stockShortages(stock, activeVehicle.id, draft.items);
    if (shortages.length) {
      setMessage(`Not enough stock for ${shortages[0].productName}. Available ${shortages[0].available}, invoice needs ${shortages[0].required}.`);
      return;
    }

    const nextOrder: LocalOrder = {
      id: createId("order"),
      orderNumber: makeNextOrderNumber(orders),
      partyNumber: selectedParty.partyNumber,
      partyName: selectedParty.name,
      phone: selectedParty.phone,
      routeCode: selectedParty.routeCode,
      assignedDeliveryPersonId: assignedDeliveryPerson.id,
      assignedDeliveryPersonName: assignedDeliveryPerson.name,
      assignedVehicleId: activeVehicle.id,
      assignedVehicleNumber: activeVehicle.number,
      status: "BILLED",
      createdAt: new Date().toISOString(),
      items: draft.items,
      totalAmount
    };
    const invoice = createInvoiceFromOrder(nextOrder, invoices);
    const nextStock = deductStockForInvoice(stock, activeVehicle.id, draft.items);

    setOrders([nextOrder, ...orders]);
    setInvoices([invoice, ...invoices]);
    setStock(nextStock);
    window.localStorage.removeItem(storageKeys.deliveryInvoiceDraft);
    router.push("/invoices");
  }

  return (
    <>
      <header className="detail-hero mobile-invoice-hero">
        <div>
          <button className="detail-back-link" onClick={() => router.push("/delivery")}>{copy.common.back}</button>
          <p className="eyebrow">{copy.delivery.invoiceEyebrow}</p>
          <h1>{copy.delivery.invoiceBuilderTitle}</h1>
        </div>
        <div className="detail-hero-metrics">
          <span>{copy.orders.vehicle}<strong>{activeVehicle.number}</strong></span>
          <span>{copy.orders.estimatedTotal}<strong>₹{totalAmount.toLocaleString("en-IN")}</strong></span>
        </div>
      </header>

      {message ? <div className="detail-toast">{message}</div> : null}

      <section className="delivery-invoice-layout">
        <div className="panel elevated">
          <p className="eyebrow">{copy.delivery.chooseParty}</p>
          <div className="field">
            <label>{copy.orders.searchParty}</label>
            <input
              value={partySearch}
              onChange={(event) => {
                setPartySearch(event.target.value);
                setIsPartySearchOpen(true);
              }}
              onFocus={() => setIsPartySearchOpen(true)}
              placeholder={copy.orders.searchPlaceholder}
            />
          </div>
          {selectedParty ? (
            <div className="party-selected-card selected-party-confirmation">
              <span>Selected party</span>
              <strong>{selectedParty.name}</strong>
              <small>{selectedParty.partyNumber} | {selectedParty.routeCode || copy.common.missing} | {selectedParty.phone || copy.common.missing}</small>
            </div>
          ) : (
            <div className="party-selected-card party-empty-selection">
              <span>No party selected</span>
              <strong>Search and select a party</strong>
              <small>Products can be added after the party is selected.</small>
            </div>
          )}
          {isPartySearchOpen || partySearch ? (
            <div className="party-quick-list compact-party-list" aria-label={copy.orders.matchingParties}>
              {partyOptions.map((party) => (
                <button
                  type="button"
                  key={party.partyNumber}
                  className={party.partyNumber === selectedParty?.partyNumber ? "active" : undefined}
                  onClick={() => updateParty(party.partyNumber)}
                >
                  <strong>{party.name}</strong>
                  <span>{party.partyNumber} | {party.routeCode || copy.common.missing} | {party.phone || copy.common.missing}</span>
                </button>
              ))}
              {!partyOptions.length ? <div className="table-empty">No matching parties. Try phone number, beat, or party code.</div> : null}
            </div>
          ) : null}
        </div>

        <div className="panel elevated">
          <div className="section-toolbar">
            <div>
              <h2>{copy.delivery.selectedItems}</h2>
              <p>{totalBoxes} {copy.orders.totalBoxes.toLowerCase()} | ₹{totalAmount.toLocaleString("en-IN")}</p>
            </div>
            <button className="button secondary" onClick={() => selectedParty ? router.push("/delivery/item-picker") : setMessage(copy.orders.choosePartyFirst)}>{copy.delivery.addItems}</button>
          </div>
          {!isLoaded ? (
            <div className="table-empty">{copy.common.loading}</div>
          ) : (
            <DataTable
              columns={[copy.orders.product, copy.orders.totalBoxes, copy.invoices.rate, copy.invoices.amount]}
              rows={draft.items.map((item) => ({
                [copy.orders.product]: item.productName,
                [copy.orders.totalBoxes]: String(item.boxes),
                [copy.invoices.rate]: `₹${item.rate.toLocaleString("en-IN")}`,
                [copy.invoices.amount]: `₹${item.lineTotal.toLocaleString("en-IN")}`
              }))}
              emptyText={copy.delivery.emptyDraft}
            />
          )}
        </div>
      </section>

      <div className="mobile-sticky-action">
        <button className="button secondary" onClick={() => selectedParty ? router.push("/delivery/item-picker") : setMessage(copy.orders.choosePartyFirst)}>{copy.delivery.addItems}</button>
        <button className="button primary glow" onClick={saveOrder} disabled={!draft.items.length || !selectedParty}>{copy.delivery.saveInvoiceOrder}</button>
      </div>
    </>
  );
}
