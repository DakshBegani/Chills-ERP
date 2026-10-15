import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET() {
  const groups = await prisma.product.groupBy({
    by: ["category"],
    _count: { category: true },
    orderBy: { category: "asc" }
  });

  return NextResponse.json({
    data: groups.map((group) => ({
      id: group.category,
      label: group.category
        .toLowerCase()
        .split("_")
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" "),
      count: group._count.category
    }))
  });
}
