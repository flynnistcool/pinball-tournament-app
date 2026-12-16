// 🏆 Stern im Finale (nur Server!) – je Finale-Spiel eine eigene kleine Stern-Liste
//
// Im Finale spielen dieselben Spieler oft mehrmals am selben Flipper, und Spiele in verschiedenen Feldern laufen
// gleichzeitig. Eine gemeinsame Liste ginge darum nicht (Stern merkt sich je Spieler + Flipper nur den BESTEN Score).
// Stattdessen: Sobald für ein Finale-Spiel ein Stern-Flipper gewählt ist, entsteht eine Liste NUR mit diesem
// Flipper; ist das Spiel eingetragen (Sieger gespeichert), wird sie abgeschlossen und kurz danach bei Stern gelöscht.
// Jeder Score in so einer Liste gehört damit eindeutig zu genau diesem Spiel.
//
// Gespeichert wird in stern_tournament_boards (keine neue Tabelle): segment = null, rounds = [{ id: "final:game:<id>"
// bzw. "final:duel:<id>", number: 0 }]. Für Handy/iPad heißt der Platz „final:<kind>:<ref>|<Spieler>“ – kind/ref wie in
// der Finale-Eingabe (ko = Serie, race = Block, duel = Duell); es zählt nur das gerade OFFENE Spiel.
//
// Daten: final_stages / final_duels / final_stage_games (Finale-Optionen des Nutzers, nur lesen).

import { supabaseAdmin } from "@/lib/supabaseServer";
import type { BoardMachine, BoardRow, BoardTitleScores } from "./tournamentBoards";
import type { SlotScore } from "./slotScores";

export type FinalGame = {
  /** Kennung der Stern-Liste: "final:game:<id>" (Block/K.-o.) oder "final:duel:<id>" (Jeder gegen jeden) */
  boardKey: string;
  /** Platz-Kennung für Handy/iPad: "final:ko:<Serie>" | "final:race:<Block>" | "final:duel:<Duell>" */
  slotKey: string;
  label: string;
  machineId: string;
  players: string[];
  finished: boolean;
};

type Obj = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const ids = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);

/** Liste gehört zu einem Finale-Spiel? */
export function isFinalBoard(b: Pick<BoardRow, "rounds">): boolean {
  return String(b.rounds?.[0]?.id || "").startsWith("final:");
}
const boardKeyOf = (b: Pick<BoardRow, "rounds">) => String(b.rounds?.[0]?.id || "");

/** Finale dieses Turniers: gibt es eins, und welche Spiele haben schon einen Flipper? (null = kein Finale) */
export async function loadFinalGames(tournamentId: string): Promise<FinalGame[] | null> {
  const sb = supabaseAdmin();
  const st = await sb.from("final_stages").select("id, kind").eq("tournament_id", tournamentId).order("created_at", { ascending: false }).limit(1);
  if (st.error) return null; // Finale-Tabellen fehlen → wie „kein Finale“
  const stage = (st.data || [])[0] as { id: string; kind: string } | undefined;
  if (!stage) return null;
  const games: FinalGame[] = [];

  if (stage.kind === "round_robin") {
    const d = await sb.from("final_duels").select("*").eq("stage_id", stage.id);
    if (d.error) return games;
    for (const r of (d.data || []) as Obj[]) {
      if (!r.machine_id) continue;
      games.push({
        boardKey: `final:duel:${str(r.id)}`,
        slotKey: `final:duel:${str(r.id)}`,
        label: `${str(r.field)}${Number(r.leg) === 2 ? " Rück" : ""} R${str(r.round_no)}`,
        machineId: str(r.machine_id),
        players: [str(r.player_a), str(r.player_b)],
        finished: Boolean(r.winner_player_id) || Boolean(r.walkover),
      });
    }
    return games;
  }

  const g = await sb.from("final_stage_games").select("*").eq("stage_id", stage.id);
  if (g.error) return games;
  const rows = (g.data || []) as Obj[];
  if (stage.kind === "race") {
    const p = await sb.from("final_stage_players").select("player_id, field").eq("stage_id", stage.id);
    const byField = new Map<string, string[]>();
    for (const r of (p.data || []) as Obj[]) byField.set(str(r.field), [...(byField.get(str(r.field)) || []), str(r.player_id)]);
    for (const r of rows) {
      if (!r.machine_id) continue;
      const absent = new Set(ids(r.absent_ids));
      games.push({
        boardKey: `final:game:${str(r.id)}`,
        slotKey: `final:race:${str(r.field)}`,
        label: `${str(r.field)} Spiel ${str(r.game_no)}`,
        machineId: str(r.machine_id),
        players: (byField.get(str(r.field)) || []).filter((id) => !absent.has(id)),
        finished: Boolean(r.winner_player_id),
      });
    }
    return games;
  }

  // ⚔️ K.-o.: Spiele hängen an einer Serie (final_duels) – deren zwei Spieler spielen
  const d = await sb.from("final_duels").select("id, player_a, player_b").eq("stage_id", stage.id);
  const duel = new Map(((d.data || []) as Obj[]).map((r) => [str(r.id), [str(r.player_a), str(r.player_b)]]));
  for (const r of rows) {
    if (!r.machine_id || !r.duel_id) continue;
    games.push({
      boardKey: `final:game:${str(r.id)}`,
      slotKey: `final:ko:${str(r.duel_id)}`,
      label: `K.-o. Spiel ${str(r.game_no)}`,
      machineId: str(r.machine_id),
      players: duel.get(str(r.duel_id)) || [],
      finished: Boolean(r.winner_player_id),
    });
  }
  return games;
}

/** Name bei Stern (max. 50 Zeichen): „ECSGLQ · Finale · A Spiel 3“ */
function finalBoardName(code: string, label: string): string {
  return `${code.toUpperCase()} · Finale · ${label}`.slice(0, 50);
}

/**
 * Abgleich der Finale-Listen (aus syncTournament): offene Spiele mit Stern-Flipper bekommen eine Liste,
 * eingetragene / geänderte Spiele werden abgeschlossen. Höchstens MAX_CREATE neue Listen je Durchgang.
 */
export async function syncFinalBoards(
  code: string,
  tournamentId: string,
  games: FinalGame[],
  boards: BoardRow[],
  linked: BoardMachine[],
  createSternBoard: (name: string, machines: BoardMachine[]) => Promise<{ suite: string; start: Date; end: Date }>,
  deleteSternBoard: (suite: string) => Promise<boolean>
): Promise<string[]> {
  const MAX_CREATE = 4;
  const sb = supabaseAdmin();
  const changed: string[] = [];
  const now = new Date().toISOString();
  const machineOf = new Map(linked.map((m) => [m.machine_id, m]));
  const gameOf = new Map(games.map((g) => [g.boardKey, g]));

  // Spiel eingetragen, Flipper geändert oder Spiel weg → Liste abschließen (spätere Spiele zählen nicht mehr)
  for (const b of boards.filter((x) => !x.closed_at)) {
    const g = gameOf.get(boardKeyOf(b));
    if (g && !g.finished && g.machineId === b.machines?.[0]?.machine_id) continue;
    const { error } = await sb.from("stern_tournament_boards").update({ closed_at: now }).eq("id", b.id);
    if (error) throw new Error(error.message);
    changed.push(`„${b.name}“ abgeschlossen`);
  }

  // Offenes Spiel mit Stern-Flipper ohne laufende Liste → anlegen
  let created = 0;
  for (const g of games) {
    if (g.finished || created >= MAX_CREATE) continue;
    const m = machineOf.get(g.machineId);
    if (!m) continue; // kein Stern-Flipper
    if (boards.some((b) => boardKeyOf(b) === g.boardKey && b.machines?.[0]?.machine_id === g.machineId && !b.closed_at)) continue;
    const name = finalBoardName(code, g.label);
    const made = await createSternBoard(name, [m]);
    const ins = await sb.from("stern_tournament_boards").insert({
      tournament_id: tournamentId,
      segment: null,
      rounds: [{ id: g.boardKey, number: 0 }],
      suite_id: made.suite,
      name,
      start_at: made.start.toISOString(),
      end_at: made.end.toISOString(),
      machines: [m],
    });
    if (ins.error) {
      await deleteSternBoard(made.suite).catch(() => undefined);
      throw new Error(ins.error.message);
    }
    created += 1;
    changed.push(`Finale-Liste „${g.label}“ angelegt`);
  }
  return changed;
}

/** Bester Score je Spieler und Spiel aus mehreren Listen (z. B. nach einer Stern-Pause neu angelegt) */
function bestByUser(lists: BoardTitleScores[][], title: string) {
  const best = new Map<string, { score: number; when: string; nickname: string }>();
  for (const l of lists)
    for (const s of l.find((t) => t.title === title)?.scores || []) {
      const k = s.nickname.trim().toLowerCase();
      if (!best.has(k) || best.get(k)!.score < s.score) best.set(k, { score: s.score, when: s.when, nickname: s.nickname });
    }
  return [...best.values()];
}

/**
 * Stern-Scores der OFFENEN Finale-Spiele je Platz ("final:<kind>:<ref>|<Spieler>").
 * open = Plätze, für die gerade eine Stern-Liste läuft (dort lohnt „⭐ bei Stern nachsehen“).
 */
export async function loadFinalSlots(tournamentId: string, boards: BoardRow[]): Promise<{ slots: Record<string, SlotScore>; open: string[] }> {
  const slots: Record<string, SlotScore> = {};
  const open = new Set<string>();
  const finalBoards = boards.filter(isFinalBoard);
  if (!finalBoards.length) return { slots, open: [] };
  const games = (await loadFinalGames(tournamentId)) || [];
  const live = games.filter((g) => !g.finished);
  if (!live.length) return { slots, open: [] };
  const sb = supabaseAdmin();
  const [pl, pr] = await Promise.all([
    sb.from("players").select("id, profile_id").eq("tournament_id", tournamentId),
    sb.from("profiles").select("id, stern_username").not("stern_username", "is", null),
  ]);
  if (pl.error || pr.error) return { slots, open: [] };
  const profileBySternName = new Map(((pr.data || []) as { id: string; stern_username: string }[]).map((p) => [p.stern_username.trim().toLowerCase(), p.id]));
  const playerByProfile = new Map(((pl.data || []) as { id: string; profile_id: string | null }[]).filter((p) => p.profile_id).map((p) => [p.profile_id!, p.id]));

  for (const g of live) {
    const mine = finalBoards.filter((b) => boardKeyOf(b) === g.boardKey && b.machines?.[0]?.machine_id === g.machineId);
    if (!mine.length) continue;
    if (mine.some((b) => !b.closed_at)) open.add(g.slotKey);
    const title = mine[0].machines[0]?.title_code;
    if (!title) continue;
    for (const s of bestByUser(mine.map((b) => b.scores || []), title)) {
      const profileId = profileBySternName.get(s.nickname.trim().toLowerCase());
      const playerId = profileId ? playerByProfile.get(profileId) : undefined;
      if (!playerId || !g.players.includes(playerId)) continue;
      const key = `${g.slotKey}|${playerId}`;
      if (!slots[key] || slots[key].score < s.score) slots[key] = { score: s.score, when: s.when };
    }
  }
  return { slots, open: [...open] };
}
