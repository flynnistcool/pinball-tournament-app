// 🔮 Tippspiel Stufe 2b – ⚔️ Matchplay, Swiss, Jeder gegen jeden, Elimination, Timeplay, DYP (Server-Seite).
//
// Je Match (Nutzer 2026-12-17):
//   - tippbar ab Anlegen der Runde (Flipper sind dann meist schon ausgelost) – Uhr ab matches.created_at:
//     3 Min volle Punkte, dann in 10 Min auf 10 %, nach 13 Min ZU (lib/tips finaleClockTurn)
//   - ZU, sobald im Match ein Score oder ein Platz eingetragen ist
//   - nur der Sieger zählt (Platz 1; bei 3–4 Spielern auch nur Platz 1) · DYP: Tipp auf ein Team (beide Spieler Platz 1)
//   - eigenes Match tippen erlaubt (frei)
//   - Chance rechnet das Handy (wie „Mein Match“: lib/favorite) und schickt sie mit (wie bei RtP)
// Plätze 1–3 im Leaderboard: tippbar, bis 2 Runden fertig sind (TIP_ROUNDS_PLACES_TOTAL), gewertet am Ende der
// Vorrunde (Turnier beendet oder Finale angelegt) – Chance rechnet das Handy (lib/tipsRoundOdds).

import type { SupabaseClient } from "@supabase/supabase-js";
import { finaleClockTurn, tipIsOpen, TIP_ROUNDS_PLACES_TOTAL } from "@/lib/tips";

export type MatchTipQuestion = {
  match_id: string;
  roundNo: number;
  machineId: string | null;
  /** Parteien: je Spieler eine (DYP: je Team eine mit beiden Spielern), Startreihenfolge */
  sides: string[][];
  /** antippbare Spieler-Kennung je Partei (erster Mensch der Partei; Partei nur mit Bots → null) */
  pick: (string | null)[];
  /** jetzt tippbar */
  open: boolean;
  /** Match fertig (alle Plätze da) */
  closed: boolean;
  /** schon ein Score/Platz eingetragen → nicht mehr tippbar */
  scored: boolean;
  /** Tippzeit abgelaufen (13 Min nach Rundenanlage) */
  timeUp: boolean;
  beforeTurn: number;
  totalTurns: number;
  clockAt: number | null;
  /** fertig: Sieger (Platz 1, DYP beide) */
  winners: string[] | null;
};

export type MatchTipState = {
  format: string;
  /** Vorrunde vorbei (Turnier beendet oder Finale angelegt) → Plätze-Tipps werden gewertet */
  finished: boolean;
  roundsCreated: number;
  roundsDone: number;
  /** Plätze 1–3 jetzt tippbar + Zeitpunkt (before = fertige Runden + 1, total = TIP_ROUNDS_PLACES_TOTAL) */
  placesOpen: boolean;
  placesBefore: number;
  placesTotal: number;
  questions: MatchTipQuestion[];
};

type MpRow = {
  match_id: string;
  player_id: string;
  position: number | null;
  start_position?: number | null;
  score?: unknown;
  team?: number | null;
};

const hasScore = (v: unknown) => v != null && v !== "" && Number.isFinite(Number(v));

export async function loadMatchTipState(
  sb: SupabaseClient,
  t: { id: string; format?: string | null; status?: string | null },
  humans: ReadonlySet<string>,
  hasFinale: boolean,
  now = Date.now()
): Promise<MatchTipState> {
  const format = String(t.format ?? "");
  const { data: rounds } = await sb.from("rounds").select("id, number, created_at").eq("tournament_id", t.id);
  const roundList = (rounds ?? []) as { id: string; number: number | null; created_at: string | null }[];
  const roundIds = roundList.map((r) => String(r.id));
  const { data: matches } = roundIds.length
    ? await sb.from("matches").select("id, round_id, machine_id, status, created_at").in("round_id", roundIds)
    : { data: [] as unknown[] };
  const matchList = (matches ?? []) as { id: string; round_id: string; machine_id: string | null; status: string | null; created_at: string | null }[];
  const matchIds = matchList.map((m) => String(m.id));
  let mps: MpRow[] = [];
  if (matchIds.length) {
    const sel = (cols: string) => sb.from("match_players").select(cols).in("match_id", matchIds);
    let res = await sel("match_id, player_id, position, start_position, score, team");
    if (res.error) res = await sel("match_id, player_id, position, start_position, score");
    mps = ((res.data ?? []) as unknown as MpRow[]).map((x) => ({ ...x, match_id: String(x.match_id), player_id: String(x.player_id) }));
  }
  const byMatch = new Map<string, MpRow[]>();
  for (const x of mps) (byMatch.get(x.match_id) ?? byMatch.set(x.match_id, []).get(x.match_id)!).push(x);

  const roundNo = new Map(roundList.map((r) => [String(r.id), Number(r.number) || 0]));
  const roundAt = new Map(roundList.map((r) => [String(r.id), Date.parse(String(r.created_at ?? ""))]));
  const isDone = (mid: string) => {
    const l = byMatch.get(mid) ?? [];
    return l.length > 0 && l.every((x) => x.position != null);
  };

  const questions: MatchTipQuestion[] = [];
  for (const m of matchList) {
    const mid = String(m.id);
    const l = [...(byMatch.get(mid) ?? [])].sort((a, b) => (a.start_position ?? 99) - (b.start_position ?? 99));
    if (l.length < 2) continue;
    const dypTeams = l.some((x) => x.team === 1) && l.some((x) => x.team === 2);
    const sides: string[][] = dypTeams
      ? [l.filter((x) => x.team === 1).map((x) => x.player_id), l.filter((x) => x.team === 2).map((x) => x.player_id)]
      : l.map((x) => [x.player_id]);
    const pick = sides.map((s) => s.find((id) => humans.has(id)) ?? null);
    const closed = isDone(mid);
    const scored = l.some((x) => x.position != null || hasScore(x.score));
    // Uhr ab Anlegen des Matches (= Runde; Flipper sind dann ausgelost)
    const at = Date.parse(String(m.created_at ?? "")) || roundAt.get(String(m.round_id)) || NaN;
    const clock = finaleClockTurn(Number.isFinite(at) ? at : NaN, now);
    const winners = closed ? l.filter((x) => Number(x.position) === 1).map((x) => x.player_id) : null;
    questions.push({
      match_id: mid,
      roundNo: roundNo.get(String(m.round_id)) ?? 0,
      machineId: m.machine_id ? String(m.machine_id) : null,
      sides,
      pick,
      open: !closed && !scored && !clock.timeUp && t.status !== "finished" && pick.filter(Boolean).length >= 1,
      closed,
      scored,
      timeUp: clock.timeUp,
      beforeTurn: clock.beforeTurn,
      totalTurns: clock.totalTurns,
      clockAt: clock.clockAt,
      winners,
    });
  }
  questions.sort((a, b) => a.roundNo - b.roundNo);

  const roundsDone = roundList.filter((r) => {
    const ms = matchList.filter((m) => String(m.round_id) === String(r.id) && (byMatch.get(String(m.id)) ?? []).length >= 2);
    return ms.length > 0 && ms.every((m) => isDone(String(m.id)));
  }).length;
  const finished = t.status === "finished" || hasFinale;
  const placesBefore = roundsDone + 1;
  return {
    format,
    finished,
    roundsCreated: roundList.length,
    roundsDone,
    placesOpen: !finished && tipIsOpen("place1", placesBefore, TIP_ROUNDS_PLACES_TOTAL),
    placesBefore,
    placesTotal: TIP_ROUNDS_PLACES_TOTAL,
    questions,
  };
}
