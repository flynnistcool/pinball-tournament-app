// 🏆 Finale-Chance in % (Round the Pinball) – Schätzung per Simulation, reine Logik (läuft auf dem Gerät).
//
// Der Rest des Abends wird N-mal "ausgewürfelt": Für jeden noch offenen Platz an einem Flipper wird ein
// Score gezogen, eingetragene Scores bleiben wie sie sind. Danach Plätze + Punkte wie in der App
// (matchPoints, "rotation") und zählen, wie oft jemand in den Top 4 landet.
//
// Stärke eines Spielers (in log-Score-Einheiten, relativ zum Feld):
//   - Elo NUR am Anfang (Vorwissen) – verblasst mit jedem heutigen Score
//   - heutige Form: wie weit seine Scores heute über/unter dem Schnitt der anderen am selben Flipper lagen
//     (neuere Ergebnisse zählen etwas mehr – heiße Serien wirken also mit)
//   - eigener Ø am jeweiligen Flipper (Bilanz-Statistik, Turniere vor diesem), wenn vorhanden
// Feste "Würfel" (Startwert) → die Zahl ändert sich nur, wenn sich Daten ändern, nicht bei jedem Neuladen.

import { matchPoints } from "@/lib/points";
import { FINAL_SIZE } from "@/lib/finalMark";

export type FoPlayer = { id: string; placeholder?: boolean; isBot?: boolean; elo?: number | null };
export type FoMatch = { id: string };
export type FoMatchPlayer = {
  match_id: string;
  player_id: string;
  position?: number | null;
  score?: number | string | null;
  absent?: boolean | null;
};

const RUNS = 2000;
const SIGMA = 0.75; // Streuung eines Flipper-Scores (log) – ein Spiel kann leicht Faktor 2 daneben liegen
const ELO_TO_LOG = 0.7 / 400; // 400 Elo Unterschied ≈ Faktor 2 im Score
// Stärke wird wie eine Schätzung mit Unsicherheit behandelt (Bayes):
//   Vorwissen (Elo) mit Streuung TAU, jeder heutige Vergleichs-Score ist eine Messung mit Streuung SIGMA.
//   → mit 2 Scores zählt die Form ~40 %, mit 6 Scores ~2/3; die Restunsicherheit wird je Abend mitgewürfelt.
const TAU = 0.4; // wie unterschiedlich stark Spieler sein können (log)
const ELO_TRUST = 0.7; // Elo nur teilweise ernst nehmen
const FORM_CAP = Math.log(3); // Ausreißer: ein Score zählt höchstens wie "3× besser / ⅓"
const RECENT = 0.85; // ältere heutige Ergebnisse zählen je Schritt etwas weniger

function toScore(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** kleiner, schneller Zufallsgenerator mit festem Startwert */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

/**
 * Wahrscheinlichkeit (0..1) je Spieler, am Ende unter den Top 4 zu sein.
 * @param avgScore optional: eigener Ø je "playerId|matchId" (Bilanz-Daten); fehlt → nur Feld + Form
 * @param order optional: Durchgang je "matchId|playerId" (für "neuere Ergebnisse zählen mehr")
 */
export type FinalOddsInfo = {
  /** Chance 0..1 */
  p: number;
  /** Ø Endpunkte über alle simulierten Abende */
  avgPoints: number;
  /** so viele Flipper hat er noch nicht gespielt */
  open: number;
  /** heutige Form in % (Scores im Vergleich zu den anderen am selben Flipper), null = noch keine Vergleiche */
  formPct: number | null;
  /** Anteil der Elo an der Stärke (0..1) – verblasst mit jedem heutigen Score */
  eloShare: number;
  /** 📐 reine Ø-Prognose ohne Würfeln: jeder spielt überall genau seinen (aufs heutige Niveau umgerechneten) Ø; ohne Ø: Niveau + heutige Form */
  projPoints: number;
  projPlace: number;
  /** 📏 heute im Vergleich zu den früheren Ø (1 = gleich, 0.6 = heute 60 %), null = noch kein Vergleich */
  calibFactor: number | null;
  /** hat dieser Spieler Ø-Werte an seinen offenen Flippern? */
  avgOpen: number;
};

/** wie computeFinalOdds, aber mit Erklärung je Spieler (für den Hinweis beim Darüberfahren) */
export function computeFinalOddsDetails(
  input: Parameters<typeof computeFinalOdds>[0],
  opts: Parameters<typeof computeFinalOdds>[1] = {}
): Record<string, FinalOddsInfo> {
  const info: Record<string, FinalOddsInfo> = {};
  computeFinalOdds(input, opts, info);
  return info;
}

export function computeFinalOdds(
  input: {
    players: readonly FoPlayer[];
    matches: readonly FoMatch[];
    match_players: readonly FoMatchPlayer[];
    avgScore?: Record<string, number>;
    order?: Record<string, number>;
  },
  opts: { finished?: boolean; size?: number; runs?: number } = {},
  details?: Record<string, FinalOddsInfo>
): Record<string, number> {
  const size = opts.size ?? FINAL_SIZE;
  const runs = opts.runs ?? RUNS;
  const out: Record<string, number> = {};
  const humans = input.players.filter((p) => !p.placeholder);
  if (opts.finished || input.players.some((p) => p.isBot) || humans.length <= size) return out;
  const ids = humans.map((p) => String(p.id));
  const idSet = new Set(ids);

  // Matches aufbereiten
  const byMatch = new Map<string, FoMatchPlayer[]>();
  for (const mp of input.match_players) {
    if (!idSet.has(String(mp.player_id))) continue;
    const k = String(mp.match_id);
    const a = byMatch.get(k);
    if (a) a.push(mp);
    else byMatch.set(k, [mp]);
  }
  const base: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  type Open = { id: string; n: number; scored: { id: string; s: number }[]; unscored: string[] };
  const open: Open[] = [];
  // Form: log(Score) − Ø log(Score der anderen) am selben Flipper
  const formObs: Record<string, { v: number; w: number }[]> = Object.fromEntries(ids.map((id) => [id, []]));
  const orderOf = (key: string) => input.order?.[key] ?? 0;
  const maxOrder = Math.max(0, ...Object.values(input.order ?? {}).map(Number).filter(Number.isFinite));

  for (const m of input.matches) {
    const mid = String(m.id);
    // n wie in der App: alle Teilnehmer des Matches (inkl. Platzhalter / nicht angetreten)
    const all = input.match_players.filter((x) => String(x.match_id) === mid);
    const rows = byMatch.get(mid) ?? [];
    const n = all.length;
    if (!n) continue;
    const playing = rows.filter((r) => r.absent !== true);
    const scored = playing
      .map((r) => ({ id: String(r.player_id), s: toScore(r.score) }))
      .filter((x): x is { id: string; s: number } => x.s != null);
    if (scored.length >= 2) {
      const logs = scored.map((x) => Math.log(x.s));
      scored.forEach((x, i) => {
        const others = logs.filter((_, j) => j !== i);
        const w = Math.pow(RECENT, Math.max(0, maxOrder - orderOf(`${mid}|${x.id}`)));
        const v = Math.max(-FORM_CAP, Math.min(FORM_CAP, logs[i] - mean(others)));
        formObs[x.id]?.push({ v, w });
      });
    }
    const done = playing.length > 0 && playing.every((r) => r.position != null);
    if (done) {
      for (const r of rows) if (r.position != null) base[String(r.player_id)] += matchPoints(Number(r.position), n, "rotation");
      continue;
    }
    scored.sort((a, b) => b.s - a.s);
    const unscored = playing.filter((r) => toScore(r.score) == null).map((r) => String(r.player_id));
    open.push({ id: mid, n, scored, unscored });
  }

  // Stärke je Spieler
  const elos = humans.map((p) => Number(p.elo)).filter((x) => Number.isFinite(x));
  const eloMean = elos.length ? mean(elos) : 0;
  const strength: Record<string, number> = {}; // beste Schätzung
  const strengthSd: Record<string, number> = {}; // Unsicherheit dieser Schätzung
  const prior: Record<string, number> = {}; // Vorwissen (Elo)
  const nObs: Record<string, number> = {};
  const formInfo: Record<string, { formPct: number | null; eloShare: number }> = {};
  for (const p of humans) {
    const id = String(p.id);
    const obs = formObs[id] ?? [];
    const wSum = obs.reduce((s, o) => s + o.w, 0);
    const form = wSum > 0 ? obs.reduce((s, o) => s + o.v * o.w, 0) / wSum : 0;
    const pri = Number.isFinite(Number(p.elo)) ? (Number(p.elo) - eloMean) * ELO_TO_LOG * ELO_TRUST : 0;
    const precPrior = 1 / (TAU * TAU);
    const precObs = wSum / (SIGMA * SIGMA); // ältere Scores zählen etwas weniger
    const prec = precPrior + precObs;
    strength[id] = (pri * precPrior + form * precObs) / prec;
    strengthSd[id] = Math.sqrt(1 / prec);
    prior[id] = pri;
    nObs[id] = obs.length;
    formInfo[id] = { formPct: obs.length ? Math.round((Math.exp(form) - 1) * 100) : null, eloShare: precPrior / prec };
  }

  // 📏 Ø-Werte aufs heutige Niveau umrechnen: Wo jemand heute schon gespielt hat UND einen Ø hat,
  // sieht man, wie heute im Vergleich zu früher gescort wird (z. B. heute ~60 % der früheren Ø).
  // Ohne diese Umrechnung würden Spieler mit Ø nach altem, Spieler ohne Ø nach heutigem Maßstab eingeschätzt.
  const calibDiffs: number[] = [];
  for (const mp of input.match_players) {
    const id = String(mp.player_id);
    if (!idSet.has(id) || mp.absent === true) continue;
    const sc = toScore(mp.score);
    const a = input.avgScore?.[`${id}|${String(mp.match_id)}`];
    if (sc != null && a != null && a > 0) calibDiffs.push(Math.max(-FORM_CAP, Math.min(FORM_CAP, Math.log(sc) - Math.log(a))));
  }
  // mit wenigen Vergleichen vorsichtig (zur 1 ziehen)
  const calib = calibDiffs.length ? (mean(calibDiffs) * calibDiffs.length) / (calibDiffs.length + 2) : 0;
  const avgLog = (id: string, mid: string): number | null => {
    const a = input.avgScore?.[`${id}|${mid}`];
    return a != null && a > 0 ? Math.log(a) + calib : null;
  };

  // Erwarteter log-Score je offenem Platz
  const mu = new Map<string, number>(); // "matchId|playerId"
  const projMu = new Map<string, number>(); // 📐 reine Ø-Prognose
  for (const m of open) {
    // Grundniveau des Flippers: aus eingetragenen Scores (Stärke herausgerechnet), sonst aus eigenen Ø
    const fromScores = m.scored.map((x) => Math.log(x.s) - (strength[x.id] ?? 0));
    const fromAvg = [...m.scored.map((x) => x.id), ...m.unscored]
      .map((id) => avgLog(id, m.id))
      .filter((a): a is number => a != null);
    const level = fromScores.length ? mean(fromScores) : fromAvg.length ? mean(fromAvg) : 0;
    for (const id of m.unscored) {
      const st = strength[id] ?? 0;
      const field = level + st;
      const al = avgLog(id, m.id); // umgerechneter eigener Ø (log)
      // eigener Ø am Flipper: früh die verlässlichste Größe (60 %), mit mehr heutigen Scores 40 %.
      // Der Ø enthält schon die langfristige Stärke → nur die heutige Abweichung vom Vorwissen dazu.
      const wA = 0.6 - 0.2 * Math.min(1, (nObs[id] ?? 0) / 6);
      const v = al != null && (fromScores.length || fromAvg.length) ? (1 - wA) * field + wA * (al + (st - (prior[id] ?? 0))) : field;
      mu.set(`${m.id}|${id}`, v);
      // 📐 reine Ø-Prognose: eigener (umgerechneter) Ø; ohne Ø: Niveau des Flippers + vorsichtige Stärke
      // (wenige Scores werden zur Mitte gezogen, damit ein Ausreißer nicht gleich Platz 1 bedeutet)
      projMu.set(`${m.id}|${id}`, al ?? level + st);
    }
  }

  // Simulation
  const seedStr = JSON.stringify(open.map((m) => [m.id, m.scored.length, m.unscored.length]));
  let seed = 2166136261;
  for (let i = 0; i < seedStr.length; i++) seed = Math.imul(seed ^ seedStr.charCodeAt(i), 16777619);
  const rnd = mulberry32(seed);
  const gauss = () => {
    const u = Math.max(1e-12, rnd());
    const v = rnd();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  // 📐 einfache Prognose (zum Vergleich): kein Würfeln – erwarteter Score für jeden offenen Platz
  const proj: Record<string, number> = { ...base };
  for (const m of open) {
    const list: { id: string; s: number }[] = m.scored.map((x) => ({ id: x.id, s: Math.log(x.s) }));
    for (const id of m.unscored) list.push({ id, s: projMu.get(`${m.id}|${id}`) ?? 0 });
    list.sort((a, b) => b.s - a.s);
    let place = 0;
    list.forEach((x, i) => {
      if (i === 0 || list[i - 1].s !== x.s) place = i + 1;
      proj[x.id] += matchPoints(place, m.n, "rotation");
    });
  }
  const projPlaceOf = (id: string) => 1 + ids.filter((o) => proj[o] > proj[id]).length;

  const inCount: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  const sumPts: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  for (let r = 0; r < runs; r++) {
    const tot: Record<string, number> = { ...base };
    // wie stark ist jeder heute WIRKLICH? (Unsicherheit der Schätzung – mit wenigen Scores groß)
    const dev: Record<string, number> = {};
    for (const id of ids) dev[id] = (strengthSd[id] ?? TAU) * gauss();
    for (const m of open) {
      const list: { id: string; s: number }[] = m.scored.map((x) => ({ id: x.id, s: Math.log(x.s) }));
      for (const id of m.unscored) list.push({ id, s: (mu.get(`${m.id}|${id}`) ?? 0) + (dev[id] ?? 0) + SIGMA * gauss() });
      list.sort((a, b) => b.s - a.s);
      let place = 0;
      list.forEach((x, i) => {
        if (i === 0 || list[i - 1].s !== x.s) place = i + 1;
        tot[x.id] += matchPoints(place, m.n, "rotation");
      });
    }
    // Top 4 (Gleichstand an der Grenze per Zufall – beim Finale-Start entscheiden Siege/Direktvergleich)
    for (const id of ids) sumPts[id] += tot[id];
    const ranked = ids.map((id) => ({ id, t: tot[id], tb: rnd() })).sort((a, b) => b.t - a.t || b.tb - a.tb);
    for (let i = 0; i < size; i++) inCount[ranked[i].id]++;
  }
  for (const id of ids) out[id] = inCount[id] / runs;
  if (details) {
    for (const id of ids) {
      details[id] = {
        p: out[id],
        avgPoints: sumPts[id] / runs,
        open: open.filter((m) => m.unscored.includes(id)).length,
        formPct: formInfo[id]?.formPct ?? null,
        eloShare: formInfo[id]?.eloShare ?? 1,
        projPoints: proj[id],
        projPlace: projPlaceOf(id),
        calibFactor: calibDiffs.length ? Math.exp(calib) : null,
        avgOpen: open.filter((m) => m.unscored.includes(id) && avgLog(id, m.id) != null).length,
      };
    }
  }
  return out;
}
