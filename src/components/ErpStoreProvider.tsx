"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useActiveRole } from "@/components/AppProviders";
import { DeliveryStockItem, LocalInvoice, LocalOrder, normalizeInvoice, PaymentMode } from "@/lib/local-erp";
import { createId } from "@/lib/id";

type SaleInput = {
  orderId?: string;
  newOrder?: Pick<LocalOrder, "id" | "partyNumber" | "assignedVehicleId" | "assignedVehicleNumber" | "createdByUsername" | "createdByName">;
  items: { sku: string; boxes: number }[];
  vehicleId: string;
  vehicleNumber?: string;
  /** One entry per tender, so a cash + UPI split is two payments on one bill. */
  payments?: { mode: PaymentMode; amount: number; account?: string; referenceNumber?: string; paymentId?: string }[];
};

type SaleResult = { order: LocalOrder | null; invoice: LocalInvoice | null; stock: DeliveryStockItem[]; alreadyBilled: boolean };

type PaymentInput = { invoiceId: string; amount: number; mode: PaymentMode; account?: string; referenceNumber?: string };

type ErpStore = {
  orders: LocalOrder[];
  invoices: LocalInvoice[];
  stock: DeliveryStockItem[];
  isLoaded: boolean;
  loadError: string;
  /** Re-reads orders, invoices and stock from the server (e.g. after another phone changed them). */
  refresh: () => Promise<void>;
  /** Local-only updates (no network). Every server write goes through one of the actions below. */
  setOrders: (orders: LocalOrder[]) => void;
  setInvoices: (invoices: LocalInvoice[]) => void;
  saveOrder: (order: LocalOrder) => Promise<LocalOrder>;
  saveInvoice: (invoice: LocalInvoice) => Promise<LocalInvoice>;
  saveVehicleStock: (vehicleId: string, items: { sku: string; boxes: number }[]) => Promise<DeliveryStockItem[]>;
  reloadVehicleStock: (vehicleId: string) => Promise<DeliveryStockItem[]>;
  createSale: (input: SaleInput) => Promise<SaleResult>;
  assignOrder: (orderId: string, vehicle: { id: string; number: string }) => Promise<LocalOrder>;
  recordPayment: (input: PaymentInput) => Promise<LocalInvoice>;
};

const ErpStoreContext = createContext<ErpStore | null>(null);

type BootstrapPayload = {
  orders: LocalOrder[];
  invoices: LocalInvoice[];
  stock: DeliveryStockItem[];
};

async function readJson<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => ({}))) as { data?: T; message?: string };
  if (!response.ok) throw new Error(payload.message ?? `Request failed (${response.status}). Please try again.`);
  return payload.data as T;
}

function postJson<T>(url: string, body: unknown) {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  }).then((response) => readJson<T>(response));
}

function upsertById<T extends { id: string }>(list: T[], record: T) {
  return [record, ...list.filter((item) => item.id !== record.id)];
}

export function ErpStoreProvider({ children }: { children: React.ReactNode }) {
  const { session, isAuthLoaded } = useActiveRole();
  const [orders, setOrdersState] = useState<LocalOrder[]>([]);
  const [invoices, setInvoicesState] = useState<LocalInvoice[]>([]);
  const [stock, setStockState] = useState<DeliveryStockItem[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const loadIdRef = useRef(0);

  // Delivery phones only download their own vehicle; everyone else gets the shared (date-limited) view.
  const scopeVehicleId = session?.role === "DELIVERY" ? session.deliveryVehicleId : undefined;
  const bootstrapUrl = scopeVehicleId ? `/api/bootstrap?vehicleId=${encodeURIComponent(scopeVehicleId)}` : "/api/bootstrap";

  const refresh = useCallback(async () => {
    const loadId = ++loadIdRef.current;
    try {
      const payload = await fetch(bootstrapUrl, { cache: "no-store" }).then((response) => readJson<BootstrapPayload>(response));
      if (loadId !== loadIdRef.current) return;
      setOrdersState(payload.orders);
      setInvoicesState(payload.invoices.map(normalizeInvoice));
      setStockState(payload.stock);
      setLoadError("");
    } catch (error) {
      if (loadId === loadIdRef.current) setLoadError(error instanceof Error ? error.message : "Could not load data.");
    } finally {
      if (loadId === loadIdRef.current) setIsLoaded(true);
    }
  }, [bootstrapUrl]);

  useEffect(() => {
    if (!isAuthLoaded || !session) return;
    void refresh();
  }, [isAuthLoaded, refresh, session]);

  // Pick up changes made on other phones when the app comes back to the foreground.
  useEffect(() => {
    if (!session) return;
    function onVisible() {
      if (document.visibilityState === "visible") void refresh();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh, session]);

  const saveOrder = useCallback(async (order: LocalOrder) => {
    const saved = await postJson<LocalOrder>("/api/orders", order);
    setOrdersState((current) => upsertById(current, saved));
    return saved;
  }, []);

  const saveInvoice = useCallback(async (invoice: LocalInvoice) => {
    const saved = normalizeInvoice(await postJson<LocalInvoice>("/api/invoices", normalizeInvoice(invoice)));
    setInvoicesState((current) => upsertById(current, saved));
    return saved;
  }, []);

  const replaceVehicleStock = useCallback((vehicleId: string, vehicleItems: DeliveryStockItem[]) => {
    setStockState((current) => [...current.filter((item) => item.vehicleId !== vehicleId), ...vehicleItems]);
  }, []);

  const saveVehicleStock = useCallback(async (vehicleId: string, items: { sku: string; boxes: number }[]) => {
    const saved = await postJson<DeliveryStockItem[]>("/api/stock", { vehicleId, items });
    replaceVehicleStock(vehicleId, saved);
    return saved;
  }, [replaceVehicleStock]);

  const reloadVehicleStock = useCallback(async (vehicleId: string) => {
    const saved = await fetch(`/api/stock?vehicleId=${encodeURIComponent(vehicleId)}`, { cache: "no-store" }).then((response) => readJson<DeliveryStockItem[]>(response));
    replaceVehicleStock(vehicleId, saved);
    return saved;
  }, [replaceVehicleStock]);

  const createSale = useCallback(async (input: SaleInput) => {
    const result = await postJson<SaleResult>("/api/sales", input);
    if (result.order) setOrdersState((current) => upsertById(current, result.order!));
    if (result.invoice) setInvoicesState((current) => upsertById(current, normalizeInvoice(result.invoice!)));
    const stockVehicleId = result.stock[0]?.vehicleId ?? input.vehicleId;
    replaceVehicleStock(stockVehicleId, result.stock);
    return result;
  }, [replaceVehicleStock]);

  const assignOrder = useCallback(async (orderId: string, vehicle: { id: string; number: string }) => {
    const saved = await postJson<LocalOrder>(`/api/orders/${encodeURIComponent(orderId)}/assign`, { vehicleId: vehicle.id, vehicleNumber: vehicle.number });
    setOrdersState((current) => upsertById(current, saved));
    return saved;
  }, []);

  const recordPayment = useCallback(async (input: PaymentInput) => {
    // The id is created on the phone so a retried request can never record the payment twice.
    const saved = normalizeInvoice(await postJson<LocalInvoice>("/api/payments", { ...input, paymentId: createId("payment") }));
    setInvoicesState((current) => current.map((item) => (item.id === saved.id ? saved : item)));
    return saved;
  }, []);

  const store = useMemo<ErpStore>(
    () => ({
      orders,
      invoices,
      stock,
      isLoaded,
      loadError,
      refresh,
      setOrders: setOrdersState,
      setInvoices: (next) => setInvoicesState(next.map(normalizeInvoice)),
      saveOrder,
      saveInvoice,
      saveVehicleStock,
      reloadVehicleStock,
      createSale,
      assignOrder,
      recordPayment
    }),
    [assignOrder, createSale, invoices, isLoaded, loadError, orders, recordPayment, refresh, reloadVehicleStock, saveInvoice, saveOrder, saveVehicleStock, stock]
  );

  return <ErpStoreContext.Provider value={store}>{children}</ErpStoreContext.Provider>;
}

export function useErpStore() {
  const store = useContext(ErpStoreContext);
  if (!store) {
    throw new Error("useErpStore must be used inside ErpStoreProvider");
  }

  return store;
}
