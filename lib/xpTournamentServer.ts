// ⭐ XP eines EINZELNEN Turniers (nur Server, NUR LESEN) – auch während es läuft (Admin-Tabelle „⭐ XP heute“).
// Gleiche Regeln wie die Probe-Rechnung (lib/xpRules.ts, lib/xpProbeServer.ts); Grundlage fürs spätere Verbuchen.
// Laufendes Turnier: 🚀 Aufholjagd + 📈 Elo-Gewinner sind „Stand jetzt“, 🥋 Flawless kommt erst am Ende.
// Kontext wie der Live-Ticker (app/api/public/feed/sync): Rekorde/„schon gespielt“/bisherige Siege von JETZT.

import type { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllIn } from "@/lib/supabaseChunks";
import { isExcludedProfile, loadStatsExclusions } from "@/lib/statsExclusions";
import { loadFinaleGamesLive } from "@/lib/finaleGamesServer";
import { loadEloToday, loadTipsBoard } from "@/lib/adminExtraTablesServer";
import { loadMachineRecords, loadPriorWins, loadStartElo } from "@/lib/feedContextServer";
import { feedCandidates, type FeedContext } from "@/lib/feedReplay";
import { climbGains } from "@/lib/tournamentRecap";
import type { MmData } from "@/lib/myMatch";
import {
  XP_CLIMB,
  XP_ELO_WINNER,
  XP_FEED,
  XP_ORACLE,
  XP_REPLAY,
  climbXpWinners,
  eloMilestoneEvents,
  feedRowXp,
  matchPlaceXp,
  tipXp,
  welcomeBackEvents,
  xpOracleWinners,
  winsMilestoneXp,
  type XpEloStep,
  type XpEvent,
  type XpKind,
  type XpLocationTournament,
  type XpMatchEntry,
} from "@/lib/xpRules";

type Sb = ReturnType<typeof supabaseAdmin>;

export type TournamentXpRow = {
  profileId: string;
  /** erster Spieler-Eintrag (players.id) dieses Profils im Turnier – für Gesicht/Farbe */
  playerId: string;
  name: string;
  total: number;
  byKind: Partial<Record<XpKind, number>>;
  notes: Partial<Record<XpKind, string[]>>;
};
export type TournamentXp = {
  status: string | null;
  /** Abenteuer/Arcade: hier keine Tabelle (dort +2 je Spiel, max. 20 am Tag) */
  solo: boolean;
  rows: TournamentXpRow[];
  notes: string[];
};

const toNum = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

type TRow = {
  id: string;
  name: string | null;
  status: string | null;
  format: string | null;
  location_id: string | null;
  created_at: string | null;
  adventure_run_id?: string | null;
  arcade_mode?: boolean | null;
};

async function loadTournament(sb: Sb, filter: { code?: string; id?: string }): Promise<TRow | null> {
  const variants = [
    "id, name, status, format, location_id, created_at, adventure_run_id, arcade_mode",
    "id, name, status, format, location_id, created_at, adventure_run_id",
    "id, name, status, format, location_id, created_at",
  ];
  let lastErr = "";
  for (const cols of variants) {
    let q = sb.from("tournaments").select(cols);
    q = filter.id ? q.eq("id", filter.id) : q.eq("code", String(filter.code ?? ""));
    const r = await q.maybeSingle();
    if (!r.error) return (r.data as unknown as TRow | null) ?? null;
    lastErr = r.error.message;
  }
  throw new Error(lastErr || "Turnier laden fehlgeschlagen");
}

export async function computeTournamentXp(sb: Sb, filter: { code?: string; id?: string }): Promise<TournamentXp | null> {
  const t = await loadTournament(sb, filter);
  if (!t) return null;
  const tid = String(t.id);
  const notes: string[] = [];
  if (t.adventure_run_id || t.arcade_mode) return { status: t.status, solo: true, rows: [], notes };

  const ex = await loadStatsExclusions(sb);

  // ---- Turnierdaten (wie /api/public/tournament + Ticker) ----
  const [pl, mc, rd] = await Promise.all([
    sb.from("players").select("id, name, active, profile_id").eq("tournament_id", tid).order("created_at"),
    sb.from("machines").select("id, name, icon_emoji").eq("tournament_id", tid).order("created_at"),
    sb.from("rounds").select("id, format, number, status, elo_enabled, created_at").eq("tournament_id", tid).order("format").order("number"),
  ]);
  if (pl.error || mc.error || rd.error) throw new Error("Turnierdaten laden fehlgeschlagen");
  const players = (pl.data ?? []) as { id: string; name: string | null; profile_id: string | null }[];
  const roundIds = (rd.data ?? []).map((r: { id: string }) => String(r.id));
  const ma = roundIds.length
    ? await fetchAllIn<{ id: string; round_id: string; machine_id: string | null; status: string | null }>(roundIds, (chunk) =>
        sb.from("matches").select("id, round_id, machine_id, status, created_at").in("round_id", chunk).order("created_at").order("id")
      )
    : { data: [], error: null };
  if (ma.error) throw new Error("Matches laden fehlgeschlagen");
  const matchIds = ma.data.map((m) => String(m.id));
  type MpRow = MmData["match_players"][number] & { team?: number | null };
  const loadMps = async (cols: string) =>
    matchIds.length
      ? await fetchAllIn<MpRow>(matchIds, (chunk) => sb.from("match_players").select(cols).in("match_id", chunk).order("match_id").order("player_id") as never)
      : { data: [] as MpRow[], error: null };
  let mp = await loadMps("match_id, player_id, position, start_position, score, absent, team");
  if (mp.error) mp = await loadMps("match_id, player_id, position, start_position, score, absent");
  if (mp.error) throw new Error("Ergebnisse laden fehlgeschlagen");
  const mps = mp.data.slice().sort((a, b) => Number(a.start_position ?? 99) - Number(b.start_position ?? 99));

  const profIds = Array.from(new Set(players.map((p) => (p.profile_id ? String(p.profile_id) : "")).filter(Boolean)));
  const data: MmData = {
    tournament: { format: t.format, status: t.status, name: t.name },
    players: players as MmData["players"],
    machines: (mc.data ?? []) as MmData["machines"],
    rounds: (rd.data ?? []) as MmData["rounds"],
    matches: ma.data as MmData["matches"],
    match_players: mps,
    profiles: profIds.map((id) => ({ id, is_bot: ex.botProfileIds.has(id), exclude_from_stats: ex.placeholderProfileIds.has(id) })),
  };

  const profOfPlayer = new Map(players.map((p) => [String(p.id), p.profile_id ? String(p.profile_id) : null]));
  const humanProf = (playerId: string): string | null => {
    const pid = profOfPlayer.get(String(playerId)) ?? null;
    return pid && !isExcludedProfile(ex, pid) ? pid : null;
  };
  const events: XpEvent[] = [];
  const push = (prof: string | null, kind: XpKind, xp: number, note?: string) => {
    if (prof && xp > 0) events.push({ profileId: prof, kind, xp, tournamentId: tid, at: t.created_at, note });
  };

  // ---- 🎯 Platz je Match (nur fertige Matches: alle, die gespielt haben, haben einen Platz) ----
  const mpsByMatch = new Map<string, MpRow[]>();
  for (const x of mps) {
    const k = String(x.match_id);
    const arr = mpsByMatch.get(k);
    if (arr) arr.push(x);
    else mpsByMatch.set(k, [x]);
  }
  for (const m of ma.data) {
    const list = mpsByMatch.get(String(m.id)) ?? [];
    const present = list.filter((x) => !x.absent);
    if (present.length < 2 || present.some((x) => x.position == null)) continue;
    const entries: XpMatchEntry[] = list.map((x) => ({
      playerId: String(x.player_id),
      profileId: humanProf(String(x.player_id)),
      position: toNum(x.position),
      score: toNum(x.score),
      team: x.team ?? null,
      absent: x.absent ?? null,
    }));
    for (const r of matchPlaceXp(entries)) push(r.profileId, "match", r.xp, `Platz ${r.place} von ${r.of}`);
  }
  // Finale-Spiele (entschiedene)
  try {
    const games = await loadFinaleGamesLive(sb, tid);
    for (const g of games) {
      if (!g.finishedAt) continue;
      const entries: XpMatchEntry[] = g.players.map((p) => ({
        playerId: String(p.playerId),
        profileId: humanProf(String(p.playerId)),
        position: g.winnerOnly ? (p.position === 1 ? 1 : 2) : toNum(p.position),
        score: toNum(p.score),
      }));
      for (const r of matchPlaceXp(entries)) push(r.profileId, "match", r.xp, `Finale: Platz ${r.place} von ${r.of}`);
    }
  } catch (e) {
    notes.push(`Finale: ${e instanceof Error ? e.message : String(e)}`);
  }

  // ---- 🚀 Aufholjagd (Stand jetzt) ----
  try {
    const gains = climbGains(data).filter((g) => !!humanProf(g.id));
    for (const c of climbXpWinners(gains)) push(humanProf(c.id), "climb", XP_CLIMB, `Platz ${c.from} → ${c.to}`);
  } catch (e) {
    notes.push(`Aufholjagd: ${e instanceof Error ? e.message : String(e)}`);
  }

  // ---- 📈 Elo-Gewinner (Stand jetzt) + Elo-Meilensteine ----
  try {
    const elo = await loadEloToday(sb, { id: tid, status: t.status }, ex);
    if (elo.on && elo.rows.length) {
      const best = Math.max(...elo.rows.map((r) => r.delta));
      if (best > 0) for (const r of elo.rows) if (r.delta === best) push(r.profileId, "eloWinner", XP_ELO_WINNER, `+${best}`);
      // Meilensteine: frühere beendete Turniere (Elo vor + gebucht, sonst Startwert des nächsten) + heute
      const ids = elo.rows.map((r) => r.profileId);
      let tr = await fetchAllIn<{ tournament_id: string; profile_id: string; rating_before: number | null; applied_rating?: number | null }>(ids, (chunk) =>
        sb.from("tournament_ratings").select("tournament_id, profile_id, rating_before, applied_rating").in("profile_id", chunk).order("tournament_id")
      );
      if (tr.error)
        tr = await fetchAllIn(ids, (chunk) =>
          sb.from("tournament_ratings").select("tournament_id, profile_id, rating_before").in("profile_id", chunk).order("tournament_id")
        );
      const tIds = Array.from(new Set(tr.data.map((r) => String(r.tournament_id))));
      const ts = await fetchAllIn<{ id: string; created_at: string | null; status: string | null }>(tIds, (chunk) =>
        sb.from("tournaments").select("id, created_at, status").in("id", chunk).order("id")
      );
      const tInfo = new Map(ts.data.map((x) => [String(x.id), x]));
      const nowAt = String(t.created_at ?? "");
      for (const r of elo.rows) {
        const list = tr.data
          .filter((x) => String(x.profile_id) === r.profileId && String(x.tournament_id) !== tid)
          .filter((x) => {
            const ti = tInfo.get(String(x.tournament_id));
            return !!ti && String(ti.created_at ?? "") < nowAt;
          })
          .sort((a, b) => String(tInfo.get(String(a.tournament_id))?.created_at ?? "").localeCompare(String(tInfo.get(String(b.tournament_id))?.created_at ?? "")));
        const steps: XpEloStep[] = [];
        list.forEach((x, i) => {
          const before = toNum(x.rating_before);
          if (before == null) return;
          const applied = toNum(x.applied_rating);
          const next = list.slice(i + 1).find((y) => toNum(y.rating_before) != null);
          const end = applied != null ? before + applied : next ? (toNum(next.rating_before) as number) : r.start;
          const ti = tInfo.get(String(x.tournament_id));
          if (ti?.status !== "finished") return;
          steps.push({ tournamentId: String(x.tournament_id), at: ti?.created_at ?? null, before, end });
        });
        steps.push({ tournamentId: tid, at: t.created_at, before: r.start, end: r.now });
        for (const e of eloMilestoneEvents(r.profileId, steps)) if (e.tournamentId === tid) push(e.profileId, "eloMilestone", e.xp, e.note);
      }
    }
  } catch (e) {
    notes.push(`Elo: ${e instanceof Error ? e.message : String(e)}`);
  }

  // ---- Ticker-Meldungen dieses Turniers (Highscores, Favoritensturz, Erzfeind) ----
  {
    const { data: feed, error } = await sb
      .from("tournament_feed")
      .select("kind, player_ids, data")
      .eq("tournament_id", tid)
      .in("kind", Object.keys(XP_FEED));
    if (error) notes.push(`Ticker: ${error.message}`);
    for (const f of (feed ?? []) as { kind: string; player_ids: string[] | null; data: Record<string, unknown> | null }[]) {
      for (const r of feedRowXp(f)) push(humanProf(r.playerId), r.kind, r.xp);
    }
  }

  // ---- 🥋 💣 📸 🌟 🎉 aus den Turnierdaten (gleiche Rechnung + Kontext wie der Live-Ticker) ----
  try {
    const [records, priorWins, startElo] = await Promise.all([
      loadMachineRecords(sb, { id: tid, location_id: t.location_id ? String(t.location_id) : null, format: t.format ?? null }).catch(() => null),
      loadPriorWins(sb, tid).catch(() => null),
      loadStartElo(sb, tid).catch(() => null),
    ]);
    const ctx = { records, priorWins, startElo } as FeedContext;
    for (const c of feedCandidates(data, ctx)) {
      const rule = XP_REPLAY[c.item.kind];
      if (!rule) continue;
      const prof = humanProf(String((c.item.players ?? [])[0] ?? ""));
      if (c.item.kind === "wins") {
        const n = Number((c.item.data as Record<string, unknown> | null | undefined)?.n);
        push(prof, rule.kind, winsMilestoneXp(n), `${n}. Matchsieg`);
      } else push(prof, rule.kind, rule.xp);
    }
  } catch (e) {
    notes.push(`Meldungen: ${e instanceof Error ? e.message : String(e)}`);
  }

  // ---- 🔮 Tipps ----
  try {
    const board = await loadTipsBoard(sb, { id: tid, status: t.status, format: t.format ?? null });
    if (board.on) {
      for (const r of board.rows) if (r.hits > 0) push(humanProf(r.playerId), "tip", tipXp(r.hits, r.underdogHits ?? 0), `${r.hits} richtig`);
      for (const r of xpOracleWinners(board.rows, board.done)) push(humanProf(r.playerId), "oracle", XP_ORACLE, `${r.points} Tipp-Punkte`);
    }
  } catch (e) {
    notes.push(`Tipps: ${e instanceof Error ? e.message : String(e)}`);
  }

  // ---- 👋 Willkommen zurück (Turniere dieser Location; die Ticker-Meldung bringt NIE extra XP) ----
  if (t.location_id) {
    try {
      const { data: locTs } = await sb
        .from("tournaments")
        .select("id, created_at, status")
        .eq("location_id", t.location_id)
        .lte("created_at", t.created_at ?? new Date().toISOString())
        .order("created_at");
      const tl = ((locTs ?? []) as { id: string; created_at: string | null; status: string | null }[]).filter(
        (x) => String(x.id) === tid || x.status === "finished"
      );
      // Abenteuer/Arcade ausschließen (Spalten fehlen evtl. → dann ohne)
      let soloIds = new Set<string>();
      const sr = await sb.from("tournaments").select("id, adventure_run_id, arcade_mode").eq("location_id", t.location_id);
      if (!sr.error)
        soloIds = new Set(
          ((sr.data ?? []) as { id: string; adventure_run_id: string | null; arcade_mode: boolean | null }[])
            .filter((x) => x.adventure_run_id || x.arcade_mode)
            .map((x) => String(x.id))
        );
      const keep = tl.filter((x) => !soloIds.has(String(x.id)));
      const lp = await fetchAllIn<{ tournament_id: string; profile_id: string | null }>(
        keep.map((x) => String(x.id)),
        (chunk) => sb.from("players").select("tournament_id, profile_id").in("tournament_id", chunk).order("tournament_id")
      );
      const profsByT = new Map<string, Set<string>>();
      for (const p of lp.data) {
        if (!p.profile_id || isExcludedProfile(ex, String(p.profile_id))) continue;
        const set = profsByT.get(String(p.tournament_id)) ?? new Set<string>();
        set.add(String(p.profile_id));
        profsByT.set(String(p.tournament_id), set);
      }
      const list: XpLocationTournament[] = keep
        .map((x) => ({ id: String(x.id), at: x.created_at, profiles: Array.from(profsByT.get(String(x.id)) ?? []) }))
        .filter((x) => x.profiles.length >= 2);
      for (const e of welcomeBackEvents(list)) if (e.tournamentId === tid) push(e.profileId, "welcomeBack", e.xp, e.note);
    } catch (e) {
      notes.push(`Willkommen zurück: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // ---- Summen je Spieler (alle Menschen des Turniers, auch mit 0) ----
  const nameOf = new Map<string, { name: string; playerId: string }>();
  for (const p of players) {
    const prof = humanProf(String(p.id));
    if (prof && !nameOf.has(prof)) nameOf.set(prof, { name: String(p.name ?? "?"), playerId: String(p.id) });
  }
  const rows = new Map<string, TournamentXpRow>();
  for (const [prof, v] of Array.from(nameOf.entries()))
    rows.set(prof, { profileId: prof, playerId: v.playerId, name: v.name, total: 0, byKind: {}, notes: {} });
  for (const e of events) {
    const r = rows.get(e.profileId);
    if (!r) continue;
    r.total += e.xp;
    r.byKind[e.kind] = (r.byKind[e.kind] ?? 0) + e.xp;
    if (e.note) (r.notes[e.kind] ??= []).push(e.note);
  }
  return {
    status: t.status,
    solo: false,
    rows: Array.from(rows.values()).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)),
    notes,
  };
}
