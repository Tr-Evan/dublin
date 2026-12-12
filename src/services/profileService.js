import { supabase } from "./supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";

/*
 * Profil de l'utilisateur connecté (`public.profiles`) : nom affiché, photo (bucket privé `avatars`,
 * URL signée) et préférences. Petit magasin partagé : l'en-tête et la page « Mon compte »
 * affichent toujours la même photo, mise à jour sans rechargement.
 */

const AVATAR_BUCKET = "avatars";
const AVATAR_SIZE = 512;
const SIGNED_URL_SECONDS = 3600;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const PROFILE_COLUMNS = "id, display_name, avatar_path, preferences";

let state = { userId: null, profile: null, avatarUrl: "", loading: false, error: "", schemaReady: true };
const listeners = new Set();
let pending = null;

function setState(patch) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function subscribeProfile(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getProfileSnapshot() {
  return state;
}

function isMissingColumn(error) {
  return error?.code === "42703" || /column .* does not exist/i.test(error?.message ?? "");
}

async function signAvatar(path) {
  if (!path) return "";
  const { data, error } = await supabase.storage.from(AVATAR_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
  if (error) {
    console.warn("Photo de profil indisponible.", error);
    return "";
  }
  return data.signedUrl;
}

/** Charge (une fois par utilisateur, sauf `force`) le profil et l'URL signée de la photo. */
export async function loadMyProfile(userId, { force = false } = {}) {
  if (!supabase || !userId) {
    setState({ userId: null, profile: null, avatarUrl: "", loading: false, error: "" });
    return null;
  }
  if (!force && state.userId === userId && (state.profile || state.loading)) return pending ?? state.profile;

  setState({ userId, loading: true, error: "", ...(state.userId === userId ? {} : { profile: null, avatarUrl: "" }) });
  pending = (async () => {
    let schemaReady = true;
    let { data, error } = await supabase.from("profiles").select(PROFILE_COLUMNS).eq("id", userId).maybeSingle();
    // Base pas encore migrée (add_account_profile.sql) : le nom reste modifiable.
    if (error && isMissingColumn(error)) {
      schemaReady = false;
      ({ data, error } = await supabase.from("profiles").select("id, display_name").eq("id", userId).maybeSingle());
    }
    if (state.userId !== userId) return null;
    if (error) {
      setState({ loading: false, error: `Impossible de charger votre profil : ${getErrorMessage(error)}`, schemaReady });
      return null;
    }
    const profile = { id: userId, display_name: "", avatar_path: null, preferences: {}, ...(data ?? {}) };
    const avatarUrl = await signAvatar(profile.avatar_path);
    if (state.userId !== userId) return null;
    setState({ profile, avatarUrl, loading: false, error: "", schemaReady });
    return profile;
  })();
  try {
    return await pending;
  } finally {
    pending = null;
  }
}

async function patchProfile(userId, patch) {
  const { data, error } = await supabase.from("profiles").update(patch).eq("id", userId).select(state.schemaReady ? PROFILE_COLUMNS : "id, display_name").maybeSingle();
  if (error) {
    if (isMissingColumn(error)) throw new Error("La base n'est pas à jour pour la page Mon compte : exécutez supabase/add_account_profile.sql dans le SQL Editor Supabase.");
    throw new Error(getErrorMessage(error));
  }
  if (!data) throw new Error("Profil introuvable : reconnectez-vous puis réessayez.");
  return data;
}

/** Nom affiché : profil (visible des co-voyageurs) et métadonnées Auth (accueil, budget, position). */
export async function updateDisplayName(userId, value) {
  const displayName = value.replace(/\s+/g, " ").trim();
  if (!displayName) throw new Error("Indiquez un nom affiché.");
  if (displayName.length > 80) throw new Error("Le nom affiché est limité à 80 caractères.");
  const data = await patchProfile(userId, { display_name: displayName });
  const { error } = await supabase.auth.updateUser({ data: { display_name: displayName } });
  if (error) console.warn("Nom affiché non recopié dans le compte.", error);
  setState({ profile: { ...state.profile, ...data } });
  return data;
}

export async function updateProfilePreferences(userId, changes) {
  if (!state.schemaReady) return null;
  const preferences = { ...(state.profile?.preferences ?? {}), ...changes };
  const data = await patchProfile(userId, { preferences });
  setState({ profile: { ...state.profile, ...data } });
  return data;
}

/** Recadrage carré centré, 512 px, JPEG : léger et sans métadonnées EXIF (position GPS). */
async function prepareAvatar(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Choisissez une image JPEG, PNG ou WebP.");
  if (file.size > MAX_FILE_BYTES) throw new Error("La photo dépasse 8 Mo.");
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Impossible de préparer la photo sur cet appareil.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    if (!blob) throw new Error("Impossible de convertir la photo.");
    return blob;
  } finally {
    bitmap?.close();
  }
}

export async function uploadAvatar(userId, file) {
  if (!supabase || !userId) throw new Error("Connectez-vous pour changer votre photo.");
  if (!state.schemaReady) throw new Error("La base n'est pas à jour pour les photos de profil : exécutez supabase/add_account_profile.sql dans le SQL Editor Supabase.");
  const image = await prepareAvatar(file);
  const path = `${userId}/avatar-${crypto.randomUUID()}.jpg`;
  const { error: uploadError } = await supabase.storage.from(AVATAR_BUCKET).upload(path, image, { contentType: "image/jpeg", upsert: false });
  if (uploadError) {
    const hint = /bucket not found/i.test(uploadError.message) ? " (bucket « avatars » absent : exécutez supabase/add_account_profile.sql)" : "";
    throw new Error(`Envoi de la photo impossible : ${getErrorMessage(uploadError)}${hint}`);
  }

  const previousPath = state.profile?.avatar_path;
  let data;
  try {
    data = await patchProfile(userId, { avatar_path: path });
  } catch (profileError) {
    await supabase.storage.from(AVATAR_BUCKET).remove([path]);
    throw profileError;
  }
  if (previousPath && previousPath !== path) {
    const { error } = await supabase.storage.from(AVATAR_BUCKET).remove([previousPath]);
    if (error) console.warn("Ancienne photo de profil non supprimée.", error);
  }
  setState({ profile: { ...state.profile, ...data }, avatarUrl: await signAvatar(path) });
  return data;
}

export async function removeAvatar(userId) {
  const path = state.profile?.avatar_path;
  if (!path) return;
  const data = await patchProfile(userId, { avatar_path: null });
  const { error } = await supabase.storage.from(AVATAR_BUCKET).remove([path]);
  if (error) console.warn("Fichier de la photo de profil non supprimé.", error);
  setState({ profile: { ...state.profile, ...data }, avatarUrl: "" });
}
