import { ReceiptWorkspace } from "@/components/ReceiptWorkspace";

export default async function ReceiptPage({ params }: { params: Promise<{ receiptNumber: string }> }) {
  const { receiptNumber } = await params;
  return <ReceiptWorkspace receiptNumber={decodeURIComponent(receiptNumber)} />;
}
