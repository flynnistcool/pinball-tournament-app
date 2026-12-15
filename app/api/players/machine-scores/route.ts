// 🎯 Spielerprofil → Flipper-Liste: alle eigenen Scores je Flipper + Location mit Modus (lib/machineScoreModes.ts).
// GET /api/players/machine-scores?profileId=...
//   -> { ok: true, modes: [{ mode, label, n (Scores), games (Spiele, auch ohne Score) }], machines: { "<location>__<flipper>": [[mode, score], …] },
//        factors: { timeExponent, levelFactor } }
// Schlüssel wie /api/players/machine-stats (Location- + Flipper-Name, klein, Leerzeichen zusammengefasst).
// Ohne Time-Attack/DYP und ohne Scores, die aus der Statistik genommen wurden. Laufende Turniere zählen mit.

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllIn } from "@/lib/supabaseChunks";
import { loadBotSettings } from "@/lib/botSettingsServer";
import { scoreModeLabel, scoreModeOf, sortModes } from "@/lib/machineScoreModes";
import { FINALE_FORMAT, loadFinaleGames } from "@/lib/finaleGamesServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });
const norm = (s: unknown) => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();

type T = { id: string; format: string | null; extraball: boolean | null; play_minutes?: number | null; location_id: string | null; locations?: unknown };
type Mp = { match_id: string; player_id: string; score: number | string | null; stats_ignored?: boolean | null };
type M = { id: string; machine_id: string | null };

export async function GET(req: Request) {
  try {
    const profileId = String(new URL(req.url).searchParams.get("profileId") ?? "").trim();
    if (!profileId) return fail("profileId fehlt", 400);
    const sb = supabaseAdmin();
    const { settings } = await loadBotSettings(sb);
    const factors = { timeExponent: settings.timeExponent, levelFactor: settings.levelFactor };
    const empty = NextResponse.json({ ok: true, modes: [], machines: {}, factors }, { headers: NO_STORE });

    const { data: pl, error: plErr } = await sb.from("players").select("id, tournament_id").eq("profile_id", profileId);
    if (plErr) return fail(`Spieler laden fehlgeschlagen: ${plErr.message}`, 500);
    const players = (pl ?? []) as { id: string; tournament_id: string | null }[];
    if (!players.length) return empty;

    const tRes = await fetchAllIn<T>(
      players.map((p) => String(p.tournament_id ?? "")).filter(Boolean),
      (chunk) => sb.from("tournaments").select("id, format, extraball, play_minutes, location_id, locations(name)").in("id", chunk).order("id")
    );
    if (tRes.error) return fail(`Turniere laden fehlgeschlagen: ${tRes.error.message}`, 500);
    const modeOfT = new Map<string, { mode: string; loc: string }>();
    for (const t of tRes.data) {
      const mode = scoreModeOf(t.format, t.extraball, t.play_minutes ?? null);
      // Location-Name wie /api/players/machine-stats (ohne Location: "Unbekannt")
      const l = (Array.isArray(t.locations) ? t.locations[0] : t.locations) as { name?: string | null } | null | undefined;
      const loc = String(l?.name ?? "").trim() || "Unbekannt";
      if (mode) modeOfT.set(String(t.id), { mode, loc: norm(loc) });
    }
    const tOfPlayer = new Map(
      players.filter((p) => p.tournament_id && modeOfT.has(String(p.tournament_id))).map((p) => [String(p.id), String(p.tournament_id)])
    );
    if (!tOfPlayer.size) return empty;

    const ids = Array.from(tOfPlayer.keys());
    let mpRes = await fetchAllIn<Mp>(ids, (chunk) =>
      sb.from("match_players").select("match_id, player_id, score, stats_ignored").in("player_id", chunk).order("match_id").order("player_id")
    );
    if (mpRes.error && /stats_ignored/i.test(mpRes.error.message))
      mpRes = await fetchAllIn<Mp>(ids, (chunk) =>
        sb.from("match_players").select("match_id, player_id, score").in("player_id", chunk).order("match_id").order("player_id")
      );
    if (mpRes.error) return fail(`Scores laden fehlgeschlagen: ${mpRes.error.message}`, 500);
    // 🎮 alle gespielten Spiele je Modus (auch ohne Score – im Matchplay reicht die Platzierung)
    const games: Record<string, number> = {};
    for (const r of mpRes.data) {
      const t = modeOfT.get(tOfPlayer.get(String(r.player_id)) ?? "");
      if (t) games[t.mode] = (games[t.mode] ?? 0) + 1;
    }
    const mps = mpRes.data.filter((r) => r.score != null && r.score !== "" && r.stats_ignored !== true && Number(r.score) > 0);

    // 🏆 Finale-Spiele beendeter Turniere = Modus „Matchplay ohne Extraball“ (ganzes Spiel)
    const finaleMode = scoreModeOf(FINALE_FORMAT, false, null);
    const myIds = new Set(players.map((p) => String(p.id)));
    const locOfT = new Map(
      tRes.data.map((t) => {
        const l = (Array.isArray(t.locations) ? t.locations[0] : t.locations) as { name?: string | null } | null | undefined;
        return [String(t.id), norm(String(l?.name ?? "").trim() || "Unbekannt")];
      })
    );
    const finaleScores: { key: string; score: number }[] = [];
    if (finaleMode)
      for (const g of await loadFinaleGames(sb, { tournamentIds: Array.from(locOfT.keys()) })) {
        const me = g.players.find((p) => myIds.has(p.playerId));
        if (!me) continue;
        games[finaleMode] = (games[finaleMode] ?? 0) + 1;
        if (me.score != null && me.score > 0 && String(g.machineName ?? "").trim())
          finaleScores.push({ key: `${locOfT.get(g.tournamentId) ?? "unbekannt"}__${norm(g.machineName)}`, score: me.score });
      }
    if (!mps.length && !finaleScores.length) return NextResponse.json({ ok: true, modes: [], machines: {}, factors, games }, { headers: NO_STORE });

    const mRes = await fetchAllIn<M>(
      Array.from(new Set(mps.map((r) => String(r.match_id)))),
      (chunk) => sb.from("matches").select("id, machine_id").in("id", chunk).order("id")
    );
    if (mRes.error) return fail(`Matches laden fehlgeschlagen: ${mRes.error.message}`, 500);
    const machineOfMatch = new Map(mRes.data.map((m) => [String(m.id), m.machine_id ? String(m.machine_id) : null]));
    const maRes = await fetchAllIn<{ id: string; name: string | null }>(
      Array.from(new Set(mRes.data.map((m) => String(m.machine_id ?? "")).filter(Boolean))),
      (chunk) => sb.from("machines").select("id, name").in("id", chunk).order("id")
    );
    if (maRes.error) return fail(`Flipper laden fehlgeschlagen: ${maRes.error.message}`, 500);
    const nameOfMachine = new Map(maRes.data.map((m) => [String(m.id), m.name]));

    const machines: Record<string, [string, number][]> = {};
    const count: Record<string, number> = {};
    for (const r of mps) {
      const t = modeOfT.get(tOfPlayer.get(String(r.player_id)) ?? "");
      const mid = machineOfMatch.get(String(r.match_id));
      const name = mid ? nameOfMachine.get(mid) : null;
      if (!t || !name || !String(name).trim()) continue;
      const key = `${t.loc}__${norm(name)}`;
      (machines[key] ??= []).push([t.mode, Number(r.score)]);
      count[t.mode] = (count[t.mode] ?? 0) + 1;
    }
    if (finaleMode)
      for (const f of finaleScores) {
        (machines[f.key] ??= []).push([finaleMode, f.score]);
        count[finaleMode] = (count[finaleMode] ?? 0) + 1;
      }
    const modes = sortModes([...Object.keys(count), ...Object.keys(games)]).map((mode) => ({ mode, label: scoreModeLabel(mode), n: count[mode] ?? 0, games: games[mode] ?? count[mode] ?? 0 }));
    return NextResponse.json({ ok: true, modes, machines, factors }, { headers: NO_STORE });
  } catch (e: unknown) {
    console.error("players/machine-scores crash:", e);
    return fail(String((e as Error)?.message ?? e), 500);
  }
}
