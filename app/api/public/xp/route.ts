// ⭐ XP + 🎖️ Rang eines Spielers (öffentlich, wie die Elo im Profil): GET /api/public/xp?profileId=…[&code=TURNIER]
// XP = gebuchte Turniere (xp_bookings) + Single Play/Arcade/Abenteuer (immer frisch gezählt).
// Mit code: 🎭 Rang-Thema dieses Abends (tournaments.xp_rank_theme) – der Rang selbst wird in der Anzeige gerechnet (lib/xpRanks).
// Kleiner Zwischenspeicher (60 s je Spieler), damit Handy/Profil die Datenbank nicht belasten.
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { loadXpTotals } from "@/lib/xpBookingServer";

export const revalidate = 0;
export const fetchCache = "force-no-store";

const CACHE_MS = 60_000;
const cache = new Map<string, { at: number; body: Record<string, unknown> }>();

export async function GET(req: Request) {
  const url = new URL(req.url);
  const profileId = String(url.searchParams.get("profileId") ?? "").trim();
  const code = String(url.searchParams.get("code") ?? "").trim().toUpperCase();
  if (!/^[0-9a-f-]{36}$/i.test(profileId)) return NextResponse.json({ ok: false, error: "profileId fehlt" }, { status: 400 });

  const key = `${profileId}|${code}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return NextResponse.json(hit.body, { headers: { "Cache-Control": "no-store" } });

  try {
    const sb = supabaseAdmin();
    const [tot, th] = await Promise.all([
      loadXpTotals(sb, [profileId]),
      code
        ? sb.from("tournaments").select("xp_rank_theme").eq("code", code).maybeSingle()
        : Promise.resolve({ data: null, error: null } as { data: { xp_rank_theme?: string | null } | null; error: null }),
    ]);
    const body = {
      ok: true,
      xp: tot.totals.get(profileId) ?? 0,
      theme: th.error ? null : ((th.data as { xp_rank_theme?: string | null } | null)?.xp_rank_theme ?? null),
      // ohne SQL (supabase_xp.sql) gibt es noch keine Buchungen → Anzeige ausblenden
      ready: !tot.missingTable,
    };
    if (cache.size > 500) cache.clear();
    cache.set(key, { at: Date.now(), body });
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
