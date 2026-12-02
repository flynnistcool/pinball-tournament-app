// 🏆 Best-Score: Statistiken aus dem Spiel-Protokoll (reine Logik, Nutzer 2026-12-02)
// Grundlage: best_score_games (jedes einzelne Spiel). Fürs Turnier zählt weiterhin nur der Bestwert je Flipper.

import type { BsGame } from "@/lib/bestScore";

export type BsPlayerMachineStat = {
  matchId: string;
  /** alle Versuche (auch abgebrochene) */
  attempts: number;
  /** Scores in Reihenfolge (nur fertige Spiele) */
  scores: number[];
  best: number | null;
  /** in welchem Versuch (1-basiert, über alle Versuche gezählt) kam der Bestwert */
  bestAttempt: number | null;
  avg: number | null;
  /** Steigerung vom ersten zum besten Score (Faktor, z. B. 2.5 = 2,5-fach) */
  gain: number | null;
};

export type BsPlayerStat = {
  playerId: string;
  games: number;
  done: number;
  aborted: number;
  machines: number;
  /** Ø Versuche, bis der Bestwert kam (über alle gespielten Flipper) */
  avgAttemptToBest: number | null;
  /** wie oft kam der Bestwert gleich im 1. Versuch */
  firstTryBests: number;
  perMachine: BsPlayerMachineStat[];
};

export type BsMachineStat = { matchId: string; games: number; players: number; avg: number | null; best: number | null; bestPlayerId: string | null };

export type BsHighlight = { key: string; icon: string; title: string; playerId?: string; matchId?: string; value: string };

export type BsStats = {
  players: BsPlayerStat[];
  machines: BsMachineStat[];
  highlights: BsHighlight[];
  totalGames: number;
};

const byStart = (a: BsGame, b: BsGame) => String(a.started_at).localeCompare(String(b.started_at)) || String(a.id).localeCompare(String(b.id));

function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
}

/** 1234567 → "1,2 Mio" / 12345 → "12.345" (kurz für Hinweise) */
export function shortScore(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toLocaleString("de-DE", { maximumFractionDigits: 1 })} Mrd`;
  if (n >= 1e6) return `${(n / 1e6).toLocaleString("de-DE", { maximumFractionDigits: 1 })} Mio`;
  return Math.round(n).toLocaleString("de-DE");
}

export function playerMachineStat(games: readonly BsGame[], playerId: string, matchId: string): BsPlayerMachineStat {
  const mine = games.filter((g) => String(g.player_id) === String(playerId) && String(g.match_id) === String(matchId)).sort(byStart);
  const scores: number[] = [];
  let best: number | null = null;
  let bestAttempt: number | null = null;
  mine.forEach((g, i) => {
    if (g.status !== "done" || g.score == null || !Number.isFinite(Number(g.score))) return;
    const s = Number(g.score);
    scores.push(s);
    if (best == null || s > best) {
      best = s;
      bestAttempt = i + 1;
    }
  });
  const first = scores[0];
  return {
    matchId,
    attempts: mine.length,
    scores,
    best,
    bestAttempt,
    avg: mean(scores),
    gain: scores.length >= 2 && first > 0 && best != null ? (best as number) / first : null,
  };
}

export function bestScoreStats(games: readonly BsGame[], matchIds: readonly string[], playerIds: readonly string[]): BsStats {
  const finished = games.filter((g) => g.status !== "playing");
  const players: BsPlayerStat[] = playerIds.map((pid) => {
    const perMachine = matchIds.map((mid) => playerMachineStat(finished, pid, mid)).filter((s) => s.attempts > 0);
    const mine = finished.filter((g) => String(g.player_id) === String(pid));
    const withBest = perMachine.filter((s) => s.bestAttempt != null);
    return {
      playerId: pid,
      games: mine.length,
      done: mine.filter((g) => g.status === "done").length,
      aborted: mine.filter((g) => g.status === "aborted").length,
      machines: perMachine.length,
      avgAttemptToBest: mean(withBest.map((s) => s.bestAttempt as number)),
      firstTryBests: withBest.filter((s) => s.bestAttempt === 1).length,
      perMachine,
    };
  });

  const machines: BsMachineStat[] = matchIds.map((mid) => {
    const here = finished.filter((g) => String(g.match_id) === String(mid));
    const doneHere = here.filter((g) => g.status === "done" && g.score != null);
    const scores = doneHere.map((g) => Number(g.score));
    const top = doneHere.slice().sort((a, b) => Number(b.score) - Number(a.score))[0];
    return {
      matchId: mid,
      games: here.length,
      players: new Set(here.map((g) => String(g.player_id))).size,
      avg: mean(scores),
      best: top ? Number(top.score) : null,
      bestPlayerId: top ? String(top.player_id) : null,
    };
  });

  // ── Highlights ──
  const highlights: BsHighlight[] = [];
  const most = players.slice().sort((a, b) => b.games - a.games)[0];
  if (most && most.games > 0) {
    highlights.push({ key: "most", icon: "🎮", title: "Meiste Spiele", playerId: most.playerId, value: `${most.games} Spiele` });
  }
  const busiest = machines.slice().sort((a, b) => b.games - a.games)[0];
  if (busiest && busiest.games > 0) {
    highlights.push({ key: "busy", icon: "🔥", title: "Beliebtester Flipper", matchId: busiest.matchId, value: `${busiest.games} Spiele` });
  }
  let jump: { pid: string; s: BsPlayerMachineStat } | null = null;
  for (const p of players) for (const s of p.perMachine) if (s.gain != null && (!jump || s.gain > (jump.s.gain as number))) jump = { pid: p.playerId, s };
  if (jump && (jump.s.gain as number) > 1.05) {
    highlights.push({
      key: "jump",
      icon: "🚀",
      title: "Größte Steigerung",
      playerId: jump.pid,
      matchId: jump.s.matchId,
      value: `${shortScore(jump.s.scores[0])} → ${shortScore(jump.s.best as number)} (×${(jump.s.gain as number).toLocaleString("de-DE", { maximumFractionDigits: 1 })})`,
    });
  }
  const sniper = players.filter((p) => p.firstTryBests > 0 && p.machines >= 2).sort((a, b) => b.firstTryBests / b.machines - a.firstTryBests / a.machines || b.firstTryBests - a.firstTryBests)[0];
  if (sniper) {
    highlights.push({
      key: "first",
      icon: "🎯",
      title: "Gleich beim 1. Versuch",
      playerId: sniper.playerId,
      value: `${sniper.firstTryBests} von ${sniper.machines} Bestwerten`,
    });
  }
  // konstantester: Ø / Bestwert am nächsten an 1 (mind. 3 Spiele an einem Flipper)
  let steady: { pid: string; s: BsPlayerMachineStat; r: number } | null = null;
  for (const p of players)
    for (const s of p.perMachine)
      if (s.scores.length >= 3 && s.best && s.avg != null) {
        const r = s.avg / s.best;
        if (!steady || r > steady.r) steady = { pid: p.playerId, s, r };
      }
  if (steady) {
    highlights.push({
      key: "steady",
      icon: "🧊",
      title: "Am konstantesten",
      playerId: steady.pid,
      matchId: steady.s.matchId,
      value: `Ø ${Math.round(steady.r * 100)} % vom Bestwert (${steady.s.scores.length} Spiele)`,
    });
  }
  const persistent = players
    .flatMap((p) => p.perMachine.filter((s) => s.bestAttempt != null && s.bestAttempt >= 3).map((s) => ({ pid: p.playerId, s })))
    .sort((a, b) => (b.s.bestAttempt as number) - (a.s.bestAttempt as number))[0];
  if (persistent) {
    highlights.push({
      key: "persist",
      icon: "💪",
      title: "Nicht aufgegeben",
      playerId: persistent.pid,
      matchId: persistent.s.matchId,
      value: `Bestwert erst im ${persistent.s.bestAttempt}. Versuch`,
    });
  }

  return { players, machines, highlights, totalGames: finished.length };
}
