// 🔢 Üblicher Score (Median) je Flipper – Server-Helfer für die Tippfehler-Prüfung (lib/scoreCheck.ts).
// Gezählt werden alle Scores > 0 von Flippern mit GLEICHEM Namen aus BEENDETEN Turnieren, höchstens 1000 je Name.
// Bots, Platzhalter und als falsch markierte Scores zählen nicht.

import type { SupabaseClient } from "@supabase/supabase-js";
import { SCORE_CHECK_FACTOR, typicalScore } from "@/lib/scoreCheck";
import { isExcludedProfile, loadStatsExclusions, type StatsExclusions } from "@/lib/statsExclusions";
import { loadFinaleGames } from "@/lib/finaleGamesServer";

/** Bisherige Scores (> 0) für einen Flippernamen – höchstens 1000. */
// 🛡️ ohne Bots, Platzhalter und als falsch markierte Scores (wie bei den Highscores)
async function scoresByName(sb: SupabaseClient, name: string, ex?: StatsExclusions): Promise<number[]> {
  const exclusions = ex ?? (await loadStatsExclusions(sb as any));
  const { data: same } = await sb.from("machines").select("id, tournament_id").eq("name", name).limit(500);
  // nur BEENDETE Turniere zählen (laufende Test-Turniere mit Fantasie-Scores fallen raus)
  const tids = Array.from(new Set(((same ?? []) as any[]).map((m) => String(m.tournament_id ?? "")).filter(Boolean)));
  if (!tids.length) return [];
  const { data: fin } = await sb.from("tournaments").select("id").in("id", tids).eq("status", "finished");
  const finished = new Set(((fin ?? []) as any[]).map((t) => String(t.id)));
  const ids = ((same ?? []) as any[]).filter((m) => finished.has(String(m.tournament_id))).map((m) => String(m.id));
  if (!ids.length) return [];
  // 🏆 Finale-Scores beendeter Turniere an Flippern gleichen Namens (ohne Bots/Platzhalter)
  const finaleScores = (await loadFinaleGames(sb as any, {}, exclusions))
    .filter((g) => g.machineName === name)
    .flatMap((g) => g.players.map((p) => p.score).filter((n): n is number => n != null && n > 0));
  const { data: rows } = await sb
    .from("match_players")
    .select("score, stats_ignored, player:players(profile_id), matches!inner(machine_id)")
    .in("matches.machine_id", ids)
    .gt("score", 0)
    .limit(1000);
  const first = (x: any) => (Array.isArray(x) ? x[0] : x);
  return [
    ...((rows ?? []) as any[])
      .filter((r) => r.stats_ignored !== true && !isExcludedProfile(exclusions, first(r.player)?.profile_id))
      .map((r) => Number(r.score))
      .filter((n) => Number.isFinite(n) && n > 0),
    ...finaleScores,
  ];
}

/** Median der bisherigen Scores für einen Flippernamen (null bei zu wenigen Daten). */
export async function typicalScoreByName(sb: SupabaseClient, name: string): Promise<number | null> {
  return typicalScore(await scoresByName(sb, name));
}

export type TypicalDetail = {
  machine_id: string;
  name: string;
  /** üblicher Score (Median) – null = zu wenige Daten, keine Prüfung */
  typical: number | null;
  count: number;
  /** kleinster / größter bisheriger Score (null ohne Daten) */
  min: number | null;
  max: number | null;
  /** Rückfrage unter low bzw. über high */
  low: number | null;
  high: number | null;
};

/** Üblicher Score je Flipper eines Turniers + Details zum Nachschauen. */
export async function typicalScoresForTournament(
  sb: SupabaseClient,
  tournamentId: string
): Promise<{ typical: Record<string, number>; details: TypicalDetail[] }> {
  const { data: ms } = await sb.from("machines").select("id, name").eq("tournament_id", tournamentId).order("name");
  const list = ((ms ?? []) as any[]).filter((m) => m.name);
  const ex = await loadStatsExclusions(sb as any);
  const byName = new Map<string, { typical: number | null; count: number; min: number | null; max: number | null }>();
  for (const name of Array.from(new Set(list.map((m) => String(m.name))))) {
    const vals = await scoresByName(sb, name, ex).catch(() => [] as number[]);
    byName.set(name, {
      typical: typicalScore(vals),
      count: vals.length,
      min: vals.length ? Math.min(...vals) : null,
      max: vals.length ? Math.max(...vals) : null,
    });
  }
  const typical: Record<string, number> = {};
  const details: TypicalDetail[] = [];
  for (const m of list) {
    const info = byName.get(String(m.name)) ?? { typical: null, count: 0, min: null, max: null };
    if (info.typical) typical[String(m.id)] = info.typical;
    details.push({
      machine_id: String(m.id),
      name: String(m.name),
      typical: info.typical,
      count: info.count,
      min: info.min,
      max: info.max,
      low: info.typical ? Math.round(info.typical / SCORE_CHECK_FACTOR) : null,
      high: info.typical ? Math.round(info.typical * SCORE_CHECK_FACTOR) : null,
    });
  }
  return { typical, details };
}
