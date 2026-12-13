// 🎬 Turnier-Rückblick – reine Logik (Daten aus /api/public/tournament, speichert nichts).
// Highlights eines Turniers: Podest, Super-Finale-Sieger, höchster Score, Highscore je Flipper, meiste Siege,
// größter Aufsteiger, Führungswechsel, Duell des Abends, Elo-Gewinner, Zahlen.
// 🚫 Platzhalter/Ghosts und 🤖 Bots bekommen keine Auszeichnungen (Bots erscheinen nur im Podest, wenn sie dort stehen).

import { liveLeaderboard, toScore, type LiveRow, type MmData } from "@/lib/myMatch";
import { pointsHistory } from "@/lib/rankChange";

export type RecapFinal = {
  status: string | null;
  target_points: number | null;
  players: { player_id: string; seed: number; start_points: number; points: number }[];
} | null;

export type RecapPerson = { id: string; name: string; icon: string | null; color: string | null };

export type TournamentRecap = {
  name: string;
  finished: boolean;
  rotation: boolean;
  podium: (RecapPerson & { place: number; points: number })[];
  finalWinner: (RecapPerson & { points: number }) | null;
  topScore: (RecapPerson & { machine: string; icon: string | null; machineIcon: string | null; score: number }) | null;
  machineTops: { machine: string; machineIcon: string | null; name: string; score: number }[];
  mostWins: { names: string[]; wins: number } | null;
  climber: (RecapPerson & { from: number; to: number }) | null;
  leadChanges: number;
  steps: number;
  duel: { a: string; b: string; winsA: number; winsB: number; games: number } | null;
  eloWinner: (RecapPerson & { delta: number; now: number }) | null;
  facts: { players: number; games: number; machines: number; scoreSum: number };
  /** 📋 Endstand wie im Live-Leaderboard (ohne Platzhalter) */
  standings: (RecapPerson & { place: number; points: number; wins: number; games: number; eloDelta: number | null; isBot: boolean })[];
  /** 📈 Platz je Durchgang/Runde (Index 0 = nach Schritt 1) */
  placeHistory: { steps: number; lines: (RecapPerson & { finalPlace: number; places: number[] })[] };
  /** 🎯 meiste Punkte in einem einzigen Durchgang/Runde */
  bestStep: (RecapPerson & { points: number; step: number }) | null;
  /** 🧊 am seltensten Letzter (mind. 3 Spiele) */
  steady: (RecapPerson & { lasts: number; games: number }) | null;
  /** 🎰 Flipper mit den knappsten Ergebnissen (Abstand Platz 1 → 2) */
  closestMachine: {
    machine: string;
    machineIcon: string | null;
    avgGapPct: number;
    games: number;
    closest: { a: string; b: string; gap: number };
  } | null;
};

function placesOf(points: Record<string, number>, ids: string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const id of ids) {
    const v = points[id] ?? 0;
    out.set(id, 1 + ids.filter((o) => (points[o] ?? 0) > v).length);
  }
  return out;
}

export function tournamentRecap(data: MmData, final: RecapFinal = null): TournamentRecap {
  const rotation = String(data.tournament?.format ?? "").toLowerCase() === "rotation";
  const finished = String(data.tournament?.status ?? "") === "finished";
  const lb = liveLeaderboard(data);
  const rows = lb.rows.filter((r) => !r.placeholder);
  const rowById = new Map<string, LiveRow>(rows.map((r) => [r.id, r]));
  const person = (r: LiveRow): RecapPerson => ({ id: r.id, name: r.name, icon: r.icon, color: r.color });
  // Auszeichnungen nur für echte Spieler
  const awardable = (id: string) => {
    const r = rowById.get(String(id));
    return !!r && !r.isBot;
  };

  const machineById = new Map(data.machines.map((m) => [String(m.id), m]));
  const matchById = new Map(data.matches.map((m) => [String(m.id), m]));

  // 🥇 Podest
  const podium = rows
    .filter((r) => r.place >= 1 && r.place <= 3)
    .map((r) => ({ ...person(r), place: r.place, points: r.total }));

  // 🏆 Super-Finale
  let finalWinner: TournamentRecap["finalWinner"] = null;
  if (final && String(final.status ?? "") === "finished" && final.players?.length) {
    const best = final.players.slice().sort((a, b) => Number(b.points ?? 0) - Number(a.points ?? 0))[0];
    const r = rowById.get(String(best.player_id));
    if (r) finalWinner = { ...person(r), points: Number(best.points ?? 0) };
  }

  // 🎯 Scores
  let topScore: TournamentRecap["topScore"] = null;
  const tops = new Map<string, { name: string; score: number }>();
  let scoreSum = 0;
  let games = 0;
  const wins: Record<string, number> = {};
  for (const mp of data.match_players) {
    if (mp.absent) continue;
    const s = toScore(mp.score);
    if (s != null || mp.position != null) games++;
    if (mp.position != null && Number(mp.position) === 1 && awardable(mp.player_id)) {
      wins[String(mp.player_id)] = (wins[String(mp.player_id)] ?? 0) + 1;
    }
    if (s == null || !awardable(mp.player_id)) continue;
    scoreSum += s;
    const m = matchById.get(String(mp.match_id));
    const mach = m?.machine_id ? machineById.get(String(m.machine_id)) : undefined;
    const r = rowById.get(String(mp.player_id))!;
    if (!topScore || s > topScore.score) {
      topScore = {
        ...person(r),
        machine: String(mach?.name ?? "?"),
        machineIcon: (mach?.icon_emoji ?? "").trim() || null,
        score: s,
      };
    }
    if (mach) {
      const k = String(mach.id);
      const cur = tops.get(k);
      if (!cur || s > cur.score) tops.set(k, { name: r.name, score: s });
    }
  }
  const machineTops = Array.from(tops.entries())
    .map(([mid, v]) => {
      const mach = machineById.get(mid);
      return { machine: String(mach?.name ?? "?"), machineIcon: (mach?.icon_emoji ?? "").trim() || null, name: v.name, score: v.score };
    })
    .sort((a, b) => a.machine.localeCompare(b.machine));

  // 🔥 meiste Siege (Platz 1 in einem Match / an einem Flipper)
  let mostWins: TournamentRecap["mostWins"] = null;
  const maxW = Math.max(0, ...Object.values(wins));
  if (maxW > 0) {
    mostWins = {
      wins: maxW,
      names: Object.entries(wins)
        .filter(([, w]) => w === maxW)
        .map(([id]) => rowById.get(id)?.name ?? "?")
        .sort(),
    };
  }

  // 📈 Verlauf: größter Aufsteiger + Führungswechsel
  const hist = pointsHistory({ rotation, rounds: data.rounds, matches: data.matches, match_players: data.match_players });
  const ids = rows.map((r) => r.id);
  const placeSteps = hist.map((p) => placesOf(p, ids));
  let climber: TournamentRecap["climber"] = null;
  let leadChanges = 0;
  if (placeSteps.length >= 2) {
    const finalPlaces = new Map(rows.map((r) => [r.id, r.place]));
    let bestGain = 0;
    for (const r of rows) {
      if (r.isBot) continue;
      const to = finalPlaces.get(r.id) ?? 0;
      let worst = 0;
      for (const ps of placeSteps.slice(0, -1)) worst = Math.max(worst, ps.get(r.id) ?? 0);
      if (worst - to > bestGain) {
        bestGain = worst - to;
        climber = { ...person(r), from: worst, to };
      }
    }
    let lastLeader: string | null = null;
    for (const ps of placeSteps) {
      const leaders = ids.filter((id) => ps.get(id) === 1);
      const leader = leaders.length === 1 ? leaders[0] : null; // Gleichstand an der Spitze zählt nicht als Wechsel
      if (leader && lastLeader && leader !== lastLeader) leadChanges++;
      if (leader) lastLeader = leader;
    }
  }

  // ⚔️ Duell des Abends: meiste direkte Begegnungen, dann knappste Bilanz
  const byMatch = new Map<string, { id: string; pos: number }[]>();
  for (const mp of data.match_players) {
    if (mp.absent || mp.position == null || !awardable(mp.player_id)) continue;
    const k = String(mp.match_id);
    const list = byMatch.get(k) ?? [];
    list.push({ id: String(mp.player_id), pos: Number(mp.position) });
    byMatch.set(k, list);
  }
  const pairs = new Map<string, { a: string; b: string; winsA: number; winsB: number; games: number }>();
  for (const list of Array.from(byMatch.values())) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [x, y] = list[i].id < list[j].id ? [list[i], list[j]] : [list[j], list[i]];
        const k = x.id + "|" + y.id;
        const p = pairs.get(k) ?? { a: x.id, b: y.id, winsA: 0, winsB: 0, games: 0 };
        p.games++;
        if (x.pos < y.pos) p.winsA++;
        else if (y.pos < x.pos) p.winsB++;
        pairs.set(k, p);
      }
    }
  }
  let duel: TournamentRecap["duel"] = null;
  for (const p of Array.from(pairs.values())) {
    if (p.games < 2) continue;
    const diff = Math.abs(p.winsA - p.winsB);
    if (!duel || p.games > duel.games || (p.games === duel.games && diff < Math.abs(duel.winsA - duel.winsB))) {
      duel = { ...p };
    }
  }
  if (duel) {
    const a = rowById.get(duel.a)?.name ?? "?";
    const b = rowById.get(duel.b)?.name ?? "?";
    // Führender zuerst
    duel = duel.winsB > duel.winsA
      ? { a: b, b: a, winsA: duel.winsB, winsB: duel.winsA, games: duel.games }
      : { ...duel, a, b };
  }

  // 📈 Elo-Gewinner des Abends
  let eloWinner: TournamentRecap["eloWinner"] = null;
  for (const r of lb.eloOn ? rows : []) {
    if (r.isBot || r.eloStart == null || r.eloNow == null) continue;
    const d = Math.round(r.eloNow - r.eloStart);
    if (d > 0 && (!eloWinner || d > eloWinner.delta)) eloWinner = { ...person(r), delta: d, now: Math.round(r.eloNow) };
  }

  // 📋 Endstand (alle Zeilen, Bots inklusive – wie im Leaderboard)
  const winsAll: Record<string, number> = {};
  const gamesAll: Record<string, number> = {};
  for (const mp of data.match_players) {
    if (mp.absent || mp.position == null) continue;
    const id = String(mp.player_id);
    gamesAll[id] = (gamesAll[id] ?? 0) + 1;
    if (Number(mp.position) === 1) winsAll[id] = (winsAll[id] ?? 0) + 1;
  }
  const standings = rows
    .slice()
    .sort((a, b) => a.place - b.place || b.total - a.total || a.name.localeCompare(b.name))
    .map((r) => ({
      ...person(r),
      place: r.place,
      points: r.total,
      wins: winsAll[r.id] ?? 0,
      games: gamesAll[r.id] ?? 0,
      eloDelta: lb.eloOn && !r.isBot && r.eloStart != null && r.eloNow != null ? Math.round(r.eloNow - r.eloStart) : null,
      isBot: !!r.isBot,
    }));

  // 📈 Platz-Verlauf: am Ende gleichbleibende Schritte (noch nicht gespielt) abschneiden
  let stepCount = placeSteps.length;
  while (stepCount >= 2) {
    const a = hist[stepCount - 1];
    const b = hist[stepCount - 2];
    if (ids.some((id) => (a[id] ?? 0) !== (b[id] ?? 0))) break;
    stepCount--;
  }
  const placeHistory: TournamentRecap["placeHistory"] = {
    steps: stepCount,
    lines: rows.map((r) => ({
      ...person(r),
      finalPlace: r.place,
      places: placeSteps.slice(0, stepCount).map((ps) => ps.get(r.id) ?? rows.length),
    })),
  };

  // 🎯 bester Durchgang / beste Runde
  let bestStep: TournamentRecap["bestStep"] = null;
  if (stepCount >= 2) {
    for (let i = 0; i < stepCount; i++) {
      for (const r of rows) {
        if (r.isBot) continue;
        const gain = (hist[i][r.id] ?? 0) - (i > 0 ? hist[i - 1][r.id] ?? 0 : 0);
        if (gain > 0 && (!bestStep || gain > bestStep.points)) bestStep = { ...person(r), points: gain, step: i + 1 };
      }
    }
  }

  // 🧊 Mister Konstant + 🎰 Flipper des Abends – je Spiel (Match) auswerten
  const perMatch = new Map<string, { id: string; pos: number | null; score: number | null }[]>();
  for (const mp of data.match_players) {
    if (mp.absent) continue;
    const k = String(mp.match_id);
    const list = perMatch.get(k) ?? [];
    list.push({ id: String(mp.player_id), pos: mp.position == null ? null : Number(mp.position), score: toScore(mp.score) });
    perMatch.set(k, list);
  }
  const lasts: Record<string, number> = {};
  const machineGaps = new Map<string, { sum: number; n: number; best: { a: string; b: string; gap: number; pct: number } | null }>();
  const timeplay = String(data.tournament?.format ?? "").toLowerCase() === "timeplay";
  for (const [mid, list] of Array.from(perMatch.entries())) {
    const placed = list.filter((x) => x.pos != null);
    if (placed.length >= 2) {
      const maxPos = Math.max(...placed.map((x) => x.pos as number));
      if (maxPos > 1) for (const x of placed) if (x.pos === maxPos) lasts[x.id] = (lasts[x.id] ?? 0) + 1;
    }
    if (timeplay) continue;
    const scored = list.filter((x) => x.score != null && (x.score as number) > 0).sort((a, b) => (b.score as number) - (a.score as number));
    const mach = matchById.get(mid)?.machine_id;
    if (scored.length < 2 || !mach) continue;
    const gap = (scored[0].score as number) - (scored[1].score as number);
    const pct = gap / (scored[0].score as number);
    const g = machineGaps.get(String(mach)) ?? { sum: 0, n: 0, best: null };
    g.sum += pct;
    g.n++;
    if (!g.best || pct < g.best.pct) {
      g.best = { a: rowById.get(scored[0].id)?.name ?? "?", b: rowById.get(scored[1].id)?.name ?? "?", gap, pct };
    }
    machineGaps.set(String(mach), g);
  }
  let steady: TournamentRecap["steady"] = null;
  for (const r of rows) {
    if (r.isBot) continue;
    const g = gamesAll[r.id] ?? 0;
    if (g < 3) continue;
    const l = lasts[r.id] ?? 0;
    if (!steady || l / g < steady.lasts / steady.games || (l / g === steady.lasts / steady.games && g > steady.games)) {
      steady = { ...person(r), lasts: l, games: g };
    }
  }
  let closestMachine: TournamentRecap["closestMachine"] = null;
  {
    const entries = Array.from(machineGaps.entries());
    const minGames = entries.some(([, g]) => g.n >= 2) ? 2 : 1;
    let bestAvg = Infinity;
    for (const [mid, g] of entries) {
      if (g.n < minGames || !g.best) continue;
      const avg = g.sum / g.n;
      if (avg < bestAvg) {
        bestAvg = avg;
        const mach = machineById.get(mid);
        closestMachine = {
          machine: String(mach?.name ?? "?"),
          machineIcon: (mach?.icon_emoji ?? "").trim() || null,
          avgGapPct: Math.round(avg * 1000) / 10,
          games: g.n,
          closest: { a: g.best.a, b: g.best.b, gap: g.best.gap },
        };
      }
    }
  }

  return {
    name: String(data.tournament?.name ?? "Turnier"),
    finished,
    rotation,
    podium,
    finalWinner,
    topScore,
    machineTops,
    mostWins,
    climber,
    leadChanges,
    steps: hist.length,
    duel,
    eloWinner,
    facts: {
      players: rows.filter((r) => !r.isBot).length,
      games,
      machines: tops.size || data.machines.length,
      scoreSum,
    },
    standings,
    placeHistory,
    bestStep,
    steady,
    closestMachine,
  };
}
