import { RouteOrderStartWorkspace } from "@/components/orders/RouteOrderBuilderWorkspace";
import { RequireCounterRound } from "@/components/counter/RequireCounterRound";

export default function NewOrderPage() {
  return (
    <RequireCounterRound>
      <RouteOrderStartWorkspace />
    </RequireCounterRound>
  );
}
