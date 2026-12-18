// ⭐ XP-Buchungen (nur Server) – Tabelle xp_bookings (supabase_xp.sql).
// Prinzip wie Elo: je Turnier werden die XP gebucht; ein Turnier ersetzt beim erneuten Beenden nur SEINE Buchungen,
// beim Löschen des Turniers verschwinden sie (on delete cascade).
// Single Play / Arcade / Abenteuer werden NICHT gebucht, sondern immer frisch gezählt (loadSoloXp).

import type { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllIn, fetchAllRows } from "@/lib/supabaseChunks";
import { isExcludedProfile, loadStatsExclusions } from "@/lib/statsExclusions";
import { computeTournamentXp } from "@/lib/xpTournamentServer";
import { computeXpProbe } from "@/lib/xpProbeServer";
import { XP_FEED, feedRowXp, soloEvents, type XpKind, type XpSoloGame } from "@/lib/xpRules";

type Sb = ReturnType<typeof supabaseAdmin>;

export const XP_SQL_HINT = "XP-Speicher fehlt noch – bitte supabase_xp.sql im Supabase SQL-Editor ausführen.";
export const isXpTableMissing = (msg: string) => /xp_bookings|does not exist|schema cache/i.test(msg);

export type XpBookingRow = {
  tournament_id: string;
  profile_id: string;
  kind: string;
  xp: number;
  n: number;
  note: string | null;
  source: "finish" | "rebuild";
};

/** aus Summen je Art + Einzel-Notizen die Buchungszeilen bauen (je Profil + Art eine Zeile) */
export function bookingRowsOf(
  tournamentId: string,
  list: readonly { profileId: string; byKind: Partial<Record<XpKind, number>>; notes?: Partial<Record<XpKind, string[]>> }[],
  source: XpBookingRow["source"]
): XpBookingRow[] {
  const out: XpBookingRow[] = [];
  for (const p of list) {
    for (const [kind, xp] of Object.entries(p.byKind) as [XpKind, number][]) {
      if (!xp) continue;
      const notes = p.notes?.[kind] ?? [];
      out.push({
        tournament_id: tournamentId,
        profile_id: p.profileId,
        kind,
        xp: Math.round(xp),
        n: Math.max(1, notes.length),
        note: notes.length === 0 ? null : notes.length <= 3 ? notes.join(" · ").slice(0, 300) : `${notes.length}×`,
        source,
      });
    }
  }
  return out;
}

async function insertChunks(sb: Sb, rows: readonly XpBookingRow[]): Promise<string | null> {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb.from("xp_bookings").insert(rows.slice(i, i + 500) as never);
    if (error) return error.message;
  }
  return null;
}

export type BookResult = { ok: true; rows: number; total: number } | { ok: false; error: string; missingTable: boolean };

/** XP EINES beendeten Turniers buchen (ersetzt dessen alte Buchungen). Abenteuer/Arcade → nichts. */
export async function bookTournamentXp(sb: Sb, tournamentId: string): Promise<BookResult> {
  try {
    const res = await computeTournamentXp(sb, { id: tournamentId });
    if (!res) return { ok: false, error: "Turnier nicht gefunden", missingTable: false };
    if (res.solo) return { ok: true, rows: 0, total: 0 };
    const rows = bookingRowsOf(tournamentId, res.rows, "finish");
    const del = await sb.from("xp_bookings").delete().eq("tournament_id", tournamentId);
    if (del.error) return { ok: false, error: del.error.message, missingTable: isXpTableMissing(del.error.message) };
    const err = await insertChunks(sb, rows);
    if (err) return { ok: false, error: err, missingTable: isXpTableMissing(err) };
    return { ok: true, rows: rows.length, total: rows.reduce((s, r) => s + r.xp, 0) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: msg, missingTable: isXpTableMissing(msg) };
  }
}

/** gebuchte XP je Profil (ohne ein bestimmtes Turnier, z. B. das laufende) */
export async function loadBookedTotals(
  sb: Sb,
  profileIds: readonly string[] | null,
  opts: { excludeTournamentId?: string } = {}
): Promise<{ totals: Map<string, number>; perTournament: Map<string, Map<string, number>>; missingTable: boolean }> {
  type Row = { profile_id: string; tournament_id: string; xp: number };
  const res = profileIds
    ? await fetchAllIn<Row>(profileIds as string[], (chunk) =>
        sb.from("xp_bookings").select("profile_id, tournament_id, xp").in("profile_id", chunk).order("id") as never
      )
    : await fetchAllRows<Row>(() => sb.from("xp_bookings").select("profile_id, tournament_id, xp").order("id") as never);
  const totals = new Map<string, number>();
  const perTournament = new Map<string, Map<string, number>>();
  if (res.error) return { totals, perTournament, missingTable: isXpTableMissing(res.error.message) };
  for (const r of res.data) {
    const tid = String(r.tournament_id);
    if (opts.excludeTournamentId && tid === opts.excludeTournamentId) continue;
    const prof = String(r.profile_id);
    totals.set(prof, (totals.get(prof) ?? 0) + Number(r.xp || 0));
    const m = perTournament.get(prof) ?? new Map<string, number>();
    m.set(tid, (m.get(tid) ?? 0) + Number(r.xp || 0));
    perTournament.set(prof, m);
  }
  return { totals, perTournament, missingTable: false };
}

/**
 * 🕹️ XP aus Single Play / Arcade / Abenteuer – immer frisch gezählt (gleiche Regeln wie die Probe-Rechnung):
 * +2 je Spiel (max. 20 am Tag) + Highscore-Meldungen dieser Spiele.
 */
export async function loadSoloXp(sb: Sb, profileIds: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const ids = Array.from(new Set(profileIds.filter(Boolean)));
  if (!ids.length) return out;
  const ex = await loadStatsExclusions(sb);
  const humans = ids.filter((id) => !isExcludedProfile(ex, id));
  if (!humans.length) return out;

  const games: XpSoloGame[] = [];
  const feedXp: { profileId: string; xp: number }[] = [];

  // Abenteuer/Arcade-Turniere der Spieler
  const pl = await fetchAllIn<{ id: string; tournament_id: string; profile_id: string }>(humans, (chunk) =>
    sb.from("players").select("id, tournament_id, profile_id").in("profile_id", chunk).order("id") as never
  );
  const tIds = Array.from(new Set(pl.data.map((p) => String(p.tournament_id))));
  let soloT = new Map<string, { created_at: string | null }>();
  if (tIds.length) {
    let tr = await fetchAllIn<{ id: string; created_at: string | null; adventure_run_id?: string | null; arcade_mode?: boolean | null }>(tIds, (chunk) =>
      sb.from("tournaments").select("id, created_at, adventure_run_id, arcade_mode").in("id", chunk).order("id") as never
    );
    if (tr.error)
      tr = await fetchAllIn(tIds, (chunk) => sb.from("tournaments").select("id, created_at, adventure_run_id").in("id", chunk).order("id") as never);
    soloT = new Map(tr.data.filter((t) => t.adventure_run_id || t.arcade_mode).map((t) => [String(t.id), { created_at: t.created_at }]));
  }
  const soloPlayers = pl.data.filter((p) => soloT.has(String(p.tournament_id)));
  const profOfPlayer = new Map(soloPlayers.map((p) => [String(p.id), String(p.profile_id)]));
  if (soloPlayers.length) {
    const mp = await fetchAllIn<{ match_id: string; player_id: string; score: number | string | null; absent?: boolean | null }>(
      soloPlayers.map((p) => String(p.id)),
      (chunk) => sb.from("match_players").select("match_id, player_id, score, absent").in("player_id", chunk).order("match_id") as never
    );
    const played = mp.data.filter((x) => !x.absent && x.score != null && x.score !== "");
    const ma = await fetchAllIn<{ id: string; round_id: string }>(
      played.map((x) => String(x.match_id)),
      (chunk) => sb.from("matches").select("id, round_id").in("id", chunk).order("id") as never
    );
    const roundOf = new Map(ma.data.map((m) => [String(m.id), String(m.round_id)]));
    const rd = await fetchAllIn<{ id: string; tournament_id: string; created_at: string | null }>(
      Array.from(new Set(ma.data.map((m) => String(m.round_id)))),
      (chunk) => sb.from("rounds").select("id, tournament_id, created_at").in("id", chunk).order("id") as never
    );
    const roundInfo = new Map(rd.data.map((r) => [String(r.id), r]));
    for (const x of played) {
      const prof = profOfPlayer.get(String(x.player_id));
      const r = roundInfo.get(roundOf.get(String(x.match_id)) ?? "");
      if (!prof || !r) continue;
      games.push({ profileId: prof, at: r.created_at ?? soloT.get(String(r.tournament_id))?.created_at ?? null, tournamentId: String(r.tournament_id) });
    }
    // Highscore-Meldungen in Abenteuer/Arcade („ein echter Score ist ein echter Score“)
    const feed = await fetchAllIn<{ kind: string; player_ids: string[] | null; data: Record<string, unknown> | null }>(
      Array.from(new Set(soloPlayers.map((p) => String(p.tournament_id)))),
      (chunk) => sb.from("tournament_feed").select("id, kind, player_ids, data").in("tournament_id", chunk).in("kind", Object.keys(XP_FEED)).order("id") as never
    );
    for (const f of feed.data)
      for (const r of feedRowXp(f)) {
        const prof = profOfPlayer.get(r.playerId);
        if (prof) feedXp.push({ profileId: prof, xp: r.xp });
      }
  }

  // Single Play
  const sp = await fetchAllIn<{ profile_id: string; status: string | null; finished_at: string | null }>(humans, (chunk) =>
    sb.from("single_play_runs").select("id, profile_id, status, finished_at").in("profile_id", chunk).order("id") as never
  );
  for (const r of sp.data) {
    if (!r.finished_at) continue;
    if (r.status && !/finish|done|complete/i.test(r.status)) continue;
    games.push({ profileId: String(r.profile_id), at: r.finished_at, tournamentId: null });
  }

  for (const e of soloEvents(games)) out.set(e.profileId, (out.get(e.profileId) ?? 0) + e.xp);
  for (const e of feedXp) out.set(e.profileId, (out.get(e.profileId) ?? 0) + e.xp);
  return out;
}

/** XP gesamt je Profil = gebucht + Single Play/Arcade/Abenteuer */
export async function loadXpTotals(
  sb: Sb,
  profileIds: readonly string[],
  opts: { excludeTournamentId?: string } = {}
): Promise<{ totals: Map<string, number>; missingTable: boolean }> {
  const [booked, solo] = await Promise.all([loadBookedTotals(sb, profileIds, opts), loadSoloXp(sb, profileIds).catch(() => new Map<string, number>())]);
  const totals = new Map<string, number>();
  for (const id of profileIds) totals.set(id, (booked.totals.get(id) ?? 0) + (solo.get(id) ?? 0));
  return { totals, missingTable: booked.missingTable };
}

// ── „XP von Anfang an neu rechnen“ ─────────────────────────────────────────

export type XpRebuildPlayer = { profileId: string; name: string; stored: number; computed: number; diff: number; tournamentsDiff: number };
export type XpRebuildResult = {
  applied: boolean;
  missingTable: boolean;
  players: XpRebuildPlayer[];
  storedTotal: number;
  computedTotal: number;
  rows: number;
  ms: number;
};

/** vergleicht gespeicherte Buchungen mit der Nachrechnung; apply → alle Buchungen durch die nachgerechneten ersetzen */
export async function rebuildXp(sb: Sb, apply: boolean): Promise<XpRebuildResult> {
  const t0 = Date.now();
  const probe = await computeXpProbe(sb);
  const rows: XpBookingRow[] = [];
  const computedPer = new Map<string, Map<string, number>>();
  for (const p of probe.players) {
    const m = new Map<string, number>();
    for (const t of p.tournaments) {
      if (!t.id || t.solo) continue;
      m.set(t.id, t.xp);
      rows.push(...bookingRowsOf(t.id, [{ profileId: p.profileId, byKind: t.byKind, notes: t.notes }], "rebuild"));
    }
    computedPer.set(p.profileId, m);
  }
  const stored = await loadBookedTotals(sb, null);
  const names = new Map(probe.players.map((p) => [p.profileId, p.name]));
  const profs = Array.from(new Set([...Array.from(computedPer.keys()), ...Array.from(stored.perTournament.keys())]));
  const players: XpRebuildPlayer[] = profs.map((id) => {
    const c = computedPer.get(id) ?? new Map<string, number>();
    const s = stored.perTournament.get(id) ?? new Map<string, number>();
    const tids = new Set([...Array.from(c.keys()), ...Array.from(s.keys())]);
    let tournamentsDiff = 0;
    for (const tid of Array.from(tids)) if ((c.get(tid) ?? 0) !== (s.get(tid) ?? 0)) tournamentsDiff++;
    const computed = Array.from(c.values()).reduce((a, b) => a + b, 0);
    const st = stored.totals.get(id) ?? 0;
    return { profileId: id, name: names.get(id) ?? "?", stored: st, computed, diff: computed - st, tournamentsDiff };
  });
  // Namen für Profile, die nur gespeichert sind
  const noName = players.filter((p) => p.name === "?").map((p) => p.profileId);
  if (noName.length) {
    const pr = await fetchAllIn<{ id: string; name: string | null }>(noName, (chunk) => sb.from("profiles").select("id, name").in("id", chunk).order("id") as never);
    const nm = new Map(pr.data.map((p) => [String(p.id), String(p.name ?? "?")]));
    for (const p of players) if (p.name === "?") p.name = nm.get(p.profileId) ?? "?";
  }
  players.sort((a, b) => b.computed - a.computed || a.name.localeCompare(b.name));

  let applied = false;
  if (apply && !stored.missingTable) {
    const del = await sb.from("xp_bookings").delete().gte("id", 0);
    if (del.error) throw new Error(del.error.message);
    const err = await insertChunks(sb, rows);
    if (err) throw new Error(`Buchen fehlgeschlagen: ${err} – bitte noch einmal „übernehmen“ drücken.`);
    applied = true;
  }
  return {
    applied,
    missingTable: stored.missingTable,
    players,
    storedTotal: players.reduce((s, p) => s + p.stored, 0),
    computedTotal: players.reduce((s, p) => s + p.computed, 0),
    rows: rows.length,
    ms: Date.now() - t0,
  };
}
