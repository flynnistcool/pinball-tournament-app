// 🗑 Abenteuer komplett löschen: alle Turniere des Abenteuers (je Spielweise eins) mit Matches, Scores,
// Ticker-Meldungen und Ergebnissen, dazu der Spielstand (adventure_runs). Die Erfahrung, die der Held in diesem
// Abenteuer bekommen hat (state.xpGained), wird ihm wieder abgezogen.
// Elo: Spiele gegen Bots zählen nie für Elo (recalc-elo) → hier gibt es nichts zurückzubuchen.
// Bots (Profile) bleiben – sie werden auch in anderen Abenteuern/Arcade gebraucht.

import type { supabaseAdmin } from "@/lib/supabaseServer";
import { addHeroXp } from "@/lib/adventureServer";
import { deleteScorePhotos } from "@/lib/scorePhotosServer";

type Sb = ReturnType<typeof supabaseAdmin>;

// Reihenfolge: zuerst alles, was am Turnier hängt, dann das Turnier selbst
const TOURNAMENT_TABLES = [
  "match_players",
  "matches",
  "rounds",
  "machines",
  "players",
  "standings",
  "tournament_ratings",
  "tournament_results",
  "tournament_feed",
  "tournament_feed_state",
] as const;

export async function deleteAdventure(sb: Sb, runId: string): Promise<{ deletedTournaments: string[]; xpRemoved: number }> {
  const { data: run, error: rErr } = await sb.from("adventure_runs").select("id, hero_id, state").eq("id", runId).maybeSingle();
  if (rErr) throw new Error(rErr.message);

  const { data: ts, error: tErr } = await sb.from("tournaments").select("id, code").eq("adventure_run_id", runId);
  if (tErr) throw new Error(tErr.message);

  const codes: string[] = [];
  for (const t of (ts ?? []) as { id: string; code: string }[]) {
    // 📷 Score-Fotos (Dateien + Einträge) zuerst – wirft nie
    await deleteScorePhotos(sb, t.id);
    for (const table of TOURNAMENT_TABLES) {
      const { error } = await sb.from(table).delete().eq("tournament_id", t.id);
      // Tabelle gibt es (noch) nicht → einfach weiter; alles andere abbrechen
      if (error && !/does not exist|schema cache/i.test(error.message)) throw new Error(`${table}: ${error.message}`);
    }
    const { error: dErr } = await sb.from("tournaments").delete().eq("id", t.id);
    if (dErr) throw new Error(`Turnier ${t.code}: ${dErr.message}`);
    codes.push(String(t.code));
  }

  let xpRemoved = 0;
  if (run) {
    const r = run as { hero_id: string; state: { xpGained?: number } | null };
    xpRemoved = Math.max(0, Math.round(Number(r.state?.xpGained ?? 0)) || 0);
    if (xpRemoved && r.hero_id) await addHeroXp(sb, String(r.hero_id), -xpRemoved);
    const { error: aErr } = await sb.from("adventure_runs").delete().eq("id", runId);
    if (aErr) throw new Error(`Spielstand: ${aErr.message}`);
  }
  return { deletedTournaments: codes, xpRemoved };
}
