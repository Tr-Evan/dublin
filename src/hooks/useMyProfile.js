import { useEffect, useSyncExternalStore } from "react";
import { useAdminAuth } from "../auth/AdminAuth";
import { getProfileSnapshot, loadMyProfile, subscribeProfile } from "../services/profileService";
import { setAccountTheme, setInterfacePreferences } from "../styles/themeEngine";

/** Profil de l'utilisateur connecté, partagé entre l'en-tête et la page « Mon compte ». */
export default function useMyProfile() {
  const { session } = useAdminAuth();
  const userId = session?.user?.id ?? null;
  const snapshot = useSyncExternalStore(subscribeProfile, getProfileSnapshot);

  useEffect(() => {
    void loadMyProfile(userId).then((profile) => {
      // Préférences enregistrées sur le compte : appliquées sur chaque appareil.
      const preferences = profile?.preferences;
      if (!preferences || typeof preferences !== "object") return;
      if (preferences.theme) setAccountTheme(preferences.theme);
      if (preferences.density || preferences.radius) setInterfacePreferences({ density: preferences.density, radius: preferences.radius });
    });
  }, [userId]);

  const current = snapshot.userId === userId;
  return {
    user: session?.user ?? null,
    profile: current ? snapshot.profile : null,
    avatarUrl: current ? snapshot.avatarUrl : "",
    loading: Boolean(userId) && (!current || snapshot.loading),
    error: current ? snapshot.error : "",
    schemaReady: snapshot.schemaReady,
    reload: () => loadMyProfile(userId, { force: true }),
  };
}

/** Nom à afficher : profil, puis métadonnées Auth, puis début de l'e-mail. */
export function displayNameOf(profile, user) {
  const metadata = user?.user_metadata ?? {};
  return (profile?.display_name || metadata.display_name || metadata.full_name || metadata.name || user?.email?.split("@")[0] || "").trim();
}
