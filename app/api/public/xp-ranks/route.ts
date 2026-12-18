// 🎖️ Ränge aller Spieler eines Turniers (öffentlich – TV, Handy, Admin): GET /api/public/xp-ranks?code=XXXX
// → { ok, ready, theme, ranks: { [playerId]: { xp, index, up? } } }   up = Rang vor dem ersten ⬆️ Aufstieg heute
// XP = gebucht + Single Play/Arcade/Abenteuer (lib/xpBookingServer). Heute schon gemeldete ⬆️ Aufstiege
// (tournament_feed kind „rankUp“) zählen sofort mit – gebucht wird erst am Turnierende.
// Zwischenspeicher 3 Min. je Turnier (Ränge ändern sich selten).
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { isExcludedProfile, loadStatsExclusions } from "@/lib/statsExclusions";
import { loadXpTotals } from "@/lib/xpBookingServer";
import { loadXpRankTheme } from "@/lib/xpThemeServer";
import { xpRank } from "@/lib/xpRanks";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const CACHE_MS = 3 * 60_000;
const cache = new Map<string, { at: number; body: Record<string, unknown> }>();

export async function GET(req: Request) {
  const code = String(new URL(req.url).searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });
  const hit = cache.get(code);
  if (hit && Date.now() - hit.at < CACHE_MS) return NextResponse.json(hit.body, { headers: { "Cache-Control": "no-store" } });
  try {
    const sb = supabaseAdmin();
    const { data: t, error: tErr } = await sb.from("tournaments").select("id").eq("code", code).maybeSingle();
    if (tErr) throw new Error(tErr.message);
    if (!t) return NextResponse.json({ ok: false, error: "Turnier nicht gefunden" }, { status: 404 });
    const tid = String((t as { id: string }).id);
    const [{ data: pl }, ex, theme, { data: ups }] = await Promise.all([
      sb.from("players").select("id, profile_id").eq("tournament_id", tid),
      loadStatsExclusions(sb),
      loadXpRankTheme(sb),
      sb.from("tournament_feed").select("player_ids, data").eq("tournament_id", tid).eq("kind", "rankUp"),
    ]);
    const players = ((pl ?? []) as { id: string; profile_id: string | null }[]).filter((p) => p.profile_id && !isExcludedProfile(ex, String(p.profile_id)));
    const profs = Array.from(new Set(players.map((p) => String(p.profile_id))));
    const tot = profs.length ? await loadXpTotals(sb, profs) : { totals: new Map<string, number>(), missingTable: false };
    // ⬆️ heute gemeldete Aufstiege: höchster Rang + dessen XP-Stand, kleinster „vorher“-Rang
    const announced = new Map<string, { index: number; xp: number; from: number }>();
    for (const u of (ups ?? []) as { player_ids: string[] | null; data: { index?: number; from?: number; xp?: number } | null }[]) {
      const pid = String((u.player_ids ?? [])[0] ?? "");
      const idx = Number(u.data?.index);
      if (!pid || !Number.isFinite(idx)) continue;
      const from = Number.isFinite(Number(u.data?.from)) ? Number(u.data?.from) : idx - 1;
      const cur = announced.get(pid);
      announced.set(pid, {
        index: Math.max(cur?.index ?? -1, idx),
        xp: Math.max(cur?.xp ?? 0, Number(u.data?.xp) || 0),
        from: Math.min(cur?.from ?? from, from),
      });
    }
    const ranks: Record<string, { xp: number; index: number; up?: number }> = {};
    for (const p of players) {
      const a = announced.get(String(p.id));
      const xp = Math.max(tot.totals.get(String(p.profile_id)) ?? 0, a?.xp ?? 0);
      const index = Math.max(xpRank(xp).index, a?.index ?? -1);
      ranks[String(p.id)] = a && a.from < index ? { xp, index, up: a.from } : { xp, index };
    }
    const body = { ok: true, ready: !tot.missingTable, theme, ranks };
    if (cache.size > 200) cache.clear();
    cache.set(code, { at: Date.now(), body });
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
