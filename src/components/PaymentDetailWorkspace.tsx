"use client";

import { InvoiceViewWorkspace } from "@/components/InvoiceViewWorkspace";

/** Kept for old links: payment collection now lives on the invoice page. */
export function PaymentDetailWorkspace({ id }: { id: string }) {
  return <InvoiceViewWorkspace id={id} />;
}
