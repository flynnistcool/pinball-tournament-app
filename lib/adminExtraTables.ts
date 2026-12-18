// 📊 Zusatz-Tabellen unter dem Turnier (Admin) – reine Rechnung aus den Turnierdaten, speichert nichts.
//   🎰 Flipper heute: je Flipper wie oft gespielt, Ø-Score, bester Score des Abends
//   🔥 Serien heute: längste Siegesserie (Platz 1 in aufeinanderfolgenden Durchgängen/Runden), Siege, Ø Platz
// 🤖 Bots zählen hier nicht (wie im Rückblick lib/tournamentRecap.ts).

import { toScore, type MmData } from "@/lib/myMatch";
import { rotationBlocksFrom, rotationWaveMap } from "@/lib/rotationTurn";
import type { StageView } from "@/lib/finaleFeed";

/** 🏆 ein entschiedenes Finale-Spiel (neues Finale): wer hat gespielt, wer gewonnen */
export type FinaleSeriesGame = { id: string; players: string[]; winner: string };

/** Finale-Spiele in Spielreihenfolge (je Feld) – Kampflos-Siege zählen nicht */
export function finaleSeriesGames(stage: StageView | null | undefined): FinaleSeriesGame[] {
  const out: FinaleSeriesGame[] = [];
  if (!stage) return out;
  for (const f of stage.fields) {
    if (f.ko) {
      for (const m of f.ko.matches) {
        const ids = [m.a?.id, m.b?.id].filter((x): x is string => !!x);
        for (const g of m.games) if (g.winner && ids.length === 2) out.push({ id: g.id, players: ids, winner: String(g.winner) });
      }
    } else if (f.race) {
      const all = f.race.order.map((p) => String(p.id));
      for (const g of f.race.games) {
        if (!g.winner) continue;
        const absent = new Set((g.absent_ids ?? []).map(String));
        const ids = g.scores ? Object.keys(g.scores) : all.filter((id) => !absent.has(id));
        if (!ids.includes(String(g.winner))) ids.push(String(g.winner));
        out.push({ id: g.id, players: ids, winner: String(g.winner) });
      }
    } else {
      const ds = f.duels.slice().sort((x, y) => (x.leg ?? 0) - (y.leg ?? 0) || (x.round_no ?? 0) - (y.round_no ?? 0));
      for (const d of ds) {
        if (!d.winner || d.walkover) continue;
        out.push({ id: d.id, players: [String(d.a.id), String(d.b.id)], winner: String(d.winner) });
      }
    }
  }
  return out;
}

type Data = MmData;

export type MachineTodayRow = {
  machineId: string;
  name: string;
  icon: string | null;
  /** Anzahl Scores heute (ohne Bots, ohne „nicht angetreten“) */
  games: number;
  avg: number;
  best: number;
  bestNames: string[];
};

export type StreakTodayRow = {
  playerId: string;
  name: string;
  /** längste Folge von Platz 1 */
  longest: number;
  /** läuft gerade noch (bis zum letzten gespielten Schritt) */
  current: number;
  wins: number;
  games: number;
  avgPos: number | null;
};

function botIds(data: Data): Set<string> {
  // is_bot kommt in den Admin-Turnierdaten mit (/api/tournaments/load)
  const list = data.players as (MmData["players"][number] & { is_bot?: boolean | null })[];
  return new Set(list.filter((p) => p.is_bot === true).map((p) => String(p.id)));
}

/** 🎰 Flipper heute (nicht bei Timeplay/DYP – dort gibt es keine vergleichbaren Scores) */
export function machinesToday(data: Data): MachineTodayRow[] {
  const fmt = String(data.tournament?.format ?? "").toLowerCase();
  if (fmt === "timeplay" || fmt === "dyp_round_robin") return [];
  const bots = botIds(data);
  const nameOf = new Map(data.players.map((p) => [String(p.id), String(p.name ?? "?")]));
  const machineOfMatch = new Map(data.matches.map((m) => [String(m.id), m.machine_id ? String(m.machine_id) : null]));
  const acc = new Map<string, { sum: number; n: number; best: number; bestIds: string[] }>();
  for (const mp of data.match_players) {
    if (mp.absent || bots.has(String(mp.player_id))) continue;
    const s = toScore(mp.score);
    if (s == null || s <= 0) continue;
    const mid = machineOfMatch.get(String(mp.match_id));
    if (!mid) continue;
    const a = acc.get(mid) ?? { sum: 0, n: 0, best: -1, bestIds: [] };
    a.sum += s;
    a.n += 1;
    if (s > a.best) {
      a.best = s;
      a.bestIds = [String(mp.player_id)];
    } else if (s === a.best && !a.bestIds.includes(String(mp.player_id))) {
      a.bestIds.push(String(mp.player_id));
    }
    acc.set(mid, a);
  }
  const machById = new Map(data.machines.map((m) => [String(m.id), m]));
  return Array.from(acc.entries())
    .map(([mid, a]) => {
      const m = machById.get(mid);
      return {
        machineId: mid,
        name: String(m?.name ?? "?"),
        icon: (m?.icon_emoji ?? "").trim() || null,
        games: a.n,
        avg: Math.round(a.sum / a.n),
        best: a.best,
        bestNames: a.bestIds.map((id) => nameOf.get(id) ?? "?"),
      };
    })
    .sort((x, y) => y.games - x.games || x.name.localeCompare(y.name));
}

/** 🔥 Serien heute – Schritte wie im Rückblick: Round the Pinball = Durchgang, sonst Rundennummer */
export function streaksToday(data: Data, finale: readonly FinaleSeriesGame[] = []): StreakTodayRow[] {
  const rotation = String(data.tournament?.format ?? "").toLowerCase() === "rotation";
  const bots = botIds(data);
  const matchById = new Map(data.matches.map((m) => [String(m.id), m]));

  const stepOf = new Map<string, number>(); // "match|player" → Schritt
  if (rotation) {
    const matchIds = data.matches.map((m) => String(m.id));
    const blocks = rotationBlocksFrom(data.rounds, data.matches);
    const wm = rotationWaveMap(matchIds, data.match_players as never, undefined, blocks);
    for (const [k, w] of Array.from(wm.entries())) stepOf.set(k, Number(w));
  } else {
    const roundNo = new Map(data.rounds.map((r) => [String(r.id), Number(r.number ?? 0)]));
    for (const mp of data.match_players) {
      const no = roundNo.get(String(matchById.get(String(mp.match_id))?.round_id ?? "")) ?? 0;
      if (no > 0) stepOf.set(String(mp.match_id) + "|" + String(mp.player_id), no);
    }
  }

  // Spieler → Schritt → bester Platz; dazu Siege / Spiele / Platzsumme
  const posBy = new Map<string, Map<number, number>>();
  const wins: Record<string, number> = {};
  const games: Record<string, number> = {};
  const posSum: Record<string, number> = {};
  let maxStep = 0;
  for (const mp of data.match_players) {
    if (mp.absent || mp.position == null) continue;
    const id = String(mp.player_id);
    if (bots.has(id)) continue;
    const pos = Number(mp.position);
    games[id] = (games[id] ?? 0) + 1;
    posSum[id] = (posSum[id] ?? 0) + pos;
    if (pos === 1) wins[id] = (wins[id] ?? 0) + 1;
    const st = stepOf.get(String(mp.match_id) + "|" + id);
    if (!st) continue;
    maxStep = Math.max(maxStep, st);
    const m = posBy.get(id) ?? new Map<number, number>();
    m.set(st, Math.min(m.get(st) ?? Infinity, pos));
    posBy.set(id, m);
  }

  // 🏆 Finale: Siege/Spiele zählen mit (Ø Platz bleibt Vorrunde)
  const prelimGames: Record<string, number> = { ...games };
  for (const g of finale) {
    for (const id of g.players) {
      if (bots.has(id)) continue;
      games[id] = (games[id] ?? 0) + 1;
      if (id === g.winner) wins[id] = (wins[id] ?? 0) + 1;
    }
  }

  const out: StreakTodayRow[] = [];
  for (const p of data.players) {
    const id = String(p.id);
    if (bots.has(id) || !games[id]) continue;
    const m = posBy.get(id);
    let longest = 0;
    let cur = 0;
    let lastPlayed = 0;
    if (m) {
      for (const st of Array.from(m.keys())) lastPlayed = Math.max(lastPlayed, st);
      for (let st = 1; st <= maxStep; st++) {
        if (m.get(st) === 1) cur++;
        else cur = 0;
        if (cur > longest) longest = cur;
        if (st === lastPlayed) break; // „läuft noch“ = bis zum letzten eigenen Spiel
      }
    }
    // 🏆 Serie geht im Finale weiter (eigene Spiele der Reihe nach)
    for (const g of finale) {
      if (!g.players.includes(id)) continue;
      if (g.winner === id) cur++;
      else cur = 0;
      if (cur > longest) longest = cur;
    }
    out.push({
      playerId: id,
      name: String(p.name ?? "?"),
      longest,
      current: cur,
      wins: wins[id] ?? 0,
      games: games[id],
      avgPos: prelimGames[id] ? Math.round((posSum[id] / prelimGames[id]) * 100) / 100 : null,
    });
  }
  return out.sort(
    (a, b) =>
      b.longest - a.longest ||
      b.current - a.current ||
      (a.avgPos ?? 99) - (b.avgPos ?? 99) ||
      b.wins - a.wins ||
      a.name.localeCompare(b.name)
  );
}

// ── 🧮 Score-Summen: alle Scores je Spieler zusammengezählt (Vorrunde | Finale) ─────────────────────────────

export type ScoreSumRow = {
  playerId: string;
  name: string;
  prelim: number;
  prelimGames: number;
  finale: number;
  finaleGames: number;
};

/** Finale-Scores je Spieler (alle Arten: Jeder gegen jeden, Super-Finale-Blöcke, K.-o.) – wie lib/finaleBalance, aber ohne Flipper-Zuordnung */
export function finaleScoreSums(stage: StageView | null | undefined): Map<string, { sum: number; games: number }> {
  const out = new Map<string, { sum: number; games: number }>();
  if (!stage) return out;
  const add = (scores: Record<string, number | null | undefined> | null | undefined) => {
    for (const [pid, v] of Object.entries(scores ?? {})) {
      if (typeof v !== "number" || !(v > 0)) continue;
      const e = out.get(String(pid)) ?? { sum: 0, games: 0 };
      e.sum += v;
      e.games += 1;
      out.set(String(pid), e);
    }
  };
  for (const f of stage.fields) {
    if (f.ko) {
      for (const m of f.ko.matches) for (const g of m.games) add(g.scores);
    } else if (f.race) {
      for (const g of f.race.games) add(g.scores);
    } else {
      for (const d of f.duels) {
        if (!d.winner || d.walkover) continue;
        add({ [d.a.id]: d.score_a, [d.b.id]: d.score_b });
      }
    }
  }
  return out;
}

/** Vorrunde: alle eingetragenen Scores (> 0, nicht „nicht angetreten“) je Spieler + Finale daneben (ohne 🤖 Bots) */
export function scoreSums(data: Data, finale: ReadonlyMap<string, { sum: number; games: number }> = new Map()): ScoreSumRow[] {
  const rows = new Map<string, ScoreSumRow>();
  const bots = botIds(data);
  for (const p of data.players ?? []) {
    if (bots.has(String(p.id))) continue;
    rows.set(String(p.id), { playerId: String(p.id), name: String(p.name ?? "?"), prelim: 0, prelimGames: 0, finale: 0, finaleGames: 0 });
  }
  for (const mp of data.match_players ?? []) {
    if ((mp as { absent?: boolean | null }).absent) continue;
    const s = toScore(mp.score);
    if (s == null || !(s > 0)) continue;
    const r = rows.get(String(mp.player_id));
    if (!r) continue;
    r.prelim += s;
    r.prelimGames += 1;
  }
  for (const [pid, f] of Array.from(finale.entries())) {
    const r = rows.get(pid);
    if (!r) continue;
    r.finale += f.sum;
    r.finaleGames += f.games;
  }
  return Array.from(rows.values()).filter((r) => r.prelimGames > 0 || r.finaleGames > 0);
}
