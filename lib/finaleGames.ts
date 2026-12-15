// 🏆 Finale-Spiele → „virtuelle Matches“ für die Statistik (reine Rechnung, ohne Datenbank).
// Jedes echte Finale-Spiel zählt wie ein Matchplay-Match OHNE Extraball (Nutzer 2026-12-15):
//   🔄 Jeder gegen jeden: ein Duell (final_duels) = ein Spiel, Sieger 1., Verlierer 2.
//   ⚔️ K.-o. / Doppel-K.-o.: jedes Spiel einer Serie (final_stage_games mit duel_id) = ein Spiel
//   👑 Super-Finale in Blöcken: jedes Spiel (final_stage_games ohne duel_id) mit allen anwesenden Spielern des Feldes;
//      Sieger 1., die anderen nach Score – fehlt bei einem ein Score, teilen sich alle anderen Platz 2.
// Nicht gezählt: kampflose Siege (walkover), abwesende Spieler (absent_ids), Spiele ohne Sieger.

export const FINALE_MATCH_PREFIX = "finale:";
/** Format, als das ein Finale-Spiel in Statistiken zählt */
export const FINALE_FORMAT = "matchplay";

export const isFinaleMatchId = (id: unknown) => String(id ?? "").startsWith(FINALE_MATCH_PREFIX);

export type FinaleStageIn = { id: string; tournamentId: string; kind: string };
export type FinaleStagePlayerIn = { stageId: string; playerId: string; field: string };
export type FinaleDuelIn = {
  id: string;
  stageId: string;
  a: string;
  b: string;
  machineId: string | null;
  scoreA: number | null;
  scoreB: number | null;
  winner: string | null;
  walkover: boolean;
  finishedAt: string | null;
};
export type FinaleGameIn = {
  id: string;
  stageId: string;
  field: string;
  duelId: string | null;
  machineId: string | null;
  winner: string | null;
  scores: Record<string, unknown> | null;
  absentIds: string[];
  finishedAt: string | null;
};

export type FinaleGamePlayer = { playerId: string; position: number; score: number | null };
export type FinaleGameCore = {
  /** "finale:<id>" – nie in der Datenbank nachschlagen */
  matchId: string;
  stageId: string;
  tournamentId: string;
  kind: string;
  machineId: string | null;
  finishedAt: string | null;
  players: FinaleGamePlayer[];
  /** 👑 nur der Sieger ist bekannt (Super-Finale ohne alle Scores): Sieger schlägt jeden, die anderen untereinander zählen NICHT */
  winnerOnly: boolean;
};

const validScore = (v: unknown): number | null => {
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) && n > 0 ? n : null;
};

/** 👑 nur Sieger bekannt? (mind. 2 Verlierer, nicht alle mit Score) */
export function isWinnerOnly(ids: readonly string[], winner: string, scores: Record<string, unknown> | null): boolean {
  const others = ids.filter((id) => id !== winner);
  return others.length >= 2 && !others.every((id) => validScore(scores?.[id]) != null);
}

/**
 * Für Gegner-Duelle (Erzfeind, Direktvergleich …): Gruppen von Spielern, die gegeneinander zählen.
 * Normal = das ganze Spiel; „nur Sieger bekannt“ = je Verlierer ein Duell Sieger gegen ihn (eigene Kennung).
 */
export function finaleDuelGroups<P extends FinaleGamePlayer>(g: { matchId: string; winnerOnly: boolean; players: P[] }): { matchId: string; players: P[] }[] {
  if (!g.winnerOnly) return [{ matchId: g.matchId, players: g.players }];
  const w = g.players.find((p) => p.position === 1);
  if (!w) return [];
  return g.players.filter((p) => p !== w).map((p, i) => ({ matchId: `${g.matchId}#${i + 1}`, players: [w, p] }));
}

/** Plätze eines Spiels: Sieger 1., Rest nach Score (gleicher Score = gleicher Platz) oder alle 2. */
export function finalePositions(ids: readonly string[], winner: string, scores: Record<string, unknown> | null): FinaleGamePlayer[] {
  const others = ids.filter((id) => id !== winner);
  const scoreOf = (id: string) => validScore(scores?.[id]);
  const out: FinaleGamePlayer[] = [{ playerId: winner, position: 1, score: scoreOf(winner) }];
  const allScored = others.length > 0 && others.every((id) => scoreOf(id) != null);
  if (!allScored) {
    for (const id of others) out.push({ playerId: id, position: 2, score: scoreOf(id) });
    return out;
  }
  const sorted = [...others].sort((x, y) => (scoreOf(y) ?? 0) - (scoreOf(x) ?? 0));
  sorted.forEach((id, i) => {
    const prev = i > 0 ? sorted[i - 1] : null;
    const pos = prev != null && scoreOf(prev) === scoreOf(id) ? out[out.length - 1].position : i + 2;
    out.push({ playerId: id, position: pos, score: scoreOf(id) });
  });
  return out;
}

/** Alle echt gespielten Finale-Spiele der übergebenen Finals (je Turnier nur das übergebene Finale). */
export function buildFinaleGames(
  stages: readonly FinaleStageIn[],
  stagePlayers: readonly FinaleStagePlayerIn[],
  duels: readonly FinaleDuelIn[],
  games: readonly FinaleGameIn[]
): FinaleGameCore[] {
  const stageById = new Map(stages.map((s) => [s.id, s]));
  const duelById = new Map(duels.map((d) => [d.id, d]));
  const out: FinaleGameCore[] = [];

  // 🔄 Jeder gegen jeden: Duell = Spiel
  for (const d of duels) {
    const st = stageById.get(d.stageId);
    if (!st || st.kind !== "round_robin") continue;
    if (d.walkover || !d.winner || (d.winner !== d.a && d.winner !== d.b)) continue;
    const players = finalePositions([d.a, d.b], d.winner, { [d.a]: d.scoreA, [d.b]: d.scoreB });
    out.push({
      matchId: FINALE_MATCH_PREFIX + d.id,
      stageId: st.id,
      tournamentId: st.tournamentId,
      kind: st.kind,
      machineId: d.machineId,
      finishedAt: d.finishedAt,
      players,
      winnerOnly: false,
    });
  }

  for (const g of games) {
    const st = stageById.get(g.stageId);
    if (!st || !g.winner) continue;
    let ids: string[];
    if (g.duelId) {
      // ⚔️ K.-o.: Spiel einer Serie (auch Spiele vor einer späteren kampflosen Wertung waren echt gespielt)
      const d = duelById.get(g.duelId);
      if (!d) continue;
      ids = [d.a, d.b];
    } else {
      if (st.kind !== "race") continue;
      // 👑 Super-Finale in Blöcken: alle Spieler des Feldes außer den abwesenden
      const absent = new Set(g.absentIds);
      ids = stagePlayers.filter((p) => p.stageId === st.id && p.field === g.field && !absent.has(p.playerId)).map((p) => p.playerId);
    }
    if (ids.length < 2 || !ids.includes(g.winner)) continue;
    out.push({
      matchId: FINALE_MATCH_PREFIX + g.id,
      stageId: st.id,
      tournamentId: st.tournamentId,
      kind: st.kind,
      machineId: g.machineId,
      finishedAt: g.finishedAt,
      players: finalePositions(ids, g.winner, g.scores),
      winnerOnly: isWinnerOnly(ids, g.winner, g.scores),
    });
  }
  return out;
}
