import { RouteOrderCategoryWorkspace } from "@/components/orders/RouteOrderBuilderWorkspace";

type OrderCategoryPageProps = {
  params: Promise<{ categoryId: string }>;
};

export default async function OrderCategoryPage({ params }: OrderCategoryPageProps) {
  const { categoryId } = await params;
  return <RouteOrderCategoryWorkspace categoryId={categoryId} />;
}
