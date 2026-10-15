import { OrderDetailWorkspace } from "@/components/OrderDetailWorkspace";

type OrderDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function OrderDetailPage({ params }: OrderDetailPageProps) {
  const { id } = await params;
  return <OrderDetailWorkspace id={id} mode="order" />;
}
