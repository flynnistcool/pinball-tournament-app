// 🏆 Finale-Optionen – reine Logik (Nutzer 2026-12-14)
//
// Schritt 1: Finale „Jeder gegen jeden“ (1 gegen 1) in Feldern.
//   • Aufteilung: nur die Besten (Top 4) | 4er-Blöcke (nie einer allein: 9 → 4+3+2) | Feld halbieren
//   • Spielplan: jeder gegen jeden (Kreis-Verfahren), bei ungerader Zahl setzt je Runde einer aus;
//     Runde 1 = Bester gegen Schlechtesten, die letzte Runde = Bester gegen Zweiten (spannendes Ende)
//   • (2026-12-15 neu) Hinspiel: Flipper wird ZUFÄLLIG zugelost, der Vorrunden-Bessere spielt als Zweiter
//   • Startbonus in der Feld-Tabelle nach Vorrunden-Platz (4er-Feld mit Rückrunde 1,5/1/0,5/0, ohne halb so viel)
//   • Rückrunde (Nutzer 2026-12-15): der Vorrunden-Bessere spielt wieder als Zweiter, den Flipper wählt aber
//     der Verlierer des Hinspiels – und NICHT derselbe Flipper wie im Hinspiel gegen diesen Gegner
//   • Tabelle im Feld: Siege → bei Gleichstand der Vorrunden-Platz
//   • Endplätze: Feld A zuerst, dann B, C …; wer nicht im Finale ist, danach in Vorrunden-Reihenfolge

export type StageSplit = "top4" | "top8" | "blocks4" | "half";

// ─────────────────────────────────────────────────────────────────────────────
// ⚖️ Vorteil aus der Vorrunde (Nutzer 2026-12-15) – Setzliste gilt IMMER.
//   choose = 1. Spiel: Vorrunden-Bessere wählt den Flipper (sonst 🎲 ausgelost)
//   order  = Vorrunden-Bessere spielt als Zweiter (sonst 🎲 ausgelost)
//   start  = Startvorteil: Super-Finale Startpunkte (Blockgröße−1 … 0) · Jeder gegen jeden Bonus je Platz (rrStep)
//            · K.-o. 1:0-Vorsprung für den besser Gesetzten (koLead: jede Serie / nur Runde 1)
//   Gespeichert in final_stages.advantage (null = Standard des Formats = Verhalten vor dieser Einstellung).
// ─────────────────────────────────────────────────────────────────────────────

export type Advantage = {
  choose: boolean;
  order: boolean;
  start: boolean;
  /** Jeder gegen jeden: Bonus je Platz MIT Rückrunde (ohne Rückrunde die Hälfte) */
  rrStep: 0.25 | 0.5 | 0.75;
  /** K.-o.: 1:0-Vorsprung in jeder Serie oder nur in Runde 1 */
  koLead: "all" | "r1";
};

export type AdvPreset = "neutral" | "normal1" | "normal2" | "strong";

export const ADV_PRESETS: { id: AdvPreset; label: string; v: Pick<Advantage, "choose" | "order" | "start"> }[] = [
  { id: "neutral", label: "Neutral", v: { choose: false, order: false, start: false } },
  { id: "normal1", label: "Normal 1", v: { choose: true, order: true, start: false } },
  { id: "normal2", label: "Normal 2", v: { choose: false, order: false, start: true } },
  { id: "strong", label: "Stark", v: { choose: true, order: true, start: true } },
];

/** Standard je Format: K.-o. = Normal 1, Jeder gegen jeden = Normal 2 (Nutzer 2026-12-15), Super-Finale = Stark. */
export function defaultAdvantage(kind: string): Advantage {
  if (kind === "race") return { choose: true, order: true, start: true, rrStep: 0.5, koLead: "r1" };
  if (kind === "round_robin") return { choose: false, order: false, start: true, rrStep: 0.5, koLead: "r1" };
  return { choose: true, order: true, start: false, rrStep: 0.5, koLead: "r1" }; // K.-o.
}

/** Gespeicherten Wert (oder null) in eine vollständige Einstellung umwandeln. */
export function normalizeAdvantage(raw: unknown, kind: string): Advantage {
  const d = defaultAdvantage(kind);
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  const step = Number(r.rrStep);
  return {
    choose: typeof r.choose === "boolean" ? r.choose : d.choose,
    order: typeof r.order === "boolean" ? r.order : d.order,
    start: typeof r.start === "boolean" ? r.start : d.start,
    rrStep: step === 0.25 || step === 0.75 ? step : 0.5,
    koLead: r.koLead === "all" ? "all" : "r1",
  };
}

/** Welche Voreinstellung passt (null = eigene Mischung)? */
export function advPresetOf(a: Pick<Advantage, "choose" | "order" | "start">): AdvPreset | null {
  return ADV_PRESETS.find((p) => p.v.choose === a.choose && p.v.order === a.order && p.v.start === a.start)?.id ?? null;
}

/** Kurztext für den Finale-Kopf, z. B. „Setzliste · Flipperwahl 🎲 · Bessere spielt als Zweiter · Startbonus 0,5“. */
export function advantageSummary(a: Advantage, kind: string, roundTrip = false): string {
  const parts = ["Setzliste"];
  parts.push(a.choose ? "Bessere wählt den 1. Flipper" : "1. Flipper 🎲");
  parts.push(a.order ? "Bessere spielt als Zweiter" : "Reihenfolge 🎲");
  if (!a.start) parts.push("ohne Startvorteil");
  else if (kind === "race") parts.push("Startpunkte");
  else if (kind === "round_robin")
    parts.push(`Startbonus ${(roundTrip ? a.rrStep : a.rrStep / 2).toLocaleString("de-DE")} je Platz`);
  else parts.push(a.koLead === "all" ? "1:0-Vorsprung in jeder Serie" : "1:0-Vorsprung in Runde 1");
  const preset = advPresetOf(a);
  const name = preset ? ADV_PRESETS.find((p) => p.id === preset)?.label : null;
  return (name ? `${name}: ` : "") + parts.join(" · ");
}

/** Fester „Zufall“ aus einem Text (bleibt beim Neuladen gleich): true/false. */
export function hashCoin(seed: string): boolean {
  return hashNum(seed) % 2 === 0;
}

/** Fester „Zufall“ als Zahl (zum Mischen). */
export function hashNum(seed: string): number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
}

export const SPLIT_LABEL: Record<StageSplit, string> = {
  top4: "nur die Besten (Top 4)",
  top8: "nur die Besten (Top 8)",
  blocks4: "4er-Blöcke",
  half: "Feld halbieren",
};

export type StageField = { field: string; ids: string[] };

const fieldName = (i: number) => String.fromCharCode(65 + i); // A, B, C …

/** Blockgrößen für 4er-Blöcke: 4er von oben, nie einer allein (5 → 3+2, 9 → 4+3+2, 10 → 4+4+2). */
export function blockSizes(n: number): number[] {
  if (n < 2) return [];
  const k = Math.floor(n / 4);
  const r = n % 4;
  if (r === 0) return Array(k).fill(4);
  if (r === 1) return [...Array(k - 1).fill(4), 3, 2];
  return [...Array(k).fill(4), r];
}

/**
 * Feld aufteilen. orderedIds = Vorrunden-Reihenfolge (Bester zuerst).
 * Ergebnis: Felder A, B, C … (jedes mit mind. 2 Spielern).
 */
export function splitFields(orderedIds: readonly string[], split: StageSplit): StageField[] {
  const n = orderedIds.length;
  if (n < 2) return [];
  let sizes: number[];
  if (split === "top4") sizes = [Math.min(4, n)];
  else if (split === "top8") sizes = [Math.min(8, n)];
  else if (split === "half") sizes = n < 4 ? [n] : [Math.floor(n / 2), n - Math.floor(n / 2)];
  else sizes = blockSizes(n);
  const out: StageField[] = [];
  let at = 0;
  sizes.forEach((s, i) => {
    out.push({ field: fieldName(i), ids: orderedIds.slice(at, at + s) });
    at += s;
  });
  return out;
}

export type ScheduleRound = { pairs: [string, string][]; bye: string | null };

/**
 * Jeder gegen jeden (Kreis-Verfahren). ids = Feld in Vorrunden-Reihenfolge (Bester zuerst).
 * In jedem Paar steht der besser Platzierte vorne.
 */
export function roundRobinSchedule(ids: readonly string[]): ScheduleRound[] {
  if (ids.length < 2) return [];
  const list: (string | null)[] = [...ids];
  if (list.length % 2 === 1) list.push(null); // null = setzt aus
  const n = list.length;
  const rank = new Map(ids.map((id, i) => [id, i]));
  const rounds: ScheduleRound[] = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs: [string, string][] = [];
    let bye: string | null = null;
    for (let i = 0; i < n / 2; i++) {
      const x = list[i];
      const y = list[n - 1 - i];
      if (x == null || y == null) {
        bye = x ?? y;
        continue;
      }
      pairs.push(rank.get(x)! < rank.get(y)! ? [x, y] : [y, x]);
    }
    rounds.push({ pairs, bye });
    // drehen: erster bleibt, letzter rückt auf Platz 2
    list.splice(1, 0, list.pop()!);
  }
  return rounds;
}

export type PlannedDuel = { field: string; leg: 1 | 2; roundNo: number; a: string; b: string };

/** Alle Duelle eines Finales (Hinrunde, optional Rückrunde mit gleicher Reihenfolge). */
export function planDuels(fields: readonly StageField[], roundTrip: boolean): PlannedDuel[] {
  const out: PlannedDuel[] = [];
  for (const f of fields) {
    const rounds = roundRobinSchedule(f.ids);
    const legs: (1 | 2)[] = roundTrip ? [1, 2] : [1];
    for (const leg of legs) {
      rounds.forEach((r, i) => {
        for (const [a, b] of r.pairs) out.push({ field: f.field, leg, roundNo: i + 1, a, b });
      });
    }
  }
  return out;
}

/** Wer setzt in Runde x eines Feldes aus (ungerade Feldgröße)? */
export function byeOf(fieldIds: readonly string[], roundNo: number): string | null {
  return roundRobinSchedule(fieldIds)[roundNo - 1]?.bye ?? null;
}

export type DuelRow = {
  id: string;
  field: string;
  leg: number;
  roundNo: number;
  a: string; // in der Vorrunde besser Platzierter
  b: string;
  machineId: string | null;
  scoreA: number | null;
  scoreB: number | null;
  winner: string | null;
  /** nur K.-o.: Platz im Turnierbaum innerhalb der Runde */
  slot?: number | null;
  /** nur K.-o.: eigenes Best of dieses Matches (z. B. Großes Finale umgestellt) */
  bestOf?: number | null;
  /** ⏸️ kampflos entschieden (Gegner war pausiert) – zählt nie für Elo/Statistik */
  walkover?: boolean;
};

export type DuelRoles = {
  /** wählt den Flipper und spielt als Zweiter (null = steht noch nicht fest) */
  chooser: string | null;
  /** spielt als Erster */
  first: string | null;
  /** wer wählt warum: Zufall (Hinspiel) / Vorrunden-Besserer (Hinspiel, ⚖️) / verlorenes Hinspiel (Rückspiel) / Hinspiel noch offen */
  reason: "zufall" | "vorrunde" | "hinspiel" | "offen";
};

/**
 * Wer wählt den Flipper, wer spielt zuerst?
 * Zweiter spielt immer der Vorrunden-Bessere (a) → zuerst spielt b (trotz seines Bonus, Nutzer 2026-12-15).
 * Flipper: Hinspiel → zufällig zugelost; Rückspiel → Verlierer des Hinspiels (steht erst fest, wenn es entschieden ist).
 */
export function duelRoles(duel: DuelRow, all: readonly DuelRow[], adv?: Pick<Advantage, "choose" | "order">): DuelRoles {
  // ⚖️ order: Vorrunden-Besserer (a) spielt als Zweiter – sonst je Duell fest ausgelost
  const first = (adv?.order ?? true) ? duel.b : hashCoin(duel.id) ? duel.a : duel.b;
  if (duel.leg !== 2)
    return adv?.choose ? { chooser: duel.a, first, reason: "vorrunde" } : { chooser: null, first, reason: "zufall" };
  const hin = pairedDuel(duel, all);
  if (!hin?.winner) return { chooser: null, first, reason: "offen" };
  const loser = hin.winner === hin.a ? hin.b : hin.a;
  return { chooser: loser, first, reason: "hinspiel" };
}

/** Das andere Duell derselben Paarung (Hin- ↔ Rückspiel) – oder null. */
export function pairedDuel(duel: DuelRow, all: readonly DuelRow[]): DuelRow | null {
  return (
    all.find(
      (d) =>
        d.id !== duel.id &&
        d.field === duel.field &&
        d.leg !== duel.leg &&
        ((d.a === duel.a && d.b === duel.b) || (d.a === duel.b && d.b === duel.a))
    ) ?? null
  );
}

/** Sieger aus den Scores (gleich oder fehlend → null). */
export function winnerFromScores(duel: Pick<DuelRow, "a" | "b">, scoreA: number | null, scoreB: number | null): string | null {
  if (scoreA == null || scoreB == null || !Number.isFinite(scoreA) || !Number.isFinite(scoreB)) return null;
  if (scoreA === scoreB) return null;
  return scoreA > scoreB ? duel.a : duel.b;
}

export type FieldStanding = {
  id: string;
  wins: number;
  played: number;
  open: number;
  rank: number;
  /** Startbonus nach Vorrunden-Platz */
  bonus: number;
  /** Punkte = Siege + Bonus */
  score: number;
};

/**
 * Startbonus im Feld (Nutzer 2026-12-15): je Platz 0,5 mit Rückrunde, 0,25 ohne (nur halb so viele Duelle).
 * 4er-Feld mit Rückrunde: 1,5 / 1 / 0,5 / 0 · ohne: 0,75 / 0,5 / 0,25 / 0. idx = Position im Feld (0 = bester).
 */
export function rrBonus(fieldSize: number, idx: number, roundTrip: boolean, step = 0.5): number {
  // step = je Platz MIT Rückrunde (⚖️ leicht 0,25 / normal 0,5 / stark 0,75; 0 = kein Startbonus), ohne Rückrunde die Hälfte
  return Math.max(0, fieldSize - 1 - idx) * (roundTrip ? step : step / 2);
}

/**
 * Tabelle eines Feldes: Punkte (Siege + Startbonus) → bei Gleichstand der Vorrunden-Platz.
 * fieldIds in Vorrunden-Reihenfolge (Bester zuerst); qualRank: Vorrunden-Platz je Spieler (1 = bester, eindeutig).
 */
export function fieldStandings(
  fieldIds: readonly string[],
  duels: readonly DuelRow[],
  qualRank: ReadonlyMap<string, number>,
  roundTrip = false,
  step = 0.5
): FieldStanding[] {
  const rows = fieldIds.map((id, idx) => {
    const mine = duels.filter((d) => d.a === id || d.b === id);
    const wins = mine.filter((d) => d.winner === id).length;
    const bonus = rrBonus(fieldIds.length, idx, roundTrip, step);
    return {
      id,
      wins,
      played: mine.filter((d) => d.winner != null).length,
      open: mine.filter((d) => d.winner == null).length,
      bonus,
      score: wins + bonus,
    };
  });
  rows.sort((x, y) => y.score - x.score || (qualRank.get(x.id) ?? 1e9) - (qualRank.get(y.id) ?? 1e9));
  return rows.map((r, i) => ({ ...r, rank: i + 1 }));
}

/**
 * Aktuelle Runde eines Feldes = erste Runde (Hinrunde vor Rückrunde) mit einem offenen Duell – oder null.
 * Nur dort darf eingetragen werden (Nutzer 2026-12-15: spätere Runden bleiben gesperrt).
 */
export function currentRound(field: string, duels: readonly DuelRow[]): { leg: number; roundNo: number } | null {
  const open = duels
    .filter((d) => d.field === field && d.winner == null)
    .sort((x, y) => x.leg - y.leg || x.roundNo - y.roundNo);
  return open[0] ? { leg: open[0].leg, roundNo: open[0].roundNo } : null;
}

/** Ist ein Feld fertig (alle Duelle haben einen Sieger)? */
export function fieldFinished(field: string, duels: readonly DuelRow[]): boolean {
  const list = duels.filter((d) => d.field === field);
  return list.length > 0 && list.every((d) => d.winner != null);
}

/**
 * Endplätze im Turnier: Feld A (Plätze 1 …), dann B, C …; Spieler ohne Finale danach
 * in Vorrunden-Reihenfolge. allOrderedIds = alle Spieler in Vorrunden-Reihenfolge.
 */
export function finalRanks(
  fields: readonly StageField[],
  duels: readonly DuelRow[],
  allOrderedIds: readonly string[],
  roundTrip = false,
  step = 0.5
): Map<string, number> {
  const qualRank = new Map(allOrderedIds.map((id, i) => [id, i + 1]));
  const out = new Map<string, number>();
  let next = 1;
  for (const f of fields) {
    for (const s of fieldStandings(f.ids, duels.filter((d) => d.field === f.field), qualRank, roundTrip, step)) out.set(s.id, next++);
  }
  for (const id of allOrderedIds) if (!out.has(id)) out.set(id, next++);
  return out;
}

/** Flipper, die gerade nicht in einem offenen Duell eingetragen sind (exceptDuelId = das Duell selbst). */
export function freeMachineIds(
  machineIds: readonly string[],
  duels: readonly DuelRow[],
  exceptDuelId?: string
): string[] {
  const busy = new Set(
    duels.filter((d) => d.winner == null && d.machineId && d.id !== exceptDuelId).map((d) => d.machineId as string)
  );
  return machineIds.filter((m) => !busy.has(m));
}

/**
 * Wählbare Flipper für ein Duell: frei (in keinem anderen offenen Duell) UND nicht der Flipper
 * des Hin-/Rückspiels derselben Paarung (Nutzer 2026-12-15: nicht zweimal derselbe Flipper je Paarung).
 */
export function allowedMachineIds(
  machineIds: readonly string[],
  duel: DuelRow,
  all: readonly DuelRow[],
  games: readonly GameRow[] = []
): string[] {
  const sibling = pairedDuel(duel, all)?.machineId ?? null;
  const busy = busyMachineIds(all, games, { duelId: duel.id });
  return machineIds.filter((m) => !busy.has(m) && m !== sibling);
}

/** Flipper, auf denen ein Spieler in diesem Finale schon gespielt hat (nur als Hinweis). */
export function machinesPlayedBy(playerId: string, duels: readonly DuelRow[]): string[] {
  return duels
    .filter((d) => (d.a === playerId || d.b === playerId) && d.winner != null && d.machineId)
    .map((d) => d.machineId as string);
}

// ─────────────────────────────────────────────────────────────────────────────
// 👑 Super-Finale in Blöcken (kind = 'race', Nutzer 2026-12-15)
//   • je Block ein eigenes Rennen an einem Flipper, Startpunkte nach Vorrunden-Platz im Block
//     (4er: 3/2/1/0, 3er: 2/1/0, 2er: 1/0) – wer zuerst das Ziel (Race to 4/5/7) erreicht, gewinnt
//   • Spielreihenfolge: nach Vorrunden-Platz, der Beste spielt als Letzter
//   • Flipper: 1. Spiel wählt der Vorrunden-Beste; danach wählt, wer gerade die wenigsten Punkte hat
//     (Gleichstand → der in der Vorrunde Schlechtere)
//   • Platz im Block: Sieger zuerst, dann Punkte, dann Vorrunden-Platz
// ─────────────────────────────────────────────────────────────────────────────

export type GameRow = {
  id: string;
  field: string;
  gameNo: number;
  machineId: string | null;
  winner: string | null;
  /** nur K.-o.: zu welchem Match (final_duels.id) das Spiel gehört */
  duelId?: string | null;
  /** freiwillige Scores je Spieler { playerId: score } */
  scores?: Record<string, number> | null;
  /** ⏸️ Super-Finale: Spieler, die bei diesem Spiel pausiert waren (zählen nicht für Elo) */
  absentIds?: string[];
};

/** Startpunkte im Block: Bester bekommt (Blockgröße − 1), Letzter 0. idx = Position im Block (0 = bester). */
export function raceStartPoints(blockSize: number, idx: number): number {
  return Math.max(0, blockSize - 1 - idx);
}

export type RaceState = {
  points: Map<string, number>;
  start: Map<string, number>;
  champion: string | null;
  finished: boolean;
  /** gespielte Spiele (mit Sieger), nach Nummer */
  played: GameRow[];
  /** laufendes Spiel (Flipper gewählt, noch kein Sieger) */
  open: GameRow | null;
  /** wählt den Flipper fürs nächste/laufende Spiel */
  chooser: string | null;
  /** Spielreihenfolge (zuerst … zuletzt) */
  order: string[];
};

/** Stand eines Blocks. ids = Block in Vorrunden-Reihenfolge (Bester zuerst). */
export function raceState(
  ids: readonly string[],
  games: readonly GameRow[],
  target: number,
  paused?: ReadonlySet<string>,
  adv?: Pick<Advantage, "choose" | "order" | "start">
): RaceState {
  // ⚖️ start: Startpunkte nach Vorrunden-Platz (sonst alle 0)
  const start = new Map(ids.map((id, i) => [id, adv && !adv.start ? 0 : raceStartPoints(ids.length, i)]));
  const points = new Map(start);
  const played = games.filter((g) => g.winner != null).sort((a, b) => a.gameNo - b.gameNo);
  let champion: string | null = null;
  for (const g of played) {
    if (champion) break; // nach dem Sieg zählt nichts mehr
    const w = g.winner as string;
    if (!points.has(w)) continue;
    points.set(w, (points.get(w) ?? 0) + 1);
    if ((points.get(w) ?? 0) >= target) champion = w;
  }
  // (Startpunkte erreichen das Ziel nie: höchstens 3 < Race to 4)
  const finished = champion != null;
  const open = finished ? null : games.find((g) => g.winner == null) ?? null;

  let chooser: string | null = null;
  // ⏸️ pausierte Spieler wählen nie (sind alle pausiert, bleibt es bei allen)
  const here = ids.filter((id) => !paused?.has(id));
  const cands = here.length ? here : [...ids];
  if (!finished && cands.length) {
    // ⚖️ choose aus → 1. Flipper wird 🎲 ausgelost (niemand wählt)
    if (played.length === 0) chooser = adv && !adv.choose ? null : cands[0];
    else {
      // wenigste Punkte; Gleichstand → in der Vorrunde Schlechterer (= später in ids)
      chooser = [...cands].sort((a, b) => (points.get(a) ?? 0) - (points.get(b) ?? 0) || ids.indexOf(b) - ids.indexOf(a))[0];
    }
  }
  // ⚖️ order: Bester spielt als Letzter – sonst fest ausgeloste Reihenfolge
  const seedKey = ids.join("|");
  const order =
    adv && !adv.order
      ? [...ids].sort((x, y) => hashNum(seedKey + x) - hashNum(seedKey + y))
      : [...ids].reverse();
  return { points, start, champion, finished, played, open, chooser, order };
}

/** Platz im Block: Sieger, dann Punkte, dann Vorrunden-Platz. */
export function raceStandings(ids: readonly string[], st: RaceState): { id: string; points: number; start: number; rank: number }[] {
  const rows = ids.map((id) => ({ id, points: st.points.get(id) ?? 0, start: st.start.get(id) ?? 0 }));
  rows.sort(
    (x, y) =>
      Number(y.id === st.champion) - Number(x.id === st.champion) || y.points - x.points || ids.indexOf(x.id) - ids.indexOf(y.id)
  );
  return rows.map((r, i) => ({ ...r, rank: i + 1 }));
}

/** Belegte Flipper: in offenen Duellen ODER laufenden Spielen eingetragen. */
export function busyMachineIds(
  duels: readonly DuelRow[],
  games: readonly GameRow[],
  except?: { duelId?: string; gameId?: string }
): Set<string> {
  const s = new Set<string>();
  for (const d of duels) if (d.winner == null && d.machineId && d.id !== except?.duelId) s.add(d.machineId);
  for (const g of games) if (g.winner == null && g.machineId && g.id !== except?.gameId) s.add(g.machineId);
  return s;
}

// ─────────────────────────────────────────────────────────────────────────────
// ⚔️ K.-o. 1 gegen 1 (kind = 'knockout', Nutzer 2026-12-15)
//   • Best of 3/5/7 – wer zuerst floor(bo/2)+1 Spiele gewinnt, kommt weiter
//   • Setzliste 1–8, 4–5, 2–7, 3–6 (1 und 2 erst im Endspiel); krumme Zahl → die Besten bekommen ein Freilos
//   • 1. Spiel eines Matches: Vorrunden-Besserer wählt den Flipper; danach der Verlierer des letzten Spiels
//   • der Vorrunden-Bessere spielt IMMER als Zweiter (Nutzer 2026-12-15; orderPicker wird nicht mehr angezeigt);
//     Großes Finale: 1. Spiel → Flipper UND Startreihenfolge werden 🎲 ausgelost (Nutzer 2026-12-15);
//     ab Spiel 2 wählt der Verlierer des letzten Spiels, der Sieger der Gewinner-Seite spielt als Zweiter
//   • Doppel-K.-o.: Verliererrunde immer Best of 3 (Nutzer 2026-12-15), Gewinner-Seite + Großes Finale wie gewählt
//   • im selben Match darf derselbe SPIELER einen Flipper nicht zweimal wählen – der Gegner darf ihn aber wählen (Nutzer 2026-12-15)
//   • optional Spiel um Platz 3 (letzte Runde, slot 1)
//   • Matches (final_duels mit slot) werden erst angelegt, wenn beide Spieler feststehen
// ─────────────────────────────────────────────────────────────────────────────

export type KoSeriesRow = {
  id: string;
  field: string;
  leg?: number;
  roundNo: number;
  slot: number;
  a: string;
  b: string;
  bestOf?: number | null;
  /** ⏸️ kampflos: Sieger, weil der Gegner pausiert war (null = normal gespielt) */
  walkover?: string | null;
};
export type KoGameRow = {
  id: string;
  duelId: string;
  gameNo: number;
  machineId: string | null;
  winner: string | null;
  scores?: Record<string, number> | null;
};

/** Sieger aus freiwilligen Scores: alle Spieler brauchen einen Score, eindeutig höchster gewinnt (sonst null). */
export function winnerFromScoreMap(ids: readonly string[], scores: Record<string, number>): string | null {
  if (ids.length < 2 || ids.some((id) => !Number.isFinite(scores[id]))) return null;
  const best = Math.max(...ids.map((id) => scores[id]));
  const top = ids.filter((id) => scores[id] === best);
  return top.length === 1 ? top[0] : null;
}

/** kind eines K.-o.-Finales? ('double_knockout' = mit Verliererrunde) */
export const isKoKind = (kind: string | null | undefined) => kind === "knockout" || kind === "double_knockout";

/** Setzliste für eine Baumgröße (Zweierpotenz): 4 → [1,4,2,3], 8 → [1,8,4,5,2,7,3,6]. */
export function koSeedOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order.slice(0, Math.max(2, size));
}

export const koNeed = (bestOf: number) => Math.floor(Math.max(1, bestOf) / 2) + 1;

/** Doppel-K.-o.: Verliererrunde immer Best of 3 */
export const LB_BEST_OF = 3;

/** leg: 1 = Gewinner-Seite (bzw. normaler Baum), 2 = Verliererrunde, 3 = Großes Finale */
export type KoMatch = {
  key: string;
  leg: number;
  round: number;
  slot: number;
  isThird: boolean;
  isGrand: boolean;
  name: string;
  /** Best of dieses Matches + nötige Siege (Verliererrunde immer Best of 3) */
  bestOf: number;
  need: number;
  /** im Großen Finale: oben der Sieger der Gewinner-Seite, sonst der Vorrunden-Bessere; null = steht noch nicht fest */
  a: string | null;
  b: string | null;
  bye: boolean;
  seriesId: string | null;
  /** Siege inkl. Vorsprung */
  winsA: number;
  winsB: number;
  /** Großes Finale: wer mit 1 Spiel Vorsprung startet */
  headStart: string | null;
  games: KoGameRow[];
  winner: string | null;
  loser: string | null;
  /** nächstes Spiel: wer wählt den Flipper / wer bestimmt die Reihenfolge */
  chooser: string | null;
  orderPicker: string | null;
  /** wer im nächsten Spiel zuerst spielt (null = Match entschieden / steht nicht fest) */
  firstPlayer: string | null;
  /** Großes Finale, 1. Spiel: Flipper + Reihenfolge ausgelost, niemand wählt */
  drawn: boolean;
  /** Flipper, die der aktuelle Wähler in diesem Match schon gewählt hat (für ihn nicht nochmal wählbar) */
  usedMachines: string[];
  /** laufendes Spiel (Flipper gewählt, noch kein Sieger) */
  openGame: KoGameRow | null;
  /** alle Matches, die von diesem abhängen (auch indirekt) – für „Zurücknehmen gesperrt“ */
  feeds: string[];
  /** ⏸️ kampflos entschieden (Gegner pausiert) */
  walkover: boolean;
};

export type KoBracket = {
  size: number;
  rounds: number;
  need: number;
  double: boolean;
  /** Anzahl Runden der Verliererrunde (0 ohne) */
  lbRounds: number;
  /** nur Matches, die es wirklich gibt (leere Freilos-Matches ohne Spieler fallen weg) */
  matches: KoMatch[];
  finished: boolean;
  /** Platz im Feld je Spieler (nur wenn finished) */
  ranks: Map<string, number>;
  /** schon feststehende Plätze im Feld – auch während das Finale noch läuft (z. B. Platz 3/4 vor dem Großen Finale) */
  placed: Map<string, number>;
  /** Matches, deren Spieler feststehen, die aber noch keinen Eintrag haben → anlegen */
  toCreate: { leg: number; round: number; slot: number; a: string; b: string }[];
  /** Einträge, deren Spieler nicht mehr stimmen (nach Zurücknehmen) und die noch keine Spiele haben → löschen */
  stale: string[];
};

type KoSrc = { seed: number } | { win: string } | { lose: string };
type KoSpec = { key: string; leg: number; round: number; slot: number; isThird: boolean; isGrand: boolean; name: string; p: KoSrc; q: KoSrc };
type KoSide = { id: string | null; done: boolean };

const koKey = (leg: number, round: number, slot: number) => `${leg}|${round}|${slot}`;

/** Rundenname im normalen Baum / auf der Gewinner-Seite. */
export function koRoundName(round: number, rounds: number, isThird = false, double = false): string {
  if (isThird) return "Spiel um Platz 3";
  const left = rounds - round;
  if (left === 0) return double ? "Gewinner-Finale" : "Endspiel";
  return left === 1 ? "Halbfinale" : left === 2 ? "Viertelfinale" : left === 3 ? "Achtelfinale" : `Runde ${round}`;
}

/**
 * Turnierbaum eines Feldes. ids = Feld in Vorrunden-Reihenfolge (Bester zuerst).
 * double = Doppel-K.-o.: Verlierer fallen in die Verliererrunde (raus erst nach 2. Niederlage);
 * Großes Finale = EIN Match, der Sieger der Gewinner-Seite startet mit 1 Spiel Vorsprung (Nutzer 2026-12-15).
 */
export function koBracket(
  ids: readonly string[],
  series: readonly KoSeriesRow[],
  games: readonly KoGameRow[],
  bestOf: number,
  thirdPlace: boolean,
  doubleWanted = false,
  adv?: Pick<Advantage, "choose" | "order" | "start" | "koLead">
): KoBracket {
  const n = ids.length;
  let size = 2;
  while (size < n) size *= 2;
  const rounds = Math.log2(size);
  const need = koNeed(bestOf);
  const double = doubleWanted && rounds >= 2;
  const lbRounds = double ? 2 * (rounds - 1) : 0;
  const rank = new Map(ids.map((id, i) => [id, i]));
  const better = (x: string, y: string) => ((rank.get(x) ?? 1e9) <= (rank.get(y) ?? 1e9) ? [x, y] : [y, x]);
  const order = koSeedOrder(size);

  // ── Aufbau (Reihenfolge = Abhängigkeit: Gewinner-Seite, Platz 3, Verliererrunde, Großes Finale)
  const specs: KoSpec[] = [];
  for (let j = 0; j < size / 2; j++)
    specs.push({ key: koKey(1, 1, j), leg: 1, round: 1, slot: j, isThird: false, isGrand: false, name: koRoundName(1, rounds, false, double), p: { seed: order[2 * j] }, q: { seed: order[2 * j + 1] } });
  for (let r = 2; r <= rounds; r++) {
    const cnt = size / 2 ** r;
    for (let j = 0; j < cnt; j++)
      specs.push({ key: koKey(1, r, j), leg: 1, round: r, slot: j, isThird: false, isGrand: false, name: koRoundName(r, rounds, false, double), p: { win: koKey(1, r - 1, 2 * j) }, q: { win: koKey(1, r - 1, 2 * j + 1) } });
  }
  if (!double && thirdPlace && rounds >= 2)
    specs.push({ key: koKey(1, rounds, 1), leg: 1, round: rounds, slot: 1, isThird: true, isGrand: false, name: "Spiel um Platz 3", p: { lose: koKey(1, rounds - 1, 0) }, q: { lose: koKey(1, rounds - 1, 1) } });
  if (double) {
    const lbName = (r: number) => (r === lbRounds ? "Verlierer-Finale" : `Verliererrunde ${r}`);
    for (let i = 0; i < size / 4; i++)
      specs.push({ key: koKey(2, 1, i), leg: 2, round: 1, slot: i, isThird: false, isGrand: false, name: lbName(1), p: { lose: koKey(1, 1, 2 * i) }, q: { lose: koKey(1, 1, 2 * i + 1) } });
    for (let j = 1; j <= rounds - 1; j++) {
      const cnt = size / 2 ** (j + 1);
      for (let i = 0; i < cnt; i++) {
        // Absteiger aus der Gewinner-Seite – jede 2. Runde gespiegelt, damit sich Paarungen nicht gleich wiederholen
        const from = j % 2 === 1 ? cnt - 1 - i : i;
        specs.push({ key: koKey(2, 2 * j, i), leg: 2, round: 2 * j, slot: i, isThird: false, isGrand: false, name: lbName(2 * j), p: { win: koKey(2, 2 * j - 1, i) }, q: { lose: koKey(1, j + 1, from) } });
      }
      if (j < rounds - 1) {
        const c2 = size / 2 ** (j + 2);
        for (let i = 0; i < c2; i++)
          specs.push({ key: koKey(2, 2 * j + 1, i), leg: 2, round: 2 * j + 1, slot: i, isThird: false, isGrand: false, name: lbName(2 * j + 1), p: { win: koKey(2, 2 * j, 2 * i) }, q: { win: koKey(2, 2 * j, 2 * i + 1) } });
      }
    }
    specs.push({ key: koKey(3, 1, 0), leg: 3, round: 1, slot: 0, isThird: false, isGrand: true, name: "Großes Finale", p: { win: koKey(1, rounds, 0) }, q: { win: koKey(2, lbRounds, 0) } });
  }

  // ── Auswerten
  const res = new Map<string, { w: KoSide; l: KoSide }>();
  const side = (src: KoSrc): KoSide => {
    if ("seed" in src) return { id: src.seed <= n ? ids[src.seed - 1] : null, done: true };
    const r = res.get("win" in src ? src.win : src.lose);
    if (!r) return { id: null, done: false };
    return "win" in src ? r.w : r.l;
  };
  const used = new Set<string>();
  const out: KoMatch[] = [];
  const toCreate: KoBracket["toCreate"] = [];

  for (const sp of specs) {
    const P = side(sp.p);
    const Q = side(sp.q);
    const known = P.done && Q.done;
    let a: string | null = null;
    let b: string | null = null;
    if (P.id && Q.id) [a, b] = sp.isGrand ? [P.id, Q.id] : better(P.id, Q.id);
    else a = P.id ?? Q.id;
    const empty = known && !a;
    const bye = known && !!a && !b;
    // Vorsprung: Großes Finale → Sieger der Gewinner-Seite; ⚖️ Startvorteil → der besser Gesetzte
    // (koLead 'all' = jede Serie, 'r1' = nur 1. Runde der Gewinner-Seite)
    const seedLead =
      !!adv?.start && !sp.isGrand && (adv.koLead === "all" || (sp.leg === 1 && sp.round === 1 && !sp.isThird));
    const headStart = (sp.isGrand || seedLead) && a && b ? a : null;
    const row =
      a && b ? series.find((r) => (r.leg ?? 1) === sp.leg && r.roundNo === sp.round && r.slot === sp.slot && r.a === a && r.b === b) ?? null : null;
    if (row) used.add(row.id);
    const gs = row ? games.filter((g) => g.duelId === row.id).sort((x, y) => x.gameNo - y.gameNo) : [];
    const played = gs.filter((g) => g.winner);
    const winsA = played.filter((g) => g.winner === a).length + (headStart ? 1 : 0);
    const winsB = played.filter((g) => g.winner === b).length;
    let winner: string | null = null;
    const mBestOf = row?.bestOf && row.bestOf > 0 ? row.bestOf : sp.leg === 2 ? LB_BEST_OF : bestOf;
    const mNeed = koNeed(mBestOf);
    let walkover = false;
    if (bye) winner = a;
    else if (a && b && winsA >= mNeed) winner = a;
    else if (a && b && winsB >= mNeed) winner = b;
    // ⏸️ kampflos: Gegner war pausiert → ganze Serie an den anderen (Nutzer 2026-12-15)
    else if (a && b && row?.walkover && (row.walkover === a || row.walkover === b)) {
      winner = row.walkover;
      walkover = true;
    }
    const loser = winner && a && b ? (winner === a ? b : a) : null;

    // Wer wählt den Flipper in Spiel i (0-basiert)? Großes Finale Spiel 1: niemand (🎲 ausgelost);
    // sonst 1. Spiel der Vorrunden-Bessere (a), danach der Verlierer des Vorspiels.
    // ⚖️ choose aus → 1. Flipper auch außerhalb des Großen Finales 🎲 ausgelost
    const drawFirst = sp.isGrand || (!!adv && !adv.choose);
    const chooserAt = (i: number, prevWinner: string | null): string | null => {
      if (!a || !b) return null;
      if (drawFirst && i === 0) return null;
      return prevWinner ? (prevWinner === a ? b : a) : a;
    };
    let chooser: string | null = null;
    let orderPicker: string | null = null;
    let firstPlayer: string | null = null;
    const drawn = !!(drawFirst && a && b && !winner && played.length === 0);
    if (a && b && !winner) {
      const lastWinner = played.length ? (played[played.length - 1].winner as string) : null;
      chooser = chooserAt(played.length, lastWinner);
      orderPicker = lastWinner ?? chooser;
      if (sp.isGrand && drawn) {
        // fest „ausgelost“ aus der Match-ID → bleibt beim Neuladen gleich
        firstPlayer = hashCoin(row?.id ?? `${a}${b}`) ? a : b;
      } else if (sp.isGrand) firstPlayer = headStart === a ? b : a; // Sieger der Gewinner-Seite spielt als Zweiter
      else if (adv && !adv.order) firstPlayer = hashCoin(`${row?.id ?? a + b}#${played.length}`) ? a : b; // ⚖️ je Spiel 🎲
      else firstPlayer = rank.get(a)! > rank.get(b)! ? a : b; // Vorrunden-Schlechterer zuerst
    }
    // wer hat in welchem Spiel den Flipper gewählt? (ausgeloste zählen für niemanden)
    const pickedBy = new Map<string, string[]>();
    if (a && b) {
      let prev: string | null = null;
      played.forEach((g, i) => {
        const ch = chooserAt(i, prev);
        if (ch && g.machineId) pickedBy.set(ch, [...(pickedBy.get(ch) ?? []), g.machineId]);
        prev = g.winner;
      });
    }
    if (a && b && !row && !winner) toCreate.push({ leg: sp.leg, round: sp.round, slot: sp.slot, a, b });

    const decided = empty || bye || !!winner;
    res.set(sp.key, {
      w: { id: winner, done: decided },
      l: { id: loser, done: decided },
    });
    if (empty) continue; // Match ohne Spieler gibt es nicht
    // Spiel um Platz 3 mit nur einem möglichen Spieler (Halbfinale war Freilos) entfällt
    if (sp.isThird && (bye || (P.done && !P.id) || (Q.done && !Q.id))) continue;
    out.push({
      key: sp.key,
      leg: sp.leg,
      round: sp.round,
      slot: sp.slot,
      isThird: sp.isThird,
      isGrand: sp.isGrand,
      name: sp.name,
      bestOf: mBestOf,
      need: mNeed,
      a,
      b,
      bye,
      seriesId: row?.id ?? null,
      winsA,
      winsB,
      headStart,
      games: gs,
      winner,
      loser,
      chooser,
      orderPicker,
      firstPlayer,
      drawn,
      usedMachines: chooser ? pickedBy.get(chooser) ?? [] : [],
      openGame: winner ? null : gs.find((g) => !g.winner) ?? null,
      feeds: [],
      walkover,
    });
  }

  // abhängige Matches (transitiv)
  const direct = new Map<string, string[]>();
  for (const sp of specs)
    for (const src of [sp.p, sp.q]) {
      const k = "win" in src ? src.win : "lose" in src ? src.lose : null;
      if (k) direct.set(k, [...(direct.get(k) ?? []), sp.key]);
    }
  for (const m of out) {
    const seen = new Set<string>();
    const stack = [...(direct.get(m.key) ?? [])];
    while (stack.length) {
      const k = stack.pop() as string;
      if (seen.has(k)) continue;
      seen.add(k);
      stack.push(...(direct.get(k) ?? []));
    }
    m.feeds = Array.from(seen);
  }

  const finished = specs.every((sp) => {
    const r = res.get(sp.key);
    return !!r && r.w.done;
  });

  // ── Plätze
  const ranks = new Map<string, number>();
  if (finished) {
    let next = 1;
    const put = (id: string | null) => {
      if (id && !ranks.has(id)) ranks.set(id, next++);
    };
    const bySeed = (list: string[]) => list.sort((x, y) => (rank.get(x) ?? 0) - (rank.get(y) ?? 0));
    if (double) {
      const g = out.find((m) => m.isGrand);
      put(g?.winner ?? null);
      put(g?.loser ?? null);
      for (let r = lbRounds; r >= 1; r--)
        bySeed(out.filter((m) => m.leg === 2 && m.round === r && m.loser).map((m) => m.loser as string)).forEach(put);
    } else {
      const fin = out.find((m) => m.leg === 1 && m.round === rounds && !m.isThird);
      const third = out.find((m) => m.isThird);
      put(fin?.winner ?? null);
      put(fin?.loser ?? null);
      if (third?.winner) {
        put(third.winner);
        put(third.loser);
      }
      for (let r = rounds - 1; r >= 1; r--)
        bySeed(out.filter((m) => m.leg === 1 && m.round === r && !m.isThird && m.loser).map((m) => m.loser as string)).forEach(put);
    }
    ids.forEach(put);
  }

  // ── Feststehende Plätze (laufend): Ausscheide-Stufen in zeitlicher Reihenfolge; ist eine Stufe (und alle davor)
  // komplett, stehen die Plätze ihrer Ausgeschiedenen fest: Start = n − (bisher Ausgeschiedene) + 1.
  const placed = new Map<string, number>();
  {
    type Stage = { list: KoMatch[]; out: (ms: KoMatch[]) => string[] };
    const losersBySeed = (ms: KoMatch[]) =>
      ms.filter((m) => m.loser).map((m) => m.loser as string).sort((x, y) => (rank.get(x) ?? 0) - (rank.get(y) ?? 0));
    const winLose = (ms: KoMatch[]) => (ms[0] ? [ms[0].winner, ms[0].loser].filter((x): x is string => !!x) : []);
    const stages: Stage[] = [];
    if (double) {
      for (let r = 1; r <= lbRounds; r++) stages.push({ list: out.filter((m) => m.leg === 2 && m.round === r), out: losersBySeed });
      stages.push({ list: out.filter((m) => m.isGrand), out: winLose });
    } else {
      const third = out.filter((m) => m.isThird);
      for (let r = 1; r <= rounds - 1; r++) {
        // mit Spiel um Platz 3 scheiden die Halbfinal-Verlierer erst dort aus
        if (third.length && r === rounds - 1) continue;
        stages.push({ list: out.filter((m) => m.leg === 1 && m.round === r && !m.isThird), out: losersBySeed });
      }
      if (third.length) stages.push({ list: third, out: winLose });
      stages.push({ list: out.filter((m) => m.leg === 1 && m.round === rounds && !m.isThird), out: winLose });
    }
    let gone = 0;
    for (const st of stages) {
      const complete = st.list.length > 0 && st.list.every((m) => !!m.winner);
      const emptyStage = st.list.length === 0;
      if (!complete && !emptyStage) break;
      const ids2 = st.out(st.list);
      gone += ids2.length;
      ids2.forEach((id, i) => placed.set(id, n - gone + 1 + i));
    }
  }

  const stale = series.filter((r) => !used.has(r.id) && !games.some((g) => g.duelId === r.id)).map((r) => r.id);
  return { size, rounds, need, double, lbRounds, matches: out, finished, ranks, placed, toCreate, stale };
}
