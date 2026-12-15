// @ts-nocheck
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllIn } from "@/lib/supabaseChunks";
import { isExcludedProfile, loadHumanMatchContext, loadStatsExclusions } from "@/lib/statsExclusions";
import { FINALE_FORMAT, loadFinaleGames } from "@/lib/finaleGamesServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function noStoreJson(data: any, init?: ResponseInit) {
  const res = NextResponse.json(data, init);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

// POST
// {
//   profileIds: string[],
//   machineNames: string[],
//   locationId: string
// }
//
// Returns { rows: [{ profileId, machineName, locationId, matchesPlayed, wins, winrate }] }
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const profileIds = Array.isArray(body.profileIds) ? body.profileIds.map(String) : [];
  const machineNames = Array.isArray(body.machineNames)
    ? body.machineNames.map((x: any) => String(x ?? "").trim()).filter(Boolean)
    : [];
  const locationId = String(body.locationId ?? "");
  // optional: Format des laufenden Turniers → zusätzlich Spiele/Siege nur in diesem Format (matchesFormat / winsFormat)
  const format = String(body.format ?? "").trim().toLowerCase();

  if (!locationId || profileIds.length === 0 || machineNames.length === 0) {
    return noStoreJson({ rows: [] });
  }

  const sb = supabaseAdmin();

  // Find all tournaments at this location (avoid deep nested filters)
  const { data: tourneys, error: tErr } = await sb
    .from("tournaments")
    .select("id, format")
    .eq("location_id", locationId);

  if (tErr) {
    return noStoreJson({ error: tErr.message, rows: [] }, { status: 500 });
  }

  const tournamentIds = (tourneys ?? []).map((t: any) => String(t.id)).filter(Boolean);
  const formatIds = new Set(
    format ? (tourneys ?? []).filter((t: any) => String(t.format ?? "").toLowerCase() === format).map((t: any) => String(t.id)) : []
  );
  if (tournamentIds.length === 0) {
    return noStoreJson({ rows: [] });
  }

  // 📄 In Paketen über die Turniere der Location + seitenweise laden (Supabase liefert sonst max. 1000 Zeilen
  // und schneidet still ab → Flipper-Winrate fehlte bei Vielspielern). Gleich wie /api/public/machine-winrates.
  const { data, error } = await fetchAllIn<any>(tournamentIds, (chunk) =>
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
        status,
        rounds!inner(tournament_id)
      )
    `
      )
      .in("players.profile_id", profileIds)
      // IMPORTANT: group by *machine name* (like the player statistics page).
      // This avoids "new machine_id" resets when you recreate machines but keep the same name.
      .in("matches.machines.name", machineNames)
      // Don't rely on match status. We only count rows with a position anyway.
      .in("matches.rounds.tournament_id", chunk)
      .not("position", "is", null)
      .order("match_id")
      .order("player_id") as any
  );

  if (error) {
    return noStoreJson({ error: error.message, rows: [] }, { status: 500 });
  }

  const acc: Record<
    string,
    {
      profileId: string;
      machineName: string;
      locationId: string;
      matchesPlayed: number;
      wins: number;
      matchesFormat: number;
      winsFormat: number;
    }
  > = {};

  // 🛡️ Statistik-Schutz: Siege nur gegen Menschen (Bots/Platzhalter selbst ohne Winrate)
  const ex = await loadStatsExclusions(sb);
  const hc = await loadHumanMatchContext(sb, ex, Array.from(new Set((data ?? []).map((r: any) => String(r.match_id)))));

  for (const raw of data ?? []) {
    if (isExcludedProfile(ex, (raw as any)?.players?.profile_id) || hc.isExcludedPlayer(String((raw as any).player_id))) continue;
    const pos = hc.position(String((raw as any).match_id), String((raw as any).player_id), (raw as any).position);
    if (pos == null) continue; // nur gegen Bots gespielt → zählt nicht
    const row: any = { ...(raw as any), position: pos };
    const profileId = row?.players?.profile_id ? String(row.players.profile_id) : "";
    const machineName = row?.matches?.machines?.name ? String(row.matches.machines.name) : "";
    if (!profileId || !machineName) continue;

    const key = `${profileId}__${machineName}__${locationId}`;
    if (!acc[key]) acc[key] = { profileId, machineName, locationId, matchesPlayed: 0, wins: 0, matchesFormat: 0, winsFormat: 0 };
    acc[key].matchesPlayed += 1;
    if (Number(row.position) === 1) acc[key].wins += 1;
    // nur im Format des laufenden Turniers
    const tid = String(row?.matches?.rounds?.tournament_id ?? "");
    if (format && formatIds.has(tid)) {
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
        const key = `${profileId}__${machineName}__${locationId}`;
        acc[key] ||= { profileId, machineName, locationId, matchesPlayed: 0, wins: 0, matchesFormat: 0, winsFormat: 0 };
        acc[key].matchesPlayed += 1;
        if (p.position === 1) acc[key].wins += 1;
        if (format === FINALE_FORMAT) {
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
