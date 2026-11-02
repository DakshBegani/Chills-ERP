import { calculateLineAmount, invoicePaymentStatus, roundMoney } from "@/lib/finance";
import { createId } from "@/lib/id";
import { ErpProduct } from "@/lib/products";

export type LocalOrderItem = {
  sku: string;
  productName: string;
  packSize: string;
  unitsPerBox: number;
  boxes: number;
  deliveredBoxes: number;
  returnedBoxes: number;
  rate: number;
  gstRate: number;
  taxableValue: number;
  gstAmount: number;
  lineTotal: number;
};

export type LocalOrder = {
  id: string;
  orderNumber: string;
  partyNumber: string;
  partyName: string;
  phone: string;
  routeCode: string;
  assignedVehicleId?: string;
  assignedVehicleNumber?: string;
  assignedDeliveryPersonId?: string;
  assignedDeliveryPersonName?: string;
  source?: "MARKETING" | "READY_STOCK" | "BACK_OFFICE";
  createdByUsername?: string;
  createdByName?: string;
  submittedToBackOfficeAt?: string;
  /** Vehicle of the person who collected the order (marketing). assignedVehicleId is who delivers it. */
  collectedVehicleId?: string;
  status: "DRAFT" | "CONFIRMED" | "DISPATCHED" | "DELIVERED" | "BILLED";
  createdAt: string;
  items: LocalOrderItem[];
  totalAmount: number;
};

export type PaymentMode = "Cash" | "UPI" | "Bank transfer" | "Cheque" | "Other";

export type LocalPayment = {
  id: string;
  date: string;
  amount: number;
  mode: PaymentMode;
  referenceNumber: string;
  /** Receiving account for UPI / bank payments (e.g. UPI1). */
  account?: string;
  collectedBy?: string;
  notes?: string;
};

export type LocalInvoice = {
  id: string;
  invoiceNumber: string;
  orderId?: string;
  orderNumber: string;
  partyNumber?: string;
  partyName: string;
  phone: string;
  routeCode: string;
  billingAddress?: string;
  gstNumber?: string;
  assignedVehicleId?: string;
  assignedVehicleNumber?: string;
  assignedDeliveryPersonName?: string;
  invoiceDate: string;
  items: LocalOrderItem[];
  subtotalAmount: number;
  gstAmount: number;
  totalAmount: number;
  oldBalance: number;
  totalBalanceDue: number;
  paidAmount: number;
  balanceDue: number;
  paymentStatus: "Unpaid" | "Partially Paid" | "Paid";
  payments: LocalPayment[];
};

export type DeliveryStockItem = {
  vehicleId: string;
  sku: string;
  boxes: number;
  updatedAt: string;
};

export type DeliveryVehicle = {
  id: string;
  number: string;
  driverName: string;
  driverPhone: string;
  kind?: "DELIVERY" | "MARKETING";
};

export type DeliveryInvoiceDraft = {
  partyNumber: string;
  vehicleId: string;
  items: LocalOrderItem[];
};

export type DeliveryDayProductSummary = {
  sku: string;
  productName: string;
  openingBoxes: number;
  soldBoxes: number;
  remainingBoxes: number;
  soldAmount: number;
};

export type DeliveryDaySummary = {
  invoiceCount: number;
  soldBoxes: number;
  soldAmount: number;
  collectedAmount: number;
  outstandingAmount: number;
  openingBoxes: number;
  remainingBoxes: number;
  products: DeliveryDayProductSummary[];
};

export type OrderDraft = {
  partyNumber: string;
  vehicleId: string;
  items: LocalOrderItem[];
};

export const storageKeys = {
  orders: "chills.local.orders",
  invoices: "chills.local.invoices",
  stock: "chills.local.stock",
  deliveryInvoiceDraft: "chills.local.deliveryInvoiceDraft",
  deliveryStockDraft: "chills.local.deliveryStockDraft",
  orderDraft: "chills.local.orderDraft",
  deliveryVehicles: "chills.local.deliveryVehicles",
  deliveryVehicle: "chills.local.deliveryVehicle"
  // The session is no longer kept here. It lives in the httpOnly `chills_session`
  // cookie and is resolved server-side; see src/lib/auth/session.ts.
};

export function readLocalStore<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;

  try {
    const localValue = window.localStorage?.getItem(key);
    if (localValue) return JSON.parse(localValue) as T;
  } catch {
    // Local state falls back to the API-backed store when browser storage is unavailable.
  }

  try {
    const cookieValue = document.cookie
      .split("; ")
      .find((item) => item.startsWith(`${key}=`))
      ?.split("=")[1];

    if (!cookieValue) return fallback;

    return JSON.parse(decodeURIComponent(cookieValue)) as T;
  } catch {
    return fallback;
  }
}

export function writeLocalStore<T>(key: string, value: T) {
  if (typeof window === "undefined") return;

  const serialized = JSON.stringify(value);
  try {
    window.localStorage?.setItem(key, serialized);
  } catch {
    // Browser storage is optional in local mode.
  }

  try {
    document.cookie = `${key}=${encodeURIComponent(serialized)}; path=/; max-age=604800; SameSite=Lax`;
  } catch {
    // Cookie fallback is optional in local mode.
  }
}

function nextNumericSuffix(values: string[], prefix: string) {
  return values.reduce((max, value) => {
    if (!value.startsWith(prefix)) return max;
    const parsed = Number(value.slice(prefix.length).replace(/\D/g, ""));
    return Number.isFinite(parsed) ? Math.max(max, parsed) : max;
  }, 0) + 1;
}

export function makeOrderNumber(count: number) {
  return `ORD-${new Date().getFullYear()}-${String(count + 1).padStart(4, "0")}`;
}

export function makeNextOrderNumber(orders: Pick<LocalOrder, "orderNumber">[]) {
  const prefix = `ORD-${new Date().getFullYear()}-`;
  return `${prefix}${String(nextNumericSuffix(orders.map((order) => order.orderNumber), prefix)).padStart(4, "0")}`;
}

export function makeInvoiceNumber(count: number) {
  return `INV-${String(count + 1).padStart(4, "0")}`;
}

export function makeNextInvoiceNumber(invoices: Pick<LocalInvoice, "invoiceNumber">[]) {
  const prefix = "INV-";
  return `${prefix}${String(nextNumericSuffix(invoices.map((invoice) => invoice.invoiceNumber), prefix)).padStart(4, "0")}`;
}

function deliveryInvoicePrefix(order: Pick<LocalOrder, "assignedVehicleNumber" | "assignedDeliveryPersonName" | "assignedVehicleId">) {
  const source = order.assignedVehicleNumber || order.assignedDeliveryPersonName || order.assignedVehicleId || "DELIVERY";
  const compact = source.replace(/[^a-zA-Z0-9]/g, "");
  return (compact || "DELIVERY").toUpperCase();
}

function invoiceDateCode(date: Date) {
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${day}${month}`;
}

export function makeDeliveryInvoiceNumber(order: Pick<LocalOrder, "assignedVehicleNumber" | "assignedDeliveryPersonName" | "assignedVehicleId">, invoices: Pick<LocalInvoice, "invoiceNumber">[], date = new Date()) {
  const prefix = `${deliveryInvoicePrefix(order)}-${invoiceDateCode(date)}-`;
  const nextSequence = nextNumericSuffix(invoices.map((invoice) => invoice.invoiceNumber), prefix);
  return `${prefix}${String(nextSequence).padStart(3, "0")}`;
}

export function createOrderItem(sku: string, boxes: number, products: ErpProduct[]): LocalOrderItem {
  const product = products.find((item) => item.sku === sku) ?? products[0];
  if (!product) {
    throw new Error("Product master is empty. Load products from PostgreSQL before creating order items.");
  }
  const amount = calculateLineAmount({
    quantityBoxes: boxes,
    unitsPerBox: product.unitsPerBox,
    pricePerBox: product.defaultPricePerBox,
    gstRate: product.gstRate
  });

  return {
    sku: product.sku,
    productName: product.invoicePrintName,
    packSize: product.packSize,
    unitsPerBox: product.unitsPerBox,
    boxes,
    deliveredBoxes: boxes,
    returnedBoxes: 0,
    rate: product.defaultPricePerBox,
    gstRate: product.gstRate,
    taxableValue: amount.taxableValue,
    gstAmount: amount.gstAmount,
    lineTotal: amount.lineTotal
  };
}

export function recalculateOrder(items: LocalOrderItem[]) {
  return roundMoney(items.reduce((total, item) => total + item.lineTotal, 0));
}

export function recalculateOrderItem(item: LocalOrderItem, boxes: number): LocalOrderItem {
  const normalizedBoxes = Math.max(0, Number.isFinite(boxes) ? boxes : 0);
  const amount = calculateLineAmount({
    quantityBoxes: normalizedBoxes,
    unitsPerBox: item.unitsPerBox,
    pricePerBox: item.rate,
    gstRate: item.gstRate
  });

  return {
    ...item,
    boxes: normalizedBoxes,
    taxableValue: amount.taxableValue,
    gstAmount: amount.gstAmount,
    lineTotal: amount.lineTotal
  };
}

export function billableItemsFromDeliveredItems(items: LocalOrderItem[]) {
  return items
    .map((item) => recalculateOrderItem(item, Math.max(0, item.deliveredBoxes - item.returnedBoxes)))
    .filter((item) => item.boxes > 0);
}

export function invoiceDueAmount(invoice: Pick<LocalInvoice, "totalAmount" | "paidAmount">) {
  return roundMoney(Math.max(0, invoice.totalAmount - (invoice.paidAmount ?? 0)));
}

export function outstandingForParty(invoices: LocalInvoice[], partyNumber?: string, partyName?: string) {
  return roundMoney(
    invoices
      .filter((invoice) => {
        if (partyNumber && invoice.partyNumber) return invoice.partyNumber === partyNumber;
        return invoice.partyName === partyName;
      })
      .reduce((total, invoice) => total + invoiceDueAmount(normalizeInvoice(invoice)), 0)
  );
}

export function normalizeInvoice(invoice: LocalInvoice): LocalInvoice {
  const payments = invoice.payments ?? [];
  const paidAmount = roundMoney(invoice.paidAmount ?? payments.reduce((total, payment) => total + payment.amount, 0));
  const balanceDue = roundMoney(Math.max(0, invoice.totalAmount - paidAmount));

  return {
    ...invoice,
    oldBalance: invoice.oldBalance ?? 0,
    paidAmount,
    balanceDue,
    totalBalanceDue: roundMoney((invoice.oldBalance ?? 0) + balanceDue),
    paymentStatus: invoice.paymentStatus ?? invoicePaymentStatus(invoice.totalAmount, paidAmount),
    payments
  };
}

export function applyPaymentToInvoice(invoice: LocalInvoice, payment: Omit<LocalPayment, "id" | "date"> & { id?: string; date?: string }) {
  const normalized = normalizeInvoice(invoice);
  const availableDue = invoiceDueAmount(normalized);
  const amount = roundMoney(Math.min(Math.max(0, payment.amount), availableDue));
  if (amount <= 0) return normalized;

  const nextPayment: LocalPayment = {
    id: payment.id ?? createId("payment"),
    date: payment.date ?? new Date().toISOString(),
    amount,
    mode: payment.mode,
    referenceNumber: payment.referenceNumber,
    collectedBy: payment.collectedBy,
    notes: payment.notes
  };
  const payments = [...normalized.payments, nextPayment];
  const paidAmount = roundMoney(payments.reduce((total, item) => total + item.amount, 0));
  const balanceDue = roundMoney(Math.max(0, normalized.totalAmount - paidAmount));

  return {
    ...normalized,
    payments,
    paidAmount,
    balanceDue,
    totalBalanceDue: roundMoney(normalized.oldBalance + balanceDue),
    paymentStatus: invoicePaymentStatus(normalized.totalAmount, paidAmount)
  };
}

export function stockShortages(stock: DeliveryStockItem[], vehicleId: string | undefined, items: Pick<LocalOrderItem, "sku" | "productName" | "boxes">[]) {
  if (!vehicleId) {
    return items
      .filter((item) => item.boxes > 0)
      .map((item) => ({ sku: item.sku, productName: item.productName, required: item.boxes, available: 0 }));
  }

  return items
    .filter((item) => item.boxes > 0)
    .map((item) => {
      const available = stock.find((stockItem) => stockItem.vehicleId === vehicleId && stockItem.sku === item.sku)?.boxes ?? 0;
      return { sku: item.sku, productName: item.productName, required: item.boxes, available };
    })
    .filter((item) => item.required > item.available);
}

export function deductStockForInvoice(stock: DeliveryStockItem[], vehicleId: string | undefined, items: Pick<LocalOrderItem, "sku" | "boxes">[]) {
  if (!vehicleId) return stock;
  const now = new Date().toISOString();
  return stock
    .map((stockItem) => {
      if (stockItem.vehicleId !== vehicleId) return stockItem;
      const invoiceItem = items.find((item) => item.sku === stockItem.sku);
      if (!invoiceItem) return stockItem;
      return {
        ...stockItem,
        boxes: Math.max(0, stockItem.boxes - invoiceItem.boxes),
        updatedAt: now
      };
    })
    .filter((stockItem) => stockItem.boxes > 0);
}

export function stockShortagesForInvoiceUpdate(
  stock: DeliveryStockItem[],
  vehicleId: string | undefined,
  previousItems: Pick<LocalOrderItem, "sku" | "boxes" | "productName">[],
  nextItems: Pick<LocalOrderItem, "sku" | "boxes" | "productName">[]
) {
  if (!vehicleId) return [];
  const previousBySku = new Map(previousItems.map((item) => [item.sku, item.boxes]));

  return nextItems
    .map((item) => {
      const additionalBoxes = Math.max(0, item.boxes - (previousBySku.get(item.sku) ?? 0));
      const available = stock.find((stockItem) => stockItem.vehicleId === vehicleId && stockItem.sku === item.sku)?.boxes ?? 0;
      return { sku: item.sku, productName: item.productName, required: additionalBoxes, available };
    })
    .filter((item) => item.required > item.available);
}

export function adjustStockForInvoiceUpdate(
  stock: DeliveryStockItem[],
  vehicleId: string | undefined,
  previousItems: Pick<LocalOrderItem, "sku" | "boxes">[],
  nextItems: Pick<LocalOrderItem, "sku" | "boxes">[]
) {
  if (!vehicleId) return stock;

  const now = new Date().toISOString();
  const previousBySku = new Map(previousItems.map((item) => [item.sku, item.boxes]));
  const nextBySku = new Map(nextItems.map((item) => [item.sku, item.boxes]));
  const affectedSkus = new Set([...previousBySku.keys(), ...nextBySku.keys()]);
  const currentBySku = new Map(
    stock
      .filter((item) => item.vehicleId === vehicleId)
      .map((item) => [item.sku, item])
  );

  const updatedForVehicle: DeliveryStockItem[] = [];
  for (const sku of affectedSkus) {
    const current = currentBySku.get(sku);
    const returnedBoxes = previousBySku.get(sku) ?? 0;
    const newlySoldBoxes = nextBySku.get(sku) ?? 0;
    const boxes = Math.max(0, (current?.boxes ?? 0) + returnedBoxes - newlySoldBoxes);
    currentBySku.delete(sku);
    if (boxes > 0) updatedForVehicle.push({ vehicleId, sku, boxes, updatedAt: now });
  }

  updatedForVehicle.push(...currentBySku.values());
  return [...stock.filter((item) => item.vehicleId !== vehicleId), ...updatedForVehicle];
}

function isSameLocalDay(value: string, day: Date) {
  const date = new Date(value);
  return date.getFullYear() === day.getFullYear()
    && date.getMonth() === day.getMonth()
    && date.getDate() === day.getDate();
}

export function deliveryDaySummary(
  invoices: LocalInvoice[],
  stock: DeliveryStockItem[],
  vehicleId: string,
  day = new Date()
): DeliveryDaySummary {
  const dailyInvoices = invoices.filter((invoice) => invoice.assignedVehicleId === vehicleId && isSameLocalDay(invoice.invoiceDate, day));
  const productMap = new Map<string, DeliveryDayProductSummary>();

  for (const stockItem of stock.filter((item) => item.vehicleId === vehicleId)) {
    productMap.set(stockItem.sku, {
      sku: stockItem.sku,
      productName: stockItem.sku,
      openingBoxes: stockItem.boxes,
      soldBoxes: 0,
      remainingBoxes: stockItem.boxes,
      soldAmount: 0
    });
  }

  for (const invoice of dailyInvoices) {
    for (const item of invoice.items) {
      const current = productMap.get(item.sku) ?? {
        sku: item.sku,
        productName: item.productName,
        openingBoxes: 0,
        soldBoxes: 0,
        remainingBoxes: 0,
        soldAmount: 0
      };
      current.productName = item.productName;
      current.soldBoxes += item.boxes;
      current.openingBoxes += item.boxes;
      current.soldAmount = roundMoney(current.soldAmount + item.lineTotal);
      productMap.set(item.sku, current);
    }
  }

  const products = [...productMap.values()].sort((a, b) => b.soldBoxes - a.soldBoxes || a.productName.localeCompare(b.productName));
  const soldAmount = roundMoney(dailyInvoices.reduce((total, invoice) => total + invoice.totalAmount, 0));
  const collectedAmount = roundMoney(dailyInvoices.reduce((total, invoice) => {
    return total + invoice.payments
      .filter((payment) => isSameLocalDay(payment.date, day))
      .reduce((paymentTotal, payment) => paymentTotal + payment.amount, 0);
  }, 0));

  return {
    invoiceCount: dailyInvoices.length,
    soldBoxes: products.reduce((total, item) => total + item.soldBoxes, 0),
    soldAmount,
    collectedAmount,
    outstandingAmount: roundMoney(Math.max(0, soldAmount - collectedAmount)),
    openingBoxes: products.reduce((total, item) => total + item.openingBoxes, 0),
    remainingBoxes: products.reduce((total, item) => total + item.remainingBoxes, 0),
    products
  };
}

export function createInvoiceFromOrder(order: LocalOrder, existingInvoices: LocalInvoice[] | number): LocalInvoice {
  const subtotalAmount = roundMoney(order.items.reduce((total, item) => total + item.taxableValue, 0));
  const gstAmount = roundMoney(order.items.reduce((total, item) => total + item.gstAmount, 0));
  const totalAmount = roundMoney(order.items.reduce((total, item) => total + item.lineTotal, 0));
  const invoices = Array.isArray(existingInvoices) ? existingInvoices.map(normalizeInvoice) : [];
  const invoiceNumber = Array.isArray(existingInvoices) ? makeDeliveryInvoiceNumber(order, invoices) : makeInvoiceNumber(existingInvoices);
  const oldBalance = Array.isArray(existingInvoices) ? outstandingForParty(invoices, order.partyNumber, order.partyName) : 0;

  return {
    id: createId("invoice"),
    invoiceNumber,
    orderId: order.id,
    orderNumber: order.orderNumber,
    partyNumber: order.partyNumber,
    partyName: order.partyName,
    phone: order.phone,
    routeCode: order.routeCode,
    assignedVehicleId: order.assignedVehicleId,
    assignedVehicleNumber: order.assignedVehicleNumber,
    assignedDeliveryPersonName: order.assignedDeliveryPersonName,
    invoiceDate: new Date().toISOString(),
    items: order.items,
    subtotalAmount,
    gstAmount,
    totalAmount,
    oldBalance,
    totalBalanceDue: roundMoney(oldBalance + totalAmount),
    paidAmount: 0,
    balanceDue: totalAmount,
    paymentStatus: "Unpaid",
    payments: []
  };
}
