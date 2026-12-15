import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, ArrowRight, Plus, ReceiptEuro, Trash2, Wallet } from "lucide-react";
import { useAdminAuth } from "../auth/AdminAuth";
import Alert from "../components/ui/Alert";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import EmptyState from "../components/ui/EmptyState";
import { Input } from "../components/ui/Field";
import Modal from "../components/ui/Modal";
import PageHeader from "../components/ui/PageHeader";
import Skeleton, { LoadingState } from "../components/ui/Skeleton";
import cn from "../components/ui/cn";
import { useTrip } from "../contexts/TripContext";
import { supabase } from "../services/supabaseClient";
import { removeTripChangesChannel, subscribeToTripChanges } from "../services/realtimeService";
import { addExpense, deleteExpense, getExpenses } from "../services/budgetService";
import { getTripMembers } from "../services/tripMembersService";
import getErrorMessage from "../utils/getErrorMessage";
import { getBalances, getSettlement } from "../utils/settlement";

const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });

function getToday() {
  const today = new Date();
  const localDate = new Date(today.getTime() - today.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 10);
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
  const [adding, setAdding] = useState(false);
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
  const balances = useMemo(() => getBalances(expenses, members), [expenses, members]);
  const stats = useMemo(() => expenses.reduce((totals, expense) => {
    if (expense.is_reimbursement) return totals;
    const value = Number(expense.amount);
    totals.total += value;
    const bucket = expense.is_shared ? totals.paidShared : totals.personal;
    bucket.set(expense.payer_id, (bucket.get(expense.payer_id) || 0) + value);
    if (expense.is_shared) totals.shared += value;
    return totals;
  }, { total: 0, shared: 0, personal: new Map(), paidShared: new Map() }), [expenses]);
  const travelers = members.filter((member) => member.role !== "relative");
  const nameOf = (userId) => nameById.get(userId) || "Voyageur";
  const firstLoad = loading && dataTripId !== tripId;

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await addExpense({ tripId, title, amount: amount.replace(",", "."), expenseDate, isShared });
      setTitle("");
      setAmount("");
      setExpenseDate(getToday());
      setIsShared(true);
      setAdding(false);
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
        setError("Les comptes ont changé entre-temps. Ils viennent d'être mis à jour : vérifiez le montant avant de rembourser.");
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
    return (
      <Card as="section" padding="lg" className="mx-auto max-w-2xl">
        <Badge tone="neutral" icon={Wallet}>Réservé aux voyageurs</Badge>
        <h1 className="mt-4 text-2xl font-semibold text-fg">Budget privé</h1>
        <p className="mt-2 text-sm leading-6 text-muted">Réservé à l'organisateur et aux voyageurs.</p>
      </Card>
    );
  }

  const addButton = <Button type="button" icon={Plus} iconPosition="start" onClick={() => { setError(""); setAdding(true); }}>Ajouter une dépense</Button>;

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <PageHeader eyebrow="Budget du voyage" icon={Wallet} title="Les comptes du voyage" info="Visible par l'organisateur et les voyageurs, jamais par les proches. Les dépenses partagées sont divisées entre voyageurs." actions={canWrite ? addButton : null} />

      {error && !adding && <Alert tone="error">{error}</Alert>}

      {firstLoad ? (
        <LoadingState label="Chargement du budget…" className="grid gap-4 md:grid-cols-3">
          <Skeleton className="h-40 rounded-3xl" /><Skeleton className="h-40 rounded-3xl md:col-span-2" />
          <Skeleton className="h-44 rounded-3xl" /><Skeleton className="h-44 rounded-3xl" />
        </LoadingState>
      ) : (
        <section aria-label="Soldes" className="grid gap-4 md:grid-cols-3">
          <Card padding="lg">
            <p className="text-xs font-semibold uppercase tracking-[0.15em] text-muted">Coût total</p>
            <p className="mt-3 font-display text-4xl font-semibold tabular-nums text-fg">{euros.format(stats.total)}</p>
            <p className="mt-2 text-xs text-muted">dont {euros.format(stats.shared)} à partager</p>
          </Card>

          <Card variant="hero" padding="lg" className="flex flex-col md:col-span-2">
            <p className="text-xs font-semibold uppercase tracking-[0.15em] text-muted">Pour équilibrer</p>
            {settlement.amount ? (
              <>
                <p className="mt-3 font-display text-4xl font-semibold tabular-nums text-fg">{euros.format(settlement.amount)}</p>
                <p className="mt-2 flex flex-wrap items-center gap-2 text-sm font-semibold">
                  <span className="text-rose-200">{nameOf(settlement.debtor)}</span>
                  <ArrowRight size={16} aria-label="doit à" className="text-muted" />
                  <span className="text-emerald-300">{nameOf(settlement.creditor)}</span>
                </p>
                <div className="mt-auto pt-4">
                  {settlement.debtor === currentUserId && canWrite
                    ? <Button type="button" icon={ArrowLeftRight} iconPosition="start" loading={settling} onClick={() => void settleUp()}>{settling ? "Enregistrement…" : "Marquer comme remboursé"}</Button>
                    : <p className="text-xs text-muted">Remboursement à noter par {nameOf(settlement.debtor)}.</p>}
                </div>
              </>
            ) : <p className="mt-3 font-display text-2xl font-semibold text-emerald-300">{settlement.message}</p>}
          </Card>
        </section>
      )}

      {!firstLoad && travelers.length > 0 && (
        <section aria-labelledby="members-title">
          <h2 id="members-title" className="text-xl font-semibold text-fg">Par voyageur</h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {travelers.map(({ user_id }) => {
              const balance = Math.round((balances.get(user_id) || 0) * 100) / 100;
              return (
                <Card as="li" key={user_id}>
                  <div className="flex items-center gap-3">
                    <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-semibold uppercase text-primary">{nameOf(user_id).charAt(0)}</span>
                    <p className="min-w-0 truncate text-sm font-semibold text-fg">{nameOf(user_id)}{user_id === currentUserId ? " · vous" : ""}</p>
                  </div>
                  <p className={cn("mt-4 font-display text-2xl font-semibold tabular-nums", balance > 0 ? "text-emerald-300" : balance < 0 ? "text-rose-200" : "text-fg")}>{balance > 0 ? "+" : ""}{euros.format(balance)}</p>
                  <p className="text-xs text-muted">{balance > 0 ? "à recevoir" : balance < 0 ? "à rembourser" : "à l'équilibre"}</p>
                  <dl className="mt-4 space-y-1 border-t border-line pt-3 text-xs">
                    <div className="flex justify-between gap-3"><dt className="text-muted">Avancé pour le groupe</dt><dd className="font-semibold tabular-nums text-fg">{euros.format(stats.paidShared.get(user_id) || 0)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-muted">Dépenses perso</dt><dd className="font-semibold tabular-nums text-fg">{euros.format(stats.personal.get(user_id) || 0)}</dd></div>
                  </dl>
                </Card>
              );
            })}
          </ul>
        </section>
      )}

      <section aria-labelledby="expenses-title">
        <h2 id="expenses-title" className="text-xl font-semibold text-fg">Le détail</h2>
        {firstLoad ? <LoadingState label="Chargement des dépenses…" className="mt-4 space-y-3"><Skeleton className="h-16 rounded-2xl" /><Skeleton className="h-16 rounded-2xl" /></LoadingState>
          : expenses.length ? (
            <Card as="ul" padding="none" className="mt-4 divide-y divide-line">
              {expenses.map((expense) => (
                <li key={expense.id} className="flex items-center gap-3 p-4">
                  <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", expense.is_reimbursement ? "bg-[var(--color-success-soft)] text-emerald-300" : "bg-primary-soft text-primary")}>
                    {expense.is_reimbursement ? <ArrowLeftRight size={18} aria-hidden="true" /> : <ReceiptEuro size={18} aria-hidden="true" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-fg">{expense.title}</p>
                    <p className="mt-0.5 text-xs text-muted">{expense.is_reimbursement ? `${nameOf(expense.payer_id)} a remboursé ${nameById.get(expense.reimbursed_to) || "un membre"}` : `${nameOf(expense.payer_id)} a payé`} · {new Date(`${expense.expense_date}T00:00:00`).toLocaleDateString("fr-FR")} · {expense.is_reimbursement ? "remboursement" : expense.is_shared ? "à diviser" : "perso"}</p>
                  </div>
                  <p className="shrink-0 text-sm font-semibold tabular-nums text-fg">{euros.format(Number(expense.amount))}</p>
                  {canWrite && <Button type="button" size="sm" variant="ghost" icon={Trash2} aria-label={`Supprimer ${expense.title}`} onClick={() => void removeExpense(expense)} />}
                </li>
              ))}
            </Card>
          ) : <EmptyState className="mt-4" icon={ReceiptEuro} title="Aucune dépense pour le moment." />}
      </section>

      {canWrite && (
        <Modal open={adding} onClose={() => setAdding(false)} dismissible={!busy} eyebrow="Nouvelle dépense" title="Qui a réglé quoi ?">
          <form onSubmit={(event) => void submit(event)} className="space-y-4">
            <Input label="Quoi ?" required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Ex. Dîner du premier soir" />
            <div className="grid grid-cols-2 gap-3">
              {/* Champ texte : `type="number"` refuse la virgule du clavier français sur certains téléphones. */}
              <Input label="Combien ?" required type="text" inputMode="decimal" autoComplete="off" pattern="\d{1,8}([.,]\d{1,2})?" title="Un montant en euros, par exemple 12,50" value={amount} onChange={(event) => setAmount(event.target.value.replace(/[^\d.,]/g, ""))} placeholder="0,00 €" />
              <Input label="Date" required type="date" value={expenseDate} onChange={(event) => setExpenseDate(event.target.value)} />
            </div>
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-4">
              <span><span className="block text-sm font-semibold text-fg">Partager la dépense</span><span className="block text-xs text-muted">Divisée entre les voyageurs.</span></span>
              <span className="relative inline-flex shrink-0">
                <input type="checkbox" checked={isShared} onChange={(event) => setIsShared(event.target.checked)} className="peer sr-only" aria-label="Partager la dépense" />
                <span aria-hidden="true" className="h-6 w-11 rounded-full bg-line-strong transition-colors peer-checked:bg-primary peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-mint" />
                <span aria-hidden="true" className="pointer-events-none absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-[#fff] shadow transition-transform peer-checked:translate-x-5" />
              </span>
            </label>
            <p className="text-xs text-muted">Payé par : <span className="font-semibold text-fg">{currentUserName}</span></p>
            {error && <Alert tone="error">{error}</Alert>}
            <Button type="submit" className="w-full" icon={Plus} loading={busy}>{busy ? "Ajout…" : "Ajouter"}</Button>
          </form>
        </Modal>
      )}
    </div>
  );
}
