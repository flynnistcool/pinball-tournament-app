// ⚔️ Gegner-Duell-Hinweise für ein Turnier (öffentlich: TV + Handy + Admin).
// GET ?code=XXXX → { ok, insights: { "playerIdA|playerIdB": RivalryInsight }, pairs: { "…|…": PairState } }
// Rechnung: lib/rivals.ts (Duelle) + lib/rivalryInsights.ts (Hinweis je Paar).
// Teuer ist nur das Laden der Spielhistorie → Clients holen das nur EINMAL pro Runde,
// zusätzlich 60 s Zwischenspeicher hier (pro Server-Instanz).

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllIn, fetchAllRows } from "@/lib/supabaseChunks";
import { loadStatsExclusions } from "@/lib/statsExclusions";
import { computeRivalStats, pairMachineStats, type PairMachineStat, type RivalRow, type RivalStat } from "@/lib/rivals";
import { machineKey } from "@/lib/machineStats";
import { FINALE_FORMAT, finaleDuelGroups, finaleGamesOfProfiles, loadFinaleGames } from "@/lib/finaleGamesServer";
import { buildInsights, buildPairStates, type PairState, type RivalryInsight } from "@/lib/rivalryInsights";
import { findDefenders, liveMachineSig, type DefenderCurrent } from "@/lib/titleDefender";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });

const CACHE_MS = 60_000;
type PairMachine = Record<string, Record<string, PairMachineStat>>;
/** 🛡️ laufendes Match → Titelverteidiger (players.id dieses Turniers) */
type Defenders = Record<string, { playerId: string; at: string | null; machineId: string | null }>;
/** 🏅 laufendes Match → Sieger des letzten Aufeinandertreffens (anderes Match als der Titelverteidiger) */
type LastWinners = Record<
  string,
  { playerId: string; at: string | null; machineId: string | null; machine: string | null; same: boolean }
>;
const cache = new Map<
  string,
  {
    at: number;
    key: string;
    insights: Record<string, RivalryInsight>;
    pairs: Record<string, PairState>;
    pairMachine: PairMachine;
    defenders: Defenders;
    lastWinners: LastWinners;
    defendersSig: string | null;
  }
>();

type MpRow = {
  match_id: string;
  position: number | null;
  team: unknown;
  players: { profile_id: string | null } | null;
  matches: {
    created_at: string | null;
    rounds: { format: string | null; tournament_id: string | null; tournaments: { format: string | null } | null } | null;
  } | null;
};

export async function GET(req: Request) {
  const code = (new URL(req.url).searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) return fail("code fehlt", 400);

  const sb = supabaseAdmin();
  const { data: t, error: tErr } = await sb.from("tournaments").select("id, format, location_id").eq("code", code).maybeSingle();
  if (tErr) return fail(`Turnier laden fehlgeschlagen: ${tErr.message}`, 500);
  if (!t) return fail("Turnier nicht gefunden", 404);

  // DYP: Teams → keine Duell-Hinweise
  if (String(t.format ?? "") === "dyp_round_robin") return NextResponse.json({ ok: true, insights: {}, pairs: {} }, { headers: NO_STORE });

  // Spieler dieses Turniers (ohne 🤖 Bots – Testprofile bekommen Duell-Hinweise, zählen aber in keiner Statistik)
  const ex = await loadStatsExclusions(sb);
  const { data: tPlayers, error: pErr } = await sb.from("players").select("id, profile_id").eq("tournament_id", t.id);
  if (pErr) return fail(`Spieler laden fehlgeschlagen: ${pErr.message}`, 500);
  const players = (tPlayers ?? [])
    .filter((p) => p.profile_id && !ex.botProfileIds.has(String(p.profile_id)))
    .map((p) => ({ playerId: String(p.id), profileId: String(p.profile_id) }));
  if (players.length < 2) return NextResponse.json({ ok: true, insights: {}, pairs: {} }, { headers: NO_STORE });

  // 🛡️ laufende Matches dieses Turniers (Besetzung + Flipper) – für Titelverteidiger + Zwischenspeicher
  const current = await loadCurrentMatches(sb, String(t.id), String(t.format ?? ""), tPlayers ?? []).catch(() => null);

  // Zwischenspeicher: gleiche Spieler + gleiche Zahl gewerteter Matches + gleiche Flipper der laufenden Matches
  const { count: placed } = await sb
    .from("match_players")
    .select("match_id, players!inner(tournament_id)", { count: "exact", head: true })
    .eq("players.tournament_id", t.id)
    .not("position", "is", null);
  const key = `${players.map((p) => p.playerId).sort().join(",")}#${placed ?? "?"}#${current?.sig ?? "?"}`;
  const hit = cache.get(code);
  if (hit && hit.key === key && Date.now() - hit.at < CACHE_MS) {
    return NextResponse.json(
      { ok: true, insights: hit.insights, pairs: hit.pairs, pairMachine: hit.pairMachine, defenders: hit.defenders, lastWinners: hit.lastWinners, defendersSig: hit.defendersSig, cached: true },
      { headers: NO_STORE }
    );
  }

  const profileIds = Array.from(new Set(players.map((p) => p.profileId)));

  // 1) alle Turnier-Teilnahmen dieser Profile (über alle Turniere)
  const { data: allPlayers, error: apErr } = await fetchAllIn<{ id: string }>(profileIds, (chunk) =>
    sb.from("players").select("id").in("profile_id", chunk).order("id")
  );
  if (apErr) return fail(`Spielhistorie laden fehlgeschlagen: ${apErr.message}`, 500);

  // 2) deren Matches mit Platz
  const { data: myMps, error: mErr } = await fetchAllIn<{ match_id: string }>(
    allPlayers.map((p) => String(p.id)),
    (chunk) =>
      sb
        .from("match_players")
        .select("match_id")
        .in("player_id", chunk)
        .not("position", "is", null)
        .order("match_id")
        .order("player_id")
  );
  if (mErr) return fail(`Matches laden fehlgeschlagen: ${mErr.message}`, 500);
  const matchIds = Array.from(new Set(myMps.map((r) => String(r.match_id))));

  // 3) alle Teilnehmer dieser Matches
  const { data: allMps, error: aErr } = await fetchAllIn<MpRow>(matchIds, (chunk) =>
    sb
      .from("match_players")
      .select(
        "match_id, position, team, players!inner(profile_id), matches!inner(created_at, rounds!inner(format, tournament_id, tournaments!inner(format)))"
      )
      .in("match_id", chunk)
      .order("match_id")
      .order("player_id") as any
  );
  if (aErr) return fail(`Duelle laden fehlgeschlagen: ${aErr.message}`, 500);

  const rows: RivalRow[] = allMps.map((r) => ({
    match_id: String(r.match_id),
    profile_id: r.players?.profile_id ? String(r.players.profile_id) : null,
    position: typeof r.position === "number" ? r.position : null,
    team: r.team,
    format: r.matches?.rounds?.format || r.matches?.rounds?.tournaments?.format || null,
    at: r.matches?.created_at ?? null,
    tournamentId: r.matches?.rounds?.tournament_id ?? null,
  }));

  // 🏆 Finale-Spiele beendeter Turniere zählen mit (wie Matchplay ohne Extraball, ohne Bots/Platzhalter)
  const finale = finaleGamesOfProfiles(await loadFinaleGames(sb, {}, ex), profileIds);
  //    „nur Sieger bekannt“ → je Verlierer ein Duell (Verlierer untereinander zählen nicht)
  for (const g of finale)
    for (const grp of finaleDuelGroups(g))
      for (const p of grp.players)
        rows.push({ match_id: grp.matchId, profile_id: p.profileId, position: p.position, team: null, format: FINALE_FORMAT, at: g.at, tournamentId: g.tournamentId });

  const statsByProfile = new Map<string, RivalStat[]>();
  for (const prof of profileIds) statsByProfile.set(prof, computeRivalStats(prof, rows, ex.excludedProfileIds));

  const insights = buildInsights(players, statsByProfile);
  const pairs = buildPairStates(players, statsByProfile);
  // ⚔️ Bilanz je Paar an jedem Flipper DIESER Location (Admin: aufgeklappter Spieler) – Fehler → leer
  const locationId = t.location_id ? String(t.location_id) : null;
  const mk = await loadMatchMachineKeys(sb, locationId, matchIds).catch(() => null);
  if (mk)
    for (const g of finale)
      for (const grp of finaleDuelGroups(g)) {
        mk.keyOfMatch.set(grp.matchId, g.machineName && g.locationId === locationId ? machineKey(g.machineName) : null);
        mk.nameOfMatch.set(grp.matchId, g.machineName);
      }
  const keyOfMatch = mk?.keyOfMatch ?? null;
  const rowsWithMachine = rows.map((r) => ({
    ...r,
    machineKey: keyOfMatch?.get(r.match_id) ?? null,
    machineName: mk?.nameOfMatch.get(r.match_id) ?? null,
  }));
  const pairMachine: PairMachine = keyOfMatch ? pairMachineStats(rowsWithMachine, players, ex.excludedProfileIds) : {};

  // 🛡️ Titelverteidiger: gleiche Besetzung am gleichen Flipper (Location) schon einmal → letzter Sieger
  // 🏅 Letzter Sieger: gleiche Besetzung irgendwo (anderes Match) → Sieger des letzten Aufeinandertreffens
  const defenders: Defenders = {};
  const lastWinners: LastWinners = {};
  if (keyOfMatch && current && current.list.length) {
    const found = findDefenders(rowsWithMachine, current.list);
    for (const [mid, d] of Object.entries(found)) {
      const machineId = current.machineOf.get(mid) ?? null;
      if (d.flipper) {
        const pid = current.playerOfProfile.get(`${mid}|${d.flipper.profileId}`);
        if (pid) defenders[mid] = { playerId: pid, at: d.flipper.at ?? null, machineId };
      }
      if (d.last) {
        const pid = current.playerOfProfile.get(`${mid}|${d.last.profileId}`);
        if (pid)
          lastWinners[mid] = {
            playerId: pid,
            at: d.last.at ?? null,
            machineId,
            machine: d.last.machineName ?? null,
            same: d.last.sameAsFlipper === true,
          };
      }
    }
  }

  // defendersSig = für welche laufenden Matches/Flipper gerechnet wurde (Seite erkennt veraltete Daten nach Flipper-Wechsel)
  const defendersSig = current?.sig ?? null;
  cache.set(code, { at: Date.now(), key, insights, pairs, pairMachine, defenders, lastWinners, defendersSig });
  return NextResponse.json({ ok: true, insights, pairs, pairMachine, defenders, lastWinners, defendersSig }, { headers: NO_STORE });
}

/** 🛡️ laufende Matches (Runde offen, Match nicht fertig) mit Besetzung (Profile) und Flipper-Schlüssel */
async function loadCurrentMatches(
  sb: ReturnType<typeof supabaseAdmin>,
  tournamentId: string,
  tournamentFormat: string,
  tPlayers: { id: unknown; profile_id: unknown }[]
): Promise<{ list: DefenderCurrent[]; playerOfProfile: Map<string, string>; machineOf: Map<string, string | null>; sig: string }> {
  const { data: rounds, error: rErr } = await sb.from("rounds").select("id, format, status").eq("tournament_id", tournamentId);
  if (rErr) throw new Error(rErr.message);
  const open = (rounds ?? []).filter((r) => String(r.status ?? "") === "open");
  if (!open.length) return { list: [], playerOfProfile: new Map(), machineOf: new Map(), sig: "" };
  const fmtOfRound = new Map(open.map((r) => [String(r.id), String(r.format || tournamentFormat || "")]));
  const { data: ms, error: mErr } = await sb
    .from("matches")
    .select("id, round_id, machine_id, status")
    .in("round_id", Array.from(fmtOfRound.keys()));
  if (mErr) throw new Error(mErr.message);
  const matches = (ms ?? []).filter((m) => String(m.status ?? "").toLowerCase() !== "finished");
  const sig = liveMachineSig(matches);
  const machineOf = new Map(matches.map((m) => [String(m.id), m.machine_id ? String(m.machine_id) : null]));
  if (!matches.length) return { list: [], playerOfProfile: new Map(), machineOf, sig };
  const [{ data: mps, error: pErr }, { data: mach, error: maErr }] = await Promise.all([
    sb.from("match_players").select("match_id, player_id").in("match_id", matches.map((m) => String(m.id))),
    sb.from("machines").select("id, name").eq("tournament_id", tournamentId),
  ]);
  if (pErr) throw new Error(pErr.message);
  if (maErr) throw new Error(maErr.message);
  const profOf = new Map(tPlayers.map((p) => [String(p.id), p.profile_id ? String(p.profile_id) : null]));
  const nameOf = new Map((mach ?? []).map((m) => [String(m.id), (m.name as string | null) ?? null]));
  const playerOfProfile = new Map<string, string>();
  const list: DefenderCurrent[] = matches.map((m) => {
    const mid = String(m.id);
    const pids = (mps ?? []).filter((x) => String(x.match_id) === mid).map((x) => String(x.player_id));
    const profileIds = pids.map((pid) => {
      const prof = profOf.get(pid) ?? null;
      if (prof) playerOfProfile.set(`${mid}|${prof}`, pid);
      return prof;
    });
    const name = m.machine_id ? nameOf.get(String(m.machine_id)) ?? null : null;
    return { matchId: mid, profileIds, machineKey: name ? machineKey(name) : null, format: fmtOfRound.get(String(m.round_id)) ?? null };
  });
  return { list, playerOfProfile, machineOf, sig };
}

/**
 * Flipper je Match: keyOfMatch = Schlüssel nur an der Location des Turniers (sonst null),
 * nameOfMatch = Flipper-Name überall (für "auf Elvira")
 */
async function loadMatchMachineKeys(
  sb: ReturnType<typeof supabaseAdmin>,
  locationId: string | null,
  matchIds: string[]
): Promise<{ keyOfMatch: Map<string, string | null>; nameOfMatch: Map<string, string | null> } | null> {
  if (!locationId || !matchIds.length) return null;
  const ma = await fetchAllIn<{ id: string; machine_id: string | null }>(matchIds, (chunk) =>
    sb.from("matches").select("id, machine_id").in("id", chunk).order("id")
  );
  if (ma.error) throw new Error(ma.error.message);
  const machineIds = Array.from(new Set(ma.data.map((m) => m.machine_id).filter(Boolean).map(String)));
  const mc = await fetchAllIn<{ id: string; name: string | null; tournament_id: string | null }>(machineIds, (chunk) =>
    sb.from("machines").select("id, name, tournament_id").in("id", chunk).order("id")
  );
  if (mc.error) throw new Error(mc.error.message);
  const tIds = Array.from(new Set(mc.data.map((m) => m.tournament_id).filter(Boolean).map(String)));
  const tl = await fetchAllIn<{ id: string; location_id: string | null }>(tIds, (chunk) =>
    sb.from("tournaments").select("id, location_id").in("id", chunk).order("id")
  );
  if (tl.error) throw new Error(tl.error.message);
  const here = new Set(tl.data.filter((x) => String(x.location_id ?? "") === locationId).map((x) => String(x.id)));
  const keyOfMachine = new Map(
    mc.data.filter((m) => m.tournament_id && here.has(String(m.tournament_id))).map((m) => [String(m.id), machineKey(m.name)])
  );
  const nameOfMachine = new Map(mc.data.map((m) => [String(m.id), m.name ?? null]));
  return {
    keyOfMatch: new Map(ma.data.map((m) => [String(m.id), m.machine_id ? keyOfMachine.get(String(m.machine_id)) ?? null : null])),
    nameOfMatch: new Map(ma.data.map((m) => [String(m.id), m.machine_id ? nameOfMachine.get(String(m.machine_id)) ?? null : null])),
  };
}
