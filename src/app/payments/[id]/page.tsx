import { PaymentDetailWorkspace } from "@/components/PaymentDetailWorkspace";

type PaymentDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function PaymentDetailPage({ params }: PaymentDetailPageProps) {
  const { id } = await params;
  return <PaymentDetailWorkspace id={id} />;
}
