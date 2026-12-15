// 📈 Elo je Finalist (für Finale-Matchkarte Admin, TV, Handy) – nur lesen, nichts neu rechnen.
import { supabaseAdmin } from "@/lib/supabaseServer";

/**
 * 📈 Elo je Finalist (players.id): now = Elo nach diesem Turnier (Start + gebucht), delta = Änderung im ganzen Turnier
 * (Vorrunde + Finale). Ohne Buchungs-Spalte (applied_rating) oder für 🤖 Bots: kein Eintrag.
 */
export async function finalistElo(
  sb: ReturnType<typeof supabaseAdmin>,
  tournamentId: string,
  playerIds: string[]
): Promise<Record<string, { now: number; delta: number }>> {
  if (!playerIds.length) return {};
  const [{ data: pl }, tr] = await Promise.all([
    sb.from("players").select("id, profile_id").in("id", playerIds),
    sb.from("tournament_ratings").select("profile_id, rating_before, applied_rating").eq("tournament_id", tournamentId),
  ]);
  if (tr.error) return {};
  const byProfile = new Map(
    ((tr.data ?? []) as { profile_id: string | null; rating_before: number | null; applied_rating: number | null }[]).map((r) => [
      String(r.profile_id ?? ""),
      r,
    ])
  );
  const profIds = ((pl ?? []) as { profile_id: string | null }[]).map((p) => String(p.profile_id ?? "")).filter(Boolean);
  const { data: bots } = profIds.length ? await sb.from("profiles").select("id").in("id", profIds).eq("is_bot", true) : { data: [] };
  const botIds = new Set(((bots ?? []) as { id: string }[]).map((b) => String(b.id)));
  const out: Record<string, { now: number; delta: number }> = {};
  for (const p of (pl ?? []) as { id: string; profile_id: string | null }[]) {
    const prof = String(p.profile_id ?? "");
    if (!prof || botIds.has(prof)) continue;
    const r = byProfile.get(prof);
    const before = r?.rating_before == null ? NaN : Number(r.rating_before);
    const delta = r?.applied_rating == null ? NaN : Number(r.applied_rating);
    if (Number.isFinite(before) && Number.isFinite(delta)) out[String(p.id)] = { now: before + delta, delta };
  }
  return out;
}
