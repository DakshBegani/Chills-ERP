import { RouteOrderCategoryWorkspace } from "@/components/orders/RouteOrderBuilderWorkspace";

type ItemCategoryPageProps = {
  params: Promise<{ categoryId: string }>;
};

export default async function ItemCategoryPage({ params }: ItemCategoryPageProps) {
  const { categoryId } = await params;
  return <RouteOrderCategoryWorkspace categoryId={categoryId} />;
}
