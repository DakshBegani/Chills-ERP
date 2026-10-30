import { redirect } from "next/navigation";

type OrderCategoryPageProps = {
  params: Promise<{ categoryId: string }>;
};

export default async function OrderCategoryPage({ params }: OrderCategoryPageProps) {
  const { categoryId } = await params;
  redirect(`/items/${categoryId.toLowerCase().replaceAll("_", "-")}`);
}
