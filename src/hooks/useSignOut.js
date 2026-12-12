import { useAdminAuth } from "../auth/AdminAuth";
import { useLocationSharing } from "../auth/LocationSharing";

/** Coupe le partage de position avant de fermer la session. */
export default function useSignOut() {
  const auth = useAdminAuth();
  const locationSharing = useLocationSharing();

  return async function signOut() {
    if (locationSharing.sharing) await locationSharing.disableSharing();
    await auth.signOut();
  };
}
