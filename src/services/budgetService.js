import { supabase } from "./supabaseClient";

const expenseFields = "id, trip_id, payer_id, reimbursed_to, title, amount, expense_date, is_shared, is_reimbursement, created_at";

function requireTripId(tripId) {
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
}

async function getCurrentUserId() {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error) throw new Error(`Impossible de vérifier la session : ${error.message}`);
  if (!user) throw new Error("Connectez-vous avant de modifier le budget.");
  return user.id;
}

export async function getExpenses(tripId) {
  if (!supabase) throw new Error("Configurez Supabase pour consulter le budget partagé.");
  requireTripId(tripId);
  const { data, error } = await supabase
    .from("expenses")
    .select(expenseFields)
    .eq("trip_id", tripId)
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function addExpense({
  tripId,
  title,
  amount,
  expenseDate,
  isShared,
  isReimbursement = false,
  reimbursedTo = null,
}) {
  if (!supabase) throw new Error("Configurez Supabase pour enregistrer une dépense.");
  requireTripId(tripId);
  const payerId = await getCurrentUserId();
  const cleanedTitle = title.trim();
  const parsedAmount = Number(amount);
  if (!cleanedTitle || cleanedTitle.length > 160) throw new Error("Précisez une dépense (160 caractères maximum).");
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) throw new Error("Le montant doit être supérieur à zéro.");
  const parsedDate = new Date(`${expenseDate}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== expenseDate) {
    throw new Error("Choisissez une date de dépense valide.");
  }
  if (typeof isShared !== "boolean") throw new Error("Précisez si la dépense doit être divisée.");
  if (typeof isReimbursement !== "boolean") throw new Error("Précisez si la transaction est un remboursement.");
  if (isReimbursement && (isShared || !reimbursedTo || reimbursedTo === payerId)) {
    throw new Error("Un remboursement doit être non partagé et versé à un autre membre du voyage.");
  }
  if (!isReimbursement && reimbursedTo) throw new Error("Un destinataire ne peut être indiqué que pour un remboursement.");

  const { data, error } = await supabase
    .from("expenses")
    .insert({
      trip_id: tripId,
      payer_id: payerId,
      reimbursed_to: reimbursedTo,
      title: cleanedTitle,
      amount: parsedAmount,
      expense_date: expenseDate,
      is_shared: isShared,
      is_reimbursement: isReimbursement,
    })
    .select(expenseFields)
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteExpense(tripId, id) {
  if (!supabase) throw new Error("Configurez Supabase pour supprimer une dépense.");
  requireTripId(tripId);
  const { error } = await supabase.from("expenses").delete().eq("trip_id", tripId).eq("id", id);
  if (error) throw new Error(error.message);
}
