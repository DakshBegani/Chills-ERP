import { LocalInvoice } from "@/lib/local-erp";
import { displayPackSize } from "@/lib/products";

function cell(value: string | number) {
  const text = String(value).replaceAll('"', '""');
  return `"${text}"`;
}

function row(values: Array<string | number>) {
  return values.map(cell).join("\t");
}

export function downloadInvoiceExcel(invoice: LocalInvoice) {
  const lines = [
    row([`Chills ERP Invoice ${invoice.invoiceNumber}`]),
    row(["Party", invoice.partyName]),
    row(["Date", new Date(invoice.invoiceDate).toLocaleDateString("en-IN")]),
    row(["Route", invoice.routeCode, "Vehicle", invoice.assignedVehicleNumber ?? ""]),
    row(["Delivery", invoice.assignedDeliveryPersonName ?? ""]),
    "",
    row(["Item Description", "Unit Pkg", "Boxes", "Rate", "Amount"]),
    ...invoice.items.map((item) =>
      row([
        item.productName,
        displayPackSize(item),
        item.boxes,
        item.rate.toFixed(2),
        item.lineTotal.toFixed(2)
      ])
    ),
    "",
    row(["Final Bill Amount", "", "", "", invoice.totalAmount.toFixed(2)]),
    row(["Old Balance Amount", "", "", "", invoice.oldBalance.toFixed(2)]),
    row(["Total Balance Due", "", "", "", invoice.totalBalanceDue.toFixed(2)])
  ];

  const blob = new Blob(["\ufeff" + lines.join("\n")], {
    type: "application/vnd.ms-excel;charset=utf-8"
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${invoice.invoiceNumber}.xls`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
