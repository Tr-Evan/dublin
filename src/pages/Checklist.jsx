import { useState } from "react";
import { motion } from "framer-motion";
import { Check, ListChecks, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useAdminAuth } from "../auth/AdminAuth";
import Alert from "../components/ui/Alert";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import EmptyState from "../components/ui/EmptyState";
import { Input } from "../components/ui/Field";
import PageHeader from "../components/ui/PageHeader";
import Skeleton, { LoadingState } from "../components/ui/Skeleton";
import cn from "../components/ui/cn";
import { useTrip } from "../contexts/TripContext";
import useChecklist from "../hooks/useChecklist";
import { createChecklistItem, removeChecklistItem, setChecklistItemDone } from "../services/checklistService";
import { supabase } from "../services/supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";

export default function Checklist() {
  const { session } = useAdminAuth();
  const { tripId, role } = useTrip();
  const { items, setItems, loading, error: loadError, refresh } = useChecklist();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const completedCount = items.filter((item) => item.is_done).length;
  const progress = items.length ? Math.round((completedCount / items.length) * 100) : 0;
  const groups = [
    { key: "todo", title: "À préparer", entries: items.filter((item) => !item.is_done) },
    { key: "done", title: "Dans le sac", entries: items.filter((item) => item.is_done) },
  ].filter((group) => group.entries.length);
  const canWrite = role === "admin" || role === "traveler";

  async function addItem(event) {
    event.preventDefault();
    setBusy("add");
    setError("");
    try {
      const item = await createChecklistItem({ tripId, userId: session?.user?.id, title, description });
      setItems((current) => [...current, item]);
      setTitle("");
      setDescription("");
    } catch (saveError) {
      setError(`Impossible d'ajouter cet élément. ${getErrorMessage(saveError)}`);
    } finally {
      setBusy("");
    }
  }

  async function toggleItem(item) {
    const nextDone = !item.is_done;
    setBusy(item.id);
    setError("");
    setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, is_done: nextDone } : entry));
    try {
      await setChecklistItemDone(tripId, item.id, nextDone);
    } catch (updateError) {
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, is_done: item.is_done } : entry));
      setError(`Impossible d'enregistrer la modification. ${getErrorMessage(updateError)}`);
    } finally {
      setBusy("");
    }
  }

  async function deleteItem(item) {
    setBusy(item.id);
    setError("");
    try {
      await removeChecklistItem(tripId, item.id);
      setItems((current) => current.filter((entry) => entry.id !== item.id));
    } catch (deleteError) {
      setError(`Impossible de supprimer cet élément. ${getErrorMessage(deleteError)}`);
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <PageHeader eyebrow="Avant le départ" icon={ListChecks} title="Checklist départ" description="Les essentiels à acheter et à emporter, synchronisés entre les appareils connectés.">
        <div className="mt-6 flex items-center gap-4">
          <div role="progressbar" aria-label="Préparatifs terminés" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} className="h-2.5 flex-1 overflow-hidden rounded-full bg-line-strong">
            <motion.div className="h-full rounded-full bg-primary" initial={false} animate={{ width: `${progress}%` }} />
          </div>
          <p className="shrink-0 text-sm font-semibold tabular-nums text-fg">{completedCount} / {items.length} prêts</p>
        </div>
      </PageHeader>

      {!supabase && <Alert tone="warning">Configurez Supabase pour synchroniser cette liste entre les appareils connectés.</Alert>}
      {(error || loadError) && <Alert tone="error">{error || loadError}</Alert>}

      {canWrite && (
        <Card as="form" padding="lg" onSubmit={(event) => void addItem(event)} className="grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
          <Input label="Ajouter à la liste" required maxLength={120} disabled={!session || busy === "add"} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Ex. Acheter des adaptateurs" />
          <Input label={<>Description <span className="text-muted">(facultative)</span></>} maxLength={400} disabled={!session || busy === "add"} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Ex. Celui dans le tiroir du salon" />
          <Button type="submit" icon={Plus} loading={busy === "add"} disabled={!session || !title.trim()}>{busy === "add" ? "Ajout…" : "Ajouter"}</Button>
          {!session && <p className="text-xs text-muted md:col-span-3">Connectez-vous pour ajouter et cocher des éléments.</p>}
        </Card>
      )}

      {loading && !items.length ? (
        <LoadingState label="Chargement de la liste…" className="space-y-3">
          <Skeleton className="h-16 rounded-2xl" /><Skeleton className="h-16 rounded-2xl" /><Skeleton className="h-16 rounded-2xl" />
        </LoadingState>
      ) : !items.length ? (
        <EmptyState icon={ListChecks} title="La liste est vide pour le moment." description={canWrite ? "Ajoutez le premier indispensable du voyage." : "Les voyageurs n'ont encore rien ajouté."} />
      ) : groups.map((group) => (
        <section key={group.key}>
          <h2 className="mb-3 text-xl font-semibold text-fg">{group.title} <span className="font-sans text-sm font-medium text-muted">{group.entries.length}</span></h2>
          <Card as="ul" padding="none" className="divide-y divide-line">
            {group.entries.map((item) => (
              <motion.li key={item.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex items-start gap-3 p-4">
                <button type="button" disabled={!canWrite || busy === item.id} onClick={() => void toggleItem(item)} className={cn("mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border transition disabled:cursor-not-allowed", item.is_done ? "border-primary bg-primary text-primary-foreground" : "border-line-strong text-transparent hover:border-primary")} aria-label={`${item.is_done ? "Décocher" : "Cocher"} ${item.title}`} aria-pressed={item.is_done}>
                  <Check size={15} aria-hidden="true" />
                </button>
                <div className="min-w-0 flex-1">
                  <p className={cn("text-sm font-semibold leading-6", item.is_done ? "text-muted line-through" : "text-fg")}>{item.title}</p>
                  {item.description && <p className={cn("text-xs leading-5 text-muted", item.is_done && "line-through")}>{item.description}</p>}
                </div>
                {canWrite && <Button type="button" size="sm" variant="ghost" icon={Trash2} disabled={busy === item.id} aria-label={`Supprimer ${item.title}`} onClick={() => void deleteItem(item)} />}
              </motion.li>
            ))}
          </Card>
        </section>
      ))}

      {session && <Button type="button" size="sm" variant="ghost" icon={RefreshCw} iconPosition="start" onClick={() => void refresh()}>Actualiser la checklist</Button>}
    </div>
  );
}
