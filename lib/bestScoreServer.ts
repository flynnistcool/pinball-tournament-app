// 🏆 Best-Score: Server-Teil (Laden + Aktionen), genutzt von /api/best-score/* (Admin) und später der Handy-Seite.
// Regeln stehen in lib/bestScore.ts (canStartReason/canQueueReason), damit Oberfläche und Server gleich prüfen.

import type { supabaseAdmin } from "@/lib/supabaseServer";
import {
  BEST_SCORE_FORMAT,
  bestFromGames,
  canQueueReason,
  canStartReason,
  placesFromScores,
  playingAt,
  type BsGame,
  type BsQueueEntry,
  type BsState,
} from "@/lib/bestScore";

type Sb = ReturnType<typeof supabaseAdmin>;

export type BsLoaded = BsState & {
  tournamentId: string;
  /** matchId → machine_id */
  machineOf: Record<string, string | null>;
  /** Spieler des Turniers (aktive) */
  playerIds: string[];
};

export type BsResult<T> = { ok: true; data: T } | { ok: false; error: string; status: number };

const SQL_HINT = " (SQL supabase_best_score.sql noch nicht ausgeführt?)";

export async function loadBestScore(sb: Sb, code: string): Promise<BsResult<BsLoaded>> {
  const { data: t, error } = await sb.from("tournaments").select("id, format, status").eq("code", code).maybeSingle();
  if (error) return { ok: false, error: error.message, status: 500 };
  if (!t) return { ok: false, error: "Turnier nicht gefunden", status: 404 };
  const tr = t as { id: string; format: string | null; status: string | null };
  if (tr.format !== BEST_SCORE_FORMAT) return { ok: false, error: "Nur bei Best-Score", status: 400 };

  const { data: st, error: stErr } = await sb
    .from("tournaments")
    .select("bs_attempts_per_machine, bs_attempts_total, bs_end_at")
    .eq("id", tr.id)
    .maybeSingle();
  if (stErr) return { ok: false, error: stErr.message + SQL_HINT, status: 500 };
  const s = (st ?? {}) as { bs_attempts_per_machine: number | null; bs_attempts_total: number | null; bs_end_at: string | null };

  const { data: rounds } = await sb.from("rounds").select("id").eq("tournament_id", tr.id);
  const roundIds = ((rounds ?? []) as { id: string }[]).map((r) => String(r.id));
  const { data: matches, error: mErr } = roundIds.length
    ? await sb.from("matches").select("id, machine_id, bs_locked").in("round_id", roundIds)
    : { data: [] as { id: string; machine_id: string | null; bs_locked: boolean | null }[], error: null };
  if (mErr) return { ok: false, error: mErr.message + SQL_HINT, status: 500 };
  const ms = (matches ?? []) as { id: string; machine_id: string | null; bs_locked: boolean | null }[];

  const [{ data: games, error: gErr }, { data: queue, error: qErr }, { data: players }] = await Promise.all([
    sb
      .from("best_score_games")
      .select("id, match_id, player_id, status, score, started_at, finished_at")
      .eq("tournament_id", tr.id)
      .order("started_at")
      .limit(5000),
    sb.from("best_score_queue").select("id, match_id, player_id, created_at").eq("tournament_id", tr.id).order("created_at"),
    sb.from("players").select("id, active").eq("tournament_id", tr.id),
  ]);
  if (gErr) return { ok: false, error: gErr.message + SQL_HINT, status: 500 };
  if (qErr) return { ok: false, error: qErr.message + SQL_HINT, status: 500 };

  return {
    ok: true,
    data: {
      tournamentId: tr.id,
      finished: tr.status === "finished",
      settings: {
        attemptsPerMachine: s.bs_attempts_per_machine ?? null,
        attemptsTotal: s.bs_attempts_total ?? null,
        endAt: s.bs_end_at ?? null,
      },
      machines: ms.map((m) => ({ id: String(m.id), locked: m.bs_locked === true })),
      machineOf: Object.fromEntries(ms.map((m) => [String(m.id), m.machine_id ? String(m.machine_id) : null])),
      games: ((games ?? []) as BsGame[]).map((g) => ({ ...g, score: g.score == null ? null : Number(g.score) })),
      queue: (queue ?? []) as BsQueueEntry[],
      playerIds: ((players ?? []) as { id: string; active: boolean | null }[])
        .filter((p) => p.active !== false)
        .map((p) => String(p.id)),
    },
  };
}

/** Bestwert eines Spielers an einem Flipper ins Match schreiben + Plätze an diesem Flipper neu vergeben */
export async function syncMatchBest(sb: Sb, matchId: string, games: readonly BsGame[]): Promise<string | null> {
  const best = bestFromGames(games, matchId);
  const { data: rows, error } = await sb.from("match_players").select("player_id, score, position").eq("match_id", matchId);
  if (error) return error.message;
  const list = (rows ?? []) as { player_id: string; score: number | null; position: number | null }[];
  const places = placesFromScores(list.map((r) => ({ player_id: String(r.player_id), score: best.get(String(r.player_id)) ?? null })));
  for (const r of list) {
    const pid = String(r.player_id);
    const score = best.has(pid) ? (best.get(pid) as number) : null;
    const position = places.get(pid) ?? null;
    if ((r.score == null ? null : Number(r.score)) === score && (r.position ?? null) === position) continue;
    const { error: uErr } = await sb.from("match_players").update({ score, position }).eq("match_id", matchId).eq("player_id", pid);
    if (uErr) return uErr.message;
  }
  return null;
}

export type BsAction =
  | { action: "queue"; matchId: string; playerId: string }
  | { action: "unqueue"; matchId: string; playerId: string }
  | { action: "start"; matchId: string; playerId: string }
  | { action: "score"; matchId: string; score: number }
  | { action: "abort"; matchId: string }
  | { action: "lock"; matchId: string; locked: boolean }
  | { action: "fixGame"; gameId: string; score: number | null }
  | { action: "deleteGame"; gameId: string }
  /** ⏰ verlängern: ab alter Endzeit, ist sie schon vorbei ab jetzt */
  | { action: "extend"; minutes: number }
  /** ⏰ neue Endzeit setzen (null = ohne Endzeit) */
  | { action: "setEnd"; endAt: string | null };

/** Aktion prüfen + ausführen. Gibt eine kurze Meldung zurück. */
export async function applyBestScoreAction(sb: Sb, st: BsLoaded, a: BsAction): Promise<BsResult<{ message: string }>> {
  const now = Date.now();
  const inT = (pid: string) => st.playerIds.includes(String(pid));
  const fail = (error: string, status = 400): BsResult<{ message: string }> => ({ ok: false, error, status });
  const ok = (message: string): BsResult<{ message: string }> => ({ ok: true, data: { message } });

  switch (a.action) {
    case "queue": {
      if (!inT(a.playerId)) return fail("Spieler ist nicht (aktiv) im Turnier");
      await ensureBestScoreRows(sb, st); // 👤 später hinzugefügt → erst in die Wertung eintragen
      const why = canQueueReason(st, a.playerId, a.matchId, now);
      if (why) return fail(why);
      // Man steht immer nur an EINEM Flipper an → an anderen Flippern austragen
      await sb.from("best_score_queue").delete().eq("tournament_id", st.tournamentId).eq("player_id", a.playerId);
      const { error } = await sb
        .from("best_score_queue")
        .insert({ tournament_id: st.tournamentId, match_id: a.matchId, player_id: a.playerId });
      if (error) return fail(error.message, 500);
      return ok("angestellt");
    }
    case "unqueue": {
      const { error } = await sb.from("best_score_queue").delete().eq("match_id", a.matchId).eq("player_id", a.playerId);
      if (error) return fail(error.message, 500);
      return ok("ausgetragen");
    }
    case "start": {
      if (!inT(a.playerId)) return fail("Spieler ist nicht (aktiv) im Turnier");
      await ensureBestScoreRows(sb, st); // 👤 später hinzugefügt → erst in die Wertung eintragen
      const why = canStartReason(st, a.playerId, a.matchId, now);
      if (why) return fail(why);
      const { error } = await sb
        .from("best_score_games")
        .insert({ tournament_id: st.tournamentId, match_id: a.matchId, player_id: a.playerId, status: "playing" });
      if (error) return fail(error.message, 500);
      // aus allen Warteschlangen raus (er spielt jetzt)
      await sb.from("best_score_queue").delete().eq("tournament_id", st.tournamentId).eq("player_id", a.playerId);
      return ok("Spiel gestartet");
    }
    case "score": {
      const g = playingAt(st.games, a.matchId);
      if (!g) return fail("An diesem Flipper läuft gerade kein Spiel");
      if (!Number.isFinite(a.score) || a.score < 0) return fail("Ungültiger Score");
      const finishedAt = new Date().toISOString();
      const { error } = await sb
        .from("best_score_games")
        .update({ status: "done", score: Math.round(a.score), finished_at: finishedAt })
        .eq("id", g.id);
      if (error) return fail(error.message, 500);
      const games = st.games.map((x) => (x.id === g.id ? { ...x, status: "done", score: Math.round(a.score), finished_at: finishedAt } : x));
      const sErr = await syncMatchBest(sb, a.matchId, games);
      if (sErr) return fail(sErr, 500);
      const before = bestFromGames(st.games, a.matchId).get(String(g.player_id));
      return ok(before == null || a.score > before ? "🎉 neuer Bestwert" : "Score gespeichert");
    }
    case "abort": {
      const g = playingAt(st.games, a.matchId);
      if (!g) return fail("An diesem Flipper läuft gerade kein Spiel");
      const { error } = await sb
        .from("best_score_games")
        .update({ status: "aborted", finished_at: new Date().toISOString() })
        .eq("id", g.id);
      if (error) return fail(error.message, 500);
      return ok("abgebrochen (zählt als Versuch)");
    }
    case "lock": {
      if (!st.machines.some((m) => m.id === a.matchId)) return fail("Flipper gehört nicht zum Turnier");
      const { error } = await sb.from("matches").update({ bs_locked: a.locked }).eq("id", a.matchId);
      if (error) return fail(error.message + SQL_HINT, 500);
      if (a.locked) await sb.from("best_score_queue").delete().eq("match_id", a.matchId); // Wartende raus
      return ok(a.locked ? "🔧 Flipper gesperrt" : "Flipper wieder frei");
    }
    case "extend":
    case "setEnd": {
      let endAt: string | null;
      if (a.action === "extend") {
        if (!Number.isFinite(a.minutes) || a.minutes < 1 || a.minutes > 600) return fail("Ungültige Minuten");
        const oldEnd = st.settings.endAt ? new Date(st.settings.endAt).getTime() : now;
        endAt = new Date(Math.max(oldEnd, now) + Math.round(a.minutes) * 60000).toISOString();
      } else {
        endAt = a.endAt;
        if (endAt != null && !Number.isFinite(new Date(endAt).getTime())) return fail("Ungültige Uhrzeit");
      }
      const { error } = await sb.from("tournaments").update({ bs_end_at: endAt }).eq("id", st.tournamentId);
      if (error) return fail(error.message + SQL_HINT, 500);
      if (!endAt) return ok("∞ ohne Endzeit – es läuft, bis das Turnier beendet wird");
      const t = new Date(endAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
      return ok(`⏰ ${a.action === "extend" ? "verlängert" : "Endzeit"} bis ${t} Uhr`);
    }
    case "fixGame":
    case "deleteGame": {
      const g = st.games.find((x) => x.id === a.gameId);
      if (!g) return fail("Spiel nicht gefunden", 404);
      let games: BsGame[];
      if (a.action === "deleteGame") {
        const { error } = await sb.from("best_score_games").delete().eq("id", g.id);
        if (error) return fail(error.message, 500);
        games = st.games.filter((x) => x.id !== g.id);
      } else {
        const score = a.score == null ? null : Math.round(a.score);
        if (score != null && (!Number.isFinite(score) || score < 0)) return fail("Ungültiger Score");
        const patch =
          score == null
            ? { status: "aborted", score: null, finished_at: g.finished_at ?? new Date().toISOString() }
            : { status: "done", score, finished_at: g.finished_at ?? new Date().toISOString() };
        const { error } = await sb.from("best_score_games").update(patch).eq("id", g.id);
        if (error) return fail(error.message, 500);
        games = st.games.map((x) => (x.id === g.id ? { ...x, ...patch } : x));
      }
      const sErr = await syncMatchBest(sb, g.match_id, games);
      if (sErr) return fail(sErr, 500);
      return ok(a.action === "deleteGame" ? "Spiel gelöscht" : "Spiel korrigiert");
    }
  }
}

/**
 * 👤 Später hinzugefügte Spieler (Nutzer 2026-12-02): bei ALLEN Flippern in die Wertung eintragen
 * (match_players ohne Score) + Elo-Startwert anlegen. Ohne diese Zeilen hätten ihre Bestwerte keinen Platz/Punkte.
 * Läuft bei jedem Admin-Abruf und vor Anstellen/Start – fügt nur ein, was fehlt. Gibt die Anzahl neuer Zeilen zurück.
 */
export async function ensureBestScoreRows(sb: Sb, st: BsLoaded): Promise<number> {
  if (st.finished || !st.machines.length || !st.playerIds.length) return 0;
  const matchIds = st.machines.map((m) => m.id);
  const { data: rows, error } = await sb.from("match_players").select("match_id, player_id, start_position").in("match_id", matchIds);
  if (error) return 0;
  const list = (rows ?? []) as { match_id: string; player_id: string; start_position: number | null }[];
  const have = new Set(list.map((r) => `${r.match_id}|${r.player_id}`));
  const inserts: { match_id: string; player_id: string; position: null; start_position: number; team: null }[] = [];
  const newPlayers = new Set<string>();
  for (const mid of matchIds) {
    let maxSp = list.filter((r) => String(r.match_id) === mid).reduce((m, r) => Math.max(m, Number(r.start_position ?? 0)), 0);
    for (const pid of st.playerIds) {
      if (have.has(`${mid}|${pid}`)) continue;
      maxSp += 1;
      inserts.push({ match_id: mid, player_id: pid, position: null, start_position: maxSp, team: null });
      newPlayers.add(pid);
    }
  }
  if (!inserts.length) return 0;
  const { error: insErr } = await sb.from("match_players").insert(inserts);
  if (insErr) return 0; // z. B. zwei Geräte gleichzeitig – beim nächsten Abruf klappt es

  // Elo-Startwert für die Neuen (sonst bricht recalc-elo beim Beenden ab)
  const { data: pl } = await sb.from("players").select("id, profile_id").in("id", Array.from(newPlayers));
  const profileIds = ((pl ?? []) as { id: string; profile_id: string | null }[]).map((p) => p.profile_id).filter((x): x is string => !!x);
  if (profileIds.length) {
    const { data: trHave } = await sb.from("tournament_ratings").select("profile_id").eq("tournament_id", st.tournamentId).in("profile_id", profileIds);
    const has = new Set(((trHave ?? []) as { profile_id: string }[]).map((x) => String(x.profile_id)));
    const missing = profileIds.filter((id) => !has.has(id));
    if (missing.length) {
      const { data: profs } = await sb.from("profiles").select("id, rating, provisional_matches, matches_played").in("id", missing);
      const trRows = ((profs ?? []) as { id: string; rating: number | null; provisional_matches: number | null; matches_played: number | null }[]).map((p) => ({
        tournament_id: st.tournamentId,
        profile_id: p.id,
        rating_before: p.rating,
        provisional_before: p.provisional_matches,
        matches_before: p.matches_played,
      }));
      if (trRows.length) await sb.from("tournament_ratings").insert(trRows);
    }
  }
  return inserts.length;
}
