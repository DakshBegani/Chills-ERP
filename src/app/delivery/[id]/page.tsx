import { OrderDetailWorkspace } from "@/components/OrderDetailWorkspace";

type DeliveryDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function DeliveryDetailPage({ params }: DeliveryDetailPageProps) {
  const { id } = await params;
  return <OrderDetailWorkspace id={id} mode="delivery" />;
}
