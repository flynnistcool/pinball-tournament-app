// 📈 Bilanz der letzten 10 Spiele eines Spielers (Spieler-Statistik, unter der Überblickskarte).
// GET /api/players/score-balance?profileId=...
// Gleiche Rechnung wie die Bilanz im Turnier: je Turnier Ø + Bestwert an Location + Flipper aus Turnieren VOR
// diesem Turnier (lib/feedContextServer loadMachineRecords mit before = Turnierstart), Zeilen über lib/scoreBalance.
// Nur Turniere mit Location, ohne Timeplay/DYP; ohne Scores, die aus der Statistik genommen wurden.
// Laufende Turniere zählen mit.

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllIn } from "@/lib/supabaseChunks";
import { loadMachineRecords } from "@/lib/feedContextServer";
import { playMinutesOf } from "@/lib/playMinutes";
import { computeScoreBalance, type BalanceRow, type BalanceSummary } from "@/lib/scoreBalance";
import { FINALE_FORMAT, FINALE_MATCH_PREFIX, loadFinaleGames } from "@/lib/finaleGamesServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const LAST_N = 10;
const NOT_COUNTED_FORMATS = new Set(["timeplay", "dyp", "dyp_round_robin"]);

type Tournament = {
  id: string;
  name: string | null;
  code: string | null;
  format: string | null;
  location_id: string | null;
  created_at: string | null;
  play_minutes?: number | null;
};
type Mp = { match_id: string; player_id: string; score: number | string | null; stats_ignored?: boolean | null };
type Match = { id: string; round_id: string; machine_id: string | null; tournament_id?: string | null };

export type ScoreBalanceGroup = {
  tournamentId: string;
  tournamentName: string | null;
  createdAt: string | null;
  /** Modus + ⏱️ Spielzeit (Round the Pinball) – für die Überschrift je Turnier */
  format?: string | null;
  playMinutes?: number | null;
  rows: BalanceRow[];
};

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function GET(req: Request) {
  try {
    const profileId = String(new URL(req.url).searchParams.get("profileId") ?? "").trim();
    if (!profileId) return fail("profileId fehlt", 400);
    const sb = supabaseAdmin();

    // 1) alle Turnier-Spieler dieses Profils
    const { data: pl, error: plErr } = await sb.from("players").select("id, tournament_id").eq("profile_id", profileId);
    if (plErr) return fail(`Spieler laden fehlgeschlagen: ${plErr.message}`, 500);
    const players = (pl ?? []) as { id: string; tournament_id: string | null }[];
    if (!players.length) return NextResponse.json({ ok: true, groups: [], summary: null });

    // 2) Turniere (nur mit Location, ohne Timeplay/DYP)
    const tRes = await fetchAllIn<Tournament>(
      players.map((p) => String(p.tournament_id ?? "")),
      (chunk) => sb.from("tournaments").select("id, name, code, format, location_id, created_at, play_minutes").in("id", chunk).order("id")
    );
    if (tRes.error) return fail(`Turniere laden fehlgeschlagen: ${tRes.error.message}`, 500);
    const tById = new Map(
      tRes.data
        .filter((t) => t.location_id && !NOT_COUNTED_FORMATS.has(String(t.format ?? "")))
        .map((t) => [String(t.id), t])
    );
    const myPlayers = players.filter((p) => p.tournament_id && tById.has(String(p.tournament_id)));
    const tournamentOfPlayer = new Map(myPlayers.map((p) => [String(p.id), String(p.tournament_id)]));
    if (!myPlayers.length) return NextResponse.json({ ok: true, groups: [], summary: null });

    // 3) eigene Scores (stats_ignored fehlertolerant)
    const playerIds = Array.from(tournamentOfPlayer.keys());
    let mpRes = await fetchAllIn<Mp>(playerIds, (chunk) =>
      sb
        .from("match_players")
        .select("match_id, player_id, score, stats_ignored")
        .in("player_id", chunk)
        .not("score", "is", null)
        .order("match_id")
        .order("player_id")
    );
    if (mpRes.error && /stats_ignored/i.test(mpRes.error.message))
      mpRes = await fetchAllIn<Mp>(playerIds, (chunk) =>
        sb
          .from("match_players")
          .select("match_id, player_id, score")
          .in("player_id", chunk)
          .not("score", "is", null)
          .order("match_id")
          .order("player_id")
      );
    if (mpRes.error) return fail(`Scores laden fehlgeschlagen: ${mpRes.error.message}`, 500);
    const mps = mpRes.data.filter((r) => r.stats_ignored !== true && Number(r.score) > 0);

    // 🏆 eigene Finale-Scores beendeter Turniere (mit Location) – eigene Gruppe „· Finale“, Vergleich = Matchplay ohne Extraball
    const myPlayerIds = new Set(players.map((p) => String(p.id)));
    const tWithLoc = new Map(tRes.data.filter((t) => t.location_id).map((t) => [String(t.id), t]));
    const finaleItems = (await loadFinaleGames(sb, { tournamentIds: Array.from(tWithLoc.keys()) })).flatMap((g) => {
      const me = g.players.find((p) => myPlayerIds.has(p.playerId));
      const t = tWithLoc.get(g.tournamentId);
      if (!me || !t || me.score == null || !(me.score > 0)) return [];
      return [{ g, me, t }];
    });
    if (!mps.length && !finaleItems.length) return NextResponse.json({ ok: true, groups: [], summary: null });

    // 4) Matches + Runden (für die Reihenfolge)
    const mRes = await fetchAllIn<Match>(
      mps.map((r) => String(r.match_id)),
      (chunk) => sb.from("matches").select("id, round_id, machine_id").in("id", chunk).order("id")
    );
    if (mRes.error) return fail(`Matches laden fehlgeschlagen: ${mRes.error.message}`, 500);
    const matchById = new Map(mRes.data.map((m) => [String(m.id), m]));
    const rRes = await fetchAllIn<{ id: string; number: number | null }>(
      mRes.data.map((m) => String(m.round_id)),
      (chunk) => sb.from("rounds").select("id, number").in("id", chunk).order("id")
    );
    if (rRes.error) return fail(`Runden laden fehlgeschlagen: ${rRes.error.message}`, 500);
    const roundNo = new Map(rRes.data.map((r) => [String(r.id), r.number ?? 0]));

    // 5) die letzten 10: neuestes Turnier zuerst, darin höchste Runde zuerst
    const ms = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() || 0 : 0);
    const finaleRows = finaleItems
      .sort((a, b) => String(a.g.at ?? "").localeCompare(String(b.g.at ?? "")))
      .map(({ g, me, t }, i) => ({
        r: { match_id: g.matchId, player_id: me.playerId, score: me.score } as Mp,
        m: { id: g.matchId, round_id: FINALE_MATCH_PREFIX + t.id, machine_id: g.machineId } as Match,
        t: t as Tournament,
        round: 100000 + i, // Finale nach der Vorrunde
        finale: true,
      }));
    const sorted = [
      ...mps
        .filter((r) => matchById.has(String(r.match_id)))
        .map((r) => {
          const m = matchById.get(String(r.match_id)) as Match;
          const t = tById.get(tournamentOfPlayer.get(String(r.player_id)) as string) as Tournament;
          return { r, m, t, round: roundNo.get(String(m.round_id)) ?? 0, finale: false };
        }),
      ...finaleRows,
    ]
      .sort((a, b) => ms(b.t.created_at) - ms(a.t.created_at) || b.round - a.round)
      .slice(0, LAST_N);

    // 6) je Turnier: Vergleichswerte wie im Turnier (Stand Turnierstart) + Zeilen
    const groups: ScoreBalanceGroup[] = [];
    const groupKey = (x: { t: Tournament; finale: boolean }) => (x.finale ? FINALE_MATCH_PREFIX : "") + String(x.t.id);
    for (const tId of Array.from(new Set(sorted.map(groupKey)))) {
      const items = sorted.filter((x) => groupKey(x) === tId);
      const t = items[0].t;
      const isFinale = items[0].finale;
      const refs = await loadMachineRecords(
        sb,
        // Finale: Vergleich wie Matchplay ohne Extraball (Timeplay/DYP-Vorrunde egal – das Finale ist ein ganzes Spiel)
        { id: String(t.id), location_id: t.location_id ? String(t.location_id) : null, format: isFinale ? FINALE_FORMAT : t.format ?? null },
        { before: t.created_at ? String(t.created_at) : null, finale: isFinale }
      );
      const machineIds = Array.from(new Set(items.map((x) => String(x.m.machine_id ?? "")).filter(Boolean)));
      const { data: machines, error: maErr } = machineIds.length
        ? await sb.from("machines").select("id, name, icon_emoji").in("id", machineIds)
        : { data: [], error: null };
      if (maErr) return fail(`Flipper laden fehlgeschlagen: ${maErr.message}`, 500);
      const playerId = String(items[0].r.player_id);
      const bal = computeScoreBalance({
        playerId,
        players: [{ id: playerId, profile_id: profileId }],
        machines: (machines ?? []) as { id: string; name: string | null; icon_emoji?: string | null }[],
        rounds: items.map((x) => ({ id: String(x.m.round_id), number: x.finale ? null : x.round })),
        matches: items.map((x) => ({ id: String(x.m.id), round_id: String(x.m.round_id), machine_id: x.m.machine_id })),
        match_players: items.map((x) => ({ match_id: String(x.r.match_id), player_id: playerId, score: x.r.score })),
        personal: refs.personal ?? {},
        personalAvg: refs.personalAvg ?? {},
        personalBest: refs.personalBest ?? {}, // ⏱️ Bestwert nach Spielzeit (≈ = umgerechnet)
      });
      if (bal.rows.length) groups.push({
          tournamentId: tId,
          tournamentName: isFinale ? `${t.name ?? "Turnier"} · Finale` : t.name ?? null,
          createdAt: t.created_at ?? null,
          format: isFinale ? FINALE_FORMAT : t.format ?? null,
          playMinutes: isFinale ? null : playMinutesOf(t.format, t.play_minutes ?? null),
          rows: bal.rows,
        });
    }

    // 7) Zusammenfassung über alle Zeilen (wie im Turnier)
    const rows = groups.flatMap((g) => g.rows);
    const withAvg = rows.filter((r) => r.vsAvgPct != null);
    const summary: BalanceSummary = {
      played: rows.length,
      withAvg: withAvg.length,
      aboveAvg: withAvg.filter((r) => (r.avg ?? 0) < r.score).length,
      newBests: rows.filter((r) => r.newBest).length,
      meanPct: withAvg.length ? Math.round(withAvg.reduce((s, r) => s + (r.vsAvgPct as number), 0) / withAvg.length) : null,
    };
    return NextResponse.json({ ok: true, groups, summary });
  } catch (e: unknown) {
    console.error("players/score-balance crash:", e);
    return fail(String((e as Error)?.message ?? e), 500);
  }
}
