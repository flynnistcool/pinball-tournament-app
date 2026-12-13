// 📈 Elo am ENDE eines Turniers (Server) – für "Start → Ende" bei beendeten Turnieren (Nutzer 2026-12-13).
// Vorher wurde immer die AKTUELLE Profil-Elo gezeigt – bei alten Turnieren passt das nicht.
//
// 1) Neuere Turniere (Buchungsprinzip, supabase_elo_parallel.sql): Ende = rating_before + applied_rating
// 2) Altbestand (applied_rating = NULL): Startwert des NÄCHSTEN Turniers des Spielers (dessen rating_before)
// 3) sonst kein Eintrag → Aufrufer nimmt die aktuelle Profil-Elo
//
// Nur lesen, nichts schreiben.

import type { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllIn } from "@/lib/supabaseChunks";

type Sb = ReturnType<typeof supabaseAdmin>;

type TrRow = { profile_id: string | null; rating_before: number | null; applied_rating?: number | null };

export async function tournamentEndRatings(sb: Sb, tournamentId: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};

  const { data: t } = await sb.from("tournaments").select("created_at").eq("id", tournamentId).maybeSingle();
  const createdAt = (t as { created_at: string | null } | null)?.created_at ?? null;

  // applied_rating fehlt evtl. (SQL nicht ausgeführt) → ohne nochmal
  let rows: TrRow[] = [];
  {
    const r1 = await sb.from("tournament_ratings").select("profile_id, rating_before, applied_rating").eq("tournament_id", tournamentId);
    if (!r1.error) rows = (r1.data ?? []) as TrRow[];
    else {
      const r2 = await sb.from("tournament_ratings").select("profile_id, rating_before").eq("tournament_id", tournamentId);
      rows = (r2.data ?? []) as TrRow[];
    }
  }

  const missing: string[] = [];
  for (const r of rows) {
    if (!r.profile_id) continue;
    const before = r.rating_before == null ? NaN : Number(r.rating_before);
    const applied = r.applied_rating == null ? NaN : Number(r.applied_rating);
    if (Number.isFinite(before) && Number.isFinite(applied)) out[String(r.profile_id)] = before + applied;
    else missing.push(String(r.profile_id));
  }

  // Altbestand: Startwert des nächsten Turniers dieses Spielers
  if (missing.length && createdAt) {
    const { data: later } = await sb
      .from("tournaments")
      .select("id, created_at")
      .gt("created_at", createdAt)
      .order("created_at", { ascending: true })
      .limit(1000);
    const laterList = (later ?? []) as { id: string; created_at: string }[];
    if (laterList.length) {
      const orderOf = new Map(laterList.map((x, i) => [String(x.id), i]));
      const { data: nextRows } = await fetchAllIn<{ tournament_id: string; profile_id: string; rating_before: number | null }>(
        laterList.map((x) => String(x.id)),
        (chunk) =>
          sb
            .from("tournament_ratings")
            .select("tournament_id, profile_id, rating_before")
            .in("tournament_id", chunk)
            .in("profile_id", missing)
            .order("tournament_id")
            .order("profile_id")
      );
      const best = new Map<string, { idx: number; v: number }>();
      for (const r of nextRows ?? []) {
        const v = r.rating_before == null ? NaN : Number(r.rating_before);
        if (!Number.isFinite(v)) continue;
        const idx = orderOf.get(String(r.tournament_id)) ?? Infinity;
        const cur = best.get(String(r.profile_id));
        if (!cur || idx < cur.idx) best.set(String(r.profile_id), { idx, v });
      }
      for (const [pid, b] of Array.from(best.entries())) out[pid] = b.v;
    }
  }

  return out;
}
