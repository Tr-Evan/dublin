import { supabase } from "./supabaseClient";

let channelSequence = 0;

export function subscribeToTripChanges(topic, tripId, tables, onChange) {
  if (!supabase || typeof tripId !== "string" || !tripId.trim()) return null;

  let channel = supabase.channel(`${topic}-${tripId}-${++channelSequence}`);
  for (const table of tables) {
    channel = channel.on(
      "postgres_changes",
      { event: "*", schema: "public", table, filter: `trip_id=eq.${tripId}` },
      onChange,
    );
  }
  return channel.subscribe();
}

export function removeTripChangesChannel(channel) {
  if (supabase && channel) void supabase.removeChannel(channel);
}
