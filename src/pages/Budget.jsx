import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ArrowLeftRight, LoaderCircle, Plus, ReceiptEuro, Trash2, Wallet } from "lucide-react";
import { useAdminAuth } from "../auth/AdminAuth";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import SectionHeading from "../components/ui/SectionHeading";
import { useTrip } from "../contexts/TripContext";
import { supabase } from "../services/supabaseClient";
import { removeTripChangesChannel, subscribeToTripChanges } from "../services/realtimeService";
import { addExpense, deleteExpense, getExpenses } from "../services/budgetService";
import { getTripMembers } from "../services/tripMembersService";
import getErrorMessage from "../utils/getErrorMessage";

const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const inputClass = "mt-2 min-h-12 w-full rounded-xl border border-white/10 bg-ink/80 px-3 text-sm text-white outline-none focus:border-mint/40";

function getToday() {
  const today = new Date();
  const localDate = new Date(today.getTime() - today.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 10);
}

function getSettlement(expenses, members) {
  const travelers = members.filter(({ role }) => role !== "relative");
  if (!travelers.length) return { amount: 0, message: "Aucun voyageur ne peut être réparti.", debtor: null, creditor: null };
  const balances = new Map(travelers.map(({ user_id }) => [user_id, 0]));
  let totalShared = 0;
  expenses.filter((expense) => expense.is_shared && !expense.is_reimbursement).forEach((expense) => {
    if (!balances.has(expense.payer_id)) return;
    const amount = Number(expense.amount);
    balances.set(expense.payer_id, balances.get(expense.payer_id) + amount);
    totalShared += amount;
  });
  const share = totalShared / travelers.length;
  balances.forEach((balance, userId) => balances.set(userId, balance - share));
  expenses.filter((expense) => expense.is_reimbursement).forEach((expense) => {
    const amount = Number(expense.amount);
    if (balances.has(expense.payer_id)) balances.set(expense.payer_id, balances.get(expense.payer_id) + amount);
    if (balances.has(expense.reimbursed_to)) balances.set(expense.reimbursed_to, balances.get(expense.reimbursed_to) - amount);
  });

  const debtors = [...balances].filter(([, balance]) => balance < -0.01).sort((a, b) => a[1] - b[1]);
  const creditors = [...balances].filter(([, balance]) => balance > 0.01).sort((a, b) => b[1] - a[1]);
  if (!debtors.length || !creditors.length) return { amount: 0, message: "Les comptes sont équilibrés.", debtor: null, creditor: null };
  const amount = Math.round(Math.min(-debtors[0][1], creditors[0][1]) * 100) / 100;
  return { amount, debtor: debtors[0][0], creditor: creditors[0][0] };
}

export default function Budget() {
  const { tripId, role } = useTrip();
  const { session } = useAdminAuth();
  const [expenseRows, setExpenseRows] = useState([]);
  const [memberRows, setMemberRows] = useState([]);
  const [dataTripId, setDataTripId] = useState(null);
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [expenseDate, setExpenseDate] = useState(getToday);
  const [isShared, setIsShared] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [settling, setSettling] = useState(false);
  const [error, setError] = useState("");
  const settlementLock = useRef(false);
  const refreshRequest = useRef(0);
  const canWrite = role === "admin" || role === "traveler";
  const canReadBudget = role === "admin" || role === "traveler";
  const expenses = dataTripId === tripId ? expenseRows : [];
  const members = dataTripId === tripId ? memberRows : [];
  const nameById = useMemo(() => new Map(members.map(({ user_id, display_name }) => [user_id, display_name])), [members]);
  const currentUserId = session?.user?.id;
  const currentUserName = nameById.get(currentUserId) || session?.user?.user_metadata?.display_name || "Vous";

  const refresh = useCallback(async () => {
    const request = ++refreshRequest.current;
    if (!canReadBudget) {
      setExpenseRows([]);
      setMemberRows([]);
      setDataTripId(tripId);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [nextExpenses, nextMembers] = await Promise.all([getExpenses(tripId), getTripMembers(tripId)]);
      if (request !== refreshRequest.current) return;
      setExpenseRows(nextExpenses);
      setMemberRows(nextMembers);
      setDataTripId(tripId);
      setError("");
    } catch (loadError) {
      if (request !== refreshRequest.current) return;
      setError(`Impossible de charger le budget. ${getErrorMessage(loadError)}`);
    } finally {
      if (request === refreshRequest.current) setLoading(false);
    }
  }, [canReadBudget, tripId]);

  useEffect(() => {
    void refresh();
    if (!supabase || !canReadBudget || !tripId) return undefined;
    let active = true;
    const channel = subscribeToTripChanges("budget", tripId, ["expenses", "trip_members"], () => {
      if (active) void refresh();
    });
    return () => {
      active = false;
      removeTripChangesChannel(channel);
    };
  }, [canReadBudget, refresh, tripId]);

  const settlement = useMemo(() => getSettlement(expenses, members), [expenses, members]);
  const stats = useMemo(() => expenses.reduce((totals, expense) => {
    if (expense.is_reimbursement) return totals;
    const value = Number(expense.amount);
    totals.total += value;
    if (!expense.is_shared) totals.personal.set(expense.payer_id, (totals.personal.get(expense.payer_id) || 0) + value);
    return totals;
  }, { total: 0, personal: new Map() }), [expenses]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await addExpense({ tripId, title, amount, expenseDate, isShared });
      setTitle("");
      setAmount("");
      setExpenseDate(getToday());
      setIsShared(true);
      await refresh();
    } catch (saveError) {
      setError(`Impossible d'ajouter la dépense. ${getErrorMessage(saveError)}`);
    } finally {
      setBusy(false);
    }
  }

  async function settleUp() {
    if (settlementLock.current || !settlement.amount || !settlement.debtor || settlement.debtor !== currentUserId) return;
    settlementLock.current = true;
    setSettling(true);
    setError("");
    try {
      const [latestExpenses, latestMembers] = await Promise.all([getExpenses(tripId), getTripMembers(tripId)]);
      setExpenseRows(latestExpenses);
      setMemberRows(latestMembers);
      setDataTripId(tripId);
      const latestSettlement = getSettlement(latestExpenses, latestMembers);
      if (!latestSettlement.amount || latestSettlement.debtor !== currentUserId || !latestSettlement.creditor) {
        setError("La balance a changé. Elle vient d'être actualisée; vérifiez-la avant de rembourser.");
        return;
      }
      await addExpense({
        title: "Remboursement",
        amount: Math.round(latestSettlement.amount * 100) / 100,
        tripId,
        expenseDate: getToday(),
        isShared: false,
        isReimbursement: true,
        reimbursedTo: latestSettlement.creditor,
      });
      await refresh();
    } catch (settlementError) {
      setError(`Impossible d'enregistrer le remboursement. ${getErrorMessage(settlementError)}`);
    } finally {
      settlementLock.current = false;
      setSettling(false);
    }
  }

  async function removeExpense(expense) {
    if (!window.confirm(`Supprimer la dépense « ${expense.title} » ?`)) return;
    setError("");
    try {
      await deleteExpense(tripId, expense.id);
      setExpenseRows((current) => dataTripId === tripId ? current.filter((item) => item.id !== expense.id) : current);
    } catch (deleteError) {
      setError(`Impossible de supprimer la dépense. ${getErrorMessage(deleteError)}`);
    }
  }

  if (!canReadBudget) {
    return <section className="glass-card mx-auto max-w-2xl rounded-3xl p-6 sm:p-8">
      <Badge tone="neutral" icon={Wallet}>Accès restreint</Badge>
      <h1 className="mt-4 text-2xl font-semibold text-white">Budget privé</h1>
      <p className="mt-2 text-sm leading-6 text-slate-400">Les dépenses et remboursements sont réservés aux administrateurs et co-voyageurs authentifiés du voyage.</p>
    </section>;
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8 pb-20">
      <section className="hero-panel rounded-[2rem] p-6 sm:p-9">
        <Badge tone="mint" icon={Wallet}>{tripId ? "Budget du voyage" : "Budget partagé"}</Badge>
        <h1 className="mt-5 text-3xl font-semibold tracking-tight text-white sm:text-5xl">Les comptes du voyage</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">Suivez les dépenses communes et personnelles des membres du voyage.</p>
      </section>

      <section className="grid gap-4 md:grid-cols-3" aria-label="Statistiques du budget">
        <motion.article initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="glass-card rounded-3xl border border-white/10 p-5 sm:p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-muted">Coût total du voyage</p>
          <p className="mt-3 text-2xl font-semibold text-white sm:text-3xl">{euros.format(stats.total)}</p>
          <p className="mt-2 text-xs text-slate-400">Toutes les dépenses, personnelles et partagées</p>
        </motion.article>

        <motion.article initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className={`rounded-3xl border p-5 sm:p-6 ${settlement.amount ? "border-amber-200/20 bg-amber-200/[0.06]" : "border-mint/20 bg-mint/[0.06]"}`}>
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-muted">La balance · dépenses divisées</p>
          {settlement.amount ? (
            <p className="mt-3 text-xl font-semibold sm:text-2xl">
              <span className="text-rose-300">{nameById.get(settlement.debtor) || "Voyageur"}</span>
              <span className="text-slate-200"> doit </span>
              <span className="text-rose-200">{euros.format(settlement.amount)}</span>
              <span className="text-slate-200"> à </span>
              <span className="text-emerald-300">{nameById.get(settlement.creditor) || "Voyageur"}</span>
            </p>
          ) : <p className="mt-3 text-xl font-semibold text-emerald-300">{settlement.message}</p>}
          <p className="mt-2 text-xs text-slate-400">Calculée uniquement sur les dépenses à diviser</p>
          {settlement.amount > 0 && settlement.debtor === currentUserId && canWrite && (
            <Button
              type="button"
              icon={settling ? LoaderCircle : ArrowLeftRight}
              disabled={settling}
              onClick={() => void settleUp()}
              className="mt-4 w-full"
            >
              {settling ? "Enregistrement…" : "Rembourser la dette"}
            </Button>
          )}
        </motion.article>

        <motion.article initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="glass-card rounded-3xl border border-white/10 p-5 sm:p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-muted">Dépenses perso</p>
          {members.filter(({ role: memberRole }) => memberRole !== "relative").map(({ user_id }) => (
            <p key={user_id} className="mt-3 flex items-center justify-between gap-3 text-sm text-slate-300">
              <span>{nameById.get(user_id) || "Voyageur"} a payé</span><span className="font-semibold text-white">{euros.format(stats.personal.get(user_id) || 0)}</span>
            </p>
          ))}
          <p className="mt-2 text-xs text-slate-400">Non incluses dans la balance de remboursement</p>
        </motion.article>
      </section>

      {canWrite && <section className="glass-card rounded-3xl p-5 sm:p-6">
        <SectionHeading eyebrow="Ajouter une dépense" title="Qui a réglé quoi ?" />
        <form onSubmit={(event) => void submit(event)} className="grid gap-4 md:grid-cols-3 md:items-end">
          <label className="text-xs font-medium text-slate-300">Quoi ?<input required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Ex. Dîner du premier soir" className={inputClass} /></label>
          <label className="text-xs font-medium text-slate-300">Combien ?<input required type="number" min="0.01" max="99999999.99" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0,00 €" className={inputClass} /></label>
          <label className="text-xs font-medium text-slate-300">Date<input required type="date" value={expenseDate} onChange={(event) => setExpenseDate(event.target.value)} className={inputClass} /></label>
          <div className="grid gap-4 md:col-span-3 md:grid-cols-3 md:items-end">
            <p className="flex min-h-12 items-center rounded-xl border border-white/10 bg-ink/80 px-3 text-sm text-slate-300">Payé par : {currentUserName}</p>
            <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-white/10 bg-ink/80 px-4 text-sm font-medium text-slate-200 md:mb-0">
              <span>Partager la dépense</span>
              <span className="relative inline-flex">
                <input
                  type="checkbox"
                  checked={isShared}
                  onChange={(event) => setIsShared(event.target.checked)}
                  className="peer sr-only"
                  aria-label="Partager la dépense"
                />
                <span aria-hidden="true" className="h-6 w-11 rounded-full bg-slate-600 transition-colors peer-checked:bg-green-500 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-mint" />
                <span aria-hidden="true" className="pointer-events-none absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
              </span>
            </label>
            <Button type="submit" icon={busy ? LoaderCircle : Plus} disabled={busy}>{busy ? "Ajout…" : "Ajouter"}</Button>
          </div>
        </form>
        {error && <p role="alert" className="mt-4 rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-sm text-rose-200">{error}</p>}
      </section>}

      <section>
        <SectionHeading eyebrow="Dépenses du voyage" title="Le détail" />
        {loading ? <p className="flex items-center gap-2 text-sm text-muted"><LoaderCircle size={16} className="animate-spin" />Chargement des dépenses…</p>
          : expenses.length ? (
            <ul className="space-y-3">
              {expenses.map((expense) => (
                <li key={expense.id} className={`glass-card flex items-center gap-3 rounded-2xl p-4 ${expense.is_reimbursement ? "border border-emerald-300/20 bg-emerald-300/[0.04]" : ""}`}>
                  <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${expense.is_reimbursement ? "bg-emerald-300/10 text-emerald-300" : "bg-mint/[0.08] text-mint"}`}>
                    {expense.is_reimbursement ? <ArrowLeftRight size={18} /> : <ReceiptEuro size={18} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={`truncate font-medium ${expense.is_reimbursement ? "text-emerald-300" : "text-white"}`}>{expense.title}</p>
                    <p className="mt-1 text-xs text-muted">{expense.is_reimbursement ? `${nameById.get(expense.payer_id) || "Voyageur"} a remboursé ${nameById.get(expense.reimbursed_to) || "un membre"}` : `${nameById.get(expense.payer_id) || "Voyageur"} a payé`} · {new Date(`${expense.expense_date}T00:00:00`).toLocaleDateString("fr-FR")} · {expense.is_shared ? "à diviser" : "perso"}</p>
                  </div>
                  <p className="shrink-0 text-sm font-semibold text-white">{euros.format(Number(expense.amount))}</p>
                  {canWrite && <button type="button" onClick={() => void removeExpense(expense)} aria-label={`Supprimer ${expense.title}`} className="rounded-xl p-2 text-slate-500 transition hover:bg-rose-400/10 hover:text-rose-200"><Trash2 size={17} /></button>}
                </li>
              ))}
            </ul>
          ) : <div className="glass-card rounded-2xl p-6 text-center text-sm text-muted"><ArrowLeftRight size={20} className="mx-auto mb-2 text-mint" />Aucune dépense pour le moment.</div>}
      </section>
    </div>
  );
}
