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

export type TipKind = "round_winner" | "place1" | "place2" | "place3";
export const TIP_KINDS: readonly TipKind[] = ["round_winner", "place1", "place2", "place3"];

export function isTipKind(v: unknown): v is TipKind {
  return typeof v === "string" && (TIP_KINDS as readonly string[]).includes(v);
}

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
const CLOSE_SHARE: Record<TipKind, number> = { round_winner: 0.25, place1: 0.35, place2: 0.35, place3: 0.35 };

/** Leaderboard-Platz: 0 = Platz 1, 1 = Platz 2, 2 = Platz 3 */
export function tipPlaceIndex(kind: TipKind): number {
  return kind === "place2" ? 1 : kind === "place3" ? 2 : 0;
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

/** Früh-Bonus 0–1: exponentiell nach gespieltem Anteil – 100 % vor Durchgang 1, 10 % am Tippschluss; geschlossen = 0 */
export function tipBonus(kind: TipKind, beforeTurn: number, totalTurns: number): number {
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
};

export type TipTarget = { kind: TipKind; target_player_id: string; match_id?: string | null };

/** Chance, dass der Tipp aufgeht (fehlt sie, z. B. Nachzügler: 1 ÷ Anzahl Menschen) */
export function tipChance(chances: TipChances, t: TipTarget & { chance?: number | null }, humans: number): number {
  // gespeicherte Chance (beim Tippen festgehalten) hat Vorrang
  const saved = Number(t.chance);
  if (t.chance != null && Number.isFinite(saved) && saved > 0) return Math.min(1, saved);
  const target = String(t.target_player_id);
  const v =
    t.kind === "round_winner"
      ? Number(chances.round[String(t.match_id ?? "")]?.[target])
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
  created_at?: string | null;
};

/** Schlüssel einer Frage je Tipper (Tipp-Art, beim Rundensieger + Runde) */
export function tipQuestionKey(r: { player_id: string; kind: string; match_id?: string | null }): string {
  return `${r.player_id}|${r.kind}|${r.kind === "round_winner" ? String(r.match_id ?? "") : ""}`;
}

/**
 * Gültige Tipps: je Tipper + Frage nur die NEUESTE Zeile, dazu `changes` = wie oft kostenpflichtig geändert wurde:
 * anderer Spieler als vorher UND in einem späteren Durchgang (gleiches Tipp-Fenster = frei, gleicher Name = keine Änderung).
 */
export function effectiveTips<T extends TipRow>(rows: readonly T[]): (T & { kind: TipKind; changes: number })[] {
  const byKey = new Map<string, { row: T; at: string; i: number }[]>();
  rows.forEach((r, i) => {
    if (!isTipKind(r.kind)) return;
    if (r.kind === "round_winner" && !r.match_id) return;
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
    if (t.kind === "round_winner") {
      const w = outcome.roundWinner[String(t.match_id)];
      if (w != null) hit = w === target;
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
      // Außenseiter = Chance unter dem Durchschnitt (1 ÷ Anzahl Menschen)
      if (humans > 0 && chance < 1 / humans) s.underdogHits += 1;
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
// Abgelaufener / ausgeschalteter Timer: offen, solange im aktuellen Durchgang noch nichts eingetragen ist
// (= der Durchgang mit dem abgelaufenen Timer ist fertig, der nächste hat noch nicht begonnen).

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
  currentStarted: boolean
): { open: boolean; closesAt: number | null } {
  const durMs = Math.max(0, Number(timer?.durationSec) || 0) * 1000;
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
    return { open: !currentStarted, closesAt: null };
  }
  if (state === "paused" && durMs > 0) {
    const rest = Number(timer?.remainingMs) || 0;
    if (rest > 0) return { open: rest > durMs / 2, closesAt: null };
    return { open: !currentStarted, closesAt: null };
  }
  return { open: !currentStarted, closesAt: null };
}
