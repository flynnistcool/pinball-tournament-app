import { NextResponse } from "next/server";
import { avatarOrIfpa } from "@/lib/ifpaShared";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllIn, fetchAllRows } from "@/lib/supabaseChunks";
import { isExcludedProfile, loadHumanMatchContext, loadStatsExclusions } from "@/lib/statsExclusions";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const profileId = String(url.searchParams.get("profileId") ?? "").trim();
  if (!profileId) return NextResponse.json({ error: "profileId fehlt" }, { status: 400 });

  const sb = supabaseAdmin();

  const { data: prof, error: pErr } = await sb.from("profiles").select("id, name, avatar_url, rating, matches_played, provisional_matches, created_at, ifpa_id, ifpa_data, ifpa_fetched_at").eq("id", profileId).single();
  if (pErr || !prof) return NextResponse.json({ error: "Profil nicht gefunden" }, { status: 404 });

  const { data: rows, error } = await fetchAllRows<any>(() =>
      sb
    .from("match_players")
    .select("match_id, player_id, position, matches!inner(id, machine_id, rounds!inner(tournament_id)), players!inner(profile_id)")
    .eq("players.profile_id", profileId)
        .order("match_id")
        .order("player_id") as any
    );

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Need machine names
  const machineIds = Array.from(new Set((rows ?? []).map((r:any)=>r.matches?.machine_id).filter(Boolean)));
  let machineName: Record<string,string> = {};
  if (machineIds.length) {
    const { data: ms } = await fetchAllIn<any>(machineIds as string[], (chunk) => sb.from("machines").select("id, name").in("id", chunk).order("id"));
    machineName = Object.fromEntries((ms ?? []).map((m:any)=>[m.id, m.name]));
  }

  const tournaments = new Set<string>();
  let matches = 0, wins = 0, posSum = 0, posCount = 0;

  const perMachine: Record<string, { plays: number; wins: number; posSum: number; posCount: number }> = {};

  // 🛡️ Statistik-Schutz: Siege/Plätze nur gegen Menschen (Bot-/Platzhalter-Profil selbst: unverändert)
  const ex = await loadStatsExclusions(sb);
  const selfExcluded = isExcludedProfile(ex, profileId);
  const hc = selfExcluded
    ? null
    : await loadHumanMatchContext(sb, ex, Array.from(new Set((rows ?? []).map((r: any) => String(r.match_id)))));

  for (const r of (rows ?? []) as any[]) {
    const pos = (hc ? hc.position(String(r.match_id), String(r.player_id), r.position) : r.position) as number | null;
    if (!pos) continue;
    matches += 1;
    if (pos === 1) wins += 1;
    posSum += pos; posCount += 1;

    const tid = r.matches?.rounds?.tournament_id;
    if (tid) tournaments.add(tid);

    const mid = r.matches?.machine_id as string | null;
    if (mid) {
      perMachine[mid] = perMachine[mid] || { plays: 0, wins: 0, posSum: 0, posCount: 0 };
      perMachine[mid].plays += 1;
      if (pos === 1) perMachine[mid].wins += 1;
      perMachine[mid].posSum += pos;
      perMachine[mid].posCount += 1;
    }
  }

  const machineStats = Object.entries(perMachine).map(([mid, v]) => ({
    machineId: mid,
    machine: machineName[mid] ?? mid,
    plays: v.plays,
    wins: v.wins,
    winrate: v.plays ? Math.round((v.wins / v.plays) * 1000) / 10 : 0,
    avgPos: v.posCount ? Math.round((v.posSum / v.posCount) * 100) / 100 : null,
  }))
  .sort((a:any,b:any)=> (b.plays-a.plays) || (b.winrate-a.winrate) || a.machine.localeCompare(b.machine))
  .slice(0, 20);

  return NextResponse.json({
    // 📸 kein eigenes Bild → IFPA-Foto
    profile: { ...prof, avatar_url: avatarOrIfpa((prof as any).avatar_url, (prof as any).ifpa_data) },
    stats: {
      tournamentsPlayed: tournaments.size,
      matches,
      wins,
      winrate: matches ? Math.round((wins/matches)*1000)/10 : 0,
      avgPos: posCount ? Math.round((posSum/posCount)*100)/100 : null,
    },
    machineStats,
  });
}
