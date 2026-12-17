// 🔮 Tippspiel Stufe 2b – 🎲 Platz-Chancen im Leaderboard bei Matchplay, Swiss, Jeder gegen jeden, Elimination,
// Timeplay und DYP (reine Rechnung, läuft auf dem Gerät). Round the Pinball hat seine eigene Rechnung (lib/finalOdds).
//
// Der Rest der Vorrunde wird RUNS-mal "ausgewürfelt":
//   - laufende Matches mit ihren echten Gruppen (schon eingetragene Plätze bleiben), danach weitere Runden mit
//     zufälligen Gruppen der Match-Größe (Swiss/Matchplay paaren in echt anders – für eine Schätzung reicht das)
//   - wer gewinnt: Stärke aus der Elo (Plackett-Luce: Platz 1 wird nach Stärke gezogen, dann Platz 2 …),
//     Elo nur teilweise ernst genommen (ELO_TRUST) – ein Spiel ist immer ein Stück Glück
//   - Punkte wie in der App (lib/points matchPoints), DYP: 2 Teams, Sieger-Team Platz 1, anderes Platz 2
//   - Elimination: alle Verbliebenen in EINEM Match je Runde, der Letzte scheidet aus
// Wie viele Runden noch kommen, weiß die App nicht (Runden legt der Admin einzeln an) → Annahme:
//   Jeder gegen jeden: n − 1 Runden (ungerade n: n) · Elimination: bis einer übrig ist · sonst DEFAULT_ROUNDS
// Ergebnis: je Mensch [Chance Platz 1, Platz 2, Platz 3] unter den Menschen (Bots spielen mit, zählen nicht).
// Feste "Würfel" (Startwert) → die Zahl ändert sich nur, wenn sich Daten ändern.

import { matchPoints } from "@/lib/points";

export const DEFAULT_ROUNDS = 5;
const RUNS = 1000;
const ELO_TRUST = 0.7;
const DEFAULT_ELO = 1500;

export type RoPlayer = { id: string; elo?: number | null; isBot?: boolean; placeholder?: boolean };
export type RoRound = { id: string; number: number };
export type RoMatch = { id: string; round_id: string };
export type RoMatchPlayer = { match_id: string; player_id: string; position?: number | null; team?: number | null };

function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function shuffle<T>(arr: T[], r: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Plackett-Luce: Reihenfolge nach Stärke ziehen (Stärke = 10^(Elo/400)) */
function drawOrder<T>(items: readonly T[], weight: (x: T) => number, r: () => number): T[] {
  const left = [...items];
  const out: T[] = [];
  while (left.length) {
    const ws = left.map(weight);
    const sum = ws.reduce((a, b) => a + b, 0);
    let x = r() * sum;
    let k = 0;
    while (k < left.length - 1 && x >= ws[k]) x -= ws[k++];
    out.push(left.splice(k, 1)[0]);
  }
  return out;
}

/** Wie viele Runden hat die Vorrunde insgesamt (Schätzung)? */
export function plannedRounds(format: string, players: number, roundsSoFar: number): number {
  if (format === "round_robin") return Math.max(roundsSoFar, players % 2 === 0 ? players - 1 : players);
  if (format === "elimination") return Math.max(roundsSoFar, players - 1);
  return Math.max(roundsSoFar, DEFAULT_ROUNDS);
}

export function roundPlaceChances(input: {
  format: string;
  matchSize: number;
  players: readonly RoPlayer[];
  rounds: readonly RoRound[];
  matches: readonly RoMatch[];
  match_players: readonly RoMatchPlayer[];
  /** schon feste Punkte (Live-Leaderboard) */
  points: Record<string, number>;
  runs?: number;
}): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  const fmt = String(input.format);
  const all = input.players.map((p) => p.id);
  const humans = input.players.filter((p) => !p.isBot && !p.placeholder).map((p) => p.id);
  if (humans.length < 2) return out;
  const elo = new Map(input.players.map((p) => [p.id, Number.isFinite(Number(p.elo)) && p.elo != null ? Number(p.elo) : DEFAULT_ELO]));
  const avgElo = Array.from(elo.values()).reduce((a, b) => a + b, 0) / Math.max(1, elo.size);
  // Stärke relativ zum Schnitt (Elo nur zu ELO_TRUST ernst genommen)
  const w = (id: string) => Math.pow(10, (((elo.get(id) ?? DEFAULT_ELO) - avgElo) * ELO_TRUST) / 400);

  const byMatch = new Map<string, RoMatchPlayer[]>();
  for (const mp of input.match_players) {
    const k = String(mp.match_id);
    (byMatch.get(k) ?? byMatch.set(k, []).get(k)!).push(mp);
  }
  const finished = (mid: string) => {
    const l = byMatch.get(mid) ?? [];
    return l.length > 0 && l.every((x) => x.position != null);
  };
  // offene Matches (echte Gruppen) – nur aus der neuesten Runde mit offenen Matches
  const openMatches = input.matches.filter((m) => !finished(String(m.id)) && (byMatch.get(String(m.id)) ?? []).length >= 2);
  const roundsDone = input.rounds.filter((r) => {
    const ms = input.matches.filter((m) => String(m.round_id) === String(r.id));
    return ms.length > 0 && ms.every((m) => finished(String(m.id)));
  }).length;
  const openRoundIds = new Set(openMatches.map((m) => String(m.round_id)));
  const total = plannedRounds(fmt, all.length, input.rounds.length);
  // weitere Runden nach den laufenden
  const moreRounds = Math.max(0, total - roundsDone - openRoundIds.size);

  // Elimination: wer ist noch dabei? (Letzter jedes fertigen Matches scheidet aus)
  let alive = [...all];
  if (fmt === "elimination") {
    const out2 = new Set<string>();
    for (const m of input.matches) {
      const l = byMatch.get(String(m.id)) ?? [];
      if (!finished(String(m.id)) || l.length < 2) continue;
      const last = [...l].sort((a, b) => Number(b.position) - Number(a.position))[0];
      if (last) out2.add(String(last.player_id));
    }
    alive = all.filter((id) => !out2.has(id));
  }

  const dyp = fmt === "dyp_round_robin";
  const size = Math.max(2, dyp ? 4 : Math.round(input.matchSize) || 2);
  const r = rng(hashSeed(JSON.stringify([fmt, total, input.match_players.map((x) => [x.match_id, x.player_id, x.position])])));
  const runs = input.runs ?? RUNS;
  const counts = new Map<string, number[]>(humans.map((id) => [id, [0, 0, 0]]));

  // ein Match ausspielen → Punkte je Spieler
  const play = (pts: Map<string, number>, group: readonly RoMatchPlayer[] | readonly string[], fixed?: Map<string, number>) => {
    const ids = (group as readonly (RoMatchPlayer | string)[]).map((g) => (typeof g === "string" ? g : String(g.player_id)));
    const team = new Map<string, number>();
    for (const g of group as readonly (RoMatchPlayer | string)[]) if (typeof g !== "string" && g.team != null) team.set(String(g.player_id), Number(g.team));
    if (dyp && ids.length === 4) {
      // Teams: echte (team 1/2) oder zufällig zusammengelost
      let t1 = ids.filter((id) => team.get(id) === 1);
      let t2 = ids.filter((id) => team.get(id) === 2);
      if (t1.length !== 2 || t2.length !== 2) {
        const sh = shuffle([...ids], r);
        t1 = sh.slice(0, 2);
        t2 = sh.slice(2);
      }
      const tw = (t: string[]) => (w(t[0]) + w(t[1])) / 2;
      const win1 = r() < tw(t1) / (tw(t1) + tw(t2));
      for (const id of t1) pts.set(id, (pts.get(id) ?? 0) + matchPoints(win1 ? 1 : 2, 4, fmt));
      for (const id of t2) pts.set(id, (pts.get(id) ?? 0) + matchPoints(win1 ? 2 : 1, 4, fmt));
      return [] as string[];
    }
    // feste Plätze behalten, Rest nach Stärke auf die freien Plätze
    const taken = new Set<number>();
    const free: string[] = [];
    for (const id of ids) {
      const f = fixed?.get(id);
      if (f != null) {
        taken.add(f);
        pts.set(id, (pts.get(id) ?? 0) + matchPoints(f, ids.length, fmt));
      } else free.push(id);
    }
    const slots: number[] = [];
    for (let p = 1; p <= ids.length; p++) if (!taken.has(p)) slots.push(p);
    const order = drawOrder(free, w, r);
    order.forEach((id, i) => pts.set(id, (pts.get(id) ?? 0) + matchPoints(slots[i], ids.length, fmt)));
    const lastPos = ids.length;
    // Letzter (für Elimination)
    const lastId = ids.find((id) => fixed?.get(id) === lastPos) ?? order[slots.indexOf(lastPos)] ?? null;
    return lastId ? [lastId] : [];
  };

  for (let run = 0; run < runs; run++) {
    const pts = new Map<string, number>(all.map((id) => [id, Number(input.points[id]) || 0]));
    let left = [...alive];
    // laufende Matches mit echten Gruppen
    for (const m of openMatches) {
      const l = byMatch.get(String(m.id)) ?? [];
      const fixed = new Map<string, number>();
      for (const x of l) if (x.position != null) fixed.set(String(x.player_id), Number(x.position));
      const out3 = play(pts, l, fixed);
      if (fmt === "elimination") left = left.filter((id) => !out3.includes(id));
    }
    // weitere Runden
    for (let k = 0; k < moreRounds; k++) {
      if (fmt === "elimination") {
        if (left.length < 2) break;
        const out3 = play(pts, left);
        left = left.filter((id) => !out3.includes(id));
        continue;
      }
      const sh = shuffle([...all], r);
      for (let i = 0; i + 1 < sh.length; i += size) {
        const g = sh.slice(i, i + size);
        if (g.length >= 2) play(pts, g);
      }
    }
    // Reihenfolge der Menschen (Gleichstand: Zufall)
    const order = humans
      .map((id) => ({ id, p: pts.get(id) ?? 0, t: r() }))
      .sort((a, b) => b.p - a.p || a.t - b.t);
    for (let k = 0; k < Math.min(3, order.length); k++) counts.get(order[k].id)![k]++;
  }
  for (const id of humans) out[id] = counts.get(id)!.map((c) => c / runs);
  return out;
}
