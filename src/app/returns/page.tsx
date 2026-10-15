import { DataTable } from "@/components/DataTable";
import { copy } from "@/lib/content";

export default function ReturnsPage() {
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">{copy.returns.eyebrow}</p>
          <h1>{copy.returns.title}</h1>
        </div>
        <button className="button primary">{copy.returns.record}</button>
      </header>

      <DataTable columns={["Date", "Party", "Product", "Qty", "Reason", "Credit", "Replacement"]} rows={[]} emptyText={copy.returns.emptyParty} />
    </>
  );
}
