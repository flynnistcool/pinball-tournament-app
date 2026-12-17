// 🔮 Tippspiel beim 🏆 Best-Score (Nutzer 2026-12-17): Rundensieger je Flipper + Leaderboard Plätze 1–3,
// Tipp-Schluss nach der ENDZEIT (Rundensieger 25 %, Plätze 35 % vor Schluss), ohne Endzeit keine Tipps.
// Zeit-Rechnung: lib/tips.ts (bestScoreTipClock). Ein Flipper = ein Match mit allen Spielern (lib/bestScore.ts).

import type { SupabaseClient } from "@supabase/supabase-js";
import { bestScoreTipClock, tipIsOpen } from "@/lib/tips";

export type BestScoreTipRound = {
  match_id: string;
  /** Minuten insgesamt (Start → Endzeit) */
  total: number;
  /** schon gespielte Minuten */
  done: number;
  /** ein Tipp jetzt zählt "in Minute X" */
  beforeTurn: number;
  open: boolean;
  /** Flipper abgeschlossen: Mensch mit dem höchsten Bestwert */
  winner: string | null;
};

export type BestScoreTipState = {
  /** Start (Anlegen der Flipper) + Endzeit in ms */
  startAt: number;
  endAt: number;
  /** bis dahin offen (ms) */
  roundCloseAt: number;
  placesCloseAt: number;
  /** Best-Score abgeschlossen (alle Flipper fertig oder Turnier beendet) → Plätze werden gewertet */
  done: boolean;
  current: number;
  total: number;
  placesOpen: boolean;
  rounds: BestScoreTipRound[];
};

const hasScore = (v: unknown) => v != null && v !== "" && Number.isFinite(Number(v));

/** null = keine Endzeit / noch keine Flipper → keine Best-Score-Tipps */
export async function loadBestScoreTipState(
  sb: SupabaseClient,
  t: { id: string; status?: string | null },
  humans: ReadonlySet<string>,
  now = Date.now()
): Promise<BestScoreTipState | null> {
  const { data: tr, error } = await sb.from("tournaments").select("bs_end_at").eq("id", t.id).maybeSingle();
  if (error) return null;
  const endAt = new Date(String((tr as { bs_end_at?: string | null } | null)?.bs_end_at ?? "")).getTime();
  if (!Number.isFinite(endAt)) return null;

  const { data: rounds } = await sb.from("rounds").select("id, created_at").eq("tournament_id", t.id);
  const rs = (rounds ?? []) as { id: string; created_at: string | null }[];
  if (!rs.length) return null;
  const startAt = Math.min(...rs.map((r) => new Date(String(r.created_at ?? "")).getTime()).filter(Number.isFinite));
  if (!Number.isFinite(startAt)) return null;

  const { data: matches } = await sb.from("matches").select("id, status").in("round_id", rs.map((r) => r.id));
  const ms = (matches ?? []) as { id: string; status: string | null }[];
  const matchIds = ms.map((m) => String(m.id));
  const { data: mps } = matchIds.length
    ? await sb.from("match_players").select("match_id, player_id, score").in("match_id", matchIds)
    : { data: [] as { match_id: string; player_id: string; score: number | null }[] };
  const all = (mps ?? []) as { match_id: string; player_id: string; score: number | null }[];

  const tFinished = t.status === "finished";
  const machineDone = (m: { status: string | null }) => tFinished || m.status === "finished" || m.status === "complete";
  const done = tFinished || (ms.length > 0 && ms.every(machineDone));
  const clock = bestScoreTipClock(startAt, endAt, now);
  const running = !done && now < endAt;

  const roundsOut: BestScoreTipRound[] = ms.map((m) => {
    const mid = String(m.id);
    let winner: string | null = null;
    if (machineDone(m)) {
      const best = all
        .filter((x) => String(x.match_id) === mid && humans.has(String(x.player_id)) && hasScore(x.score))
        .sort((a, b) => Number(b.score) - Number(a.score))[0];
      winner = best ? String(best.player_id) : null;
    }
    return {
      match_id: mid,
      total: clock.total,
      done: clock.beforeTurn - 1,
      beforeTurn: clock.beforeTurn,
      open: running && !machineDone(m) && tipIsOpen("round_winner", clock.beforeTurn, clock.total),
      winner,
    };
  });

  return {
    startAt,
    endAt,
    roundCloseAt: clock.roundCloseAt,
    placesCloseAt: clock.placesCloseAt,
    done,
    current: clock.beforeTurn,
    total: clock.total,
    placesOpen: running && tipIsOpen("place1", clock.beforeTurn, clock.total),
    rounds: roundsOut,
  };
}
