import { notFound } from "next/navigation";
import { copy } from "@/lib/content";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

type PartyDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function PartyDetailPage({ params }: PartyDetailPageProps) {
  const { id } = await params;
  const party = await prisma.party.findUnique({
    where: { partyNumber: decodeURIComponent(id) },
    include: { route: true }
  });

  if (!party) notFound();

  const details = [
    ["Party ID", party.partyNumber],
    ["Party Name", party.name],
    ["Category", party.category],
    ["Phone", party.phone || copy.common.missing],
    ["WhatsApp", party.whatsapp || copy.common.missing],
    ["Contact Person", party.contactPerson || copy.common.missing],
    ["Beat", party.beatCode || copy.common.missing],
    ["Route", party.route?.code ?? copy.common.missing],
    ["Route Name", party.route?.name ?? copy.common.missing],
    ["GST Number", party.gstNumber || copy.common.missing],
    ["Credit Limit", `₹${Number(party.creditLimit).toLocaleString("en-IN")}`],
    ["Opening Balance", `₹${Number(party.openingBalance).toLocaleString("en-IN")}`],
    ["Status", party.isActive ? copy.common.active : "Inactive"],
    ["Billing Address", party.billingAddress || copy.common.missing],
    ["Delivery Address", party.deliveryAddress || copy.common.missing]
  ];

  return (
    <>
      <header className="detail-hero">
        <div>
          <a className="detail-back-link" href="/parties">{copy.common.back}</a>
          <p className="eyebrow">{copy.parties.eyebrow}</p>
          <h1>{party.name}</h1>
        </div>
        <div className="detail-hero-metrics">
          <span>Party ID<strong>{party.partyNumber}</strong></span>
          <span>Category<strong>{party.category}</strong></span>
          <span>Beat<strong>{party.beatCode || copy.common.missing}</strong></span>
        </div>
      </header>

      <section className="panel party-detail-panel">
        <div className="party-detail-grid">
          {details.map(([label, value]) => (
            <div className="party-detail-row" key={label}>
              <span>{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
