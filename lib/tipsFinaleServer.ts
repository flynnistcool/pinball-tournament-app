// 🔮 Tippspiel Stufe 2 – 🏆 Finale (Nutzer 2026-12-17). Server-Seite: was ist im Finale gerade tippbar?
//
// Fragen:
//   🥇 Plätze 1–3 im Finale (Gesamtstand über alle Felder)                           kind final_place1..3
//      A-Feld spielt die ersten Plätze aus, B-Feld die nächsten … (stageOverall) → je Platz nur die Spieler des
//      Felds, in dem er ausgespielt wird (z. B. A-Feld mit 2 Spielern: Platz 3 = Sieger vom B-Feld)
//   ⚔️ jedes Duell (Jeder gegen jeden) bzw. jedes K.-o.-Match (alle Felder)            kind final_duel, ref = final_duels.id
//   👑 Super-Finale: Blocksieger der Blöcke B, C … (Block A = Plätze-Tipp)             kind final_block, ref = "<stage>:<Feld>"
// Chance = Anteil an den Vorrunden-Leaderboard-PUNKTEN (lib/finalSeeding, wie beim Finale-Start) – rechnet der Server.
// Plätze – Tippschluss (abgerundet, lieber früher zu): Jeder gegen jeden 35 % vor Ende der Duelle ·
//   K.-o. 35 % vor Ende der Matches · Super-Finale: vor dem 1. Spiel immer, danach solange jeder noch mind. 2 Punkte braucht.
//   Früh-Bonus: before_turn = erledigte Schritte + 1, total_turns = Schritte bis zum Tippschluss (lib/tips.ts tipBonus).
// Duell / K.-o.-Match / Block – TIPP-UHR (Nutzer 2026-12-17): tippbar, sobald das Match angelegt ist, bis es entschieden ist.
//   Bis zur Flipperwahl (beim Match/Block: fürs 1. Spiel) 100 %; ab da 3 Minuten 100 %, dann in 10 Minuten auf 10 %
//   (bleibt dann bei 10 %). Gespeichert als before_turn = 1 + Sekunden nach den 3 Minuten, total_turns = 600.
//   Zeitpunkt der Flipperwahl: final_duels/final_stage_games.machine_at (lib/finaleMachineAt.ts).

import type { SupabaseClient } from "@supabase/supabase-js";
import { advOf, koOfField, loadStage, raceTarget, stageOverall, type LoadedStage } from "@/lib/finalStageServer";
import { isKoKind, raceState } from "@/lib/finalStage";
import { computeFinalSeeding, type SeedRow } from "@/lib/finalSeeding";
import { FINALE_CLOCK_DROP_SEC_BESTOF, finalPointShares, finaleClockTurn } from "@/lib/tips";

/** Anteil vor dem Ende, ab dem die Plätze-Tipps im Finale zu sind (Nutzer 2026-12-16: 35 %) */
const FINAL_PLACE_CLOSE = 0.35;
/** Tipp-Uhr → before_turn/total_turns (start = Flipperwahl; null = noch kein Flipper; NaN = gewählt, Zeit unbekannt)
 *  Rechnung in lib/tips.ts (finaleClockTurn), damit das Handy den Countdown genauso rechnet */
const clockTurn = finaleClockTurn;

/** Zeitpunkt der Flipperwahl je Duell / Spiel (fehlt die Spalte: Spiele → Anlegezeit, Duelle → unbekannt) */
async function machineTimes(sb: SupabaseClient, stageId: string): Promise<{ duel: Map<string, number>; game: Map<string, number> }> {
  const duel = new Map<string, number>();
  const game = new Map<string, number>();
  const put = (m: Map<string, number>, id: unknown, at: unknown) => {
    const t = Date.parse(String(at ?? ""));
    if (Number.isFinite(t)) m.set(String(id), t);
  };
  const d = await sb.from("final_duels").select("id, machine_at").eq("stage_id", stageId);
  if (!d.error) for (const r of (d.data ?? []) as { id: string; machine_at?: string | null }[]) put(duel, r.id, r.machine_at);
  const gameSel = (cols: string) => sb.from("final_stage_games").select(cols).eq("stage_id", stageId);
  let g = await gameSel("id, machine_at, created_at");
  if (g.error) g = await gameSel("id, created_at");
  if (!g.error)
    for (const r of (g.data ?? []) as unknown as { id: string; machine_at?: string | null; created_at?: string | null }[])
      put(game, r.id, r.machine_at ?? r.created_at);
  return { duel, game };
}

export type FinaleTipQuestion = {
  kind: "final_duel" | "final_block";
  ref: string;
  field: string;
  /** Anzeige: "Runde 2", "Halbfinale", "Block B" … */
  label: string;
  players: string[];
  machineId: string | null;
  /** jetzt tippbar */
  open: boolean;
  /** endgültig zu (fremde Tipps dürfen gezeigt werden) */
  closed: boolean;
  beforeTurn: number;
  totalTurns: number;
  /** ⏱️ Start der Tipp-Uhr (Flipperwahl, ms) – null: noch kein Flipper bzw. Zeit unbekannt */
  clockAt: number | null;
  /** ⏱️ Tippzeit abgelaufen (13 Min nach der Flipperwahl) → nicht mehr tippbar, Spiel läuft aber noch */
  timeUp: boolean;
  /** ✍️ schon ein Ergebnis eingetragen (Spiel einer Serie / eines Blocks) → nicht mehr tippbar (Nutzer 2026-12-17) */
  scored: boolean;
  chances: Record<string, number>;
  /** entschieden: Sieger (kampflos → null, void = true) */
  winner: string | null;
  void: boolean;
};

/** Fortschritt eines Felds (für die Plätze-Tipps, die dort ausgespielt werden) */
type FieldProgress = { open: boolean; closed: boolean; beforeTurn: number; totalTurns: number; done: number; all: number };

export type FinalePlaceQuestion = FieldProgress & {
  kind: "final_place1" | "final_place2" | "final_place3";
  /** Feld, in dem dieser Platz ausgespielt wird */
  field: string;
  /** antippbar: die Spieler dieses Felds */
  candidates: string[];
  /** Anteil an den Vorrunden-Punkten innerhalb des Felds */
  chances: Record<string, number>;
  /** Anzeige "2 von 6 Matches gespielt" */
  unit: string;
};

export type FinaleTipState = {
  stageId: string;
  stageKind: string;
  finished: boolean;
  /** alle Finalisten (antippbar) */
  players: string[];
  /** Plätze 1–3 (fehlt ein Platz, z. B. nur 2 Finalisten, gibt es ihn nicht) */
  places: FinalePlaceQuestion[];
  /** Gesamtstand des Finales (alle Felder, Platz 1 zuerst) – erst wenn das Finale fertig ist */
  order: string[] | null;
  questions: FinaleTipQuestion[];
  /** Server-Zeit (ms) – Handy gleicht damit seine Uhr für den Countdown ab */
  now: number;
};

/** Vorrunden-Punkte je Spieler (gleiche Rechnung wie beim Finale-Start) */
async function prelimPoints(sb: SupabaseClient, tournamentId: string, loaded: LoadedStage): Promise<Record<string, number>> {
  const { data: rows } = await sb
    .from("match_players")
    .select("player_id, position, match_id, matches!inner(rounds!inner(tournament_id, format))")
    .eq("matches.rounds.tournament_id", tournamentId);
  const seedRows: SeedRow[] = ((rows ?? []) as unknown as {
    player_id: string;
    match_id: string;
    position: number | null;
    matches?: { rounds?: { format?: string | null } | null } | null;
  }[]).map((r) => ({
    player_id: String(r.player_id),
    match_id: String(r.match_id),
    position: r.position == null ? null : Number(r.position),
    format: r.matches?.rounds?.format ?? null,
  }));
  const players = loaded.players.map((p) => ({ id: p.player_id, name: p.name }));
  const seeding = computeFinalSeeding(players, seedRows, Math.max(1, loaded.fields[0]?.ids.length ?? 1));
  const out: Record<string, number> = {};
  for (const e of seeding.order) out[e.id] = e.points;
  return out;
}

/** Schritte bis zum Tippschluss bei "35 % vor Ende" (abgerundet, mind. 1) */
const stepsUntilClose = (all: number) => Math.max(1, Math.floor(all * (1 - FINAL_PLACE_CLOSE) + 1e-9));

export async function loadFinaleTipState(sb: SupabaseClient, tournamentId: string, now = Date.now()): Promise<FinaleTipState | null> {
  const loaded = await loadStage(sb, tournamentId).catch(() => null);
  if (!loaded || !loaded.fields.length) return null;
  const { stage, fields, duels, games } = loaded;
  const [points, times] = await Promise.all([prelimPoints(sb, tournamentId, loaded), machineTimes(sb, String(stage.id))]);
  // Start der Tipp-Uhr eines Spiels (Flipper gewählt?)
  const gameStart = (g: { id: string; machineId?: string | null } | undefined | null): number | null =>
    !g?.machineId ? null : times.game.get(String(g.id)) ?? NaN;
  const finished = stage.status === "finished";
  const fieldA = fields[0];
  const questions: FinaleTipQuestion[] = [];
  const paused = new Set(loaded.paused);

  // Fortschritt je Feld (Plätze-Tipps schließen 35 % vor Ende des Felds, in dem der Platz ausgespielt wird)
  const prog = new Map<string, FieldProgress>();
  const setProg = (field: string, done: number, all: number, total: number, closedNow: boolean) => {
    const closed = finished || closedNow;
    prog.set(field, { open: !closed, closed, beforeTurn: done + 1, totalTurns: total, done, all });
  };
  let unit = "Duellen";

  if (isKoKind(stage.kind)) {
    unit = "Matches";
    for (const f of fields) {
      const kb = koOfField(loaded, f);
      const real = kb.matches.filter((m) => !m.bye);
      {
        const all = real.length;
        const done = real.filter((m) => !!m.winner).length;
        const total = stepsUntilClose(all);
        setProg(f.field, done, all, total, done >= total);
      }
      for (const m of real) {
        if (!m.seriesId || !m.a || !m.b) continue;
        const decided = !!m.winner;
        // Uhr ab der Flipperwahl fürs 1. Spiel des Matches
        const first = [...m.games].sort((x, y) => x.gameNo - y.gameNo)[0];
        // Best of 3+: Uhr 20 Min, Ergebnis schließt nicht (danach kommen weitere Spiele) · Einzelspiel: 13 Min, zu beim Ergebnis
        const multi = m.bestOf > 1;
        const clock = clockTurn(gameStart(first), now, multi ? FINALE_CLOCK_DROP_SEC_BESTOF : undefined);
        const scored = !multi && m.games.some((g) => !!g.winner || (!!g.scores && Object.keys(g.scores).length > 0));
        questions.push({
          kind: "final_duel",
          ref: m.seriesId,
          field: f.field,
          label: multi ? `${m.name} · Best of ${m.bestOf}` : m.name,
          players: [m.a, m.b],
          machineId: m.openGame?.machineId ?? null,
          open: !finished && !decided && !clock.timeUp && !scored,
          closed: finished || decided,
          ...clock,
          scored,
          chances: finalPointShares([m.a, m.b], points),
          winner: decided && !m.walkover ? m.winner : null,
          void: decided && m.walkover,
        });
      }
    }
  } else if (stage.kind === "race") {
    unit = "Spielen";
    const target = raceTarget(stage);
    for (const f of fields) {
      const rs = raceState(f.ids, games.filter((g) => g.field === f.field), target, paused, advOf(stage));
      const played = rs.played.length;
      const maxStart = Math.max(0, ...f.ids.map((id) => rs.start.get(id) ?? 0));
      const maxPts = Math.max(0, ...f.ids.map((id) => rs.points.get(id) ?? 0));
      const leaderNeed = target - maxPts;
      const total = Math.max(1, target - maxStart - 1);
      const closed = rs.finished || (played > 0 && leaderNeed <= 1);
      setProg(f.field, played, played, total, closed);
      if (f.field !== fieldA.field) {
        // Uhr ab der Flipperwahl fürs 1. Spiel des Blocks; tippbar bis der Block entschieden ist
        const first = games.filter((g) => g.field === f.field).sort((x, y) => x.gameNo - y.gameNo)[0];
        const clock = clockTurn(gameStart(first), now);
        // ✍️ erstes Spiel des Blocks entschieden → Tipp zu
        const scored = played > 0;
        questions.push({
          kind: "final_block",
          ref: `${stage.id}:${f.field}`,
          field: f.field,
          label: `Block ${f.field}`,
          players: [...f.ids],
          machineId: rs.open?.machineId ?? null,
          open: !finished && !rs.finished && !clock.timeUp && !scored,
          closed: finished || rs.finished,
          ...clock,
          scored,
          chances: finalPointShares(f.ids, points),
          winner: rs.champion,
          void: false,
        });
      }
    }
  } else {
    // 🔄 Jeder gegen jeden
    for (const d of duels) {
      const decided = !!d.winner || !!d.walkover;
      const clock = clockTurn(d.machineId ? times.duel.get(String(d.id)) ?? NaN : null, now);
      // ✍️ Score eingetragen (auch nur einer) → Tipp zu
      const scored = d.scoreA != null || d.scoreB != null;
      questions.push({
        kind: "final_duel",
        ref: d.id,
        field: d.field,
        label: `Runde ${d.roundNo}${stage.round_trip ? (d.leg === 2 ? " · Rückspiel" : " · Hinspiel") : ""}`,
        players: [d.a, d.b],
        machineId: d.machineId,
        open: !finished && !decided && !clock.timeUp && !scored,
        closed: finished || decided,
        ...clock,
        scored,
        chances: finalPointShares([d.a, d.b], points),
        winner: d.winner && !d.walkover ? d.winner : null,
        void: !!d.walkover && !!d.winner,
      });
    }
    for (const f of fields) {
      const fd = duels.filter((d) => d.field === f.field);
      const done = fd.filter((d) => !!d.winner).length;
      const total = stepsUntilClose(fd.length);
      setProg(f.field, done, fd.length, total, done >= total);
    }
  }

  // 🥇 Plätze 1–3: A-Feld = erste Plätze, B-Feld = die nächsten … (wie stageOverall)
  const places: FinalePlaceQuestion[] = [];
  const PLACE_KINDS = ["final_place1", "final_place2", "final_place3"] as const;
  {
    let from = 0;
    for (const f of fields) {
      for (let k = from; k < from + f.ids.length && k < 3; k++) {
        const pr = prog.get(f.field) ?? { open: false, closed: true, beforeTurn: 1, totalTurns: 1, done: 0, all: 0 };
        places.push({ ...pr, kind: PLACE_KINDS[k], field: f.field, candidates: [...f.ids], chances: finalPointShares(f.ids, points), unit });
      }
      from += f.ids.length;
    }
  }

  let order: string[] | null = null;
  if (finished) {
    order = stageOverall(loaded)
      .sort((x, y) => x.place_from - y.place_from)
      .flatMap((e) => e.players.map((p) => p.id));
  }

  return {
    stageId: String(stage.id),
    stageKind: String(stage.kind),
    finished,
    players: fields.flatMap((f) => f.ids),
    places,
    order,
    questions,
    now,
  };
}
