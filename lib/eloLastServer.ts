// 📈 Letzte Elo-Änderung je Profil (tournament_ratings.last_delta, geschrieben von lib/eloRecalcServer.ts).
//    Vorrunde: Änderung der zuletzt fertig gewordenen Runde (RtP: Durchgang), Finale: des letzten Spiels.
//    Für Spielerliste „+7“ (Admin) und das Elo-Popup (Admin, TV, Handy).
import { supabaseAdmin } from "@/lib/supabaseServer";

type Sb = ReturnType<typeof supabaseAdmin>;

/** Profil → Änderung (nur ≠ 0). null = Spalte fehlt noch (supabase_tournament_ratings_last_delta.sql). */
export async function loadEloLast(sb: Sb, tournamentId: string): Promise<Record<string, number> | null> {
  const { data, error } = await sb
    .from("tournament_ratings")
    .select("profile_id, last_delta")
    .eq("tournament_id", tournamentId);
  if (error) return null;
  const out: Record<string, number> = {};
  for (const r of (data ?? []) as { profile_id: string | null; last_delta: number | null }[]) {
    const d = r.last_delta == null ? 0 : Number(r.last_delta);
    if (r.profile_id && Number.isFinite(d) && Math.abs(d) > 1e-6) out[String(r.profile_id)] = d;
  }
  return out;
}
