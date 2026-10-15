export type LineAmountInput = {
  quantityBoxes: number;
  unitsPerBox: number;
  pricePerBox: number;
  gstRate: number;
  discountRate?: number;
};

export function calculateLineAmount(input: LineAmountInput) {
  const gross = input.quantityBoxes * input.pricePerBox;
  const discountAmount = gross * ((input.discountRate ?? 0) / 100);
  const lineTotal = gross - discountAmount;
  const taxableValue = lineTotal / (1 + input.gstRate / 100);
  const gstAmount = lineTotal - taxableValue;

  return {
    gross: roundMoney(gross),
    discountAmount: roundMoney(discountAmount),
    taxableValue: roundMoney(taxableValue),
    gstAmount: roundMoney(gstAmount),
    lineTotal: roundMoney(lineTotal)
  };
}

export function invoicePaymentStatus(totalAmount: number, paidAmount: number): "Unpaid" | "Partially Paid" | "Paid" {
  if (paidAmount <= 0) return "Unpaid";
  if (paidAmount >= totalAmount) return "Paid";
  return "Partially Paid";
}

export function exceedsCreditLimit(outstanding: number, invoiceTotal: number, creditLimit: number) {
  return outstanding + invoiceTotal > creditLimit;
}

export function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
