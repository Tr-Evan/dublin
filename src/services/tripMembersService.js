import { supabase } from "./supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";

function requireSupabase(tripId) {
  if (!supabase) throw new Error("Configurez Supabase pour gérer les membres du voyage.");
  if (tripId !== undefined && !tripId) throw new Error("Aucun voyage n'est sélectionné.");
}

/** Table ou fonction absente : le SQL `add_guest_relative_access.sql` n'a pas encore été appliqué. */
export function isMissingAccessSchema(error) {
  return ["42P01", "PGRST202", "PGRST205"].includes(error?.code) || error?.status === 404;
}

/** Demandes d'accès des proches (approuvées), lisibles par l'organisateur ; vide si le schéma n'est pas migré. */
async function getApprovedGuestIds(tripId) {
  const { data, error } = await supabase
    .from("trip_access_requests")
    .select("user_id")
    .eq("trip_id", tripId)
    .eq("status", "approved");
  if (error) return new Set();
  return new Set((data ?? []).map(({ user_id }) => user_id));
}

export async function getTripMembers(tripId) {
  requireSupabase(tripId);

  const { data: memberships, error: membershipError } = await supabase
    .from("trip_members")
    .select("user_id, role")
    .eq("trip_id", tripId)
    .order("created_at");
  if (membershipError) throw new Error(getErrorMessage(membershipError));
  if (!memberships?.length) return [];

  const userIds = memberships.map(({ user_id }) => user_id);
  const [{ data: profiles, error: profilesError }, guestIds] = await Promise.all([
    supabase.from("profiles").select("id, display_name").in("id", userIds),
    getApprovedGuestIds(tripId),
  ]);
  if (profilesError) throw new Error(getErrorMessage(profilesError));

  const namesById = new Map((profiles ?? []).map(({ id, display_name }) => [id, display_name]));
  return memberships.map(({ user_id, role }) => ({
    user_id,
    role,
    display_name: namesById.get(user_id) || "Voyageur",
    // Proche entré avec un pseudonyme, sans compte.
    guest: guestIds.has(user_id),
  }));
}

/** Demandes d'accès en attente (organisateur uniquement, via RLS). */
export async function getPendingAccessRequests(tripId) {
  requireSupabase(tripId);
  const { data, error } = await supabase
    .from("trip_access_requests")
    .select("id, display_name, created_at")
    .eq("trip_id", tripId)
    .eq("status", "pending")
    .order("created_at");
  if (error) throw error;
  return data ?? [];
}

export async function reviewAccessRequest(tripId, requestId, approve) {
  requireSupabase(tripId);
  const { data, error } = await supabase.rpc("review_trip_access_request", {
    p_trip_id: tripId,
    p_request_id: requestId,
    p_approve: approve,
  });
  if (error) throw error;
  return data;
}

export async function removeTripMember(tripId, userId) {
  requireSupabase(tripId);
  const { error } = await supabase.rpc("remove_trip_member", { p_trip_id: tripId, p_user_id: userId });
  if (error) throw error;
}

/** Messages lisibles pour les erreurs de gestion des membres. */
export function getMemberActionErrorMessage(error) {
  // 23001 : code renvoyé par les versions récentes de Postgres pour une suppression bloquée (RESTRICT).
  if (["23503", "23001"].includes(error?.code)) return "Cette personne a des dépenses ou des remboursements dans le budget : supprimez-les avant de la retirer.";
  const detail = getErrorMessage(error);
  if (/already reviewed/i.test(detail)) return "Cette demande a déjà été traitée.";
  if (/not found/i.test(detail)) return "Cette personne ou cette demande n'existe plus.";
  if (/admins cannot be removed|cannot remove yourself/i.test(detail)) return "L'organisateur ne peut pas être retiré du voyage.";
  if (/only trip admins/i.test(detail)) return "Seul l'organisateur du voyage peut gérer les accès.";
  if (isMissingAccessSchema(error)) return "La gestion des accès n'est pas encore activée : appliquez le script SQL des proches invités.";
  return detail;
}
