// 🎬 Turnier-Rückblick – reine Logik (Daten aus /api/public/tournament, speichert nichts).
// Highlights eines Turniers: Podest, Super-Finale-Sieger, höchster Score, Highscore je Flipper, meiste Siege,
// größter Aufsteiger, Führungswechsel, Duell des Abends, Elo-Gewinner, Zahlen.
// 🚫 Platzhalter/Ghosts und 🤖 Bots bekommen keine Auszeichnungen (Bots erscheinen nur im Podest, wenn sie dort stehen).

import { liveLeaderboard, toScore, type LiveRow, type MmData } from "@/lib/myMatch";
import { pointsHistory } from "@/lib/rankChange";
import { computePauseCounts } from "@/lib/pauseCount";
import { computeProvisionalRotationPoints, matchPoints } from "@/lib/points";
import { rotationBlocksFrom, rotationWaveMap } from "@/lib/rotationTurn";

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
  /** ⚔️ alle Paare mit GENAU so vielen Begegnungen + gleich knapper Bilanz wie `duel` (inkl. `duel` zuerst, Führender zuerst) */
  duelsTied: { a: string; b: string; winsA: number; winsB: number; games: number }[];
  eloWinner: (RecapPerson & { delta: number; now: number }) | null;
  facts: { players: number; games: number; machines: number; scoreSum: number };
  /** 📋 Endstand wie im Live-Leaderboard (ohne Platzhalter) */
  standings: (RecapPerson & { place: number; points: number; wins: number; games: number; eloDelta: number | null; eloEnd: number | null; pauses: number; avgPos: number | null; blockPoints: number[] | null; isBot: boolean })[];
  /** 📈 Platz je Durchgang/Runde (Index 0 = nach Schritt 1) */
  placeHistory: { steps: number; lines: (RecapPerson & { finalPlace: number; places: number[] })[] };
  /** 🔥 längste Siegesserie: Platz 1 in aufeinanderfolgenden Durchgängen/Runden (mind. 2) */
  winStreak: { names: string[]; length: number; from: number; to: number } | null;
  /** ⏭️ alle, die ausgesetzt haben (nur Round the Pinball, ohne Bots), meiste zuerst */
  paused: { name: string; count: number }[];
  /** 🧊 am seltensten Letzter (mind. 3 Spiele) */
  steady: (RecapPerson & { lasts: number; games: number }) | null;
  /** 🧊 alle gleichauf mit `steady` (gleich oft Letzter bei gleich vielen Spielen), `steady` zuerst */
  steadyTied: (RecapPerson & { lasts: number; games: number })[];
  /** 🧊 Mister Konstant: im Leaderboard nach JEDEM Durchgang/jeder Runde derselbe Platz (Platz-Verlauf ab meaningfulStepFrom,
   *  mind. 3 gezählte Schritte); ohne Bots. fromStep/toStep 1-basiert */
  constant: { fromStep: number; toStep: number; players: (RecapPerson & { place: number })[] };
  /** ⚡ die 5 knappsten Abstände zwischen zwei Nachbar-Plätzen (in % des höheren Scores, über alle Flipper) */
  closest: {
    machine: string;
    machineIcon: string | null;
    a: string;
    b: string;
    /** Platz, um den es ging (Platz des Vorderen) */
    place: number;
    gap: number;
    pct: number;
  }[];
  /** Kopf: Format, Minuten je Durchgang (Round the Pinball), Datum, Ort */
  format: string;
  playMinutes: number | null;
  date: string | null;
  location: string | null;
};

function placesOf(points: Record<string, number>, ids: string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const id of ids) {
    const v = points[id] ?? 0;
    out.set(id, 1 + ids.filter((o) => (points[o] ?? 0) > v).length);
  }
  return out;
}

/**
 * Ab welchem Schritt (0-basiert) sind Zwischenplätze aussagekräftig? (Nutzer 2026-12-18)
 * Round the Pinball: ab Durchgang 3 – nach Durchgang 1 ist jeder allein an seinem Flipper (alle „Platz 1“),
 * nach Durchgang 2 gibt es nur Gewinner/Verlierer des ersten Duells. Matchplay & Co.: ab Runde 2.
 * Gilt für 🚀 Aufholjagd und 🧊 Mister Konstant.
 */
export function meaningfulStepFrom(rotation: boolean): number {
  return rotation ? 2 : 1;
}

/**
 * 🚀 Aufholjagd je Spieler (gleiche Rechnung wie „Größte Aufholjagd“ unten): schlechtester Zwischenplatz nach
 * irgendeinem Durchgang/irgendeiner Runde (ab meaningfulStepFrom, ohne den letzten) → Endplatz im Leaderboard.
 * Ohne Platzhalter und Bots.
 * Weniger als 2 Schritte → leer. (für die XP, lib/xpRules climbXpWinners, + Admin-Tabelle 🚀 Aufholjagd)
 * Laufendes Turnier: `to` = aktueller Platz im Leaderboard.
 */
export function climbGains(data: MmData): { id: string; name: string; from: number; to: number; gain: number }[] {
  const rotation = String(data.tournament?.format ?? "").toLowerCase() === "rotation";
  const rows = liveLeaderboard(data).rows.filter((r) => !r.placeholder);
  const hist = pointsHistory({ rotation, rounds: data.rounds, matches: data.matches, match_players: data.match_players });
  const ids = rows.map((r) => r.id);
  const placeSteps = hist.map((p) => placesOf(p, ids));
  const between = placeSteps.slice(meaningfulStepFrom(rotation), -1);
  if (!between.length) return [];
  return rows
    .filter((r) => !r.isBot)
    .map((r) => {
      let worst = 0;
      for (const ps of between) worst = Math.max(worst, ps.get(r.id) ?? 0);
      return { id: r.id, name: r.name, from: worst, to: r.place, gain: Math.max(0, worst - r.place) };
    });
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
      for (const ps of placeSteps.slice(meaningfulStepFrom(rotation), -1)) worst = Math.max(worst, ps.get(r.id) ?? 0);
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
  // gleich gute Paare (gleich viele Begegnungen, gleich knapp) – für die Anzeige „gleiche Bilanz“
  const named = (p: { a: string; b: string; winsA: number; winsB: number; games: number }) => {
    const a = rowById.get(p.a)?.name ?? "?";
    const b = rowById.get(p.b)?.name ?? "?";
    // Führender zuerst
    return p.winsB > p.winsA ? { a: b, b: a, winsA: p.winsB, winsB: p.winsA, games: p.games } : { ...p, a, b };
  };
  let duelsTied: TournamentRecap["duelsTied"] = [];
  if (duel) {
    const best = duel;
    const bestDiff = Math.abs(best.winsA - best.winsB);
    const others = Array.from(pairs.values())
      .filter((p) => p !== best && p.games === best.games && Math.abs(p.winsA - p.winsB) === bestDiff && !(p.a === best.a && p.b === best.b))
      .map(named)
      .sort((x, y) => x.a.localeCompare(y.a) || x.b.localeCompare(y.b));
    duel = named(duel);
    duelsTied = [duel, ...others];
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
  const posSumAll: Record<string, number> = {};
  for (const mp of data.match_players) {
    if (mp.absent || mp.position == null) continue;
    const id = String(mp.player_id);
    gamesAll[id] = (gamesAll[id] ?? 0) + 1;
    posSumAll[id] = (posSumAll[id] ?? 0) + Number(mp.position);
    if (Number(mp.position) === 1) winsAll[id] = (winsAll[id] ?? 0) + 1;
  }
  // ⏭️ verpasste Durchgänge (nur Round the Pinball)
  const pauses: Record<string, number> = rotation
    ? computePauseCounts(
        data.matches.map((m) => String(m.id)),
        data.match_players as any,
        rotationBlocksFrom(data.rounds as any, data.matches as any)
      )
    : {};
  // 🧱 Round the Pinball mit nachgelegten Blöcken: Punkte je Block (wie TV-Spalten B1, B2 …)
  const blockPts: Record<string, number[]> = {};
  if (rotation) {
    const blocks = rotationBlocksFrom(data.rounds as any, data.matches as any) as Record<string, string>;
    const keys = Array.from(new Set(Object.values(blocks ?? {}))).sort();
    if (keys.length > 1) {
      const fmtOf = new Map(data.rounds.map((r) => [String(r.id), (r as { format?: string | null }).format ?? null]));
      keys.forEach((key, bi) => {
        const bMatches = data.matches.filter((m) => blocks[String(m.id)] === key);
        const bIds = new Set(bMatches.map((m) => String(m.id)));
        const bMps = data.match_players.filter((mp) => bIds.has(String(mp.match_id)));
        const bExtra = computeProvisionalRotationPoints(bMatches as any, bMps as any);
        for (const r of rows) {
          let pts = 0;
          for (const m of bMatches) {
            const list = bMps.filter((x) => String(x.match_id) === String(m.id));
            const mine = list.find((x) => String(x.player_id) === r.id);
            if (mine?.position != null) pts += matchPoints(Number(mine.position), list.length, fmtOf.get(String(m.round_id)) ?? null);
          }
          (blockPts[r.id] ||= [])[bi] = pts + (bExtra[r.id] ?? 0);
        }
      });
    }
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
      // Elo am Turnierende (bei beendeten Turnieren kommt eloNow schon aus end_ratings)
      eloEnd: lb.eloOn && !r.isBot && r.eloNow != null ? Math.round(r.eloNow) : null,
      pauses: pauses[r.id] ?? 0,
      blockPoints: blockPts[r.id] ?? null,
      avgPos: gamesAll[r.id] ? Math.round((posSumAll[r.id] / gamesAll[r.id]) * 100) / 100 : null,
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

  // 🔥 Siegesserie: je Spieler Platz je Durchgang (Rotation) bzw. Runde, längste Folge von Platz 1
  let winStreak: TournamentRecap["winStreak"] = null;
  {
    const stepOf = new Map<string, number>(); // "match|player" → Schritt
    if (rotation) {
      const matchIds = data.matches.map((m) => String(m.id));
      const blocks = rotationBlocksFrom(data.rounds as any, data.matches as any);
      const wm = rotationWaveMap(matchIds, data.match_players as any, undefined, blocks);
      for (const [k, w] of Array.from(wm.entries())) stepOf.set(k, Number(w));
    } else {
      const roundNo = new Map(data.rounds.map((r) => [String(r.id), Number(r.number ?? 0)]));
      for (const mp of data.match_players) {
        const no = roundNo.get(String(matchById.get(String(mp.match_id))?.round_id ?? "")) ?? 0;
        if (no > 0) stepOf.set(String(mp.match_id) + "|" + String(mp.player_id), no);
      }
    }
    // Spieler → Schritt → bester Platz
    const posBy = new Map<string, Map<number, number>>();
    let maxStep = 0;
    for (const mp of data.match_players) {
      if (mp.absent || mp.position == null) continue;
      const st = stepOf.get(String(mp.match_id) + "|" + String(mp.player_id));
      if (!st) continue;
      maxStep = Math.max(maxStep, st);
      const m = posBy.get(String(mp.player_id)) ?? new Map<number, number>();
      m.set(st, Math.min(m.get(st) ?? Infinity, Number(mp.position)));
      posBy.set(String(mp.player_id), m);
    }
    let best = 1; // erst ab 2 in Folge interessant
    const holders: { name: string; from: number; to: number }[] = [];
    for (const r of rows) {
      if (r.isBot) continue;
      const m = posBy.get(r.id);
      if (!m) continue;
      let cur = 0;
      for (let st = 1; st <= maxStep; st++) {
        if (m.get(st) === 1) cur++;
        else cur = 0;
        if (cur > best) {
          best = cur;
          holders.length = 0;
        }
        // je Spieler nur einmal (die zuerst erreichte Serie dieser Länge)
        if (cur === best && cur >= 2 && !holders.some((h) => h.name === r.name)) {
          holders.push({ name: r.name, from: st - cur + 1, to: st });
        }
      }
    }
    if (holders.length) {
      winStreak = { names: holders.map((h) => h.name), length: best, from: holders[0].from, to: holders[0].to };
    }
  }

  // 🧊 Mister Konstant + ⚡ knappste Ergebnisse – je Spiel (Match) auswerten
  const perMatch = new Map<string, { id: string; pos: number | null; score: number | null }[]>();
  for (const mp of data.match_players) {
    if (mp.absent) continue;
    const k = String(mp.match_id);
    const list = perMatch.get(k) ?? [];
    list.push({ id: String(mp.player_id), pos: mp.position == null ? null : Number(mp.position), score: toScore(mp.score) });
    perMatch.set(k, list);
  }
  const lasts: Record<string, number> = {};
  const closeAll: TournamentRecap["closest"] = [];
  const timeplay = String(data.tournament?.format ?? "").toLowerCase() === "timeplay";
  for (const [mid, list] of Array.from(perMatch.entries())) {
    const placed = list.filter((x) => x.pos != null);
    if (placed.length >= 2) {
      const maxPos = Math.max(...placed.map((x) => x.pos as number));
      if (maxPos > 1) for (const x of placed) if (x.pos === maxPos) lasts[x.id] = (lasts[x.id] ?? 0) + 1;
    }
    if (timeplay) continue;
    const scored = list.filter((x) => x.score != null && (x.score as number) > 0).sort((a, b) => (b.score as number) - (a.score as number));
    const machId = matchById.get(mid)?.machine_id;
    if (scored.length < 2 || !machId) continue;
    const mach = machineById.get(String(machId));
    for (let i = 0; i + 1 < scored.length; i++) {
      const hi = scored[i].score as number;
      const gap = hi - (scored[i + 1].score as number);
      closeAll.push({
        machine: String(mach?.name ?? "?"),
        machineIcon: (mach?.icon_emoji ?? "").trim() || null,
        a: rowById.get(scored[i].id)?.name ?? "?",
        b: rowById.get(scored[i + 1].id)?.name ?? "?",
        place: scored[i].pos ?? i + 1,
        gap,
        pct: Math.round((gap / hi) * 10000) / 100,
      });
    }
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
  const steadyTied: TournamentRecap["steadyTied"] = [];
  if (steady) {
    const st = steady;
    steadyTied.push(st);
    for (const r of rows) {
      if (r.isBot || r.id === st.id) continue;
      const g = gamesAll[r.id] ?? 0;
      const l = lasts[r.id] ?? 0;
      if (g === st.games && l === st.lasts) steadyTied.push({ ...person(r), lasts: l, games: g });
    }
  }
  // 🧊 Mister Konstant: Platz nach jedem Schritt gleich (gleiche Rechnung wie Platz-Verlauf / ▲▼-Pfeile)
  const cFrom = meaningfulStepFrom(rotation);
  const constant: TournamentRecap["constant"] = { fromStep: cFrom + 1, toStep: placeHistory.steps, players: [] };
  if (placeHistory.steps - cFrom >= 3) {
    for (const ln of placeHistory.lines) {
      if (rowById.get(ln.id)?.isBot) continue;
      const counted = ln.places.slice(cFrom);
      const first = counted[0];
      if (first != null && counted.length >= 3 && counted.every((x) => x === first)) {
        constant.players.push({ id: ln.id, name: ln.name, icon: ln.icon, color: ln.color, place: first });
      }
    }
    constant.players.sort((a, b) => a.place - b.place || a.name.localeCompare(b.name));
  }
  const closest = closeAll.sort((a, b) => a.pct - b.pct || a.gap - b.gap).slice(0, 5);

  // Kopf
  const tAny = data.tournament as { created_at?: string | null; play_minutes?: number | null; locations?: { name?: string | null } | null };
  const pm = Number(tAny.play_minutes ?? NaN);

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
    duelsTied,
    eloWinner,
    facts: {
      players: rows.filter((r) => !r.isBot).length,
      games,
      machines: tops.size || data.machines.length,
      scoreSum,
    },
    standings,
    placeHistory,
    winStreak,
    paused: rows
      .filter((r) => !r.isBot && (pauses[r.id] ?? 0) > 0)
      .map((r) => ({ name: r.name, count: pauses[r.id] ?? 0 }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    steady,
    steadyTied,
    constant,
    closest,
    format: String(data.tournament?.format ?? ""),
    playMinutes: rotation && Number.isFinite(pm) && pm > 0 ? pm : null,
    date: tAny.created_at ?? null,
    location: (tAny.locations?.name ?? "").trim() || null,
  };
}
