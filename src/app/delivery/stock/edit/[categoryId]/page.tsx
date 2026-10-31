import { StockCategoryWorkspace } from "@/components/delivery/ProductQuantityWorkspace";

type StockCategoryPageProps = {
  params: Promise<{ categoryId: string }>;
};

export default async function StockCategoryPage({ params }: StockCategoryPageProps) {
  const { categoryId } = await params;
  return <StockCategoryWorkspace categoryId={categoryId} />;
}
