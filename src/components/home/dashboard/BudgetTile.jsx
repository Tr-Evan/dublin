import { Wallet } from "lucide-react";
import useBudgetSummary from "../../../hooks/useBudgetSummary";
import { getSettlement } from "../../../utils/settlement";
import BentoTile from "./BentoTile";

const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });

/** Monté uniquement pour `admin` et `traveler` : un proche ne déclenche aucune lecture du budget. */
export default function BudgetTile({ tripId, userId }) {
  const { expenses, members, loading, error } = useBudgetSummary(tripId);
  const spent = expenses.filter((expense) => !expense.is_reimbursement);
  const total = spent.reduce((sum, expense) => sum + Number(expense.amount), 0);
  const mine = spent.filter((expense) => expense.payer_id === userId).reduce((sum, expense) => sum + Number(expense.amount), 0);
  const settlement = getSettlement(expenses, members);
  const name = (id) => (id === userId ? "vous" : members.find((member) => member.user_id === id)?.display_name ?? "un voyageur");

  return (
    <BentoTile icon={Wallet} eyebrow="Budget" title="Les comptes" to={`/trip/${tripId}/budget`} linkLabel="Ouvrir le budget" loading={loading} error={error}>
      {!error && (
        <>
          <p className="text-3xl font-semibold tabular-nums text-fg">{euros.format(total)}</p>
          <p className="mt-1 text-xs text-muted">{spent.length} dépense(s) · dont {euros.format(mine)} payés par vous</p>
          {spent.length > 0 && (
            <p className="mt-4 rounded-2xl bg-surface p-3 text-sm leading-6 text-slate-300">
              {!settlement.amount ? settlement.message : settlement.debtor === userId
                ? <>Vous devez <strong className="text-fg">{euros.format(settlement.amount)}</strong> à {name(settlement.creditor)}.</>
                : <>{name(settlement.debtor)} doit <strong className="text-fg">{euros.format(settlement.amount)}</strong> à {name(settlement.creditor)}.</>}
            </p>
          )}
        </>
      )}
    </BentoTile>
  );
}
