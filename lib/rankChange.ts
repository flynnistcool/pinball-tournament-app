// ▲▼ Platz-Änderungen im Leaderboard – reine Logik.
// Vergleich: aktueller (Live-)Platz gegen den Platz am Ende der letzten fertigen Runde
// (Round the Pinball: des letzten fertigen Durchgangs). Ist in der laufenden Runde noch nichts
// eingetragen, wird mit der Runde davor verglichen (sonst wären die Pfeile sofort wieder weg).
// In Runde 1 gibt es keine Pfeile.

import { matchPoints, computeProvisionalRotationPoints } from "@/lib/points";
import { rotationBlocksFrom, rotationProgress, rotationWaveMap } from "@/lib/rotationTurn";

type RcRound = { id: string | number; number?: number | null; format?: string | null; created_at?: string | null };
type RcMatch = { id: string | number; round_id?: string | number | null };
type RcMatchPlayer = {
  match_id: string | number;
  player_id: string | number;
  position?: number | null;
  score?: number | string | null;
  start_position?: number | null;
  absent?: boolean | null;
};

export type RankChangeInput = {
  rotation: boolean;
  rounds: readonly RcRound[] | null | undefined;
  matches: readonly RcMatch[] | null | undefined;
  match_players: readonly RcMatchPlayer[] | null | undefined;
};

const hasScore = (v: unknown) => v != null && v !== "" && Number.isFinite(Number(v));

/** Punkte je Spieler (echte Plätze + bei Rotation vorläufige Punkte aus Scores) – wie die Leaderboards */
function pointsOf(
  rounds: readonly RcRound[],
  matches: readonly RcMatch[],
  mps: readonly RcMatchPlayer[],
  rotation: boolean
): Record<string, number> {
  const fmtOfRound = new Map(rounds.map((r) => [String(r.id), r.format ?? null]));
  const byMatch = new Map<string, RcMatchPlayer[]>();
  for (const mp of mps) {
    const k = String(mp.match_id);
    const list = byMatch.get(k);
    if (list) list.push(mp);
    else byMatch.set(k, [mp]);
  }
  const out: Record<string, number> = {};
  for (const m of matches) {
    const list = byMatch.get(String(m.id)) ?? [];
    const fmt = fmtOfRound.get(String(m.round_id ?? "")) ?? null;
    for (const mp of list) {
      if (mp.position == null) continue;
      const pid = String(mp.player_id);
      out[pid] = (out[pid] ?? 0) + matchPoints(Number(mp.position), list.length, fmt);
    }
  }
  if (rotation) {
    const extra = computeProvisionalRotationPoints(
      matches.map((m) => ({ id: String(m.id) })),
      mps.map((mp) => ({
        match_id: String(mp.match_id),
        player_id: String(mp.player_id),
        position: mp.position ?? null,
        score: mp.score ?? null,
      }))
    );
    for (const [pid, v] of Object.entries(extra)) out[pid] = (out[pid] ?? 0) + Number(v ?? 0);
  }
  return out;
}

/**
 * Punktestand am Vergleichszeitpunkt (Ende der letzten fertigen Runde / des letzten fertigen Durchgangs).
 * null = noch kein Vergleich möglich (z. B. Runde 1) → keine Pfeile.
 */
export function baselinePoints(input: RankChangeInput): Record<string, number> | null {
  const rounds = (input.rounds ?? []).slice();
  const matches = (input.matches ?? []).slice();
  const mps = (input.match_players ?? []).slice();
  if (!matches.length || !mps.length) return null;

  if (input.rotation) {
    const matchIds = matches.map((m) => String(m.id));
    const players = mps.map((mp) => ({ ...mp, match_id: String(mp.match_id), player_id: String(mp.player_id) }));
    const blocks = rotationBlocksFrom(rounds as any, matches as any);
    const prog = rotationProgress(matchIds, players as any, undefined, blocks);
    const waveOf = rotationWaveMap(matchIds, players as any, undefined, blocks);
    const done = prog.done ? prog.total : Math.max(0, prog.current - 1);
    const key = (mp: RcMatchPlayer) => String(mp.match_id) + "|" + String(mp.player_id);
    const laterResults = mps.some((mp) => hasScore(mp.score) && (waveOf.get(key(mp)) ?? 0) > done);
    const base = laterResults ? done : done - 1;
    if (base < 1) return null;
    // Scores nach dem Vergleichs-Durchgang weg; gespeicherte Plätze nur, wenn das Match da schon ganz fertig war
    const kept = (mp: RcMatchPlayer) => {
      const w = waveOf.get(key(mp));
      return w == null || w <= base;
    };
    const matchFinishedAtBase = new Map<string, boolean>();
    for (const mp of mps) {
      const k = String(mp.match_id);
      matchFinishedAtBase.set(k, (matchFinishedAtBase.get(k) ?? true) && kept(mp));
    }
    const before = mps.map((mp) => ({
      ...mp,
      score: kept(mp) ? mp.score ?? null : null,
      position: matchFinishedAtBase.get(String(mp.match_id)) ? mp.position ?? null : null,
    }));
    return pointsOf(rounds, matches, before, true);
  }

  // Matchplay & Co.: Runden nach Nummer; fertig = jedes Match der Runde hat alle Plätze
  const sorted = rounds.slice().sort((a, b) => Number(a.number ?? 0) - Number(b.number ?? 0));
  const mpsOfMatch = new Map<string, RcMatchPlayer[]>();
  for (const mp of mps) {
    const k = String(mp.match_id);
    const list = mpsOfMatch.get(k);
    if (list) list.push(mp);
    else mpsOfMatch.set(k, [mp]);
  }
  const matchesOfRound = (r: RcRound) => matches.filter((m) => String(m.round_id ?? "") === String(r.id));
  const roundDone = (r: RcRound) => {
    const ms = matchesOfRound(r);
    return ms.length > 0 && ms.every((m) => {
      const list = mpsOfMatch.get(String(m.id)) ?? [];
      return list.length > 0 && list.every((x) => x.position != null);
    });
  };
  let doneCount = 0;
  while (doneCount < sorted.length && roundDone(sorted[doneCount])) doneCount++;
  const laterRoundIds = new Set(sorted.slice(doneCount).map((r) => String(r.id)));
  const laterMatchIds = new Set(matches.filter((m) => laterRoundIds.has(String(m.round_id ?? ""))).map((m) => String(m.id)));
  const laterResults = mps.some((mp) => mp.position != null && laterMatchIds.has(String(mp.match_id)));
  const base = laterResults ? doneCount : doneCount - 1;
  if (base < 1) return null;
  const keepRounds = new Set(sorted.slice(0, base).map((r) => String(r.id)));
  const keepMatches = matches.filter((m) => keepRounds.has(String(m.round_id ?? "")));
  const keepMatchIds = new Set(keepMatches.map((m) => String(m.id)));
  return pointsOf(rounds, keepMatches, mps.filter((mp) => keepMatchIds.has(String(mp.match_id))), false);
}

/**
 * 📊 Punktestand nach jeder Runde (Round the Pinball: nach jedem Durchgang), für den Turnier-Rückblick.
 * Eintrag i = Stand nach Runde/Durchgang i+1 (gleiche Rechnung wie die Pfeile).
 */
export function pointsHistory(input: RankChangeInput): Record<string, number>[] {
  const rounds = (input.rounds ?? []).slice();
  const matches = (input.matches ?? []).slice();
  const mps = (input.match_players ?? []).slice();
  if (!matches.length || !mps.length) return [];
  const out: Record<string, number>[] = [];

  if (input.rotation) {
    const matchIds = matches.map((m) => String(m.id));
    const players = mps.map((mp) => ({ ...mp, match_id: String(mp.match_id), player_id: String(mp.player_id) }));
    const blocks = rotationBlocksFrom(rounds as any, matches as any);
    const total = rotationProgress(matchIds, players as any, undefined, blocks).total;
    const waveOf = rotationWaveMap(matchIds, players as any, undefined, blocks);
    const key = (mp: RcMatchPlayer) => String(mp.match_id) + "|" + String(mp.player_id);
    for (let base = 1; base <= total; base++) {
      const kept = (mp: RcMatchPlayer) => {
        const w = waveOf.get(key(mp));
        return w == null || w <= base;
      };
      const fin = new Map<string, boolean>();
      for (const mp of mps) fin.set(String(mp.match_id), (fin.get(String(mp.match_id)) ?? true) && kept(mp));
      const before = mps.map((mp) => ({
        ...mp,
        score: kept(mp) ? mp.score ?? null : null,
        position: fin.get(String(mp.match_id)) ? mp.position ?? null : null,
      }));
      out.push(pointsOf(rounds, matches, before, true));
    }
    return out;
  }

  const sorted = rounds.slice().sort((a, b) => Number(a.number ?? 0) - Number(b.number ?? 0));
  const keep = new Set<string>();
  for (const r of sorted) {
    keep.add(String(r.id));
    const ms = matches.filter((m) => keep.has(String(m.round_id ?? "")));
    const ids = new Set(ms.map((m) => String(m.id)));
    out.push(pointsOf(rounds, ms, mps.filter((mp) => ids.has(String(mp.match_id))), false));
  }
  return out;
}

/**
 * Platz-Änderung je Spieler: positiv = aufgestiegen (▲), negativ = abgerutscht (▼), 0/fehlt = gleich.
 * `current`: die Spieler, die einen Platz haben (ohne Platzhalter), mit ihrem aktuell angezeigten Platz.
 * Platz vorher = Wettkampf-Platz (1,1,3 …) unter genau diesen Spielern.
 */
export function rankChanges(
  input: RankChangeInput,
  current: readonly { id: string | number; place: number | null | undefined }[]
): Record<string, number> {
  const base = baselinePoints(input);
  if (!base) return {};
  const ranked = current.filter((c) => c.place != null);
  const val = (id: string | number) => Number(base[String(id)] ?? 0);
  const out: Record<string, number> = {};
  for (const c of ranked) {
    const v = val(c.id);
    const before = 1 + ranked.filter((o) => val(o.id) > v).length;
    const d = before - Number(c.place);
    if (d !== 0) out[String(c.id)] = d;
  }
  return out;
}
