import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET() {
  const parties = await prisma.party.findMany({
    include: { invoices: true },
    orderBy: { partyNumber: "asc" },
    take: 100
  });

  return NextResponse.json({
    data: parties.map((party) => ({
      partyId: party.partyNumber,
      partyName: party.name,
      category: party.category,
      outstanding: party.invoices.reduce((total, invoice) => total + Number(invoice.balanceAmount), Number(party.openingBalance)),
      creditLimit: Number(party.creditLimit)
    }))
  });
}
