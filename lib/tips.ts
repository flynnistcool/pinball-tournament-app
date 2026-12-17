// 🔮 Tippspiel – reine Rechnung (keine Datenbank), Stufe 1: Round the Pinball.
//
// Zwei Fragen (Nutzer 2026-12-16):
//   🎰 Rundensieger (round_winner): Wer holt in DIESER Runde (= an diesem Flipper) den höchsten Score?
//      Je Runde ein Tipp (match_id). Scores an einem Flipper sind vergleichbar – Durchgänge untereinander nicht.
//      "Durchgänge" der Runde = Spieler, die dort spielen (8 Spieler → 8). Tippschluss 25 % vor Ende der Runde.
//   🏆 Leaderboard Plätze 1–3 (place1/place2/place3): Live-Leaderboard über ALLE Runden (+ Blöcke).
//      Tippschluss 35 % vor Ende aller Durchgänge. Nur der genau richtige Platz zählt.
// Regeln:
//   - Tippschluss abgerundet (lieber früher zu): 8 → Rundensieger vor Spieler 1–6, Plätze vor Durchgang 1–5
//   - Früh-Bonus exponentiell nach dem GESPIELTEN ANTEIL des Abends (Nutzer 2026-12-16, sonst bei wenigen
//     Durchgängen viel zu steil): 100 % vor Durchgang 1, 10 % genau am Tippschluss (75 % bzw. 65 % des Abends)
//       4 DG: Rundensieger 100 / 46 / 22 % · Plätze 100 / 41 %
//       8 DG: Rundensieger 100 / 68 / 46 / 32 / 21 / 15 % · Plätze 100 / 64 / 41 / 26 / 17 %
//   - Quote = AKTUELLE Chance im Moment des Tippens (Nutzer 2026-12-16), wird mit dem Tipp gespeichert:
//       Rundensieger = Admin-Siegchance an diesem Flipper (lib/favorite: Elo + Ø hier + Form heute + Bilanz),
//                      auf 100 % umgerechnet (Anteil an der Summe aller Menschen im Match)
//       Plätze 1–3   = aktuelle 🎲 Platz-Verteilung (lib/finalOdds, mit den bisherigen Scores)
//     zählt höchstens wie 5 % (max. 200 Punkte)
//   - Punkte = 10 ÷ Chance × Früh-Bonus; Tipp auf sich selbst zählt VOLL (Nutzer: sonst hätten gute Spieler keine Chance)
//   - Ändern erlaubt: es zählt die NEUESTE Zeile je Tipper + Frage, mit ihrem eigenen Zeitpunkt;
//     jede Änderung in einem SPÄTEREN Durchgang kostet an diesem Tipp 5 Punkte (nie unter 0);
//     umentscheiden im selben Tipp-Fenster (vor demselben Durchgang) ist frei
//   - Gespeichert wird nur, VOR welchem Durchgang von wie vielen getippt wurde → alles jederzeit neu berechenbar.
//     Kommt später ein Block dazu, behalten alte Tipps ihren Wert (ihr total_turns bleibt gespeichert).
//   - Bots: nicht antippbar; Wertung = Reihenfolge der MENSCHEN
//   - Rangliste: Punkte, dann mehr richtige Tipps, dann mehr Außenseiter-Treffer

import { computeFinalOddsDetails, type FoMatch, type FoMatchPlayer, type FoPlayer } from "@/lib/finalOdds";

export type TipKind =
  | "round_winner"
  | "place1"
  | "place2"
  | "place3"
  // 🏆 Stufe 2 – Finale (Nutzer 2026-12-17): Plätze 1–3 (A-Feld, Platz 3 ggf. B-Feld), einzelnes Duell / K.-o.-Match, Super-Finale-Block
  | "final_place1"
  | "final_place2"
  | "final_place3"
  | "final_duel"
  | "final_block"
  // ⚔️ Stufe 2b (Nutzer 2026-12-17): Matchplay, Swiss, Jeder gegen jeden, Elimination, Timeplay, DYP –
  //    wer gewinnt dieses Match (match_id; DYP: Tipp auf einen Spieler = sein Team). Uhr ab Rundenanlage.
  | "match_winner";
export const TIP_KINDS: readonly TipKind[] = [
  "round_winner",
  "place1",
  "place2",
  "place3",
  "final_place1",
  "final_place2",
  "final_place3",
  "final_duel",
  "final_block",
  "match_winner",
];

/** Finale-Tipp? (Chance + Tippschluss bestimmt der Server, Früh-Bonus nach Finale-Fortschritt) */
export function isFinalKind(kind: string): boolean {
  return kind.startsWith("final_");
}
/** Tipp mit ⏱️ Tipp-Uhr (Früh-Bonus nach Zeit bzw. Finale-Fortschritt, Schluss bestimmt der Server) */
export function isClockKind(kind: string): boolean {
  return isFinalKind(kind) || kind === "match_winner";
}
/** Tipp-Art je Match (Spalte match_id): Rundensieger RtP, Match-Sieger Matchplay & Co. */
export function tipNeedsMatch(kind: string): boolean {
  return kind === "round_winner" || kind === "match_winner";
}
/** Tipp-Art mit eigener Kennung (Spalte ref): Finale-Duell/-Match oder Super-Finale-Block */
export function tipNeedsRef(kind: string): boolean {
  return kind === "final_duel" || kind === "final_block";
}

export function isTipKind(v: unknown): v is TipKind {
  return typeof v === "string" && (TIP_KINDS as readonly string[]).includes(v);
}

/**
 * ⚔️ Plätze 1–3 bei Matchplay, Swiss, Jeder gegen jeden, Elimination, Timeplay, DYP (Nutzer 2026-12-17: fester
 * Schluss, die Rundenzahl steht vorher nicht fest): tippbar, bis 2 Runden fertig sind (= vor Runde 3).
 * Gespeichert: before_turn = fertige Runden + 1, total_turns = 4 → gleiche Rechnung wie RtP (Schluss 35 % vor Ende):
 * 100 % in Runde 1, 41 % in Runde 2, danach zu.
 */
export const TIP_ROUNDS_PLACES_TOTAL = 4;

/** Basis-Punkte: 10 ÷ Chance (50 % → 20 Punkte, 10 % → 100 Punkte) */
export const TIP_BASE = 10;
/** Quote zählt höchstens wie 5 % → höchstens 200 Punkte */
export const TIP_MIN_CHANCE = 0.05;
/** Früh-Bonus genau am Tippschluss (gespielter Anteil = 75 % bzw. 65 %) */
export const TIP_MIN_BONUS = 0.1;
/** Abzug je Änderung eines Tipps (Nutzer 2026-12-16) – der Tipp fällt nie unter 0 */
export const TIP_CHANGE_PENALTY = 5;

/** Punkte nach Änderungs-Abzug */
export function tipAfterChanges(points: number, changes: number): number {
  return Math.max(0, points - TIP_CHANGE_PENALTY * Math.max(0, changes));
}
/** Tippschluss: Anteil vor dem Ende, ab dem nicht mehr getippt werden darf */
// (Finale: der Server rechnet den Schluss selbst aus – total_turns = Fortschritt bis zum Tippschluss)
const CLOSE_SHARE: Record<TipKind, number> = {
  round_winner: 0.25,
  place1: 0.35,
  place2: 0.35,
  place3: 0.35,
  final_place1: 0,
  final_place2: 0,
  final_place3: 0,
  final_duel: 0,
  final_block: 0,
  match_winner: 0,
};

/** Leaderboard-Platz: 0 = Platz 1, 1 = Platz 2, 2 = Platz 3 */
export function tipPlaceIndex(kind: TipKind): number {
  return kind === "place2" || kind === "final_place2" ? 1 : kind === "place3" || kind === "final_place3" ? 2 : 0;
}

/** Letzter Durchgang, VOR dem noch getippt werden darf (abgerundet; 0 = gar nicht) */
export function tipLastTurn(kind: TipKind, totalTurns: number): number {
  const total = Math.floor(Number(totalTurns));
  if (!Number.isFinite(total) || total < 1) return 0;
  return Math.max(1, Math.floor(total * (1 - CLOSE_SHARE[kind]) + 1e-9));
}

/** Darf vor Durchgang `beforeTurn` (1 = vor dem ersten) noch getippt werden? */
export function tipIsOpen(kind: TipKind, beforeTurn: number, totalTurns: number): boolean {
  const last = tipLastTurn(kind, totalTurns);
  return last > 0 && beforeTurn >= 1 && beforeTurn <= last;
}

/** ⏱️ Finale-Tipp-Uhr (Nutzer 2026-12-17): ab der Flipperwahl 3 Min volle Punkte, dann in 10 Min runter auf 10 %,
 *  danach (nach 13 Min) ist der Tipp ZU – sonst wartet man ab und holt sich bei entschiedenem Spiel noch die 10 % */
export const FINALE_CLOCK_FULL_SEC = 3 * 60;
export const FINALE_CLOCK_DROP_SEC = 10 * 60;
/** Best of 3+ (mehrere Spiele): Uhr läuft 20 Min (3 voll + 17 sinkend), Ergebnis schließt NICHT (Nutzer 2026-12-17) */
export const FINALE_CLOCK_DROP_SEC_BESTOF = 17 * 60;

/** Tipp-Uhr → before_turn/total_turns (start = Flipperwahl in ms; null = noch kein Flipper; NaN = gewählt, Zeit unbekannt → zu)
 *  timeUp = Tippzeit abgelaufen (Tipp geschlossen) */
export function finaleClockTurn(
  start: number | null,
  now: number,
  dropSec: number = FINALE_CLOCK_DROP_SEC
): { beforeTurn: number; totalTurns: number; clockAt: number | null; timeUp: boolean } {
  const drop = Math.max(1, Math.round(dropSec));
  if (start == null) return { beforeTurn: 1, totalTurns: drop, clockAt: null, timeUp: false };
  const past = Number.isFinite(start) ? Math.floor((now - start) / 1000) - FINALE_CLOCK_FULL_SEC : drop;
  return {
    beforeTurn: 1 + Math.min(drop, Math.max(0, past)),
    totalTurns: drop,
    clockAt: Number.isFinite(start) ? start : null,
    timeUp: !Number.isFinite(start) || now - start >= (FINALE_CLOCK_FULL_SEC + drop) * 1000,
  };
}

/**
 * ⏳ Best-Score (Nutzer 2026-12-17): gleiche Fragen + Rechnung wie Round the Pinball (round_winner je Flipper,
 * place1–3), aber statt Durchgängen zählen MINUTEN von der Turnier-Start (Anlegen der Flipper) bis zur Endzeit:
 * before_turn = gespielte Minuten + 1, total_turns = Minuten insgesamt → Schluss Rundensieger 25 %, Plätze 35 %
 * vor der Endzeit, Früh-Bonus 100 % am Start, 10 % am Schluss. Umentscheiden in derselben Minute ist frei.
 * Wird die Endzeit verlängert, behalten alte Tipps ihren Wert (gespeichertes total_turns).
 * Ohne Endzeit gibt es keine Best-Score-Tipps.
 */
export function bestScoreTipClock(startMs: number, endMs: number, now: number) {
  const total = Math.max(1, Math.round((endMs - startMs) / 60000));
  const elapsed = Math.max(0, Math.floor((now - startMs) / 60000));
  const beforeTurn = Math.min(total + 1, elapsed + 1);
  // offen, solange beforeTurn ≤ letzter erlaubter → bis zum Beginn der Minute "last"
  const closeAt = (kind: TipKind) => startMs + tipLastTurn(kind, total) * 60000;
  return {
    total,
    beforeTurn,
    roundCloseAt: closeAt("round_winner"),
    placesCloseAt: closeAt("place1"),
  };
}

/** Früh-Bonus 0–1: exponentiell nach gespieltem Anteil – 100 % vor Durchgang 1, 10 % am Tippschluss; geschlossen = 0 */
export function tipBonus(kind: TipKind, beforeTurn: number, totalTurns: number): number {
  // 🏆 Finale / ⚔️ Match-Sieger: total_turns = Fortschritt bis zum Tippschluss (Tipp-Uhr in Sekunden bzw.
  //    Finale-Spiele), Server prüft ob offen; 100 % ganz am Anfang, 10 % genau am Schluss – nie darunter
  if (isClockKind(kind)) {
    const total = Math.max(1, Number(totalTurns) || 1);
    const done = Math.max(0, (Number(beforeTurn) || 1) - 1);
    return Math.pow(TIP_MIN_BONUS, Math.min(1, done / total));
  }
  if (!tipIsOpen(kind, beforeTurn, totalTurns)) return 0;
  const played = (beforeTurn - 1) / totalTurns;
  const closeAt = 1 - CLOSE_SHARE[kind];
  return Math.pow(TIP_MIN_BONUS, played / closeAt);
}

/** Chancen beim Turnierstart */
export type TipChances = {
  /** Leaderboard: playerId → [Anteil Platz 1, Platz 2, …] */
  place: Record<string, readonly number[]>;
  /** Rundensieger: matchId → playerId → Anteil "höchster Score in dieser Runde" */
  round: Record<string, Record<string, number>>;
  /** 🏆 Finale (vom Server, Anteil an den Vorrunden-Punkten): "place" bzw. Duell/Block-Kennung → playerId → Anteil */
  final?: Record<string, Record<string, number>>;
  /** ⚔️ Match-Sieger (Matchplay & Co.): matchId → playerId → Anteil (DYP: beide Team-Spieler mit dem Team-Anteil) */
  match?: Record<string, Record<string, number>>;
};

export type TipTarget = { kind: TipKind; target_player_id: string; match_id?: string | null; ref?: string | null };

/** Schlüssel der Finale-Chancen: Platz → seine Tipp-Art (final_place1 …, je Platz eigenes Feld), Duell/Block → Kennung */
export function finalChanceKey(t: { kind: string; ref?: string | null }): string {
  return tipNeedsRef(t.kind) ? String(t.ref ?? "") : t.kind;
}

/**
 * 🏆 Finale-Chance (Nutzer 2026-12-16): Anteil an den Vorrunden-Leaderboard-PUNKTEN (nicht Platz, ohne Elo/Form).
 * 80/60/59/48 → 32/24/24/19 % · Duell 80 vs 48 → 63:38 %. Alle 0 Punkte → gleich verteilt.
 */
export function finalPointShares(ids: readonly string[], points: Record<string, number>): Record<string, number> {
  const pts = ids.map((id) => Math.max(0, Number(points[id]) || 0));
  const sum = pts.reduce((a, b) => a + b, 0);
  const out: Record<string, number> = {};
  ids.forEach((id, i) => (out[id] = sum > 0 ? pts[i] / sum : 1 / Math.max(1, ids.length)));
  return out;
}

/** Chance, dass der Tipp aufgeht (fehlt sie, z. B. Nachzügler: 1 ÷ Anzahl Menschen) */
export function tipChance(chances: TipChances, t: TipTarget & { chance?: number | null }, humans: number): number {
  // gespeicherte Chance (beim Tippen festgehalten) hat Vorrang
  const saved = Number(t.chance);
  if (t.chance != null && Number.isFinite(saved) && saved > 0) return Math.min(1, saved);
  const target = String(t.target_player_id);
  const v = isFinalKind(t.kind)
    ? Number(chances.final?.[finalChanceKey(t)]?.[target])
    : t.kind === "round_winner"
    ? Number(chances.round[String(t.match_id ?? "")]?.[target])
    : t.kind === "match_winner"
    ? Number(chances.match?.[String(t.match_id ?? "")]?.[target])
    : Number(chances.place[target]?.[tipPlaceIndex(t.kind)]);
  if (Number.isFinite(v) && v > 0) return v;
  return humans > 0 ? 1 / humans : 1;
}

/** Punkte, die ein Tipp bringt, WENN er richtig ist (ganze Zahl) */
export function tipPoints(
  t: TipTarget & { player_id: string; before_turn: number; total_turns: number; chance?: number | null },
  chances: TipChances,
  humans: number
): number {
  const bonus = tipBonus(t.kind, t.before_turn, t.total_turns);
  if (bonus <= 0) return 0;
  const chance = Math.max(TIP_MIN_CHANCE, tipChance(chances, t, humans));
  return Math.round((TIP_BASE / chance) * bonus);
}

export type TipRow = {
  id?: string;
  player_id: string;
  kind: string;
  target_player_id: string;
  match_id?: string | null;
  before_turn: number;
  total_turns: number;
  /** Chance im Moment des Tippens (0..1); fehlt sie (alte Zeile) → aus den aktuellen Chancen */
  chance?: number | null;
  /** 🏆 Finale-Duell/-Match bzw. Super-Finale-Block (Spalte ref, supabase_tournament_tips_finale.sql) */
  ref?: string | null;
  created_at?: string | null;
};

/** Schlüssel einer Frage je Tipper (Tipp-Art, beim Rundensieger + Runde) */
export function tipQuestionKey(r: { player_id: string; kind: string; match_id?: string | null; ref?: string | null }): string {
  const sub = tipNeedsMatch(r.kind) ? String(r.match_id ?? "") : tipNeedsRef(r.kind) ? String(r.ref ?? "") : "";
  return `${r.player_id}|${r.kind}|${sub}`;
}

/**
 * Gültige Tipps: je Tipper + Frage nur die NEUESTE Zeile, dazu `changes` = wie oft kostenpflichtig geändert wurde:
 * anderer Spieler als vorher UND in einem späteren Durchgang (gleiches Tipp-Fenster = frei, gleicher Name = keine Änderung).
 */
export function effectiveTips<T extends TipRow>(rows: readonly T[]): (T & { kind: TipKind; changes: number })[] {
  const byKey = new Map<string, { row: T; at: string; i: number }[]>();
  rows.forEach((r, i) => {
    if (!isTipKind(r.kind)) return;
    if (tipNeedsMatch(r.kind) && !r.match_id) return;
    if (tipNeedsRef(r.kind) && !r.ref) return;
    const key = tipQuestionKey(r);
    const list = byKey.get(key) ?? [];
    list.push({ row: r, at: String(r.created_at ?? ""), i });
    byKey.set(key, list);
  });
  const out: (T & { kind: TipKind; changes: number })[] = [];
  for (const list of Array.from(byKey.values())) {
    // zeitlich sortieren; gleiche/fehlende Zeit → Reihenfolge in der Liste
    list.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.i - b.i));
    let changes = 0;
    for (let k = 1; k < list.length; k++) {
      const cur = list[k].row;
      const prev = list[k - 1].row;
      if (String(cur.target_player_id) !== String(prev.target_player_id) && Number(cur.before_turn) !== Number(prev.before_turn)) changes++;
    }
    const last = list[list.length - 1].row;
    out.push({ ...(last as T & { kind: TipKind }), changes });
  }
  return out;
}

/** Ergebnisse, gegen die gewertet wird */
export type TipOutcome = {
  /** Reihenfolge der Menschen im Live-Leaderboard (Bots herausgenommen), Platz 1 zuerst */
  humanOrder: readonly string[];
  /** Turnier beendet → Leaderboard-Tipps werden gewertet */
  finished: boolean;
  /** fertige Runden: matchId → Mensch mit dem höchsten Score (Runde noch offen → fehlt) */
  roundWinner: Record<string, string>;
  /** 🏆 Finale fertig: Gesamtstand in Endreihenfolge (Platz 1 zuerst); sonst null */
  finalOrder?: readonly string[] | null;
  /** 🏆 entschiedene Finale-Duelle/-Matches/-Blöcke: Kennung → Sieger (kampflos → fehlt, Tipp bleibt ohne Wertung) */
  finalWinner?: Record<string, string>;
  /** ⚔️ fertige Matches (Matchplay & Co.): matchId → Sieger (Platz 1; DYP: beide Team-Spieler) */
  matchWinners?: Record<string, readonly string[]>;
  /** ⚔️ Anzahl Parteien je Match (Spieler bzw. Teams) – für „Außenseiter-Treffer“ */
  matchSides?: Record<string, number>;
};

export type TipResult = TipTarget & {
  before_turn: number;
  total_turns: number;
  /** Punkte, falls richtig (Änderungs-Abzug schon drin) */
  points: number;
  /** so oft geändert (je −5) */
  changes: number;
  chance: number;
  /** null = noch offen */
  hit: boolean | null;
};

export type TipStanding = {
  player_id: string;
  points: number;
  hits: number;
  underdogHits: number;
  tips: TipResult[];
};

/** Tipp-Rangliste (Rundensieger zählen, sobald die Runde fertig ist; Leaderboard-Tipps erst am Turnierende) */
export function tipStandings(rows: readonly TipRow[], chances: TipChances, outcome: TipOutcome): TipStanding[] {
  const humans = outcome.humanOrder.length;
  const byTipper = new Map<string, TipStanding>();
  for (const t of effectiveTips(rows)) {
    const chance = tipChance(chances, t, humans);
    const points = tipAfterChanges(tipPoints(t, chances, humans), t.changes);
    const target = String(t.target_player_id);
    let hit: boolean | null = null;
    if (tipNeedsRef(t.kind)) {
      const w = outcome.finalWinner?.[String(t.ref ?? "")];
      if (w != null) hit = w === target;
    } else if (isFinalKind(t.kind)) {
      if (outcome.finalOrder && outcome.finalOrder.length) hit = outcome.finalOrder[tipPlaceIndex(t.kind)] === target;
    } else if (t.kind === "round_winner") {
      const w = outcome.roundWinner[String(t.match_id)];
      if (w != null) hit = w === target;
    } else if (t.kind === "match_winner") {
      const w = outcome.matchWinners?.[String(t.match_id)];
      if (w && w.length) hit = w.includes(target);
    } else if (outcome.finished) {
      hit = outcome.humanOrder[tipPlaceIndex(t.kind)] === target;
    }
    const s =
      byTipper.get(String(t.player_id)) ??
      ({ player_id: String(t.player_id), points: 0, hits: 0, underdogHits: 0, tips: [] } as TipStanding);
    s.tips.push({
      kind: t.kind,
      target_player_id: target,
      match_id: t.match_id ?? null,
      ref: t.ref ?? null,
      before_turn: t.before_turn,
      total_turns: t.total_turns,
      points,
      changes: t.changes,
      chance,
      hit,
    });
    if (hit && points > 0) {
      s.points += points;
      s.hits += 1;
      // Außenseiter = Chance unter dem Durchschnitt (1 ÷ Anzahl Menschen; Finale: 1 ÷ Anzahl in dieser Frage)
      const n = isFinalKind(t.kind)
        ? Object.keys(chances.final?.[finalChanceKey(t)] ?? {}).length || humans
        : t.kind === "match_winner"
        ? outcome.matchSides?.[String(t.match_id)] || humans
        : humans;
      if (n > 0 && chance < 1 / n) s.underdogHits += 1;
    }
    byTipper.set(s.player_id, s);
  }
  for (const s of Array.from(byTipper.values())) {
    s.tips.sort((a, b) => TIP_KINDS.indexOf(a.kind) - TIP_KINDS.indexOf(b.kind));
  }
  return Array.from(byTipper.values()).sort(
    (a, b) => b.points - a.points || b.hits - a.hits || b.underdogHits - a.underdogHits
  );
}

/**
 * Plätze 1–3: aktuelle 🎲 Platz-Verteilung (gleiche Simulation wie im Leaderboard, MIT den bisherigen Scores),
 * nur unter Menschen (Bots herausgenommen; ihre Plätze zählen weiter für die Teilnehmerzahl je Flipper).
 */
export function tipPlaceChances(input: {
  players: readonly FoPlayer[];
  matches: readonly FoMatch[];
  match_players: readonly FoMatchPlayer[];
  avgScore?: Record<string, number>;
  avgCount?: Record<string, number>;
  order?: Record<string, number>;
}): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  const players = input.players.filter((p) => !p.isBot && !p.placeholder);
  if (players.length < 2) return out;
  const info = computeFinalOddsDetails({ ...input, players }, { size: 1 });
  for (const [id, x] of Object.entries(info)) out[id] = x.placeDist;
  return out;
}

/**
 * Rundensieger: Admin-Siegchance (Schnitt der Duell-Chancen, Summe = n/2) → Anteil an 100 %,
 * nur unter Menschen. Beispiel 69 / 49 / 43 / 39 → 35 / 25 / 22 / 20 %.
 */
export function tipRoundShares(siegchance: Record<string, number>, humans: ReadonlySet<string>): Record<string, number> {
  const ids = Object.keys(siegchance).filter((id) => humans.has(id) && Number.isFinite(siegchance[id]) && siegchance[id] > 0);
  const sum = ids.reduce((s, id) => s + siegchance[id], 0);
  const out: Record<string, number> = {};
  if (sum <= 0) return out;
  for (const id of ids) out[id] = siegchance[id] / sum;
  return out;
}

// ── ⏱️ Tipp-Fenster (Round the Pinball, Nutzer 2026-12-16) ────────────────────────────────────────────
// Offen: in der Pause zwischen zwei Durchgängen + in der ERSTEN HÄLFTE der Timer-Zeit (zählt als "vor diesem
// Durchgang"). Ab Halbzeit zu, bis der Durchgang fertig ist (auch Nachspielzeit). Pausiert → Restzeit zählt.
// Abgelaufener / ausgeschalteter Timer (Nutzer 2026-12-17): ZU, bis alle Scores des Durchgangs eingetragen sind,
// zu dem der Timer gehörte (lockTurn, beim Timer-Start gemerkt) – dann ist der nächste Durchgang dran → offen.
// Ohne gemerkten Durchgang (ältere Stände): offen, solange im aktuellen Durchgang noch nichts eingetragen ist.

export type TipTimer = {
  state?: string | null;
  endAt?: number | null;
  startAt?: number | null;
  remainingMs?: number | null;
  durationSec?: number | null;
} | null;

export function tipTimerWindow(
  timer: TipTimer | undefined,
  now: number,
  currentStarted: boolean,
  turns?: { lockTurn?: number | null; current?: number | null }
): { open: boolean; closesAt: number | null } {
  const durMs = Math.max(0, Number(timer?.durationSec) || 0) * 1000;
  // Timer vorbei/aus: gehörte er zum aktuellen Durchgang → zu; Durchgang danach fertig → offen
  const afterTimer = (): { open: boolean; closesAt: number | null } => {
    const lock = turns?.lockTurn == null ? NaN : Number(turns.lockTurn);
    const cur = turns?.current == null ? NaN : Number(turns.current);
    if (Number.isFinite(lock) && Number.isFinite(cur) && cur > 0 && lock <= cur) return { open: lock < cur, closesAt: null };
    return { open: !currentStarted, closesAt: null };
  };
  const state = String(timer?.state ?? "off");
  if (state === "prestart") {
    const startAt = Number(timer?.startAt);
    return { open: true, closesAt: durMs > 0 && Number.isFinite(startAt) ? startAt + durMs / 2 : null };
  }
  if (state === "running" && durMs > 0) {
    const endAt = Number(timer?.endAt);
    if (Number.isFinite(endAt) && endAt > now) {
      const closesAt = endAt - durMs / 2;
      return { open: now < closesAt, closesAt: now < closesAt ? closesAt : null };
    }
    return afterTimer();
  }
  if (state === "paused" && durMs > 0) {
    const rest = Number(timer?.remainingMs) || 0;
    if (rest > 0) return { open: rest > durMs / 2, closesAt: null };
    return afterTimer();
  }
  return afterTimer();
}
