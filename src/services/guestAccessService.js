import { supabase } from "./supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";
import { isMissingAccessSchema } from "./tripMembersService";

export const PSEUDONYM_MAX_LENGTH = 40;
export const REMOVED_MEMBER_MESSAGE = "L’organisateur vous a retiré de ce voyage. Si c’est une erreur, demandez-lui un nouveau lien d’invitation.";

function firstRow(data) {
  return (Array.isArray(data) ? data[0] : data) ?? null;
}

/**
 * Rôle et titre d'un lien d'invitation, lisibles sans compte.
 * `null` si le lien est invalide ; `{ role: null }` si la base n'expose pas encore l'aperçu.
 */
export async function getInvitationPreview(token) {
  if (!supabase) throw new Error("Les invitations sont momentanément indisponibles.");
  const { data, error } = await supabase.rpc("get_trip_invitation_preview", { p_token: token });
  if (error) {
    if (isMissingAccessSchema(error)) return { role: null, trip_title: "" };
    throw error;
  }
  return firstRow(data);
}

/** Session anonyme Supabase portant le pseudonyme (aucun e-mail, aucun mot de passe). */
export async function signInAsGuest(displayName) {
  if (!supabase) throw new Error("Les invitations sont momentanément indisponibles.");
  const { data, error } = await supabase.auth.signInAnonymously({ options: { data: { display_name: displayName } } });
  if (error) throw error;
  return data.session;
}

export async function requestTripAccess(token, displayName) {
  const { data, error } = await supabase.rpc("request_trip_access", { p_token: token, p_display_name: displayName });
  if (error) throw error;
  return firstRow(data);
}

/** Demande du visiteur courant pour ce lien, ou `null` s'il n'en a pas encore envoyé. */
export async function getMyAccessRequest(token) {
  const { data, error } = await supabase.rpc("get_my_trip_access_request", { p_token: token });
  if (error) throw error;
  return firstRow(data);
}

/** Suit la décision de l'organisateur en temps réel (RLS : le demandeur ne lit que sa demande). */
export function subscribeToAccessRequest(requestId, onChange) {
  if (!supabase || !requestId) return null;
  return supabase
    .channel(`access-request-${requestId}`)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "trip_access_requests", filter: `id=eq.${requestId}` }, onChange)
    .subscribe();
}

export function removeAccessRequestChannel(channel) {
  if (supabase && channel) void supabase.removeChannel(channel);
}

export function getGuestAccessErrorMessage(error) {
  const detail = getErrorMessage(error);
  if (/anonymous sign-ins are disabled|anonymous_provider_disabled/i.test(`${detail} ${error?.code ?? ""}`)) {
    return "L'accès sans compte n'est pas activé pour le moment. Connectez-vous ou créez un compte pour rejoindre le voyage.";
  }
  if (/invalid or expired|no longer active/i.test(detail)) return "Ce lien d’invitation est invalide, expiré ou révoqué. Demandez un nouveau lien à l’organisateur.";
  if (/removed by its organizer/i.test(detail)) return REMOVED_MEMBER_MESSAGE;
  if (/requires an account/i.test(detail)) return "Ce lien est réservé aux co-voyageurs : connectez-vous ou créez un compte.";
  if (/pseudonym/i.test(detail)) return `Choisissez un pseudonyme de 1 à ${PSEUDONYM_MAX_LENGTH} caractères.`;
  if (/too many pending/i.test(detail)) return "Trop de demandes sont en attente pour ce voyage. Réessayez plus tard.";
  if (isMissingAccessSchema(error)) return "L'accès sans compte n'est pas encore disponible pour ce voyage. Connectez-vous ou créez un compte.";
  return detail;
}
