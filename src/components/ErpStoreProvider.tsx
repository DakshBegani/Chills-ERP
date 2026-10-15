"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { DeliveryStockItem, LocalInvoice, LocalOrder, normalizeInvoice } from "@/lib/local-erp";

type ErpStore = {
  orders: LocalOrder[];
  invoices: LocalInvoice[];
  stock: DeliveryStockItem[];
  isLoaded: boolean;
  setOrders: (orders: LocalOrder[]) => void;
  setInvoices: (invoices: LocalInvoice[]) => void;
  setStock: (stock: DeliveryStockItem[]) => void;
  saveOrder: (order: LocalOrder) => Promise<LocalOrder>;
  saveInvoice: (invoice: LocalInvoice) => Promise<LocalInvoice>;
  saveStock: (stock: DeliveryStockItem[]) => Promise<DeliveryStockItem[]>;
};

const ErpStoreContext = createContext<ErpStore | null>(null);

type BootstrapPayload = {
  orders: LocalOrder[];
  invoices: LocalInvoice[];
  stock: DeliveryStockItem[];
};

let bootstrapPromise: Promise<BootstrapPayload> | null = null;

function loadBootstrap() {
  bootstrapPromise ??= fetch("/api/bootstrap")
    .then(async (response) => {
      if (!response.ok) throw new Error("ERP bootstrap request failed.");
      const payload = (await response.json()) as { data: BootstrapPayload };
      return payload.data;
    })
    .catch((error) => {
      bootstrapPromise = null;
      throw error;
    });

  return bootstrapPromise;
}

function changedRecords<T extends { id: string }>(previous: T[], next: T[]) {
  const previousById = new Map(previous.map((item) => [item.id, item]));
  return next.filter((item) => JSON.stringify(previousById.get(item.id)) !== JSON.stringify(item));
}

function hasDeletedRecords<T extends { id: string }>(previous: T[], next: T[]) {
  const nextIds = new Set(next.map((item) => item.id));
  return previous.some((item) => !nextIds.has(item.id));
}

function postJson(url: string, body: unknown) {
  void fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true
  });
}

async function postJsonForData<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
  const payload = (await response.json()) as { data: T };
  return payload.data;
}

export function ErpStoreProvider({ children }: { children: React.ReactNode }) {
  const [ordersState, setOrdersState] = useState<LocalOrder[]>([]);
  const [invoicesState, setInvoicesState] = useState<LocalInvoice[]>([]);
  const [stockState, setStockState] = useState<DeliveryStockItem[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const isHydratedRef = useRef(false);
  const ordersRef = useRef<LocalOrder[]>([]);
  const invoicesRef = useRef<LocalInvoice[]>([]);
  const stockRef = useRef<DeliveryStockItem[]>([]);

  useEffect(() => {
    async function loadLocalState() {
      const payload = await loadBootstrap();

      ordersRef.current = payload.orders;
      invoicesRef.current = payload.invoices.map(normalizeInvoice);
      stockRef.current = payload.stock;
      setOrdersState(ordersRef.current);
      setInvoicesState(invoicesRef.current);
      setStockState(stockRef.current);
      isHydratedRef.current = true;
      setIsLoaded(true);
    }

    void loadLocalState();
  }, []);

  const persistOrders = useCallback((nextOrders: LocalOrder[]) => {
    const previousOrders = ordersRef.current;
    ordersRef.current = nextOrders;
    if (!isHydratedRef.current) return;

    if (hasDeletedRecords(previousOrders, nextOrders)) {
      postJson("/api/local/orders", { data: nextOrders });
      return;
    }

    for (const order of changedRecords(previousOrders, nextOrders)) {
      postJson("/api/orders", order);
    }
  }, []);

  const persistInvoices = useCallback((nextInvoices: LocalInvoice[]) => {
    const previousInvoices = invoicesRef.current;
    invoicesRef.current = nextInvoices;
    if (!isHydratedRef.current) return;

    if (hasDeletedRecords(previousInvoices, nextInvoices)) {
      postJson("/api/local/invoices", { data: nextInvoices });
      return;
    }

    for (const invoice of changedRecords(previousInvoices, nextInvoices)) {
      postJson("/api/invoices", invoice);
    }
  }, []);

  const persistStock = useCallback((nextStock: DeliveryStockItem[]) => {
    stockRef.current = nextStock;
    if (!isHydratedRef.current) return;
    postJson("/api/local/stock", { data: nextStock });
  }, []);

  const saveOrder = useCallback(async (order: LocalOrder) => {
    const previousOrders = ordersRef.current;
    const optimisticOrders = [order, ...previousOrders.filter((item) => item.id !== order.id)];
    ordersRef.current = optimisticOrders;
    setOrdersState(optimisticOrders);

    try {
      const savedOrder = await postJsonForData<LocalOrder>("/api/orders", order);
      const nextOrders = [savedOrder, ...ordersRef.current.filter((item) => item.id !== savedOrder.id)];
      ordersRef.current = nextOrders;
      setOrdersState(nextOrders);
      return savedOrder;
    } catch (error) {
      ordersRef.current = previousOrders;
      setOrdersState(previousOrders);
      throw error;
    }
  }, []);

  const saveInvoice = useCallback(async (invoice: LocalInvoice) => {
    const normalizedInvoice = normalizeInvoice(invoice);
    const previousInvoices = invoicesRef.current;
    const optimisticInvoices = [normalizedInvoice, ...previousInvoices.filter((item) => item.id !== normalizedInvoice.id)];
    invoicesRef.current = optimisticInvoices;
    setInvoicesState(optimisticInvoices);

    try {
      const savedInvoice = normalizeInvoice(await postJsonForData<LocalInvoice>("/api/invoices", normalizedInvoice));
      const nextInvoices = [savedInvoice, ...invoicesRef.current.filter((item) => item.id !== savedInvoice.id)];
      invoicesRef.current = nextInvoices;
      setInvoicesState(nextInvoices);
      return savedInvoice;
    } catch (error) {
      invoicesRef.current = previousInvoices;
      setInvoicesState(previousInvoices);
      throw error;
    }
  }, []);

  const saveStock = useCallback(async (stock: DeliveryStockItem[]) => {
    const previousStock = stockRef.current;
    stockRef.current = stock;
    setStockState(stock);

    try {
      const savedStock = await postJsonForData<DeliveryStockItem[]>("/api/local/stock", { data: stock });
      stockRef.current = savedStock;
      setStockState(savedStock);
      return savedStock;
    } catch (error) {
      stockRef.current = previousStock;
      setStockState(previousStock);
      throw error;
    }
  }, []);

  const store = useMemo<ErpStore>(
    () => ({
      orders: ordersState,
      invoices: invoicesState,
      stock: stockState,
      isLoaded,
      setOrders: (orders) => {
        setOrdersState(orders);
        persistOrders(orders);
      },
      setInvoices: (invoices) => {
        const normalizedInvoices = invoices.map(normalizeInvoice);
        setInvoicesState(normalizedInvoices);
        persistInvoices(normalizedInvoices);
      },
      setStock: (stock) => {
        setStockState(stock);
        persistStock(stock);
      },
      saveOrder,
      saveInvoice,
      saveStock
    }),
    [invoicesState, isLoaded, ordersState, persistInvoices, persistOrders, persistStock, saveInvoice, saveOrder, saveStock, stockState]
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
