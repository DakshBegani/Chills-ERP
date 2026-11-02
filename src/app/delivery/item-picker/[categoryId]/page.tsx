import { ProductScreen } from "@/components/catalog/CatalogFlow";

type SaleCategoryPageProps = {
  params: Promise<{ categoryId: string }>;
};

export default async function SaleCategoryPage({ params }: SaleCategoryPageProps) {
  const { categoryId } = await params;
  return <ProductScreen mode="sale" categoryId={categoryId} />;
}
