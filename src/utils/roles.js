export const ROLE_LABELS = {
  admin: "Organisateur",
  traveler: "Voyageur",
  relative: "Proche invité",
};

export const ROLE_TONES = { admin: "primary", traveler: "ocean", relative: "neutral" };

/** `admin` et `traveler` contribuent au voyage (miroir de `can_write_trip` côté base). */
export function canContribute(role) {
  return role === "admin" || role === "traveler";
}

/** Proche entré sans compte (session anonyme Supabase, pseudonyme seulement). */
export function isGuestUser(user) {
  return Boolean(user?.is_anonymous);
}
