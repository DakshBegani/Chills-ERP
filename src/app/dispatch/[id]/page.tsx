import { OrderDetailWorkspace } from "@/components/OrderDetailWorkspace";

type DispatchDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function DispatchDetailPage({ params }: DispatchDetailPageProps) {
  const { id } = await params;
  return <OrderDetailWorkspace id={id} mode="dispatch" />;
}
