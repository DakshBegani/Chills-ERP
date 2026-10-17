import { InvoiceEditWorkspace } from "@/components/InvoiceEditWorkspace";

export default async function InvoiceEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InvoiceEditWorkspace id={id} />;
}
