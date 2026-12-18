// 📊 Zusatz-Tabellen unter dem Turnier (Admin) – Server-Teil, nur lesen.
//   📈 Elo heute: Elo beim Turnierstart (tournament_ratings) → jetzt (Profil) bzw. am Turnierende (beendet)
//   👥 Gleiche Runde: alle BEENDETEN Turniere mit genau denselben Spielern (alle geladenen Spieler –
//      aktiv, inaktiv, pausiert egal; 🤖 Bots und 🚫 Platzhalter zählen nicht) → Turnierpunkte summiert.
//   🔮 Tipp-Rangliste: Tipp-Punkte des Abends – gleiche Rechnung wie das „Orakel des Abends“ im Ticker
//      (lib/tipsFeed.ts tipFeedStandings: gespeicherte Chance am Tipp, Finale-Chancen vom Server).

import type { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllIn } from "@/lib/supabaseChunks";
import { humanTournamentResults, isExcludedProfile, type StatsExclusions } from "@/lib/statsExclusions";
import { tournamentEndRatings } from "@/lib/eloEndServer";
import { loadTipState } from "@/lib/tipsServer";
import { loadLeaderboard as loadTipHumanOrder } from "@/lib/tipsFeedServer";
import { tipFeedStandings, tipsAllDone } from "@/lib/tipsFeed";
import type { TipRow } from "@/lib/tips";

type Sb = ReturnType<typeof supabaseAdmin>;

export type EloTodayRow = { profileId: string; name: string; start: number; now: number; delta: number };
export type EloToday = { on: boolean; rows: EloTodayRow[] };

export type SamePlayersRow = { profileId: string; name: string; place: number; points: number; played: number; wins: number };
export type SamePlayers = {
  /** Anzahl Spieler in der Konstellation (ohne Bots/Platzhalter) */
  players: number;
  tournaments: { id: string; code: string | null; name: string | null; created_at: string | null }[];
  rows: SamePlayersRow[];
};

type TInfo = { id: string; status: string | null };

async function ownProfiles(sb: Sb, tournamentId: string, ex: StatsExclusions) {
  const { data } = await sb.from("players").select("id, name, profile_id").eq("tournament_id", tournamentId);
  const rows = (data ?? []) as { id: string; name: string | null; profile_id: string | null }[];
  const humans = rows.filter((p) => p.profile_id && !isExcludedProfile(ex, p.profile_id));
  return humans;
}

/** 📈 Elo heute */
export async function loadEloToday(sb: Sb, t: TInfo, ex: StatsExclusions): Promise<EloToday> {
  const { data: rounds } = await sb.from("rounds").select("elo_enabled").eq("tournament_id", t.id);
  const rs = (rounds ?? []) as { elo_enabled: boolean | null }[];
  const on = rs.length === 0 || rs.some((r) => r.elo_enabled !== false);
  if (!on) return { on: false, rows: [] };

  const { data: tr } = await sb.from("tournament_ratings").select("profile_id, rating_before").eq("tournament_id", t.id);
  const startOf = new Map<string, number>();
  for (const r of (tr ?? []) as { profile_id: string | null; rating_before: number | null }[]) {
    if (r.profile_id && typeof r.rating_before === "number") startOf.set(String(r.profile_id), r.rating_before);
  }
  if (!startOf.size) return { on: true, rows: [] };

  const humans = await ownProfiles(sb, t.id, ex);
  const ids = Array.from(new Set(humans.map((p) => String(p.profile_id))));
  const { data: profs } = ids.length
    ? await sb.from("profiles").select("id, name, rating").in("id", ids)
    : { data: [] as { id: string; name: string | null; rating: number | null }[] };
  const profById = new Map(((profs ?? []) as { id: string; name: string | null; rating: number | null }[]).map((p) => [String(p.id), p]));
  const endOf: Record<string, number> =
    t.status === "finished" ? await tournamentEndRatings(sb, t.id).catch(() => ({})) : {};

  const rows: EloTodayRow[] = [];
  const seen = new Set<string>();
  for (const p of humans) {
    const pid = String(p.profile_id);
    if (seen.has(pid)) continue;
    seen.add(pid);
    const start = startOf.get(pid);
    const prof = profById.get(pid);
    const now = endOf[pid] ?? (typeof prof?.rating === "number" ? prof.rating : undefined);
    if (start == null || now == null) continue;
    rows.push({
      profileId: pid,
      name: String(p.name ?? prof?.name ?? "?"),
      start: Math.round(start),
      now: Math.round(now),
      delta: Math.round(now - start),
    });
  }
  rows.sort((a, b) => b.delta - a.delta || b.now - a.now || a.name.localeCompare(b.name));
  return { on: true, rows };
}

/** 👥 Gleiche Runde: beendete Turniere mit genau denselben (menschlichen) Spielern */
export async function loadSamePlayers(sb: Sb, t: TInfo, ex: StatsExclusions): Promise<SamePlayers> {
  const humans = await ownProfiles(sb, t.id, ex);
  const ids = Array.from(new Set(humans.map((p) => String(p.profile_id))));
  const empty: SamePlayers = { players: ids.length, tournaments: [], rows: [] };
  if (ids.length < 2) return empty;
  const want = new Set(ids);

  // 1) In welchen Turnieren waren ALLE diese Spieler dabei?
  const { data: pr, error: prErr } = await fetchAllIn<{ tournament_id: string; profile_id: string }>(ids, (chunk) =>
    sb.from("players").select("id, tournament_id, profile_id").in("profile_id", chunk).order("id")
  );
  if (prErr) throw new Error(prErr.message);
  const seenBy = new Map<string, Set<string>>();
  for (const r of pr) {
    const k = String(r.tournament_id);
    const s = seenBy.get(k) ?? new Set<string>();
    s.add(String(r.profile_id));
    seenBy.set(k, s);
  }
  const candidates = Array.from(seenBy.entries())
    .filter(([, s]) => s.size === want.size)
    .map(([tid]) => tid);
  if (!candidates.length) return empty;

  // 2) nur beendete Turniere
  const { data: ts, error: tsErr } = await fetchAllIn<{ id: string; code: string | null; name: string | null; created_at: string | null }>(
    candidates,
    (chunk) => sb.from("tournaments").select("id, code, name, created_at").in("id", chunk).eq("status", "finished").order("id")
  );
  if (tsErr) throw new Error(tsErr.message);
  if (!ts.length) return empty;

  // 3) … und ohne weitere (menschliche) Spieler
  const finishedIds = ts.map((x) => String(x.id));
  const { data: allP, error: apErr } = await fetchAllIn<{ id: string; tournament_id: string; profile_id: string | null }>(
    finishedIds,
    (chunk) => sb.from("players").select("id, tournament_id, profile_id").in("tournament_id", chunk).order("id")
  );
  if (apErr) throw new Error(apErr.message);
  const extra = new Set<string>();
  const profileOfPlayer = new Map<string, string | null>();
  for (const p of allP) {
    profileOfPlayer.set(String(p.id), p.profile_id ? String(p.profile_id) : null);
    if (!p.profile_id || isExcludedProfile(ex, p.profile_id)) continue;
    if (!want.has(String(p.profile_id))) extra.add(String(p.tournament_id));
  }
  const matched = ts.filter((x) => !extra.has(String(x.id)));
  if (!matched.length) return empty;

  // 4) Turnierpunkte (wie die Turnierpunkte-Tabelle: tournament_results, nur Menschen)
  const matchedIds = matched.map((x) => String(x.id));
  const { data: res, error: resErr } = await fetchAllIn<{
    tournament_id: string;
    player_id: string;
    final_rank: number | null;
    tournament_points: number | null;
  }>(matchedIds, (chunk) =>
    sb
      .from("tournament_results")
      .select("tournament_id, player_id, final_rank, tournament_points")
      .in("tournament_id", chunk)
      .order("tournament_id")
      .order("player_id")
  );
  if (resErr) throw new Error(resErr.message);
  const human = humanTournamentResults(res, ex, (pid) => profileOfPlayer.get(pid) ?? null);

  const nameOf = new Map<string, string>();
  for (const p of humans) if (p.profile_id && p.name) nameOf.set(String(p.profile_id), String(p.name));
  const agg = new Map<string, { points: number; played: number; wins: number }>();
  for (const id of ids) agg.set(id, { points: 0, played: 0, wins: 0 });
  for (const r of human) {
    const pid = profileOfPlayer.get(String(r.player_id));
    if (!pid || !agg.has(pid)) continue;
    const a = agg.get(pid)!;
    a.points += Number(r.tournament_points ?? 0);
    a.played += 1;
    if (r.final_rank === 1) a.wins += 1;
  }

  const sorted = Array.from(agg.entries())
    .map(([pid, a]) => ({ profileId: pid, name: nameOf.get(pid) ?? "?", ...a }))
    .sort((a, b) => b.points - a.points || b.wins - a.wins || a.name.localeCompare(b.name));
  const rows: SamePlayersRow[] = sorted.map((r) => ({
    ...r,
    place: 1 + sorted.filter((o) => o.points > r.points).length,
  }));

  return {
    players: ids.length,
    tournaments: matched
      .map((x) => ({ id: String(x.id), code: x.code, name: x.name, created_at: x.created_at }))
      .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""))),
    rows,
  };
}

export type TipsBoardRow = {
  playerId: string;
  name: string;
  place: number;
  points: number;
  /** richtige Tipps */
  hits: number;
  /** schon entschiedene Tipps (richtig + falsch) */
  decided: number;
  /** abgegebene Tipps (je Frage zählt der neueste) */
  tips: number;
  /** Treffer auf Außenseiter */
  underdogHits: number;
};
export type TipsBoard = {
  on: boolean;
  reason: string | null;
  /** alles gewertet (Turnier beendet bzw. Finale entschieden) → Endstand */
  done: boolean;
  rows: TipsBoardRow[];
  /** Abruf fehlgeschlagen (die anderen Tabellen laufen trotzdem) */
  error?: string;
};

const TIP_COLS = "id, player_id, kind, target_player_id, match_id, before_turn, total_turns, created_at";

/** 🔮 Tipp-Rangliste (Orakel-Wertung) */
export async function loadTipsBoard(sb: Sb, t: TInfo & { format: string | null }): Promise<TipsBoard> {
  const st = await loadTipState(sb, t);
  if (!st.enabled) return { on: false, reason: st.reason, done: false, rows: [] };

  // gespeicherte Chance/ref fehlen evtl. noch (SQL-Nachträge) → ohne weiter
  const sel = (cols: string) => sb.from("tournament_tips").select(cols).eq("tournament_id", t.id).order("created_at");
  let { data, error } = await sel(`${TIP_COLS}, chance, ref`);
  if (error && /ref/i.test(error.message)) ({ data, error } = await sel(`${TIP_COLS}, chance`));
  if (error && /chance/i.test(error.message)) ({ data, error } = await sel(TIP_COLS));
  if (error) throw new Error(error.message);
  const tipRows = (data ?? []) as unknown as TipRow[];
  const done = tipsAllDone(st, t.status === "finished");
  if (!tipRows.length) return { on: true, reason: null, done, rows: [] };

  const lb = await loadTipHumanOrder(sb, t.id, t.status);
  const standings = tipFeedStandings(tipRows, st, lb.humanOrder);
  const rows: TipsBoardRow[] = standings.map((s) => ({
    playerId: s.player_id,
    name: lb.nameOf(s.player_id),
    place: 1 + standings.filter((o) => o.points > s.points).length,
    points: s.points,
    hits: s.hits,
    decided: s.tips.filter((x) => x.hit !== null).length,
    tips: s.tips.length,
    underdogHits: s.underdogHits,
  }));
  return { on: true, reason: null, done, rows };
}
