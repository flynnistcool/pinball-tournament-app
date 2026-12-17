// 🔮 Tippspiel – Server-Seite: Turnier-Stand laden und daraus ableiten, was gerade getippt werden darf.
// Rechnung + Regeln: lib/tips.ts. Stufe 1 = Round the Pinball, Stufe 2 = 🏆 Finale (alle Formate, lib/tipsFinaleServer.ts),
// Stufe 2b = ⚔️ Match-Sieger + Plätze 1–3 bei Matchplay, Swiss, Jeder gegen jeden, Elimination, Timeplay, DYP (lib/tipsMatchServer.ts),
// ⏳ Best-Score = Rundensieger + Plätze 1–3 nach Endzeit (lib/tipsBestScoreServer.ts).

import type { SupabaseClient } from "@supabase/supabase-js";
import { rotationBlocksFrom, rotationProgress, rotationWaveMap, type TurnPlayer } from "@/lib/rotationTurn";
import { isFinalKind, tipIsOpen, tipNeedsRef, tipTimerWindow, type TipKind, type TipTimer } from "@/lib/tips";
import { loadFinaleTipState, type FinaleTipState } from "@/lib/tipsFinaleServer";
import { loadMatchTipState, type MatchTipState } from "@/lib/tipsMatchServer";
import { loadBestScoreTipState, type BestScoreTipState } from "@/lib/tipsBestScoreServer";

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
  /** 🏆 Finale-Tipps (null = kein Finale angelegt) */
  finale: FinaleTipState | null;
  /** ⚔️ Matchplay & Co.: Match-Tipps + Stand der Plätze-Tipps (null = Round the Pinball / Best-Score) */
  matchTips: MatchTipState | null;
  /** ⏳ Best-Score: Start/Endzeit + Tipp-Schluss (null = anderes Format bzw. ohne Endzeit) */
  bestScore: BestScoreTipState | null;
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
    finale: null,
    matchTips: null,
    bestScore: null,
  };

  const { data: sw, error: swErr } = await sb.from("tournaments").select("tips_enabled, rotation_timer").eq("id", t.id).maybeSingle();
  if (swErr) {
    const hint = /tips_enabled/i.test(swErr.message) ? "Tippspiel noch nicht eingerichtet (supabase_tournament_tips.sql)" : swErr.message;
    return { ...base, reason: hint };
  }
  const row = sw as { tips_enabled?: boolean | null; rotation_timer?: TipTimer } | null;
  if (row?.tips_enabled === false) return { ...base, reason: "Tippspiel ist für dieses Turnier ausgeschaltet" };

  // 🏆 Finale (alle Formate)
  const finale = await loadFinaleTipState(sb, String(t.id)).catch(() => null);
  if (t.format === "best_score") {
    // 🏆 Best-Score: Rundensieger je Flipper + Plätze 1–3 nach der Endzeit (ohne Endzeit nur das Finale)
    const humans = await loadHumans(sb, String(t.id));
    const bs = await loadBestScoreTipState(sb, t, new Set(humans), now).catch(() => null);
    if (!bs) {
      if (!finale) return { ...base, reason: "Beim Best-Score gibt es das Tippspiel nur mit Endzeit (oder im Finale)" };
      return { ...base, enabled: true, finale, humans: [...finale.players] };
    }
    const windowOpen = !bs.done && now < bs.endAt;
    return {
      ...base,
      enabled: true,
      finished: bs.done,
      current: bs.current,
      total: bs.total,
      windowOpen,
      closesAt: null,
      placesOpen: bs.placesOpen,
      rounds: bs.rounds,
      humans,
      finale,
      bestScore: bs,
    };
  }

  const [humans, turn, lockTurn] = await Promise.all([
    loadHumans(sb, String(t.id)),
    t.format === "rotation" ? loadRotationTurn(sb, String(t.id)) : Promise.resolve(null),
    t.format === "rotation" ? readTipTurnLock(sb, String(t.id)) : Promise.resolve(null),
  ]);
  const humanSet = new Set(humans);

  // ⚔️ Matchplay, Swiss, Jeder gegen jeden, Elimination, Timeplay, DYP
  if (!turn) {
    const mt = await loadMatchTipState(sb, t, humanSet, !!finale, now);
    return {
      ...base,
      enabled: true,
      finished: mt.finished,
      // Plätze 1–3: gleiche Felder wie bei RtP (Route + Rechnung wiederverwenden)
      current: mt.placesBefore,
      total: mt.placesTotal,
      windowOpen: true,
      placesOpen: mt.placesOpen,
      humans,
      finale,
      matchTips: mt,
    };
  }
  const { matchIds, all, prog, waves } = turn;

  const currentStarted = all.some((x) => waves.get(`${x.match_id}|${x.player_id}`) === prog.current && isDone(x));
  const win = tipTimerWindow(row?.rotation_timer ?? null, now, currentStarted, { lockTurn, current: prog.current });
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
    finale,
  };
}

/** Menschen des Turniers (ohne Bots) – nur sie sind antippbar */
async function loadHumans(sb: SupabaseClient, tournamentId: string): Promise<string[]> {
  const { data: players } = await sb.from("players").select("id, profile_id").eq("tournament_id", tournamentId);
  const profIds = Array.from(new Set((players ?? []).map((p: { profile_id?: string | null }) => p.profile_id).filter(Boolean))) as string[];
  const botProfiles = new Set<string>();
  if (profIds.length) {
    const { data: pr } = await sb.from("profiles").select("id, is_bot").in("id", profIds);
    for (const p of (pr ?? []) as { id: string; is_bot?: boolean | null }[]) if (p.is_bot) botProfiles.add(String(p.id));
  }
  return (players ?? [])
    .filter((p: { profile_id?: string | null }) => !(p.profile_id && botProfiles.has(String(p.profile_id))))
    .map((p: { id: string }) => String(p.id));
}

/** Runden, Matches, Scores + aktueller Durchgang eines Round-the-Pinball-Turniers */
export async function loadRotationTurn(sb: SupabaseClient, tournamentId: string) {
  const { data: rounds } = await sb.from("rounds").select("id, created_at").eq("tournament_id", tournamentId);
  const roundIds = (rounds ?? []).map((r: { id: string }) => r.id);
  const { data: matches } = roundIds.length
    ? await sb.from("matches").select("id, round_id").in("round_id", roundIds)
    : { data: [] as { id: string; round_id: string }[] };
  const matchIds = (matches ?? []).map((m: { id: string }) => String(m.id));
  const { data: mps } = matchIds.length
    ? await sb.from("match_players").select("match_id, player_id, start_position, score, absent").in("match_id", matchIds)
    : { data: [] as TurnPlayer[] };
  const all = (mps ?? []) as (TurnPlayer & { match_id: string })[];
  const blocks = rotationBlocksFrom(rounds ?? [], matches ?? []);
  const prog = rotationProgress(matchIds, all, undefined, blocks);
  const waves = rotationWaveMap(matchIds, all, undefined, blocks);
  return { matchIds, all, prog, waves };
}

// ── 🔒 Tipp-Sperre nach der Timer-Halbzeit (Nutzer 2026-12-17) ───────────────────────────────────────
// Beim Start eines NEUEN Timers wird gemerkt, zu welchem Durchgang er gehört (app_settings, Schlüssel je Turnier).
// Nach Timer-Ende bleibt das Tippen dann zu, bis alle Scores dieses Durchgangs eingetragen sind – die Sperre
// löst sich von selbst, sobald der nächste Durchgang dran ist. Der Timer-Eintrag selbst bleibt unverändert
// (Displays, LED und TV lesen ihn).
const tipLockKey = (tournamentId: string) => `tips_turn_lock:${tournamentId}`;

export async function readTipTurnLock(sb: SupabaseClient, tournamentId: string): Promise<number | null> {
  const { data, error } = await sb.from("app_settings").select("value").eq("key", tipLockKey(tournamentId)).maybeSingle();
  if (error || !data) return null;
  const n = Number((data as { value?: { turn?: unknown } | null }).value?.turn);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Lief vorher schon ein Timer (Countdown, läuft noch, pausiert)? Dann ist es derselbe Durchgang. */
function timerActive(t: TipTimer | null | undefined, now: number): boolean {
  if (!t) return false;
  if (t.state === "prestart" || t.state === "paused") return true;
  return t.state === "running" && Number.isFinite(Number(t.endAt)) && Number(t.endAt) > now;
}

/**
 * Aufruf aus der Timer-Route: wird ein NEUER Timer gestartet (vorher keiner aktiv), den aktuellen Durchgang merken.
 * Fehler werden verschluckt – der Timer selbst darf daran nie scheitern.
 */
export async function recordTipTurnLock(
  sb: SupabaseClient,
  t: { id: string; format?: string | null },
  oldTimer: TipTimer | null | undefined,
  newState: string,
  now = Date.now()
): Promise<void> {
  try {
    if (t.format !== "rotation") return;
    if (newState !== "running" && newState !== "prestart") return;
    if (timerActive(oldTimer, now)) return; // nur verstellt/fortgesetzt → gleicher Durchgang
    const { prog } = await loadRotationTurn(sb, String(t.id));
    if (!(prog.current > 0)) return;
    await sb
      .from("app_settings")
      .upsert({ key: tipLockKey(String(t.id)), value: { turn: prog.current, at: now }, updated_at: new Date(now).toISOString() }, { onConflict: "key" });
  } catch {
    /* Tippspiel-Sperre ist nur Zusatz */
  }
}

/** Ist diese Frage noch offen? (für "fremde Tipps erst nach Tippschluss zeigen") */
export function tipQuestionOpen(st: TipState, kind: TipKind, matchId?: string | null, ref?: string | null): boolean {
  if (isFinalKind(kind)) {
    if (!st.finale) return false;
    if (tipNeedsRef(kind)) return !(st.finale.questions.find((q) => q.ref === String(ref ?? ""))?.closed ?? true);
    return !(st.finale.places.find((p) => p.kind === kind)?.closed ?? true);
  }
  if (kind === "match_winner") {
    return !!st.matchTips?.questions.find((q) => q.match_id === String(matchId ?? ""))?.open;
  }
  if (kind === "round_winner") {
    const r = st.rounds.find((x) => x.match_id === String(matchId ?? ""));
    return !!r && !st.finished && r.done < r.total && tipIsOpen("round_winner", r.done + 1, r.total);
  }
  return !st.finished && tipIsOpen(kind, st.current, st.total);
}
