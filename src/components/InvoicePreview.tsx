import { LocalInvoice, normalizeInvoice } from "@/lib/local-erp";
import { company, copy } from "@/lib/content";

type InvoicePreviewProps = {
  invoice: LocalInvoice;
};

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** On-screen copy of the bill. Same layout as the PDF so what staff see is what the shop receives. */
export function InvoicePreview({ invoice }: InvoicePreviewProps) {
  const bill = normalizeInvoice(invoice);
  const totalBoxes = bill.items.reduce((total, item) => total + item.boxes, 0);

  return (
    <section className="invoice-doc" aria-label="Invoice">
      <header className="invoice-doc-head">
        <img src="/brand/chills-logo-invoice.png" alt={company.name} />
        <div>
          <strong>{copy.invoices.challanTitle}</strong>
          <span>{company.name}</span>
          {company.gstin ? <small>GSTIN {company.gstin}</small> : null}
        </div>
      </header>
      <p className="invoice-doc-invocation">{copy.invoices.invocation}</p>

      <div className="invoice-doc-meta">
        <div><span>{copy.invoices.challanNo}</span><strong>{bill.invoiceNumber}</strong></div>
        <div><span>{copy.invoices.date}</span><strong>{new Date(bill.invoiceDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</strong></div>
      </div>

      <div className="invoice-doc-party">
        <span>Bill to</span>
        <strong>{bill.partyName}</strong>
        {bill.billingAddress ? <small>{bill.billingAddress}</small> : null}
        <small>
          {[bill.phone && `Ph ${bill.phone}`, bill.gstNumber && `GSTIN ${bill.gstNumber}`, bill.routeCode && `Beat ${bill.routeCode}`, bill.assignedVehicleNumber && bill.assignedVehicleNumber]
            .filter(Boolean)
            .join(" · ")}
        </small>
      </div>

      <table className="invoice-doc-table">
        <thead>
          <tr>
            <th>{copy.invoices.itemDescription}</th>
            <th>Boxes</th>
            <th>{copy.invoices.rate}</th>
            <th>{copy.invoices.amount}</th>
          </tr>
        </thead>
        <tbody>
          {bill.items.map((item) => (
            <tr key={item.sku}>
              <td>
                <strong>{item.productName}</strong>
                <small>{item.unitsPerBox} per box · GST {item.gstRate}%</small>
              </td>
              <td>{item.boxes}</td>
              <td>{item.rate.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
              <td>{item.lineTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="invoice-doc-totals">
        <span className="invoice-doc-count">{totalBoxes} boxes · {bill.items.length} items</span>
        <dl>
          <div><dt>Taxable value</dt><dd>{money(bill.subtotalAmount)}</dd></div>
          <div><dt>GST (included)</dt><dd>{money(bill.gstAmount)}</dd></div>
          <div className="invoice-doc-strong"><dt>{copy.invoices.finalBillAmount}</dt><dd>{money(bill.totalAmount)}</dd></div>
          <div><dt>{copy.invoices.oldBalanceAmount}</dt><dd>{money(bill.oldBalance)}</dd></div>
          <div><dt>Paid</dt><dd>− {money(bill.paidAmount)}</dd></div>
          <div className="invoice-doc-due"><dt>{copy.invoices.totalBalanceDue}</dt><dd>{money(bill.totalBalanceDue)}</dd></div>
        </dl>
      </div>
    </section>
  );
}
