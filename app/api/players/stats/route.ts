// @ts-nocheck           // ⬅️ diese Zeile NEU

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllRows } from "@/lib/supabaseChunks";
import { isExcludedProfile, loadHumanMatchContext, loadStatsExclusions } from "@/lib/statsExclusions";
import { finaleGamesOfProfiles, loadFinaleGames } from "@/lib/finaleGamesServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type MPRow = {
  position: number | null;
  matches: {
    id: string;
    round_id: string | null;
    rounds: {
      tournament_id: string | null;
    } | null;
  } | null;
  players: {
    profile_id: string;
  } | null;
};

type FinalRow = {
  rank: number | null;
  final_id: string | null;
  players: {
    profile_id: string;
  } | null;
};

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const profileId = body?.profileId as string | undefined;

    if (!profileId) {
      return NextResponse.json(
        { error: "profileId fehlt" },
        { status: 400 }
      );
    }

    const sb = supabaseAdmin();

    //
    // 1) MATCHES (wie gehabt)
    //
    const { data, error } = await fetchAllRows<any>(() =>
      sb
      .from("match_players")
      .select(
        `
        match_id,
        player_id,
        position,
        matches!inner(
          id,
          round_id,
          rounds!inner(tournament_id)
        ),
        players!inner(
          profile_id
        )
      `
      )
      .eq("players.profile_id", profileId)
        .order("match_id")
        .order("player_id") as any
    );

    if (error) {
      console.error("players/stats supabase error:", error);
      return NextResponse.json(
        { error: error.message },
        { status: 500 }
      );
    }

    // 🛡️ Statistik-Schutz: Siege/Plätze nur gegen Menschen; Matches nur gegen Bots zählen nicht
    // (Bot-/Platzhalter-Profil selbst: unverändert)
    const ex = await loadStatsExclusions(sb);
    const selfExcluded = isExcludedProfile(ex, profileId);
    const baseCtx = await loadHumanMatchContext(
      sb,
      ex,
      selfExcluded ? [] : Array.from(new Set(((data ?? []) as any[]).map((r) => String(r.match_id))))
    );
    const rows = (((data ?? []) as any[])
      .map((r) => {
        if (selfExcluded) return r;
        const pos = baseCtx.position(String(r.match_id), String(r.player_id), r.position);
        if (r.position != null && pos == null) return null; // nur gegen Bots gespielt
        return { ...r, position: pos };
      })
      .filter(Boolean)) as MPRow[];

    // 🏆 Finale-Spiele beendeter Turniere zählen als Matches (Matchplay ohne Extraball, ohne Bots/Platzhalter)
    for (const g of finaleGamesOfProfiles(await loadFinaleGames(sb, {}, ex), [profileId])) {
      const me = g.players.find((p) => p.profileId === String(profileId));
      if (me) rows.push({ match_id: g.matchId, player_id: me.playerId, position: me.position } as any);
    }

    // nur gewertete Matches (Platz vergeben) – offene Matches sind weder Sieg noch Niederlage
    const matchesPlayed = rows.filter((r) => typeof r.position === "number").length;

    const placements = {
      "1": 0,
      "2": 0,
      "3": 0,
      "4": 0,
      other: 0,
    };

    let matchWins = 0;

    // nur für Match-Statistik (nicht mehr für Turnier-Wertung!)
    for (const row of rows) {
      const pos = typeof row.position === "number" ? row.position : null;

      if (pos != null) {
        if (pos >= 1 && pos <= 4) {
          placements[String(pos) as "1" | "2" | "3" | "4"]++;
        } else {
          placements.other++;
        }
        if (pos === 1) {
          matchWins++;
        }
      }
    }

    const matchLosses = matchesPlayed - matchWins;
    const matchWinRate =
      matchesPlayed > 0 ? matchWins / matchesPlayed : null;

    //
    // 2) TURNIER-STATISTIK basierend auf echtem Turnier-Standings
    //
    // Hole alle players-Zeilen für dieses Profil (in welchen Turnieren war er?)
    const { data: playerEntries, error: playerErr } = await sb
      .from("players")
      .select("id, tournament_id")
      .eq("profile_id", profileId);

    if (playerErr) {
      console.error("players/stats players supabase error:", playerErr);
    }

    // Map: tournament_id -> player_id (des Profils in diesem Turnier)
    const playerByTournament: Record<string, string> = {};
    for (const row of (playerEntries ?? []) as any[]) {
      const tid = row.tournament_id as string | null;
      const pid = row.id as string | null;
      if (!tid || !pid) continue;
      if (!playerByTournament[tid]) {
        playerByTournament[tid] = pid;
      }
    }

    const tournamentPlacements = {
      "1": 0,
      "2": 0,
      "3": 0,
      "4": 0,
      other: 0,
    };

    let tournamentsPlayed = 0;
    let sumTournamentPlacement = 0;
    let tournamentsWithValidPlacement = 0;
    // ⚠️ kein eigener tournamentWins-Zähler mehr

    // Für jedes Turnier: wie in /api/standings/route.ts die Punkte berechnen
    for (const [tournamentId, playerId] of Object.entries(
      playerByTournament
    )) {
      // alle Spieler dieses Turniers
      const { data: playersInTournamentRaw, error: ptErr } = await sb
        .from("players")
        .select("id, name, active, profile_id")
        .eq("tournament_id", tournamentId);

      // 🛡️ Bots/Platzhalter nicht mitzählen; 🤖 Training (Bots + höchstens 1 Mensch) überspringen
      const tHasBot =
        !selfExcluded && (playersInTournamentRaw ?? []).some((p: any) => ex.botProfileIds.has(String(p.profile_id ?? "")));
      const playersInTournament = selfExcluded
        ? playersInTournamentRaw
        : (playersInTournamentRaw ?? []).filter((p: any) => !isExcludedProfile(ex, p.profile_id));
      if (tHasBot && (playersInTournament ?? []).length <= 1) continue;

      if (ptErr) {
        console.error(
          "players/stats tournament players error:",
          tournamentId,
          ptErr
        );
        continue;
      }

      if (!playersInTournament || playersInTournament.length === 0) {
        continue;
      }

      // alle Match-Zeilen dieses Turniers
      const { data: matchRows, error: mpErr2 } = await sb
        .from("match_players")
        .select(
          "match_id, player_id, position, matches!inner(round_id, rounds!inner(tournament_id))"
        )
        .eq("matches.rounds.tournament_id", tournamentId);

      const tCtx = tHasBot
        ? await loadHumanMatchContext(
            sb,
            ex,
            Array.from(new Set(((matchRows ?? []) as any[]).map((r) => String(r.match_id))))
          )
        : null;

      if (mpErr2) {
        console.error(
          "players/stats tournament match_players error:",
          tournamentId,
          mpErr2
        );
        continue;
      }

      const points: Record<string, number> = {};
      for (const p of playersInTournament as any[]) {
        points[p.id] = 0;
      }

      for (const r of (matchRows ?? []) as any[]) {
        const pos = (tCtx ? tCtx.position(String(r.match_id), String(r.player_id), r.position) : r.position) as number | null;
        if (!pos) continue;
        // gleiches Mapping wie im Standings-Endpoint
        const map4 = { 1: 4, 2: 2, 3: 1, 4: 0 } as any;
        points[r.player_id] = (points[r.player_id] ?? 0) + (map4[pos] ?? 0);
      }

      const standings = (playersInTournament ?? [])
        .map((p: any) => ({
          id: p.id,
          name: p.name,
          active: p.active,
          points: points[p.id] ?? 0,
        }))
        .sort(
          (a: any, b: any) =>
            b.points - a.points || a.name.localeCompare(b.name)
        );

      const idx = standings.findIndex((s) => s.id === playerId);
      if (idx === -1) {
        continue;
      }

      // Gleichstand = gleicher Platz (1, 1, 1, 4 …) – wie beim Turnier beenden (tournaments/finish)
      const myPoints = standings[idx].points;
      const place = 1 + standings.filter((s) => s.points > myPoints).length;

      tournamentsPlayed++;

      if (place >= 1 && place <= 4) {
        tournamentPlacements[
          String(place) as "1" | "2" | "3" | "4"
        ]++;
      } else {
        tournamentPlacements.other++;
      }

      sumTournamentPlacement += place;
      tournamentsWithValidPlacement++;
    }

    const tournamentAvgPlacement =
      tournamentsWithValidPlacement > 0
        ? sumTournamentPlacement / tournamentsWithValidPlacement
        : null;

    // ✅ Siege direkt aus den Platzierungen ableiten
    const tournamentWins = tournamentPlacements["1"];

    const tournamentWinRate =
      tournamentsPlayed > 0 ? tournamentWins / tournamentsPlayed : null;

    //
    // 3) SUPER-FINALE (final_players + players) – dein bestehender Block
    //
    const { data: finalsData, error: finalsError } = await sb
      .from("final_players")
      .select(
        `
        rank,
        final_id,
        players!inner(profile_id)
      `
      )
      .eq("players.profile_id", profileId);

    if (finalsError) {
      console.error("players/stats finals supabase error:", finalsError);
      // wir liefern dann einfach 0er-Stats
    }

    const finalRows = (finalsData ?? []) as FinalRow[];

    const finalsPlacements = {
      "1": 0,
      "2": 0,
      "3": 0,
      "4": 0,
      other: 0,
    };

    let finalsSumPlacement = 0;
    let finalsWithValidPlacement = 0;
    const finalsIds = new Set<string>();

    for (const row of finalRows) {
      const pos = typeof row.rank === "number" ? row.rank : null;
      const fid = row.final_id ?? null;

      // nur Superfinals mit vergebenem Platz zählen (gestartet, aber nie fertig gespielt → zählt nicht)
      if (fid && pos != null) {
        finalsIds.add(fid);
      }

      if (pos != null) {
        if (pos >= 1 && pos <= 4) {
          finalsPlacements[
            String(pos) as "1" | "2" | "3" | "4"
          ]++;
        } else {
          finalsPlacements.other++;
        }

        if (pos > 0) {
          finalsSumPlacement += pos;
          finalsWithValidPlacement++;
        }
      }
    }

    const finalsPlayed = finalsIds.size;

    const finalsAvgPlacement =
      finalsWithValidPlacement > 0
        ? finalsSumPlacement / finalsWithValidPlacement
        : null;

    // ✅ Siege im Super-Finale auch direkt aus den Platzierungen
    const finalsWins = finalsPlacements["1"];

    const finalsWinRate =
      finalsPlayed > 0 ? finalsWins / finalsPlayed : null;

    //
    // 4) Response
    //
    return NextResponse.json({
      // Matches
      matchesPlayed,
      matchWins,
      matchLosses,
      matchWinRate,
      placements,

      // Turniere
      tournamentsPlayed,
      tournamentPlacements,
      tournamentAvgPlacement,
      tournamentWinRate,

      // Super-Finale
      finalsPlayed,
      finalsPlacements,
      finalsAvgPlacement,
      finalsWinRate,
    });
  } catch (e: any) {
    console.error("players/stats crash:", e);
    return NextResponse.json(
      { error: String(e?.message ?? e) },
      { status: 500 }
    );
  }
}