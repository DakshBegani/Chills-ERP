import { LocalInvoice, normalizeInvoice } from "@/lib/local-erp";
import { copy } from "@/lib/content";
import { displayPackSize } from "@/lib/products";

type InvoicePreviewProps = {
  invoice: LocalInvoice;
};

export function InvoicePreview({ invoice }: InvoicePreviewProps) {
  const normalizedInvoice = normalizeInvoice(invoice);
  return (
    <section className="invoice-preview" aria-label="Invoice preview">
      <header className="invoice-top">
        <div className="invoice-brand-lockup">
          <img src="/brand/chills-logo.png" alt="Chills Amore logo" />
          <p>{copy.invoices.invocation}</p>
        </div>
        <strong>{copy.invoices.challanTitle}</strong>
      </header>

      <div className="invoice-meta">
        <span>{copy.invoices.date}</span>
        <strong>{new Date(normalizedInvoice.invoiceDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "2-digit" })}</strong>
        <span>{copy.invoices.estimate}</span>
        <span>{copy.invoices.challanNo}</span>
        <strong>{normalizedInvoice.invoiceNumber}</strong>
      </div>

      <div className="invoice-party">
        <span>{copy.invoices.partyName}</span>
        <strong>{normalizedInvoice.partyName}</strong>
        <strong>{normalizedInvoice.phone || copy.invoices.noPhone}</strong>
      </div>

      <div className="invoice-ops">
        <span>{copy.invoices.route}: <strong>{normalizedInvoice.routeCode}</strong></span>
        <span>{copy.invoices.vehicle}: <strong>{normalizedInvoice.assignedVehicleNumber ?? copy.common.missing}</strong></span>
        <span>{copy.invoices.deliveryPerson}: <strong>{normalizedInvoice.assignedDeliveryPersonName ?? copy.common.missing}</strong></span>
      </div>

      <table className="invoice-table">
        <thead>
          <tr>
            <th>{copy.invoices.itemDescription}</th>
            <th>{copy.invoices.unitPkg}</th>
            <th>{copy.invoices.quantity}</th>
            <th>{copy.invoices.rate}</th>
            <th>{copy.invoices.amount}</th>
          </tr>
        </thead>
        <tbody>
          {normalizedInvoice.items.map((item) => (
            <tr key={item.sku}>
              <td data-label={copy.invoices.itemDescription}>{item.productName}</td>
              <td data-label={copy.invoices.unitPkg}>{displayPackSize(item)}</td>
              <td data-label={copy.invoices.quantity}>{item.boxes}</td>
              <td data-label={copy.invoices.rate}>{item.rate.toFixed(2)}</td>
              <td data-label={copy.invoices.amount}>{item.lineTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="invoice-total-row">
        <strong>{copy.invoices.finalBillAmount}</strong>
        <span>{normalizedInvoice.items.reduce((total, item) => total + item.boxes, 0)}</span>
        <strong>₹{normalizedInvoice.totalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
      </div>

      <div className="invoice-balance">
        <span>{copy.invoices.oldBalanceAmount}</span>
        <strong>₹{normalizedInvoice.oldBalance.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
        <span>{copy.payments.title}</span>
        <strong>₹{normalizedInvoice.paidAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
        <span>{copy.invoices.totalBalanceDue}</span>
        <strong>₹{normalizedInvoice.totalBalanceDue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
      </div>
    </section>
  );
}
