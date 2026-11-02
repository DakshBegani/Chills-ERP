import { DeliveryInvoiceWorkspace } from "@/components/delivery/DeliveryInvoiceWorkspace";
import { RequireCounterRound } from "@/components/counter/RequireCounterRound";

export default function DeliveryNewInvoicePage() {
  return (
    <RequireCounterRound>
      <DeliveryInvoiceWorkspace />
    </RequireCounterRound>
  );
}
