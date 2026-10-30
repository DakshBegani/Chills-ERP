import { OrderDetailWorkspace } from "@/components/OrderDetailWorkspace";

type OrderDetailsPageProps = {
  params: Promise<{ id: string }>;
};

export default async function OrderDetailsPage({ params }: OrderDetailsPageProps) {
  const { id } = await params;
  return <OrderDetailWorkspace id={id} mode="delivery" />;
}
