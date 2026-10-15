import { AddPartyButton } from "@/components/AddPartyButton";
import { PartiesTable } from "@/components/PartiesTable";
import { copy } from "@/lib/content";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function PartiesPage() {
  const parties = await prisma.party.findMany({ orderBy: { partyNumber: "asc" } });

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">{copy.parties.eyebrow}</p>
          <h1>{copy.parties.title}</h1>
        </div>
        <AddPartyButton variant="primary" />
      </header>

      <PartiesTable
        rows={parties.map((party) => ({
          "Party ID": party.partyNumber,
          "Party Name": party.name,
          Category: party.category
        }))}
      />
    </>
  );
}
