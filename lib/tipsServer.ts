// 🔮 Tippspiel – Server-Seite: Turnier-Stand laden und daraus ableiten, was gerade getippt werden darf.
// Rechnung + Regeln: lib/tips.ts. Nur Round the Pinball (Stufe 1).

import type { SupabaseClient } from "@supabase/supabase-js";
import { rotationBlocksFrom, rotationProgress, rotationWaveMap, type TurnPlayer } from "@/lib/rotationTurn";
import { tipIsOpen, tipTimerWindow, type TipKind, type TipTimer } from "@/lib/tips";

export type TipRoundState = {
  match_id: string;
  /** Spieler an diesem Flipper (= Durchgänge der Runde) */
  total: number;
  /** so viele sind dort schon fertig */
  done: number;
  /** ein Tipp jetzt zählt "vor dem X. Spieler" */
  beforeTurn: number;
  open: boolean;
  /** fertige Runde: Mensch mit dem höchsten Score */
  winner: string | null;
};

export type TipState = {
  tournamentId: string;
  /** Turnier passt fürs Tippspiel (Round the Pinball, läuft, Schalter an) */
  enabled: boolean;
  reason: string | null;
  finished: boolean;
  /** aktueller Durchgang / insgesamt (Leaderboard-Tipps) */
  current: number;
  total: number;
  /** Zeitfenster (Pause / erste Timer-Hälfte) */
  windowOpen: boolean;
  closesAt: number | null;
  /** Leaderboard-Tipps gerade möglich? */
  placesOpen: boolean;
  rounds: TipRoundState[];
  /** Menschen (antippbar) */
  humans: string[];
};

const hasScore = (v: unknown) => v != null && v !== "" && Number.isFinite(Number(v));
const isDone = (x: { score?: unknown; absent?: boolean | null }) => x.absent === true || hasScore(x.score);

export async function loadTipState(
  sb: SupabaseClient,
  t: { id: string; format?: string | null; status?: string | null },
  now = Date.now()
): Promise<TipState> {
  const base: TipState = {
    tournamentId: String(t.id),
    enabled: false,
    reason: null,
    finished: t.status === "finished",
    current: 0,
    total: 0,
    windowOpen: false,
    closesAt: null,
    placesOpen: false,
    rounds: [],
    humans: [],
  };
  if (t.format !== "rotation") return { ...base, reason: "Tippspiel gibt es bisher nur bei Round the Pinball" };

  const { data: sw, error: swErr } = await sb.from("tournaments").select("tips_enabled, rotation_timer").eq("id", t.id).maybeSingle();
  if (swErr) {
    const hint = /tips_enabled/i.test(swErr.message) ? "Tippspiel noch nicht eingerichtet (supabase_tournament_tips.sql)" : swErr.message;
    return { ...base, reason: hint };
  }
  const row = sw as { tips_enabled?: boolean | null; rotation_timer?: TipTimer } | null;
  if (row?.tips_enabled === false) return { ...base, reason: "Tippspiel ist für dieses Turnier ausgeschaltet" };

  const [{ data: rounds }, { data: players }] = await Promise.all([
    sb.from("rounds").select("id, created_at").eq("tournament_id", t.id),
    sb.from("players").select("id, profile_id").eq("tournament_id", t.id),
  ]);
  const roundIds = (rounds ?? []).map((r: { id: string }) => r.id);
  const { data: matches } = roundIds.length
    ? await sb.from("matches").select("id, round_id").in("round_id", roundIds)
    : { data: [] as { id: string; round_id: string }[] };
  const matchIds = (matches ?? []).map((m: { id: string }) => String(m.id));
  const { data: mps } = matchIds.length
    ? await sb.from("match_players").select("match_id, player_id, start_position, score, absent").in("match_id", matchIds)
    : { data: [] as TurnPlayer[] };

  // Bots herausfinden (profiles.is_bot)
  const profIds = Array.from(new Set((players ?? []).map((p: { profile_id?: string | null }) => p.profile_id).filter(Boolean))) as string[];
  const botProfiles = new Set<string>();
  if (profIds.length) {
    const { data: pr } = await sb.from("profiles").select("id, is_bot").in("id", profIds);
    for (const p of (pr ?? []) as { id: string; is_bot?: boolean | null }[]) if (p.is_bot) botProfiles.add(String(p.id));
  }
  const humans = (players ?? [])
    .filter((p: { profile_id?: string | null }) => !(p.profile_id && botProfiles.has(String(p.profile_id))))
    .map((p: { id: string }) => String(p.id));
  const humanSet = new Set(humans);

  const all = (mps ?? []) as (TurnPlayer & { match_id: string })[];
  const blocks = rotationBlocksFrom(rounds ?? [], matches ?? []);
  const prog = rotationProgress(matchIds, all, undefined, blocks);
  const waves = rotationWaveMap(matchIds, all, undefined, blocks);
  const currentStarted = all.some((x) => waves.get(`${x.match_id}|${x.player_id}`) === prog.current && isDone(x));
  const win = tipTimerWindow(row?.rotation_timer ?? null, now, currentStarted);
  const finished = base.finished || prog.done;
  const windowOpen = !finished && prog.total > 0 && win.open;

  const roundsOut: TipRoundState[] = matchIds.map((mid) => {
    const slots = all.filter((x) => String(x.match_id) === mid);
    const done = slots.filter(isDone).length;
    const total = slots.length;
    let winner: string | null = null;
    if (total > 0 && done === total) {
      const best = slots
        .filter((x) => humanSet.has(String(x.player_id)) && hasScore(x.score))
        .sort((a, b) => Number(b.score) - Number(a.score))[0];
      winner = best ? String(best.player_id) : null;
    }
    return {
      match_id: mid,
      total,
      done,
      beforeTurn: done + 1,
      open: windowOpen && done < total && tipIsOpen("round_winner", done + 1, total),
      winner,
    };
  });

  return {
    ...base,
    enabled: true,
    finished,
    current: prog.current,
    total: prog.total,
    windowOpen,
    closesAt: windowOpen ? win.closesAt : null,
    placesOpen: windowOpen && tipIsOpen("place1", prog.current, prog.total),
    rounds: roundsOut,
    humans,
  };
}

/** Ist diese Frage noch offen? (für "fremde Tipps erst nach Tippschluss zeigen") */
export function tipQuestionOpen(st: TipState, kind: TipKind, matchId?: string | null): boolean {
  if (kind === "round_winner") {
    const r = st.rounds.find((x) => x.match_id === String(matchId ?? ""));
    return !!r && !st.finished && r.done < r.total && tipIsOpen("round_winner", r.done + 1, r.total);
  }
  return !st.finished && tipIsOpen(kind, st.current, st.total);
}
