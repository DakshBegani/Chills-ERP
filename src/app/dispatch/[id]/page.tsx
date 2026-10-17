import { redirect } from "next/navigation";

type DispatchDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function DispatchDetailPage({ params }: DispatchDetailPageProps) {
  const { id } = await params;
  redirect(`/orders/${id}`);
}
