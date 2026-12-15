import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { isExcludedProfile, loadStatsExclusions } from "@/lib/statsExclusions";
import { fetchAllIn, fetchAllRows } from "@/lib/supabaseChunks";
import { scoreLevel } from "@/lib/botRules";
import { effectiveMinutes } from "@/lib/playMinutes";
import { FINALE_FORMAT, loadFinaleGames } from "@/lib/finaleGamesServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Helper: Supabase embedded relations kommen manchmal als Objekt oder Array.
// Wir nehmen immer "das erste Objekt" (oder null).
function first<T>(v: T | T[] | null | undefined): T | null {
  if (!v) return null;
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

// Strenge Normalisierung für Keys (inkl. NBSP)
function normMachineKeyName(s: any) {
  return String(s ?? "")
    .replace(/\u00A0/g, " ") // NBSP -> normales Leerzeichen
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " "); // mehrere Leerzeichen -> eins
}

export async function GET() {
  const sb = supabaseAdmin();

  // seitenweise – Supabase liefert pro Abfrage höchstens 1000 Zeilen
  const { data, error } = await fetchAllRows<any>(() =>
    sb
    .from("match_players")
    .select(`
      match_id,
      player_id,
      score,
      stats_ignored,
      player:players (
        id,
        name,
        profile_id
      ),
      match:matches!inner (
        id,
        machine:machines!inner (
          id,
          name,
          icon_emoji
        ),
        round:rounds!inner (
          tournament:tournaments!inner (
            id,
            name,
            location_id,
            status,
            created_at,
            format
          )
        )
      )
    `)
    .not("score", "is", null)
    .order("match_id")
    .order("player_id")
  );

  if (error) {
    return NextResponse.json(
      { error: error.message ?? "Fehler beim Laden der Highscores" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  // 🛡️ Statistik-Schutz: Bots, Platzhalter und als falsch markierte Scores raus
  const ex = await loadStatsExclusions(sb);
  const rows = ((data ?? []) as any[]).filter(
    (r) => r.stats_ignored !== true && !isExcludedProfile(ex, first(r.player)?.profile_id)
  );

  // 🏆 Finale-Scores beendeter Turniere – gleiche Zeilenform (Turnier „· Finale“, Matchplay ohne Extraball)
  for (const g of await loadFinaleGames(sb, {}, ex)) {
    if (!g.machineId) continue;
    for (const p of g.players) {
      if (p.score == null || !(p.score > 0)) continue;
      rows.push({
        match_id: g.matchId,
        player_id: p.playerId,
        score: p.score,
        player: { id: p.playerId, name: p.name, profile_id: p.profileId },
        match: {
          id: g.matchId,
          machine: { id: g.machineId, name: g.machineName, icon_emoji: g.machineIcon },
          round: {
            tournament: {
              id: g.tournamentId,
              name: `${g.tournamentName} · Finale`,
              location_id: g.locationId,
              status: "finished",
              created_at: g.tournamentAt,
              format: FINALE_FORMAT,
              finale: true,
            },
          },
        },
      });
    }
  }

  // Locations sammeln (robust, weil match/round/tournament evtl. Arrays sind)
  const locationIds = Array.from(
    new Set(
      rows
        .map((r) => {
          const match = first(r.match);
          const round = first(match?.round);
          const tournament = first(round?.tournament);
          return tournament?.location_id ?? null;
        })
        .filter(Boolean)
    )
  );

  const locationMap = new Map<string, string>();
  if (locationIds.length > 0) {
    const { data: locations } = await sb
      .from("locations")
      .select("id, name")
      .in("id", locationIds);

    (locations ?? []).forEach((l: any) => {
      locationMap.set(l.id, l.name);
    });
  }

  // Gruppieren: Location (NAME) + Maschine (NAME)
  // WICHTIG: Location-Name als Key, damit doppelte location_id mit gleichem Namen zusammenfallen.
  const machinesMap = new Map<
    string,
    {
      key: string;
      name: string;
      icon: string | null;
      location: string;
      top: Array<{
        score: number;
        player: string;
        tournament: string;
        tournamentCreatedAt: string | null;
        tournamentFormat: string | null;
        /** Ø dieses Spielers an diesem Flipper (Location): RtP 10 min + ohne Extraball */
        avg?: number | null;
        avgN?: number;
        playerKey?: string;
      }>;
    }
  >();

  // 📊 Ø je Spieler + Flipper + Location (Nutzer 2026-12-01): nur "normales" Punkteniveau =
  // Matchplay & Co. OHNE Extraball + Round the Pinball mit 10 min (lib/botRules scoreLevel "normal")
  const tIds = Array.from(new Set(rows.map((r) => first(first(first(r.match)?.round)?.tournament)?.id).filter(Boolean).map(String)));
  const tInfo = new Map<string, { extraball: boolean | null; minutes: number | null }>();
  if (tIds.length) {
    let res = await fetchAllIn<any>(tIds, (chunk) => sb.from("tournaments").select("id, extraball, play_minutes").in("id", chunk).order("id"));
    if (res.error) res = await fetchAllIn<any>(tIds, (chunk) => sb.from("tournaments").select("id, extraball").in("id", chunk).order("id"));
    for (const t of (res.data ?? []) as { id: string; extraball?: boolean | null; play_minutes?: number | null }[]) {
      tInfo.set(String(t.id), { extraball: t.extraball ?? null, minutes: t.play_minutes ?? null });
    }
  }
  const avgAcc = new Map<string, { sum: number; n: number }>();

  for (const r of rows) {
    const match = first(r.match);
    const machine = first(match?.machine);
    const round = first(match?.round);
    const tournament = first(round?.tournament);
    const player = first(r.player);

    if (!machine || !tournament) continue;
    {
      // Ø-Summen (vor allen Filtern unten, gleiche Gruppierung Location + Flipper)
      const ti = tournament.finale ? { extraball: false, minutes: null } : tInfo.get(String(tournament.id));
      const lvl = scoreLevel(tournament.format, ti?.extraball ?? null);
      const rtp10 = tournament.format !== "rotation" || effectiveMinutes(tournament.format, ti?.minutes ?? null) === 10;
      const sc = Number(r.score);
      if (tournament.status !== "deleted" && lvl === "normal" && rtp10 && Number.isFinite(sc) && sc > 0) {
        const locN = tournament.location_id ? locationMap.get(tournament.location_id) ?? "Unbekannte Location" : "Unbekannte Location";
        const pk = player?.profile_id ? `p:${player.profile_id}` : `n:${String(player?.name ?? "").trim().toLowerCase()}`;
        const ak = `${normMachineKeyName(locN)}::${normMachineKeyName((machine.name ?? "").trim())}::${pk}`;
        const a = avgAcc.get(ak) ?? { sum: 0, n: 0 };
        a.sum += sc;
        a.n += 1;
        avgAcc.set(ak, a);
      }
    }

    // deleted Turniere ignorieren
    if (tournament.status === "deleted") continue;

    // score normalisieren
    const scoreNum = Number(r.score);
    if (!Number.isFinite(scoreNum)) continue;

    const locationName =
      tournament.location_id
        ? locationMap.get(tournament.location_id) ?? "Unbekannte Location"
        : "Unbekannte Location";

    // key nach location-name + machine-name (streng normalisiert)
    const machineName = (machine.name ?? "Unbekannte Maschine").trim();
    const locKey = normMachineKeyName(locationName);
    const machineKeyName = normMachineKeyName(machineName);
    const key = `${locKey}::${machineKeyName}`;

    if (!machinesMap.has(key)) {
      machinesMap.set(key, {
        key,
        name: machineName,
        icon: machine.icon_emoji ?? null,
        location: locationName,
        top: [],
      });
    }

    // Icon auffuellen, falls erste Zeile kein Icon hatte, spaeter aber schon
    const bucket = machinesMap.get(key)!;
    if (!bucket.icon && machine.icon_emoji) bucket.icon = machine.icon_emoji;

    bucket.top.push({
      score: scoreNum,
      player: player?.name ?? "Unbekannt",
      tournament: tournament.name ?? "Unbekanntes Turnier",
      tournamentCreatedAt: tournament.created_at ?? null,
      tournamentFormat: tournament.format ?? null,
      playerKey: player?.profile_id ? `p:${player.profile_id}` : `n:${String(player?.name ?? "").trim().toLowerCase()}`,
    });
  }

  // Pro Maschine: Top 3
  const machines = Array.from(machinesMap.values()).map((m) => {
    m.top.sort((a, b) => b.score - a.score);
    m.top = m.top.slice(0, 3).map((e) => {
      const a = avgAcc.get(`${m.key}::${e.playerKey}`);
      const { playerKey: _pk, ...rest } = e;
      return { ...rest, avg: a && a.n ? Math.round(a.sum / a.n) : null, avgN: a?.n ?? 0 };
    });
    return m;
  });

  // --- Globales Highscore-Leaderboard pro Spieler ---
  // Punkte: 🥇=3, 🥈=2, 🥉=1
  const ptsForRank = (idx: number) => (idx === 0 ? 3 : idx === 1 ? 2 : idx === 2 ? 1 : 0);

  const playerMap = new Map<
    string,
    { player: string; hsWins: number; hsPoints: number; totalScoreSum: number }
  >();

  for (const m of machines) {
    const top = m.top ?? [];
    for (let i = 0; i < Math.min(3, top.length); i++) {
      const entry = top[i];
      if (!entry?.player) continue;

      const pkey = entry.player;
      const prev = playerMap.get(pkey) ?? {
        player: entry.player,
        hsWins: 0,
        hsPoints: 0,
        totalScoreSum: 0,
      };

      const addPts = ptsForRank(i);

      playerMap.set(pkey, {
        player: prev.player,
        hsWins: prev.hsWins + (i === 0 ? 1 : 0),
        hsPoints: prev.hsPoints + addPts,
        totalScoreSum: prev.totalScoreSum + (Number(entry.score) || 0),
      });
    }
  }

  // Sortierung: 1) Points, 2) Wins, 3) ScoreSum
  const players = Array.from(playerMap.values()).sort((a, b) => {
    if (b.hsPoints !== a.hsPoints) return b.hsPoints - a.hsPoints;
    if (b.hsWins !== a.hsWins) return b.hsWins - a.hsWins;
    return (b.totalScoreSum ?? 0) - (a.totalScoreSum ?? 0);
  });

  // Sortierung: Location, dann Name
  machines.sort(
    (a, b) =>
      (a.location ?? "").localeCompare(b.location ?? "") ||
      (a.name ?? "").localeCompare(b.name ?? "")
  );

  return NextResponse.json(
    { machines, players },
    { headers: { "Cache-Control": "no-store" } }
  );
}
