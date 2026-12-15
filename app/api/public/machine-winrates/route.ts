// Öffentlich (nur lesend) – für den Infobildschirm /s/CODE/tv.
// Flipper-Winrate je Spieler (Profil) und Flipper-NAME an der Location des Turniers,
// über alle Turniere dieser Location. Gleiche Logik wie /api/winrates/machine-location
// (dort Admin-only), aber der Client übergibt nur den Turniercode.
//
// GET /api/public/machine-winrates?code=ABC123
// -> { rows: [{ profileId, machineName, matchesPlayed, wins, winrate }] }

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { isExcludedProfile, loadHumanMatchContext, loadStatsExclusions } from "@/lib/statsExclusions";
import { fetchAllIn } from "@/lib/supabaseChunks";
import { FINALE_FORMAT, loadFinaleGames } from "@/lib/finaleGamesServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function noStoreJson(data: unknown, init?: ResponseInit) {
  const res = NextResponse.json(data, init);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

type Row = {
  match_id: string;
  player_id: string;
  position: number | null;
  players: { profile_id: string | null } | null;
  matches: { machines: { name: string | null } | null } | null;
};

export async function GET(req: Request) {
  const code = String(new URL(req.url).searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) return noStoreJson({ error: "Code fehlt", rows: [] }, { status: 400 });

  const sb = supabaseAdmin();

  const { data: t, error: tErr } = await sb
    .from("tournaments")
    .select("id, location_id, format")
    .eq("code", code)
    .maybeSingle();
  if (tErr) return noStoreJson({ error: tErr.message, rows: [] }, { status: 500 });
  if (!t) return noStoreJson({ error: "Turnier nicht gefunden", rows: [] }, { status: 404 });
  if (!t.location_id) return noStoreJson({ rows: [] }); // ohne Location keine Flipper-Winrate

  const [{ data: players, error: pErr }, { data: machines, error: mErr }, { data: tourneys, error: lErr }] =
    await Promise.all([
      sb.from("players").select("profile_id").eq("tournament_id", t.id),
      sb.from("machines").select("name").eq("tournament_id", t.id),
      sb.from("tournaments").select("id, format").eq("location_id", t.location_id),
    ]);
  const firstErr = pErr ?? mErr ?? lErr;
  if (firstErr) return noStoreJson({ error: firstErr.message, rows: [] }, { status: 500 });

  const profileIds = Array.from(
    new Set((players ?? []).map((p) => String(p.profile_id ?? "")).filter(Boolean))
  );
  const machineNames = Array.from(
    new Set((machines ?? []).map((m) => String(m.name ?? "").trim()).filter(Boolean))
  );
  const tournamentIds = (tourneys ?? []).map((x) => String(x.id)).filter(Boolean);
  // 🎰 nur im Format des laufenden Turniers (matchesFormat / winsFormat)
  const fmt = String((t as { format?: string | null }).format ?? "").toLowerCase();
  const formatIds = new Set(
    (tourneys ?? []).filter((x: { format?: string | null }) => fmt && String(x.format ?? "").toLowerCase() === fmt).map((x) => String(x.id))
  );
  if (!profileIds.length || !machineNames.length || !tournamentIds.length) {
    return noStoreJson({ rows: [] });
  }

  // In Paketen über die Turniere der Location laden (lange URLs / 1000-Zeilen-Limit vermeiden)
  const { data, error } = await fetchAllIn<Row>(tournamentIds, (chunk) =>
    sb
      .from("match_players")
      .select(
        `
        match_id,
        player_id,
        position,
        players!inner(profile_id),
        matches!inner(
          machine_id,
          machines!inner(name),
          rounds!inner(tournament_id)
        )
      `
      )
      .in("players.profile_id", profileIds)
      // nach Flipper-NAME gruppieren (wie Admin), damit neu angelegte Maschinen gleichen Namens zählen
      .in("matches.machines.name", machineNames)
      .in("matches.rounds.tournament_id", chunk)
      .not("position", "is", null)
      .order("match_id")
      .order("player_id") as any
  );
  if (error) return noStoreJson({ error: error.message, rows: [] }, { status: 500 });

  // 🛡️ Statistik-Schutz: Siege nur gegen Menschen (Bots/Platzhalter selbst ohne Winrate)
  const ex = await loadStatsExclusions(sb);
  const hc = await loadHumanMatchContext(sb, ex, Array.from(new Set(data.map((r) => String(r.match_id)))));

  const acc: Record<
    string,
    { profileId: string; machineName: string; matchesPlayed: number; wins: number; matchesFormat: number; winsFormat: number }
  > = {};
  for (const raw of data) {
    if (isExcludedProfile(ex, raw?.players?.profile_id) || hc.isExcludedPlayer(String(raw.player_id))) continue;
    const pos = hc.position(String(raw.match_id), String(raw.player_id), raw.position);
    if (pos == null) continue; // nur gegen Bots gespielt → zählt nicht
    const row = { ...raw, position: pos };
    const profileId = String(row?.players?.profile_id ?? "");
    const machineName = String(row?.matches?.machines?.name ?? "");
    if (!profileId || !machineName) continue;
    const key = `${profileId}__${machineName}`;
    acc[key] ||= { profileId, machineName, matchesPlayed: 0, wins: 0, matchesFormat: 0, winsFormat: 0 };
    acc[key].matchesPlayed += 1;
    if (Number(row.position) === 1) acc[key].wins += 1;
    const tid = String((raw as { matches?: { rounds?: { tournament_id?: string | null } | null } | null }).matches?.rounds?.tournament_id ?? "");
    if (formatIds.has(tid)) {
      acc[key].matchesFormat += 1;
      if (Number(row.position) === 1) acc[key].winsFormat += 1;
    }
  }

  // 🏆 Finale-Spiele beendeter Turniere an dieser Location (wie Matchplay ohne Extraball, ohne Bots/Platzhalter)
  {
    const wantedProfiles = new Set(profileIds.map(String));
    const wantedMachines = new Set(machineNames.map((n: string) => String(n).trim()));
    for (const g of await loadFinaleGames(sb, { tournamentIds }, ex)) {
      const machineName = String(g.machineName ?? "").trim();
      if (!machineName || !wantedMachines.has(machineName)) continue;
      for (const p of g.players) {
        const profileId = p.profileId ? String(p.profileId) : "";
        if (!profileId || !wantedProfiles.has(profileId)) continue;
        const key = `${profileId}__${machineName}`;
        acc[key] ||= { profileId, machineName, matchesPlayed: 0, wins: 0, matchesFormat: 0, winsFormat: 0 };
        acc[key].matchesPlayed += 1;
        if (p.position === 1) acc[key].wins += 1;
        if (fmt === FINALE_FORMAT) {
          acc[key].matchesFormat += 1;
          if (p.position === 1) acc[key].winsFormat += 1;
        }
      }
    }
  }

  const rows = Object.values(acc).map((r) => ({
    ...r,
    winrate: r.matchesPlayed > 0 ? Math.round((r.wins / r.matchesPlayed) * 1000) / 10 : null,
  }));
  return noStoreJson({ rows });
}
