// 🏆 Finale-Optionen – Server-Helfer (laden, Stand berechnen, Abschluss schreiben)
// Nur aus Route-Handlern aufrufen (Service-Role). Logik selbst steckt in lib/finalStage.ts.
//   kind 'round_robin' = 🔄 Jeder gegen jeden (final_duels)
//   kind 'race'        = 👑 Super-Finale in Blöcken (final_stage_games, Ziel = target_points)
//   kind 'knockout'    = ⚔️ K.-o. 1 gegen 1 (Matches = final_duels mit slot, Spiele = final_stage_games mit duel_id)
//   kind 'double_knockout' = ⚔️ K.-o. mit Verliererrunde (final_duels.leg 1 Gewinner-Seite, 2 Verliererrunde, 3 Großes Finale)

import type { SupabaseClient } from "@supabase/supabase-js";
import { withMachineAt } from "@/lib/finaleMachineAt"; // 🔮 Tipp-Uhr: Zeitpunkt der Flipperwahl
import { scoreCheckLine } from "@/lib/scoreCheck";
import { typicalScoreByName } from "@/lib/typicalScoresServer";
import {
  duelRoles,
  fieldFinished,
  fieldStandings,
  finalRanks,
  allowedMachineIds,
  busyMachineIds,
  currentRound,
  isKoKind,
  koBracket,
  type KoBracket,
  pairedDuel,
  raceStandings,
  raceState,
  roundRobinSchedule,
  advantageSummary,
  normalizeAdvantage,
  type Advantage,
  type DuelRow,
  type GameRow,
  type StageField,
  type StageSplit,
} from "@/lib/finalStage";

export type StageRow = {
  id: string;
  tournament_id: string;
  kind: string;
  split: StageSplit;
  round_trip: boolean;
  status: "open" | "finished";
  target_points: number | null;
  best_of: number | null;
  third_place: boolean | null;
  /** 🎰 Flipper, die im Finale nicht gespielt werden (frei für Ausgeschiedene) */
  blocked_machine_ids: string[] | null;
  /** ⚖️ Vorteil aus der Vorrunde (null = Standard des Formats) */
  advantage: unknown;
  /** 📈 Elo im Finale (null/fehlt = an) */
  elo_enabled?: boolean | null;
  created_at: string;
  finished_at: string | null;
};

export type StagePlayerRow = { player_id: string; name: string; field: string; qual_rank: number };

export type LoadedStage = {
  stage: StageRow;
  players: StagePlayerRow[];
  fields: StageField[];
  duels: DuelRow[];
  games: GameRow[];
  /** ⏸️ pausierte Finalisten (Spieler „inaktiv“) */
  paused: string[];
};

export async function tournamentIdByCode(sb: SupabaseClient, code: string): Promise<string | null> {
  const { data } = await sb.from("tournaments").select("id").eq("code", code).maybeSingle();
  return data?.id ? String(data.id) : null;
}

/** 🏆 Signal für TV/Handy/Admin: gibt es ein (neues) Finale? Nur Kennung + Format + Status (fehlt die Tabelle → null). */
export async function finalStageSignal(
  sb: SupabaseClient,
  tournamentId: string
): Promise<{ id: string; kind: string; status: string } | null> {
  const { data, error } = await sb
    .from("final_stages")
    .select("id, kind, status")
    .eq("tournament_id", tournamentId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  return { id: String(data.id), kind: String(data.kind), status: String(data.status) };
}

/** Ziel beim Super-Finale in Blöcken (Standard 4). */
export const raceTarget = (stage: StageRow) => (stage.target_points && stage.target_points > 0 ? stage.target_points : 4);

/** ⚖️ Vorteil aus der Vorrunde (vollständig, Standard des Formats falls nicht gespeichert). */
export const advOf = (stage: StageRow): Advantage => normalizeAdvantage(stage.advantage, stage.kind);

/** Jeder gegen jeden: Bonus je Platz mit Rückrunde (0 = kein Startbonus). */
export const rrStepOf = (stage: StageRow): number => {
  const a = advOf(stage);
  return a.start ? a.rrStep : 0;
};

/** K.-o.: Best of (Standard 3). */
export const koBestOf = (stage: StageRow) => (stage.best_of && stage.best_of > 0 ? stage.best_of : 3);

/**
 * Abfrage mit Zusatzspalten; fehlen Spalten (SQL noch nicht ausgeführt) → mit weniger Zusätzen nochmal.
 * extras: Liste von Varianten, die erste mit den meisten Spalten zuerst (z. B. ["slot, best_of", "slot"]).
 */
async function selectWithFallback(
  run: (cols: string) => PromiseLike<{ data: any; error: any }>,
  base: string,
  extras: string | string[]
) {
  for (const extra of Array.isArray(extras) ? extras : [extras]) {
    const r = await run(`${base}, ${extra}`);
    if (!r.error) return r;
  }
  return run(base);
}

/** K.-o.-Turnierbaum eines Feldes aus den geladenen Daten. */
export function koOfField(loaded: LoadedStage, field: StageField): KoBracket {
  const series = loaded.duels
    .filter((d) => d.field === field.field)
    .map((d) => ({
      id: d.id,
      field: d.field,
      leg: d.leg,
      roundNo: d.roundNo,
      slot: d.slot ?? 0,
      a: d.a,
      b: d.b,
      bestOf: d.bestOf ?? null,
      walkover: d.walkover ? d.winner : null,
    }));
  const ids = new Set(series.map((s) => s.id));
  const games = loaded.games
    .filter((g) => g.duelId && ids.has(g.duelId))
    .map((g) => ({ id: g.id, duelId: g.duelId as string, gameNo: g.gameNo, machineId: g.machineId, winner: g.winner, scores: g.scores ?? null }));
  const st = loaded.stage;
  return koBracket(field.ids, series, games, koBestOf(st), !!st.third_place, st.kind === "double_knockout", advOf(st));
}

/** Neuestes Finale (final_stages) eines Turniers inkl. Spieler + Duelle + Spiele – oder null. */
export async function loadStage(sb: SupabaseClient, tournamentId: string): Promise<LoadedStage | null> {
  const BASE = "id, tournament_id, kind, split, round_trip, status, created_at, finished_at";
  // target_points (race.sql) / best_of + third_place (ko.sql) – fehlen die Spalten, ohne weiter
  let st: any = null;
  {
    const q = (cols: string) =>
      sb.from("final_stages").select(cols).eq("tournament_id", tournamentId).order("created_at", { ascending: false }).limit(1).maybeSingle();
    let r: any = await q(`${BASE}, target_points, best_of, third_place, blocked_machine_ids, advantage, elo_enabled`);
    if (r.error) r = await q(`${BASE}, target_points, best_of, third_place, blocked_machine_ids, advantage`);
    if (r.error) r = await q(`${BASE}, target_points, best_of, third_place, blocked_machine_ids`);
    if (r.error) r = await q(`${BASE}, target_points, best_of, third_place`);
    if (r.error) r = await q(`${BASE}, target_points`);
    if (r.error) r = await q(BASE);
    if (r.error) throw new Error(r.error.message);
    st = r.data ? { target_points: null, best_of: null, third_place: null, blocked_machine_ids: null, advantage: null, ...r.data } : null;
    if (st) st.blocked_machine_ids = Array.isArray(st.blocked_machine_ids) ? st.blocked_machine_ids.map(String) : [];
  }
  if (!st) return null;
  const stage = st as StageRow;

  const { data: sp, error: spErr } = await sb
    .from("final_stage_players")
    .select("player_id, field, qual_rank, players(name)")
    .eq("stage_id", stage.id)
    .order("qual_rank", { ascending: true });
  if (spErr) throw new Error(spErr.message);
  const players: StagePlayerRow[] = ((sp ?? []) as any[]).map((r) => ({
    player_id: String(r.player_id),
    name: String(r.players?.name ?? "?"),
    field: String(r.field),
    qual_rank: Number(r.qual_rank),
  }));

  const fieldNames = Array.from(new Set(players.map((p) => p.field))).sort();
  const fields: StageField[] = fieldNames.map((f) => ({
    field: f,
    ids: players.filter((p) => p.field === f).map((p) => p.player_id), // schon nach qual_rank sortiert
  }));

  const { data: dd, error: dErr } = await selectWithFallback(
    (cols) => sb.from("final_duels").select(cols).eq("stage_id", stage.id).order("field").order("leg").order("round_no"),
    "id, field, leg, round_no, player_a, player_b, machine_id, score_a, score_b, winner_player_id",
    ["slot, best_of, walkover", "slot, best_of", "slot"] // best_of: _bestof.sql · walkover: _pause.sql
  );
  if (dErr) throw new Error(dErr.message);
  const duels: DuelRow[] = ((dd ?? []) as any[]).map((d) => ({
    id: String(d.id),
    field: String(d.field),
    leg: Number(d.leg),
    roundNo: Number(d.round_no),
    a: String(d.player_a),
    b: String(d.player_b),
    machineId: d.machine_id ? String(d.machine_id) : null,
    scoreA: d.score_a == null ? null : Number(d.score_a),
    scoreB: d.score_b == null ? null : Number(d.score_b),
    winner: d.winner_player_id ? String(d.winner_player_id) : null,
    slot: d.slot == null ? null : Number(d.slot),
    bestOf: d.best_of == null ? null : Number(d.best_of),
    walkover: d.walkover === true,
  }));

  // Spiele (Super-Finale in Blöcken) – Tabelle fehlt vor supabase_final_stages_race.sql → leer
  let games: GameRow[] = [];
  {
    const { data: gg, error: gErr } = await selectWithFallback(
      (cols) => sb.from("final_stage_games").select(cols).eq("stage_id", stage.id).order("field").order("game_no"),
      "id, field, game_no, machine_id, winner_player_id",
      ["duel_id, scores, absent_ids", "duel_id, scores", "duel_id"] // scores: _scores.sql · absent_ids: _pause.sql
    );
    if (!gErr) {
      games = ((gg ?? []) as any[]).map((g) => ({
        id: String(g.id),
        field: String(g.field),
        gameNo: Number(g.game_no),
        machineId: g.machine_id ? String(g.machine_id) : null,
        winner: g.winner_player_id ? String(g.winner_player_id) : null,
        duelId: g.duel_id ? String(g.duel_id) : null,
        scores: g.scores && typeof g.scores === "object" ? (g.scores as Record<string, number>) : null,
        absentIds: Array.isArray(g.absent_ids) ? g.absent_ids.map(String) : [],
      }));
    }
  }

  // ⏸️ pausiert = Spieler „inaktiv“ (players.active = false)
  let paused: string[] = [];
  if (players.length) {
    const { data: act } = await sb.from("players").select("id, active").in("id", players.map((p) => p.player_id));
    paused = ((act ?? []) as any[]).filter((p) => p.active === false).map((p) => String(p.id));
  }

  return { stage, players, fields, duels, games, paused };
}

/** Aktive Flipper des Turniers (id, name, icon). */
export async function tournamentMachines(sb: SupabaseClient, tournamentId: string) {
  const { data } = await sb
    .from("machines")
    .select("id, name, active, icon_emoji")
    .eq("tournament_id", tournamentId)
    .order("name");
  return ((data ?? []) as any[])
    .filter((m) => m.active !== false)
    .map((m) => ({ id: String(m.id), name: String(m.name ?? "?"), icon: m.icon_emoji ? String(m.icon_emoji) : null }));
}

/** 🔢 Tippfehler-Prüfung für Finale-Scores (Regel: lib/scoreCheck.ts, üblicher Score: lib/typicalScoresServer.ts). */
export async function scoreWarnings(
  sb: SupabaseClient,
  machineId: string | null,
  entries: { name: string; score: number }[]
): Promise<string[]> {
  if (!machineId || !entries.length) return [];
  const { data: mach } = await sb.from("machines").select("name").eq("id", machineId).maybeSingle();
  const name = mach?.name ? String(mach.name) : null;
  if (!name) return [];
  const typical = await typicalScoreByName(sb, name);
  return entries.map((e) => scoreCheckLine(e.name, e.score, typical, name)).filter((x): x is string => !!x);
}

/** 🎰 Flipper, die im Finale gespielt werden dürfen (aktive Turnier-Flipper ohne die fürs Finale gesperrten). */
export async function finaleMachines(sb: SupabaseClient, tournamentId: string, loaded: LoadedStage | null) {
  const all = await tournamentMachines(sb, tournamentId);
  const blocked = new Set(loaded?.stage.blocked_machine_ids ?? []);
  return all.filter((m) => !blocked.has(m.id));
}

/** Stand für die Anzeige (Admin/TV/Handy): Felder mit Tabelle, Duelle bzw. Rennen, freie Flipper. */
export function stageView(loaded: LoadedStage, machines: { id: string; name: string; icon: string | null }[]) {
  const { stage, players, fields, duels, games } = loaded;
  const qualRank = new Map(players.map((p) => [p.player_id, p.qual_rank]));
  const nameOf = new Map(players.map((p) => [p.player_id, p.name]));
  const machineName = new Map(machines.map((m) => [m.id, m.name]));
  const allMachineIds = machines.map((m) => m.id);
  const isRace = stage.kind === "race";
  const isKo = isKoKind(stage.kind);
  const target = raceTarget(stage);
  const pl = (id: string | null) => (id ? { id, name: nameOf.get(id) ?? "?", qual_rank: qualRank.get(id) ?? null } : null);

  return {
    id: stage.id,
    kind: stage.kind,
    split: stage.split,
    round_trip: stage.round_trip,
    status: stage.status,
    target_points: isRace ? target : null,
    best_of: isKo ? koBestOf(stage) : null,
    third_place: isKo ? !!stage.third_place : null,
    /** ⚖️ Vorteil aus der Vorrunde + Kurztext für den Kopf */
    advantage: advOf(stage),
    elo_enabled: stage.elo_enabled !== false,
    advantage_text: advantageSummary(advOf(stage), stage.kind, stage.round_trip),
    machines,
    /** ⏸️ pausierte Finalisten */
    paused: loaded.paused,
    fields: fields.map((f) => {
      // ⚔️ K.-o. 1 gegen 1
      if (isKo) {
        const kb = koOfField(loaded, f);
        return {
          field: f.field,
          size: f.ids.length,
          byes: [] as { round_no: number; name: string | null }[],
          finished: kb.finished,
          standings: [] as any[],
          duels: [] as any[],
          race: null,
          ko: {
            size: kb.size,
            rounds: kb.rounds,
            need: kb.need,
            double: kb.double,
            lb_rounds: kb.lbRounds,
            // schon feststehende Plätze (auch während das Finale läuft)
            placed: f.ids
              .filter((id) => kb.placed.has(id))
              .map((id) => ({ ...pl(id)!, rank: kb.placed.get(id) ?? 0 }))
              .sort((x, y) => x.rank - y.rank),
            ranks: kb.finished
              ? f.ids
                  .map((id) => ({ ...pl(id)!, rank: kb.ranks.get(id) ?? 0 }))
                  .sort((x, y) => x.rank - y.rank)
              : [],
            matches: kb.matches.map((m) => {
              const busy = busyMachineIds(duels, games, { gameId: m.openGame?.id });
              return {
                key: m.key,
                leg: m.leg,
                round: m.round,
                slot: m.slot,
                is_third: m.isThird,
                is_grand: m.isGrand,
                // 🏁 Endspiel im einfachen K.-o. (letzte Runde, nicht Platz 3) – Format umstellbar wie Großes Finale
                is_final: !kb.double && (m.leg ?? 1) === 1 && !m.isThird && m.round === kb.rounds,
                round_name: m.name,
                best_of: m.bestOf,
                need: m.need,
                head_start: m.headStart,
                first_player: m.firstPlayer,
                drawn: m.drawn,
                a: pl(m.a),
                b: pl(m.b),
                bye: m.bye,
                series_id: m.seriesId,
                wins_a: m.winsA,
                wins_b: m.winsB,
                winner: m.winner,
                chooser: m.chooser,
                order_picker: m.orderPicker,
                open_game: m.openGame
                  ? {
                      id: m.openGame.id,
                      game_no: m.openGame.gameNo,
                      machine_id: m.openGame.machineId,
                      machine_name: m.openGame.machineId ? machineName.get(m.openGame.machineId) ?? "?" : null,
                    }
                  : null,
                games: m.games
                  .filter((g) => g.winner)
                  .map((g) => ({
                    id: g.id,
                    game_no: g.gameNo,
                    machine_name: g.machineId ? machineName.get(g.machineId) ?? "?" : null,
                    winner: g.winner,
                    winner_name: g.winner ? nameOf.get(g.winner) ?? "?" : null,
                    scores: g.scores ?? null,
                  })),
                walkover: m.walkover,
                free_machine_ids:
                  m.seriesId && !m.winner ? allMachineIds.filter((id) => !busy.has(id) && !m.usedMachines.includes(id)) : [],
              };
            }),
          },
        };
      }

      // 👑 Super-Finale in Blöcken
      if (isRace) {
        const fGames = games.filter((g) => g.field === f.field);
        const rs = raceState(f.ids, fGames, target, new Set(loaded.paused), advOf(stage));
        const busy = busyMachineIds(duels, games, { gameId: rs.open?.id });
        return {
          field: f.field,
          size: f.ids.length,
          byes: [] as { round_no: number; name: string | null }[],
          finished: rs.finished,
          standings: raceStandings(f.ids, rs).map((s) => ({
            id: s.id,
            name: nameOf.get(s.id) ?? "?",
            qual_rank: qualRank.get(s.id) ?? null,
            wins: s.points - s.start, // Spielsiege im Finale
            played: rs.played.length,
            open: 0,
            rank: s.rank,
            points: s.points,
            start: s.start,
          })),
          duels: [] as any[],
          ko: null,
          race: {
            champion: rs.champion,
            chooser: rs.chooser,
            order: rs.order.map((id) => ({ id, name: nameOf.get(id) ?? "?" })),
            open_game: rs.open
              ? { id: rs.open.id, game_no: rs.open.gameNo, machine_id: rs.open.machineId, machine_name: rs.open.machineId ? machineName.get(rs.open.machineId) ?? "?" : null }
              : null,
            next_game_no: (rs.played.length ? rs.played[rs.played.length - 1].gameNo : 0) + 1,
            games: rs.played.map((g) => ({
              id: g.id,
              game_no: g.gameNo,
              machine_name: g.machineId ? machineName.get(g.machineId) ?? "?" : null,
              winner: g.winner,
              winner_name: g.winner ? nameOf.get(g.winner) ?? "?" : null,
              scores: g.scores ?? null,
              absent_ids: g.absentIds ?? [],
            })),
            free_machine_ids: rs.finished ? [] : allMachineIds.filter((m) => !busy.has(m)),
          },
        };
      }

      // 🔄 Jeder gegen jeden
      const fDuels = duels.filter((d) => d.field === f.field);
      // wer setzt je Runde aus (ungerade Feldgröße) – gleich für Hin- und Rückrunde
      const sched = roundRobinSchedule(f.ids);
      return {
        field: f.field,
        size: f.ids.length,
        byes: sched.map((r, i) => ({ round_no: i + 1, name: r.bye ? nameOf.get(r.bye) ?? "?" : null })).filter((x) => x.name),
        finished: fieldFinished(f.field, duels),
        standings: fieldStandings(f.ids, fDuels, qualRank, stage.round_trip, rrStepOf(stage)).map((s) => ({
          ...s,
          name: nameOf.get(s.id) ?? "?",
          qual_rank: qualRank.get(s.id) ?? null,
        })),
        race: null,
        ko: null,
        duels: fDuels.map((d) => {
          const roles = duelRoles(d, duels, advOf(stage));
          return {
            id: d.id,
            leg: d.leg,
            round_no: d.roundNo,
            a: { id: d.a, name: nameOf.get(d.a) ?? "?", qual_rank: qualRank.get(d.a) ?? null },
            b: { id: d.b, name: nameOf.get(d.b) ?? "?", qual_rank: qualRank.get(d.b) ?? null },
            machine_id: d.machineId,
            machine_name: d.machineId ? machineName.get(d.machineId) ?? "?" : null,
            score_a: d.scoreA,
            score_b: d.scoreB,
            winner: d.winner,
            walkover: !!d.walkover,
            chooser: roles.chooser,
            first: roles.first,
            roles_reason: roles.reason,
            free_machine_ids: d.winner == null ? allowedMachineIds(allMachineIds, d, duels, games) : [],
            // Flipper des Hin-/Rückspiels derselben Paarung (darf hier nicht nochmal gewählt werden)
            paired_machine_name: (() => {
              const pm = pairedDuel(d, duels)?.machineId;
              return pm ? machineName.get(pm) ?? "?" : null;
            })(),
          };
        }),
      };
    }),
  };
}

/** Eintrag im 🏆 Leaderboard Finale: ein Platz (oder ein noch offener Platz-Bereich) mit Spieler(n). */
export type OverallEntry = {
  place_from: number;
  place_to: number;
  field: string;
  /** true = Platz steht fest; false = vorläufig bzw. wird noch ausgespielt */
  final: boolean;
  players: { id: string; name: string; qual_rank: number | null }[];
};

/**
 * 🏆 Gesamtstand des Finales über alle Felder (A-Feld Plätze 1…, dann B-Feld …).
 * K.-o.: feststehende Plätze einzeln, der Rest als offener Bereich („5.–8. … spielen noch“).
 * Jeder gegen jeden / Super-Finale in Blöcken: aktueller Tabellenplatz (vorläufig, bis das Feld fertig ist).
 */
export function stageOverall(loaded: LoadedStage): OverallEntry[] {
  const { stage, players, fields, duels, games } = loaded;
  const qualRank = new Map(players.map((p) => [p.player_id, p.qual_rank]));
  const pl = (id: string) => ({ id, name: players.find((p) => p.player_id === id)?.name ?? "?", qual_rank: qualRank.get(id) ?? null });
  const out: OverallEntry[] = [];
  let from = 1;
  for (const f of fields) {
    if (isKoKind(stage.kind)) {
      const kb = koOfField(loaded, f);
      const open = f.ids.filter((id) => !kb.placed.has(id));
      if (open.length)
        out.push({ place_from: from, place_to: from + open.length - 1, field: f.field, final: false, players: open.map(pl) });
      f.ids
        .filter((id) => kb.placed.has(id))
        .sort((x, y) => (kb.placed.get(x) ?? 0) - (kb.placed.get(y) ?? 0))
        .forEach((id) => {
          const r = from + (kb.placed.get(id) ?? 0) - 1;
          out.push({ place_from: r, place_to: r, field: f.field, final: true, players: [pl(id)] });
        });
    } else if (stage.kind === "race") {
      const rs = raceState(f.ids, games.filter((g) => g.field === f.field), raceTarget(stage), undefined, advOf(stage));
      for (const s of raceStandings(f.ids, rs)) {
        const r = from + s.rank - 1;
        out.push({ place_from: r, place_to: r, field: f.field, final: rs.finished, players: [pl(s.id)] });
      }
    } else {
      const done = fieldFinished(f.field, duels);
      for (const s of fieldStandings(f.ids, duels.filter((d) => d.field === f.field), qualRank, stage.round_trip, rrStepOf(stage))) {
        const r = from + s.rank - 1;
        out.push({ place_from: r, place_to: r, field: f.field, final: done, players: [pl(s.id)] });
      }
    }
    from += f.ids.length;
  }
  return out.sort((x, y) => x.place_from - y.place_from);
}

/**
 * Nach jeder Änderung: Status + Plätze neu schreiben.
 * Alles entschieden → status 'finished' + field_rank/final_rank; sonst 'open' und Plätze leer.
 * (Die Turnier-Endplätze/tournament_results werden hier NICHT angefasst – das ist ein eigener Schritt.)
 */
export async function syncStageStatus(sb: SupabaseClient, loaded: LoadedStage): Promise<"open" | "finished"> {
  const { stage, players, fields, duels, games } = loaded;
  const qualRank = new Map(players.map((p) => [p.player_id, p.qual_rank]));
  const isRace = stage.kind === "race";
  const isKo = isKoKind(stage.kind);
  const target = raceTarget(stage);

  // Plätze je Feld (in Feld-Reihenfolge) → Endplätze A, B, C …
  const perField = fields.map((f) =>
    isKo
      ? (() => {
          const kb = koOfField(loaded, f);
          return {
            done: kb.finished,
            standings: f.ids.map((id) => ({ id, rank: kb.ranks.get(id) ?? 0 })).sort((x, y) => x.rank - y.rank),
          };
        })()
      : isRace
      ? (() => {
          const rs = raceState(f.ids, games.filter((g) => g.field === f.field), target, undefined, advOf(stage));
          return { done: rs.finished, standings: raceStandings(f.ids, rs).map((s) => ({ id: s.id, rank: s.rank })) };
        })()
      : {
          done: fieldFinished(f.field, duels),
          standings: fieldStandings(f.ids, duels.filter((d) => d.field === f.field), qualRank, stage.round_trip, rrStepOf(stage)).map((s) => ({
            id: s.id,
            rank: s.rank,
          })),
        }
  );
  const allDone = fields.length > 0 && perField.every((x) => x.done);

  if (allDone) {
    const ranks = isRace || isKo
      ? (() => {
          const m = new Map<string, number>();
          let next = 1;
          for (const x of perField) for (const s of x.standings) m.set(s.id, next++);
          return m;
        })()
      : finalRanks(fields, duels, players.map((p) => p.player_id), stage.round_trip, rrStepOf(stage));
    for (const x of perField) {
      for (const s of x.standings) {
        await sb
          .from("final_stage_players")
          .update({ field_rank: s.rank, final_rank: ranks.get(s.id) ?? null })
          .eq("stage_id", stage.id)
          .eq("player_id", s.id);
      }
    }
    if (stage.status !== "finished") {
      await sb.from("final_stages").update({ status: "finished", finished_at: new Date().toISOString() }).eq("id", stage.id);
    }
    return "finished";
  }

  if (stage.status !== "open") {
    await sb.from("final_stages").update({ status: "open", finished_at: null }).eq("id", stage.id);
    await sb.from("final_stage_players").update({ field_rank: null, final_rank: null }).eq("stage_id", stage.id);
  }
  return "open";
}

/**
 * 🎲 Hinspiele der aktuellen Runde ohne Flipper bekommen einen zufälligen FREIEN Flipper (Nutzer 2026-12-15).
 * Rückspiele nicht (dort wählt der Verlierer des Hinspiels). Sind zu wenige frei, bleibt der Rest leer –
 * nach dem nächsten Ergebnis wird erneut zugelost (oder der Admin wählt selbst).
 */
/**
 * ⚔️ K.-o.: Matches anlegen, sobald beide Spieler feststehen, und überholte (nach Zurücknehmen) ohne Spiele löschen.
 * Gibt true zurück, wenn sich etwas geändert hat (dann neu laden).
 */
export async function maintainKnockout(sb: SupabaseClient, loaded: LoadedStage): Promise<boolean> {
  if (!isKoKind(loaded.stage.kind)) return false;
  let changed = false;
  for (const f of loaded.fields) {
    const kb = koOfField(loaded, f);
    if (kb.stale.length) {
      const { error } = await sb.from("final_duels").delete().in("id", kb.stale);
      if (error) throw new Error(error.message);
      changed = true;
    }
    if (kb.toCreate.length) {
      const { error } = await sb.from("final_duels").insert(
        kb.toCreate.map((c) => ({
          stage_id: loaded.stage.id,
          field: f.field,
          leg: c.leg,
          round_no: c.round,
          slot: c.slot,
          player_a: c.a,
          player_b: c.b,
        }))
      );
      if (error) throw new Error(error.message);
      changed = true;
    }
  }
  return changed;
}

/**
 * 🎲 Großes Finale (Doppel-K.-o.): fürs 1. Spiel einen zufälligen FREIEN Flipper auslosen (legt das Spiel an).
 * Ist keiner frei, bleibt es offen – der Admin kann dann selbst wählen.
 */
export async function drawGrandFinalMachine(
  sb: SupabaseClient,
  loaded: LoadedStage,
  machines: { id: string }[]
): Promise<boolean> {
  // 🎲 1. Spiel ohne Wähler bekommt einen zufälligen FREIEN Flipper:
  //    K.-o.: Großes Finale + (⚖️ Flipperwahl aus) jedes Match · Super-Finale: (⚖️ Flipperwahl aus) jeder Block
  const kind = loaded.stage.kind;
  if (!isKoKind(kind) && kind !== "race") return false;
  const busy = busyMachineIds(loaded.duels, loaded.games);
  const take = () => {
    const free = machines.map((m) => m.id).filter((id) => !busy.has(id));
    if (!free.length) return null;
    const pick = free[Math.floor(Math.random() * free.length)];
    busy.add(pick);
    return pick;
  };
  let changed = false;
  for (const f of loaded.fields) {
    const todo: { duelId: string | null }[] = [];
    if (isKoKind(kind)) {
      for (const m of koOfField(loaded, f).matches) if (m.drawn && m.seriesId && !m.openGame) todo.push({ duelId: m.seriesId });
    } else {
      const fGames = loaded.games.filter((g) => g.field === f.field);
      const rs = raceState(f.ids, fGames, raceTarget(loaded.stage), new Set(loaded.paused), advOf(loaded.stage));
      if (!rs.finished && rs.played.length === 0 && !rs.open && !rs.chooser) todo.push({ duelId: null });
    }
    for (const t of todo) {
      const pick = take();
      if (!pick) break;
      const { error } = await withMachineAt(pick, (x) =>
        sb.from("final_stage_games").insert({
          stage_id: loaded.stage.id,
          field: f.field,
          game_no: 1,
          machine_id: pick,
          ...(t.duelId ? { duel_id: t.duelId } : {}),
          ...x,
        })
      );
      if (!error) changed = true;
    }
  }
  return changed;
}

export async function autoAssignMachines(
  sb: SupabaseClient,
  loaded: LoadedStage,
  machines: { id: string }[]
): Promise<number> {
  if (loaded.stage.kind !== "round_robin") return 0;
  if (advOf(loaded.stage).choose) return 0; // ⚖️ der Vorrunden-Bessere wählt selbst
  const allIds = machines.map((m) => m.id);
  const duels = loaded.duels.map((d) => ({ ...d })); // lokal mitführen, damit jede Zulosung die vorige sieht
  let n = 0;
  for (const f of loaded.fields) {
    const cur = currentRound(f.field, duels);
    if (!cur || cur.leg !== 1) continue;
    const todo = duels.filter(
      (d) => d.field === f.field && d.leg === 1 && d.roundNo === cur.roundNo && d.winner == null && !d.machineId
    );
    for (const d of todo) {
      const allowed = allowedMachineIds(allIds, d, duels, loaded.games);
      if (!allowed.length) continue;
      const pick = allowed[Math.floor(Math.random() * allowed.length)];
      const { error } = await withMachineAt(pick, (x) =>
        sb.from("final_duels").update({ machine_id: pick, ...x }).eq("id", d.id).is("machine_id", null)
      );
      if (!error) {
        d.machineId = pick;
        n++;
      }
    }
  }
  return n;
}

const PAUSE_SQL_HINT = "Für ⏸️ Pausieren im Finale fehlt noch die Datenbank-Ergänzung (supabase_final_stages_pause.sql).";

/**
 * ⏸️ Pausierte Finalisten (Nutzer 2026-12-15):
 *  • K.-o.: steht ein Match mit einem pausierten Spieler, geht die GANZE Serie kampflos an den Gegner
 *    (laufendes Spiel ohne Sieger wird verworfen). Beide pausiert → bleibt offen.
 *  • Jeder gegen jeden: offene Duelle der AKTUELLEN Runde gehen kampflos an den Gegner
 *    (spätere Runden erst, wenn sie dran sind – kommt er zurück, spielt er dort wieder).
 *  • Super-Finale: hier wird nichts geschrieben (er kann nur nicht gewinnen/wählen; beim Sieg wird absent_ids gemerkt).
 * Gibt true zurück, wenn etwas geschrieben wurde (dann neu laden).
 */
export async function applyPauses(sb: SupabaseClient, loaded: LoadedStage): Promise<boolean> {
  const paused = new Set(loaded.paused);
  if (!paused.size || loaded.stage.status === "finished") return false;
  const kind = loaded.stage.kind;
  const walk = async (duelId: string, winner: string) => {
    const { error } = await sb
      .from("final_duels")
      .update({ winner_player_id: winner, walkover: true, finished_at: new Date().toISOString() })
      .eq("id", duelId);
    if (error) throw new Error(/walkover/.test(error.message) ? PAUSE_SQL_HINT : error.message);
  };
  let changed = false;

  if (isKoKind(kind)) {
    for (const f of loaded.fields) {
      const kb = koOfField(loaded, f);
      for (const m of kb.matches) {
        if (!m.seriesId || !m.a || !m.b || m.winner) continue;
        const pa = paused.has(m.a);
        const pb = paused.has(m.b);
        if (pa === pb) continue;
        if (m.openGame) await sb.from("final_stage_games").delete().eq("id", m.openGame.id);
        await walk(m.seriesId, pa ? m.b : m.a);
        changed = true;
      }
    }
  } else if (kind === "round_robin") {
    for (const f of loaded.fields) {
      const cur = currentRound(f.field, loaded.duels);
      if (!cur) continue;
      for (const d of loaded.duels) {
        if (d.field !== f.field || d.leg !== cur.leg || d.roundNo !== cur.roundNo || d.winner) continue;
        const pa = paused.has(d.a);
        const pb = paused.has(d.b);
        if (pa === pb) continue;
        await walk(d.id, pa ? d.b : d.a);
        changed = true;
      }
    }
  }
  return changed;
}

/**
 * Nach jeder Änderung (und beim Laden des Stands): K.-o.-Matches anlegen/aufräumen, ⏸️ Pausen anwenden,
 * Großes Finale auslosen, Status/Plätze schreiben. K.-o.: mehrere Durchläufe (kampflos → nächstes Match → evtl. wieder kampflos).
 */
export async function refreshStage(sb: SupabaseClient, tournamentId: string): Promise<LoadedStage | null> {
  let fresh = await loadStage(sb, tournamentId);
  if (!fresh) return null;
  for (let i = 0; i < 12; i++) {
    let changed = await maintainKnockout(sb, fresh);
    if (changed) fresh = (await loadStage(sb, tournamentId))!;
    const p = await applyPauses(sb, fresh);
    if (p) fresh = (await loadStage(sb, tournamentId))!;
    changed = changed || p;
    if (!changed || !isKoKind(fresh.stage.kind)) break;
  }
  if (await drawGrandFinalMachine(sb, fresh, await finaleMachines(sb, tournamentId, fresh)).catch(() => false))
    fresh = (await loadStage(sb, tournamentId))!;
  fresh.stage.status = await syncStageStatus(sb, fresh);
  return fresh;
}
