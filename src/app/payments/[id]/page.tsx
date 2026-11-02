import { redirect } from "next/navigation";

type PaymentDetailPageProps = {
  params: Promise<{ id: string }>;
};

/** Payment collection now lives on the invoice page. */
export default async function PaymentDetailPage({ params }: PaymentDetailPageProps) {
  const { id } = await params;
  redirect(`/invoices/${encodeURIComponent(id)}`);
}
