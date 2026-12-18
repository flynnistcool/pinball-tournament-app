// ⭐ XP-Probe-Rechnung (nur Server, NUR LESEN – speichert nichts). Regeln: lib/xpRules.ts.
// Rechnet alle beendeten Turniere von Anfang an durch und liefert je Spieler die XP mit Aufschlüsselung,
// damit der Nutzer die Werte prüfen und danach die Rang-Grenzen festlegen kann.

import type { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllIn, fetchAllRows } from "@/lib/supabaseChunks";
import { isExcludedProfile, loadStatsExclusions } from "@/lib/statsExclusions";
import { loadFinaleGames } from "@/lib/finaleGamesServer";
import { loadTipsBoard } from "@/lib/adminExtraTablesServer";
import type { MmData } from "@/lib/myMatch";
import { feedCandidates, type FeedContext } from "@/lib/feedReplay";
import { climbGains } from "@/lib/tournamentRecap";
import { machineKey, personalKey } from "@/lib/recordWatch";
import {
  XP_ELO_WINNER,
  XP_FEED,
  feedRowXp,
  XP_REPLAY,
  XP_ORACLE,
  xpOracleWinners,
  XP_CLIMB,
  climbXpWinners,
  tipXp,
  eloMilestoneEvents,
  welcomeBackEvents,
  matchPlaceXp,
  soloEvents,
  sumXp,
  winsMilestoneXp,
  type XpEloStep,
  type XpEvent,
  type XpKind,
  type XpMatchEntry,
  type XpSoloGame,
  type XpLocationTournament,
} from "@/lib/xpRules";

type Sb = ReturnType<typeof supabaseAdmin>;

type TRow = {
  id: string;
  code: string | null;
  name: string | null;
  format: string | null;
  status: string | null;
  created_at: string | null;
  location_id?: string | null;
  adventure_run_id?: string | null;
  arcade_mode?: string | null;
};
type PRow = { id: string; tournament_id: string; name: string | null; profile_id: string | null; created_at?: string | null };
type RRow = {
  id: string;
  tournament_id: string;
  number: number | null;
  created_at: string | null;
  elo_enabled?: boolean | null;
  format?: string | null;
  status?: string | null;
};
type MRow = { id: string; round_id: string; machine_id: string | null; status?: string | null; created_at?: string | null };
type MPRow = {
  match_id: string;
  player_id: string;
  position: number | null;
  score: number | string | null;
  absent?: boolean | null;
  team?: number | null;
  start_position?: number | null;
};

export type XpProbePlayer = {
  profileId: string;
  name: string;
  total: number;
  byKind: Partial<Record<XpKind, number>>;
  count: Partial<Record<XpKind, number>>;
  /** je Turnier (neueste zuerst) */
  tournaments: {
    id: string | null;
    name: string;
    code: string | null;
    format: string | null;
    /** Single Play / Arcade / Abenteuer → wird nicht gebucht, sondern immer frisch gezählt */
    solo: boolean;
    at: string | null;
    xp: number;
    byKind: Partial<Record<XpKind, number>>;
    /** Zusatz je Art, z. B. „erstmals über 1700“, „50. Matchsieg“ */
    notes: Partial<Record<XpKind, string[]>>;
  }[];
};
export type XpProbeResult = {
  players: XpProbePlayer[];
  meta: { tournaments: number; feedSince: string | null; tipTournaments: number; finaleGames: number; ms: number; notes: string[] };
};

const toNum = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function groupBy<T>(rows: readonly T[], key: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return m;
}

/** mehrere Spalten-Varianten probieren (fehlende SQL-Nachträge sind kein Fehler) */
async function rowsWithFallback<T>(variants: string[], run: (cols: string) => Promise<{ data: T[]; error: { message: string } | null }>) {
  let lastErr: string | null = null;
  for (const cols of variants) {
    const r = await run(cols);
    if (!r.error) return r.data;
    lastErr = r.error.message;
  }
  throw new Error(lastErr ?? "Laden fehlgeschlagen");
}

export async function computeXpProbe(sb: Sb): Promise<XpProbeResult> {
  const t0 = Date.now();
  const notes: string[] = [];
  const ex = await loadStatsExclusions(sb);

  // ---- Turniere ----
  const tournaments = await rowsWithFallback<TRow>(
    [
      "id, code, name, format, status, created_at, location_id, adventure_run_id, arcade_mode",
      "id, code, name, format, status, created_at, location_id, adventure_run_id",
      "id, code, name, format, status, created_at, location_id",
    ],
    (cols) => fetchAllRows<TRow>(() => sb.from("tournaments").select(cols).order("id") as never)
  );
  const tById = new Map(tournaments.map((t) => [String(t.id), t]));
  const isSolo = (t: TRow) => !!t.adventure_run_id || !!t.arcade_mode;
  const normalDone = tournaments
    .filter((t) => t.status === "finished" && !isSolo(t))
    .sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")));
  const normalIds = new Set(normalDone.map((t) => String(t.id)));

  // ---- Spieler, Runden, Matches, Plätze ----
  // ⚠️ gleiche Spalten + Reihenfolge wie /api/public/tournament (Rückblick/Leaderboard) – sonst andere Durchgänge/Zwischenplätze
  const byCreated = (a: { id: string; created_at?: string | null }, b: { id: string; created_at?: string | null }) =>
    String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) || String(a.id).localeCompare(String(b.id));
  const players = (await fetchAllRows<PRow>(() => sb.from("players").select("id, tournament_id, name, profile_id, created_at").order("id") as never)).data.sort(
    byCreated
  );
  const profOfPlayer = new Map(players.map((p) => [String(p.id), p.profile_id ? String(p.profile_id) : null]));
  const humanProf = (playerId: string): string | null => {
    const pid = profOfPlayer.get(String(playerId)) ?? null;
    return pid && !isExcludedProfile(ex, pid) ? pid : null;
  };

  const rounds = (
    await rowsWithFallback<RRow>(
      ["id, tournament_id, number, created_at, elo_enabled, format, status", "id, tournament_id, number, created_at, format, status", "id, tournament_id, number, created_at"],
      (cols) => fetchAllRows<RRow>(() => sb.from("rounds").select(cols).order("id") as never)
    )
  ).sort((a, b) => String(a.format ?? "").localeCompare(String(b.format ?? "")) || Number(a.number ?? 0) - Number(b.number ?? 0));
  const matches = (
    await fetchAllRows<MRow>(() => sb.from("matches").select("id, round_id, machine_id, status, created_at").order("id") as never)
  ).data.sort(byCreated);
  const mps = (
    await rowsWithFallback<MPRow>(
      [
        "match_id, player_id, position, score, absent, team, start_position",
        "match_id, player_id, position, score, absent, start_position",
        "match_id, player_id, position, score, absent",
        "match_id, player_id, position, score",
      ],
      (cols) => fetchAllRows<MPRow>(() => sb.from("match_players").select(cols).order("match_id").order("player_id") as never)
    )
  ).sort((a, b) => Number(a.start_position ?? 9999) - Number(b.start_position ?? 9999));

  const roundsByT = groupBy(rounds, (r) => String(r.tournament_id));
  const roundT = new Map(rounds.map((r) => [String(r.id), String(r.tournament_id)]));
  const roundAt = new Map(rounds.map((r) => [String(r.id), r.created_at]));
  const matchesByT = groupBy(matches, (m) => roundT.get(String(m.round_id)) ?? "");
  const matchRound = new Map(matches.map((m) => [String(m.id), String(m.round_id)]));
  const mpsByMatch = groupBy(mps, (x) => String(x.match_id));
  const playersByT = groupBy(players, (p) => String(p.tournament_id));

  const events: XpEvent[] = [];

  // ---- 🏆 Finale-Spiele (neues Finale, beendete Turniere; Spiele mit Bots fallen dort schon weg) ----
  const finaleGames = await loadFinaleGames(sb, {}, ex);
  const finaleByT = groupBy(finaleGames, (g) => String(g.tournamentId));

  // ---- 🎯 Platz je Match ----
  for (const t of normalDone) {
    const tid = String(t.id);
    const tMatches = matchesByT.get(tid) ?? [];
    for (const m of tMatches) {
      const list = mpsByMatch.get(String(m.id)) ?? [];
      const entries: XpMatchEntry[] = list.map((x) => ({
        playerId: String(x.player_id),
        profileId: humanProf(String(x.player_id)),
        position: toNum(x.position),
        score: toNum(x.score),
        team: x.team ?? null,
        absent: x.absent ?? null,
      }));
      for (const r of matchPlaceXp(entries)) {
        events.push({
          profileId: r.profileId,
          kind: "match",
          xp: r.xp,
          tournamentId: tid,
          at: roundAt.get(matchRound.get(String(m.id)) ?? "") ?? t.created_at,
          note: `Platz ${r.place} von ${r.of}`,
        });
      }
    }
    // Finale-Spiele: gleiche Regel
    const fGames = (finaleByT.get(tid) ?? [])
      .slice()
      .sort((a, b) => String(a.finishedAt ?? "").localeCompare(String(b.finishedAt ?? "")));
    for (const g of fGames) {
      const entries: XpMatchEntry[] = g.players.map((p) => ({
        playerId: String(p.playerId),
        profileId: humanProf(String(p.playerId)),
        position: g.winnerOnly ? (p.position === 1 ? 1 : 2) : toNum(p.position),
        score: toNum(p.score),
      }));
      for (const r of matchPlaceXp(entries)) {
        events.push({ profileId: r.profileId, kind: "match", xp: r.xp, tournamentId: tid, at: g.finishedAt ?? t.created_at, note: `Finale: Platz ${r.place} von ${r.of}` });
      }
    }
  }

  // ---- 👋 Willkommen zurück (aus den Turnierdaten – die Ticker-Meldung bringt NIE zusätzlich XP) ----
  {
    const byLoc = new Map<string, XpLocationTournament[]>();
    for (const t of normalDone) {
      if (!t.location_id) continue;
      const profs = Array.from(
        new Set((playersByT.get(String(t.id)) ?? []).map((p) => humanProf(String(p.id))).filter((x): x is string => !!x))
      );
      if (profs.length < 2) continue; // 🏋️ Training zählt nicht
      const arr = byLoc.get(String(t.location_id)) ?? [];
      arr.push({ id: String(t.id), at: t.created_at, profiles: profs });
      byLoc.set(String(t.location_id), arr);
    }
    for (const list of Array.from(byLoc.values())) events.push(...welcomeBackEvents(list));
  }

  // ---- 📈 Elo-Gewinner + Elo-Meilensteine ----
  {
    const ratings = await rowsWithFallback<{ tournament_id: string; profile_id: string | null; rating_before: number | null; applied_rating?: number | null }>(
      ["tournament_id, profile_id, rating_before, applied_rating", "tournament_id, profile_id, rating_before"],
      (cols) => fetchAllRows(() => sb.from("tournament_ratings").select(cols).order("tournament_id").order("profile_id") as never)
    );
    const profRating = new Map<string, number>();
    {
      const pr = await fetchAllRows<{ id: string; rating: number | null }>(() => sb.from("profiles").select("id, rating").order("id") as never);
      for (const p of pr.data) if (typeof p.rating === "number") profRating.set(String(p.id), p.rating);
    }
    const tAt = (tid: string) => tById.get(tid)?.created_at ?? "";
    // je Profil chronologisch (alle Turniere mit Elo-Foto – auch für den Startwert des Folgeturniers)
    const byProf = groupBy(
      ratings.filter((r) => r.profile_id && !isExcludedProfile(ex, String(r.profile_id)) && tById.has(String(r.tournament_id))),
      (r) => String(r.profile_id)
    );
    const eloOn = (tid: string) => {
      const rs = roundsByT.get(tid) ?? [];
      return rs.length === 0 || rs.some((r) => r.elo_enabled !== false);
    };
    const deltaByT = new Map<string, { prof: string; delta: number }[]>();
    for (const [prof, listRaw] of Array.from(byProf.entries())) {
      const list = listRaw.slice().sort((a, b) => tAt(String(a.tournament_id)).localeCompare(tAt(String(b.tournament_id))));
      const steps: XpEloStep[] = [];
      list.forEach((r, i) => {
        const tid = String(r.tournament_id);
        const before = toNum(r.rating_before);
        if (before == null) return;
        const applied = toNum(r.applied_rating);
        let end: number | null = applied != null ? before + applied : null;
        if (end == null) {
          const next = list.slice(i + 1).find((x) => toNum(x.rating_before) != null);
          end = next ? (toNum(next.rating_before) as number) : profRating.get(prof) ?? null;
        }
        if (end == null || !normalIds.has(tid) || !eloOn(tid)) return;
        steps.push({ tournamentId: tid, at: tById.get(tid)?.created_at ?? null, before, end });
        const arr = deltaByT.get(tid) ?? [];
        arr.push({ prof, delta: end - before });
        deltaByT.set(tid, arr);
      });
      events.push(...eloMilestoneEvents(prof, steps));
    }
    for (const [tid, arr] of Array.from(deltaByT.entries())) {
      const best = arr.reduce((mx, x) => Math.max(mx, x.delta), -Infinity);
      if (!(best > 0.0001)) continue;
      for (const x of arr) {
        if (Math.abs(x.delta - best) < 0.01)
          events.push({ profileId: x.prof, kind: "eloWinner", xp: XP_ELO_WINNER, tournamentId: tid, at: tById.get(tid)?.created_at ?? null, note: `+${Math.round(best)}` });
      }
    }
  }

  // ---- Ticker-Verlauf: Highscores, Flawless, Favoritensturz, … ----
  let feedSince: string | null = null;
  {
    const kinds = Object.keys(XP_FEED);
    const feed = await fetchAllRows<{ id: number; tournament_id: string; kind: string; player_ids: string[] | null; data: Record<string, unknown> | null; created_at: string }>(
      () => sb.from("tournament_feed").select("id, tournament_id, kind, player_ids, data, created_at").in("kind", kinds).order("id") as never
    );
    if (feed.error) notes.push(`Ticker-Verlauf: ${feed.error.message}`);
    for (const f of feed.data) {
      const tid = String(f.tournament_id);
      const t = tById.get(tid);
      if (!t) continue;
      // normale Turniere erst, wenn sie beendet sind; Abenteuer/Arcade (bleiben offen) sofort
      if (!(normalIds.has(tid) || isSolo(t))) continue;
      if (!feedSince || f.created_at < feedSince) feedSince = f.created_at;
      for (const r of feedRowXp(f)) {
        const prof = humanProf(r.playerId);
        if (prof) events.push({ profileId: prof, kind: r.kind, xp: r.xp, tournamentId: tid, at: f.created_at });
      }
    }
  }

  // ---- 🥋 💣 📸 🌟 🎉 Meldungs-Regeln mit den Turnierdaten nachgerechnet (Stand von damals) ----
  // gleiche Rechnung wie der Ticker (feedCandidates); dazu „schon gespielt“ an der Location + bisherige Siege
  // aus allen FRÜHEREN Turnieren. Die Ticker-Meldungen dieser Arten bringen KEINE XP (sonst doppelt).
  {
    const NOT_COUNTED = new Set(["timeplay", "dyp", "dyp_round_robin"]);
    const machinesAll = (
      await fetchAllRows<{ id: string; name: string | null; tournament_id: string | null; created_at?: string | null }>(
        () => sb.from("machines").select("id, name, tournament_id, created_at").order("id") as never
      )
    ).data.sort(byCreated);
    const machinesByT = groupBy(machinesAll, (m) => String(m.tournament_id ?? ""));
    const machineNameOf = new Map(machinesAll.map((m) => [String(m.id), m.name]));
    const bots = Array.from(ex.botProfileIds).map(String);

    const playedAt = new Map<string, Set<string>>(); // Location → "Profil|Flipper" schon gespielt
    const priorWins = new Map<string, number>(); // Profil → bisherige Matchsiege
    const allSorted = tournaments.slice().sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")));
    const absorb = (t: TRow) => {
      const tid = String(t.id);
      const loc = t.location_id ? String(t.location_id) : null;
      for (const m of matchesByT.get(tid) ?? []) {
        const list = mpsByMatch.get(String(m.id)) ?? [];
        const mk = machineKey(machineNameOf.get(String(m.machine_id ?? "")) ?? null);
        // schon gespielt (jedes Format, wie „Flipper-Premiere“)
        if (loc && mk) {
          const set = playedAt.get(loc) ?? new Set<string>();
          for (const x of list) {
            const prof = profOfPlayer.get(String(x.player_id));
            if (prof && !x.absent && (x.score != null || x.position != null)) set.add(personalKey(prof, mk));
          }
          playedAt.set(loc, set);
        }
        // Siege: Platz 1 unter Menschen (Matches mit nur 1 Mensch zählen nicht)
        const humans = list.filter((x) => humanProf(String(x.player_id)) && toNum(x.position) != null);
        if (humans.length >= 2) {
          for (const x of humans) {
            const pos = toNum(x.position) as number;
            if (humans.filter((o) => (toNum(o.position) as number) < pos).length === 0) {
              const prof = humanProf(String(x.player_id)) as string;
              priorWins.set(prof, (priorWins.get(prof) ?? 0) + 1);
            }
          }
        }
      }
      for (const g of finaleByT.get(tid) ?? []) {
        for (const p of g.players) if (p.position === 1 && p.profileId) priorWins.set(p.profileId, (priorWins.get(p.profileId) ?? 0) + 1);
      }
    };

    let idx = 0;
    for (const t of normalDone) {
      const tid = String(t.id);
      const at = String(t.created_at ?? "");
      while (idx < allSorted.length && String(allSorted[idx].created_at ?? "") < at) absorb(allSorted[idx++]);

      const tPlayers = playersByT.get(tid) ?? [];
      const tMatches = matchesByT.get(tid) ?? [];
      const profsHere = Array.from(new Set(tPlayers.map((p) => (p.profile_id ? String(p.profile_id) : "")).filter(Boolean)));
      const data = {
        tournament: { format: t.format, status: "finished", name: t.name },
        players: tPlayers.map((p) => ({ id: String(p.id), name: p.name, profile_id: p.profile_id })),
        machines: (machinesByT.get(tid) ?? []).map((m) => ({ id: String(m.id), name: m.name })),
        rounds: (roundsByT.get(tid) ?? []).map((r) => ({
          id: String(r.id),
          number: r.number,
          created_at: r.created_at,
          format: r.format ?? null,
          status: r.status ?? null,
          elo_enabled: r.elo_enabled ?? null,
        })),
        matches: tMatches.map((m) => ({ id: String(m.id), round_id: String(m.round_id), machine_id: m.machine_id, status: m.status ?? null, created_at: m.created_at ?? null })),
        match_players: tMatches.flatMap((m) =>
          (mpsByMatch.get(String(m.id)) ?? []).map((x) => ({
            match_id: String(x.match_id),
            player_id: String(x.player_id),
            position: toNum(x.position),
            score: x.score,
            absent: x.absent ?? null,
            team: x.team ?? null,
            start_position: x.start_position ?? null,
          }))
        ),
        profiles: profsHere.map((id) => ({ id, is_bot: ex.botProfileIds.has(id), exclude_from_stats: ex.placeholderProfileIds.has(id) })),
      } as unknown as MmData;
      const loc = t.location_id ? String(t.location_id) : null;
      const recordsOn = !!loc && !NOT_COUNTED.has(String(t.format ?? ""));
      const ctx = {
        records: recordsOn
          ? { enabled: true, records: {}, monthly: {}, personal: {}, played: Array.from(playedAt.get(loc as string) ?? []), excludedProfiles: bots }
          : { enabled: false, records: {}, monthly: {}, personal: {} },
        priorWins: { wins: Object.fromEntries(profsHere.map((id) => [id, priorWins.get(id) ?? 0])), excluded: bots },
        startElo: null,
      } as unknown as FeedContext;

      let cands: ReturnType<typeof feedCandidates> = [];
      try {
        cands = feedCandidates(data, ctx);
      } catch (e) {
        notes.push(`Meldungen ${t.name ?? tid}: ${e instanceof Error ? e.message : String(e)}`);
      }
      for (const c of cands) {
        const rule = XP_REPLAY[c.item.kind];
        if (!rule) continue;
        const pid = String((c.item.players ?? [])[0] ?? "");
        const prof = humanProf(pid);
        if (!prof) continue;
        let xp = rule.xp;
        let note: string | undefined;
        if (c.item.kind === "wins") {
          const n = Number((c.item.data as Record<string, unknown> | null | undefined)?.n);
          xp = winsMilestoneXp(n);
          note = `${n}. Matchsieg`;
        }
        if (xp > 0) events.push({ profileId: prof, kind: rule.kind, xp, tournamentId: tid, at: t.created_at, note });
      }

      // 🚀 Aufholjagd (gleiche Rechnung wie im Rückblick; der Turniersieger zählt mit)
      try {
        const gains = climbGains(data).filter((g) => !!humanProf(g.id));
        for (const c of climbXpWinners(gains)) {
          events.push({ profileId: humanProf(c.id) as string, kind: "climb", xp: XP_CLIMB, tournamentId: tid, at: t.created_at, note: `Platz ${c.from} → ${c.to}` });
        }
      } catch (e) {
        notes.push(`Aufholjagd ${t.name ?? tid}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  // ---- 🔮 richtige Tipps (gleiche Wertung wie die Tipp-Rangliste) ----
  let tipTournaments = 0;
  {
    const tt = await fetchAllRows<{ tournament_id: string }>(() => sb.from("tournament_tips").select("tournament_id").order("tournament_id") as never);
    if (tt.error) notes.push(`Tippspiel: ${tt.error.message}`);
    const withTips = Array.from(new Set(tt.data.map((x) => String(x.tournament_id)))).filter((tid) => normalIds.has(tid));
    for (const tid of withTips) {
      const t = tById.get(tid)!;
      try {
        const board = await loadTipsBoard(sb, { id: tid, status: t.status, format: t.format });
        if (!board.on) continue;
        tipTournaments += 1;
        for (const r of board.rows) {
          const prof = humanProf(r.playerId);
          if (prof && r.hits > 0)
            events.push({
              profileId: prof,
              kind: "tip",
              xp: tipXp(r.hits, r.underdogHits ?? 0),
              tournamentId: tid,
              at: t.created_at,
              note: `${r.hits} richtig${r.underdogHits ? `, davon ${r.underdogHits} Außenseiter` : ""}`,
            });
        }
        for (const r of xpOracleWinners(board.rows, board.done)) {
          const prof = humanProf(r.playerId);
          if (prof) events.push({ profileId: prof, kind: "oracle", xp: XP_ORACLE, tournamentId: tid, at: t.created_at, note: `${r.points} Tipp-Punkte` });
        }
      } catch (e) {
        notes.push(`Tippspiel ${t.name ?? tid}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  // ---- 🕹️ Single Play / Arcade / Abenteuer ----
  {
    const games: XpSoloGame[] = [];
    for (const t of tournaments.filter(isSolo)) {
      const tid = String(t.id);
      for (const m of matchesByT.get(tid) ?? []) {
        for (const x of mpsByMatch.get(String(m.id)) ?? []) {
          if (x.absent || toNum(x.score) == null) continue;
          const prof = humanProf(String(x.player_id));
          if (prof) games.push({ profileId: prof, at: roundAt.get(String(m.round_id)) ?? t.created_at, tournamentId: tid });
        }
      }
    }
    const sp = await fetchAllRows<{ id: string; profile_id: string | null; status: string | null; finished_at: string | null }>(
      () => sb.from("single_play_runs").select("id, profile_id, status, finished_at").order("id") as never
    );
    if (sp.error) notes.push(`Single Play: ${sp.error.message}`);
    for (const r of sp.data) {
      if (!r.profile_id || !r.finished_at || isExcludedProfile(ex, String(r.profile_id))) continue;
      if (r.status && !/finish|done|complete/i.test(r.status)) continue;
      games.push({ profileId: String(r.profile_id), at: r.finished_at, tournamentId: null });
    }
    events.push(...soloEvents(games));
  }

  // ---- Summen + Aufschlüsselung je Turnier ----
  const profIds = Array.from(new Set(events.map((e) => e.profileId)));
  const names = new Map<string, string>();
  if (profIds.length) {
    const pr = await fetchAllIn<{ id: string; name: string | null }>(profIds, (chunk) => sb.from("profiles").select("id, name").in("id", chunk).order("id") as never);
    for (const p of pr.data) names.set(String(p.id), String(p.name ?? "?"));
  }
  const evByProf = groupBy(events, (e) => e.profileId);
  const playersOut: XpProbePlayer[] = sumXp(events).map((tot) => {
    const byT = groupBy(evByProf.get(tot.profileId) ?? [], (e) => String(e.tournamentId ?? "solo"));
    const list = Array.from(byT.entries()).map(([tid, evs]) => {
      const t = tid === "solo" ? null : tById.get(tid);
      const byKind: Partial<Record<XpKind, number>> = {};
      const notesBy: Partial<Record<XpKind, string[]>> = {};
      for (const e of evs) {
        byKind[e.kind] = (byKind[e.kind] ?? 0) + e.xp;
        if (e.note) (notesBy[e.kind] ??= []).push(e.note);
      }
      return {
        id: tid === "solo" ? null : tid,
        name: tid === "solo" ? "🕹️ Single Play / Arcade / Abenteuer" : t?.name ?? t?.code ?? "Turnier",
        code: tid === "solo" ? null : t?.code ?? null,
        format: tid === "solo" ? null : t?.format ?? null,
        solo: tid === "solo" || !t || isSolo(t),
        notes: notesBy,
        at: tid === "solo" ? evs.reduce<string | null>((mx, e) => (e.at && (!mx || e.at > mx) ? e.at : mx), null) : t?.created_at ?? null,
        xp: evs.reduce((s, e) => s + e.xp, 0),
        byKind,
      };
    });
    list.sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")));
    return { profileId: tot.profileId, name: names.get(tot.profileId) ?? "?", total: tot.total, byKind: tot.byKind, count: tot.count, tournaments: list };
  });

  return {
    players: playersOut,
    meta: { tournaments: normalDone.length, feedSince, tipTournaments, finaleGames: finaleGames.length, ms: Date.now() - t0, notes },
  };
}
