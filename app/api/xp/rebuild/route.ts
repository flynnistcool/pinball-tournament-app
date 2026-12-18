// ⭐ „XP von Anfang an neu rechnen“: POST /api/xp/rebuild { apply?: boolean }
// apply=false → nur vergleichen (gespeichert vs. nachgerechnet je Spieler), nichts ändern.
// apply=true  → alle XP-Buchungen durch die nachgerechneten ersetzen (lib/xpBookingServer rebuildXp).
// Login nötig (middleware, Zuschauer dürfen nicht schreiben).
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { XP_SQL_HINT, rebuildXp } from "@/lib/xpBookingServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";
export const maxDuration = 120;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { apply?: unknown };
  try {
    const r = await rebuildXp(supabaseAdmin(), body.apply === true);
    if (body.apply === true && r.missingTable) return NextResponse.json({ ok: false, error: XP_SQL_HINT }, { status: 409 });
    return NextResponse.json({ ok: true, ...r, ...(r.missingTable ? { hint: XP_SQL_HINT } : {}) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
