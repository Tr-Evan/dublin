import { supabase } from "./supabaseClient";

export async function getTripMembers(tripId) {
  if (!supabase) throw new Error("Configurez Supabase pour consulter les membres du voyage.");
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");

  const { data: memberships, error: membershipError } = await supabase
    .from("trip_members")
    .select("user_id, role")
    .eq("trip_id", tripId)
    .order("created_at");
  if (membershipError) throw new Error(membershipError.message);
  if (!memberships?.length) return [];

  const userIds = memberships.map(({ user_id }) => user_id);
  const { data: profiles, error: profilesError } = await supabase
    .from("profiles")
    .select("id, display_name")
    .in("id", userIds);
  if (profilesError) throw new Error(profilesError.message);

  const namesById = new Map((profiles ?? []).map(({ id, display_name }) => [id, display_name]));
  return memberships.map(({ user_id, role }) => ({
    user_id,
    role,
    display_name: namesById.get(user_id) || "Voyageur",
  }));
}
