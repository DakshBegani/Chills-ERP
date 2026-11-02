import { InvoiceViewWorkspace } from "@/components/InvoiceViewWorkspace";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InvoiceViewWorkspace id={id} />;
}
