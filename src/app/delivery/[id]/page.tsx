import { redirect } from "next/navigation";

type DeliveryDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function DeliveryDetailPage({ params }: DeliveryDetailPageProps) {
  const { id } = await params;
  redirect(`/order-details/${id}`);
}
