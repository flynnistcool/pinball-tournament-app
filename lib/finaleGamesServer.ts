// 🏆 Finale-Spiele für Statistiken laden (nur Server, nur lesen). Rechnung: lib/finaleGames.ts
// Regeln (Nutzer 2026-12-15):
//   - nur BEENDETE Turniere mit abgeschlossenem Finale (laufende Finals können noch gelöscht werden)
//   - je Turnier nur das neueste Finale
//   - Spiele mit 🤖 Bot oder 🚫 Platzhalter zählen GAR NICHT (ganzes Spiel weg)
//   - zählt wie Matchplay ohne Extraball (FINALE_FORMAT)
// Fehlen die Finale-Tabellen/Spalten (SQL nicht ausgeführt) → leere Liste, nie ein Fehler.

import { fetchAllIn } from "@/lib/supabaseChunks";
import { loadStatsExclusions, type StatsExclusions } from "@/lib/statsExclusions";
import type { supabaseAdmin } from "@/lib/supabaseServer";
import {
  buildFinaleGames,
  type FinaleDuelIn,
  type FinaleGameCore,
  type FinaleGameIn,
  type FinaleGamePlayer,
  type FinaleStageIn,
  type FinaleStagePlayerIn,
} from "@/lib/finaleGames";

export { FINALE_FORMAT, FINALE_MATCH_PREFIX, finaleDuelGroups, isFinaleMatchId } from "@/lib/finaleGames";

type Sb = ReturnType<typeof supabaseAdmin>;

export type FinaleStatPlayer = FinaleGamePlayer & { profileId: string | null; name: string };
export type FinaleGame = Omit<FinaleGameCore, "players"> & {
  players: FinaleStatPlayer[];
  tournamentName: string;
  /** Turnierbeginn (tournaments.created_at) */
  tournamentAt: string | null;
  locationId: string | null;
  locationName: string | null;
  machineName: string | null;
  machineIcon: string | null;
  /** Zeitpunkt des Spiels (sonst Turnierbeginn) */
  at: string | null;
};

const CACHE_MS = 60_000;
let cacheAll: { at: number; games: FinaleGame[] } | null = null;

/** Mehrere Spalten-Varianten probieren (neueste zuerst) – fehlende SQL-Ergänzungen sind kein Fehler. */
async function selectVariants<T>(variants: string[], run: (cols: string) => Promise<{ data: T[]; error: { message: string } | null }>) {
  for (const cols of variants) {
    const r = await run(cols);
    if (!r.error) return r.data;
  }
  return null;
}

/**
 * Finale-Spiele laden. opts.tournamentIds = nur diese Turniere (sonst alle).
 * Geladen werden immer ALLE (wenige Zeilen) und 60 s je Server-Instanz zwischengespeichert – gefiltert wird im Speicher,
 * damit oft abgefragte Seiten (Rekorde, Ticker, Display) kaum Datenbank-Zugriffe kosten.
 * ex = schon geladene Statistik-Ausschlüsse (spart eine Abfrage).
 */
export async function loadFinaleGames(sb: Sb, opts: { tournamentIds?: readonly string[] } = {}, ex?: StatsExclusions): Promise<FinaleGame[]> {
  if (opts.tournamentIds && !opts.tournamentIds.length) return [];
  let games: FinaleGame[];
  if (cacheAll && Date.now() - cacheAll.at < CACHE_MS) games = cacheAll.games;
  else {
    try {
      games = await loadUncached(sb, null, ex);
      cacheAll = { at: Date.now(), games };
    } catch {
      return [];
    }
  }
  if (!opts.tournamentIds) return games;
  const want = new Set(opts.tournamentIds.map(String));
  return games.filter((g) => want.has(g.tournamentId));
}

async function loadUncached(sb: Sb, tournamentIds: readonly string[] | null, exIn?: StatsExclusions): Promise<FinaleGame[]> {
  if (tournamentIds && !tournamentIds.length) return [];

  // 1) abgeschlossene Finals
  const stageSel = "id, tournament_id, kind, created_at";
  const stRes = tournamentIds
    ? await fetchAllIn<any>([...tournamentIds], (chunk) =>
        sb.from("final_stages").select(stageSel).in("tournament_id", chunk).eq("status", "finished").order("id")
      )
    : await fetchAllIn<any>(["finished"], (chunk) => sb.from("final_stages").select(stageSel).in("status", chunk).order("id"));
  if (stRes.error || !stRes.data.length) return [];

  // 2) nur beendete Turniere
  const tIds = Array.from(new Set(stRes.data.map((s) => String(s.tournament_id))));
  const tRes = await fetchAllIn<any>(tIds, (chunk) =>
    sb.from("tournaments").select("id, name, created_at, status, location_id, locations(name)").in("id", chunk).order("id")
  );
  if (tRes.error) return [];
  const tById = new Map(tRes.data.filter((t) => String(t.status ?? "") === "finished").map((t) => [String(t.id), t]));

  // je Turnier nur das neueste Finale
  const newest = new Map<string, any>();
  for (const s of stRes.data) {
    const tid = String(s.tournament_id);
    if (!tById.has(tid)) continue;
    const prev = newest.get(tid);
    if (!prev || String(s.created_at ?? "") > String(prev.created_at ?? "")) newest.set(tid, s);
  }
  const stages: FinaleStageIn[] = Array.from(newest.values()).map((s) => ({ id: String(s.id), tournamentId: String(s.tournament_id), kind: String(s.kind ?? "") }));
  if (!stages.length) return [];
  const core = await loadCore(sb, stages);
  if (!core.length) return [];

  // 4) Profile (🤖/🚫 raus) + Flipper
  const playerIds = Array.from(new Set(core.flatMap((g) => g.players.map((p) => p.playerId))));
  const plRes = await fetchAllIn<any>(playerIds, (chunk) => sb.from("players").select("id, profile_id, name").in("id", chunk).order("id"));
  if (plRes.error) return [];
  const profileOf = new Map(plRes.data.map((p) => [String(p.id), p.profile_id ? String(p.profile_id) : null]));
  const nameOf = new Map(plRes.data.map((p) => [String(p.id), String(p.name ?? "?")]));

  const machineIds = Array.from(new Set(core.map((g) => g.machineId).filter((x): x is string => !!x)));
  const mcRes = machineIds.length
    ? await fetchAllIn<any>(machineIds, (chunk) => sb.from("machines").select("id, name, icon_emoji").in("id", chunk).order("id"))
    : { data: [] as any[], error: null };
  const machineById = new Map((mcRes.data ?? []).map((m) => [String(m.id), m]));

  const ex = exIn ?? (await loadStatsExclusions(sb));
  const out: FinaleGame[] = [];
  for (const g of core) {
    const players = g.players.map((p) => ({ ...p, profileId: profileOf.get(p.playerId) ?? null, name: nameOf.get(p.playerId) ?? "?" }));
    if (players.some((p) => p.profileId && ex.excludedProfileIds.has(p.profileId))) continue; // 🤖/🚫 → ganzes Spiel zählt nicht
    const t = tById.get(g.tournamentId);
    const m = g.machineId ? machineById.get(g.machineId) : null;
    out.push({
      ...g,
      players,
      tournamentName: String(t?.name ?? "Turnier"),
      tournamentAt: t?.created_at ?? null,
      locationId: t?.location_id ? String(t.location_id) : null,
      locationName: t?.locations?.name ? String(t.locations.name) : null,
      machineName: m?.name ? String(m.name) : null,
      machineIcon: m?.icon_emoji ?? null,
      at: g.finishedAt ?? t?.created_at ?? null,
    });
  }
  return out;
}

/** Spiele, in denen eines dieser Profile mitgespielt hat */
export function finaleGamesOfProfiles(games: readonly FinaleGame[], profileIds: Iterable<string>): FinaleGame[] {
  const set = new Set(Array.from(profileIds, String));
  return games.filter((g) => g.players.some((p) => p.profileId && set.has(p.profileId)));
}

/** Finalisten, Duelle und Spiele dieser Finals laden und in Spiele übersetzen. strict = Ladefehler werfen (Elo). */
async function loadCore(sb: Sb, stages: FinaleStageIn[], strict = false): Promise<FinaleGameCore[]> {
  if (!stages.length) return [];
  const stageIds = stages.map((s) => s.id);

  // Finalisten, Duelle, Spiele (final_stage_games fehlt vor supabase_final_stages_race.sql → keine Spiele)
  const spRes = await fetchAllIn<any>(stageIds, (chunk) =>
    sb.from("final_stage_players").select("stage_id, player_id, field").in("stage_id", chunk).order("id")
  );
  if (spRes.error) {
    if (strict) throw new Error(`Finale-Spieler laden fehlgeschlagen: ${spRes.error.message}`);
    return [];
  }
  const stagePlayers: FinaleStagePlayerIn[] = spRes.data.map((p) => ({ stageId: String(p.stage_id), playerId: String(p.player_id), field: String(p.field) }));

  const duelRowsOrNull =
    await selectVariants<any>(
      [
        "id, stage_id, player_a, player_b, machine_id, score_a, score_b, winner_player_id, finished_at, walkover",
        "id, stage_id, player_a, player_b, machine_id, score_a, score_b, winner_player_id, finished_at",
      ],
      (cols) => fetchAllIn<any>(stageIds, (chunk) => sb.from("final_duels").select(cols).in("stage_id", chunk).order("id"))
    );
  if (!duelRowsOrNull && strict) throw new Error("Finale-Duelle laden fehlgeschlagen");
  const duelRows = duelRowsOrNull ?? [];
  const duels: FinaleDuelIn[] = duelRows.map((d) => ({
    id: String(d.id),
    stageId: String(d.stage_id),
    a: String(d.player_a),
    b: String(d.player_b),
    machineId: d.machine_id ? String(d.machine_id) : null,
    scoreA: d.score_a == null ? null : Number(d.score_a),
    scoreB: d.score_b == null ? null : Number(d.score_b),
    winner: d.winner_player_id ? String(d.winner_player_id) : null,
    walkover: d.walkover === true,
    finishedAt: d.finished_at ?? null,
  }));

  const gameRows =
    (await selectVariants<any>(
      [
        "id, stage_id, field, machine_id, winner_player_id, finished_at, duel_id, scores, absent_ids",
        "id, stage_id, field, machine_id, winner_player_id, finished_at, duel_id, scores",
        "id, stage_id, field, machine_id, winner_player_id, finished_at, duel_id",
        "id, stage_id, field, machine_id, winner_player_id, finished_at",
      ],
      (cols) => fetchAllIn<any>(stageIds, (chunk) => sb.from("final_stage_games").select(cols).in("stage_id", chunk).order("id"))
    )) ?? [];
  const games: FinaleGameIn[] = gameRows.map((g) => ({
    id: String(g.id),
    stageId: String(g.stage_id),
    field: String(g.field ?? ""),
    duelId: g.duel_id ? String(g.duel_id) : null,
    machineId: g.machine_id ? String(g.machine_id) : null,
    winner: g.winner_player_id ? String(g.winner_player_id) : null,
    scores: g.scores && typeof g.scores === "object" ? (g.scores as Record<string, unknown>) : null,
    absentIds: Array.isArray(g.absent_ids) ? g.absent_ids.map(String) : [],
    finishedAt: g.finished_at ?? null,
  }));

  return buildFinaleGames(stages, stagePlayers, duels, games);
}

/** fehlt eine Finale-Tabelle (SQL noch nicht ausgeführt)? */
const missingTable = (msg: string) => /does not exist|schema cache|Could not find/i.test(msg);

/**
 * 📈 Elo im Finale: Spiele des NEUESTEN Finales eines Turniers – auch während es läuft (Elo wird wie in der Vorrunde
 * laufend gebucht), ohne Zwischenspeicher, in Spielreihenfolge. enabled = Schalter „Elo im Finale“ (Standard an).
 * Kampflose Siege / abwesende Spieler zählen nie (lib/finaleGames). Ladefehler werden geworfen (sonst würde die Elo
 * des Finales fälschlich zurückgebucht) – nur fehlende Tabellen/Spalten gelten als „kein Finale“.
 */
export async function loadFinaleGamesForElo(sb: Sb, tournamentId: string): Promise<{ enabled: boolean; games: FinaleGameCore[] }> {
  const q = (cols: string) =>
    sb.from("final_stages").select(cols).eq("tournament_id", tournamentId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  let r: any = await q("id, tournament_id, kind, elo_enabled");
  if (r.error && /elo_enabled/i.test(String(r.error.message))) r = await q("id, tournament_id, kind");
  if (r.error) {
    if (missingTable(String(r.error.message))) return { enabled: false, games: [] };
    throw new Error(`Finale laden fehlgeschlagen: ${r.error.message}`);
  }
  if (!r.data) return { enabled: false, games: [] };
  const enabled = r.data.elo_enabled !== false;
  if (!enabled) return { enabled, games: [] };
  const games = await loadCore(sb, [{ id: String(r.data.id), tournamentId: String(r.data.tournament_id), kind: String(r.data.kind ?? "") }], true);
  games.sort(
    (a, b) =>
      (a.finishedAt ? 0 : 1) - (b.finishedAt ? 0 : 1) || String(a.finishedAt ?? "").localeCompare(String(b.finishedAt ?? "")) || a.matchId.localeCompare(b.matchId)
  );
  return { enabled, games };
}

/**
 * ⭐ XP heute (Admin): Spiele des NEUESTEN Finales eines Turniers – auch während es läuft, unabhängig vom Elo-Schalter,
 * ohne Zwischenspeicher. Fehlende Tabellen → leer; andere Ladefehler werden geworfen.
 */
export async function loadFinaleGamesLive(sb: Sb, tournamentId: string): Promise<FinaleGameCore[]> {
  const r: any = await sb
    .from("final_stages")
    .select("id, tournament_id, kind")
    .eq("tournament_id", tournamentId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (r.error) {
    if (missingTable(String(r.error.message))) return [];
    throw new Error(`Finale laden fehlgeschlagen: ${r.error.message}`);
  }
  if (!r.data) return [];
  return loadCore(sb, [{ id: String(r.data.id), tournamentId: String(r.data.tournament_id), kind: String(r.data.kind ?? "") }], true);
}
