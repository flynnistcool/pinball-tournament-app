// ⭐ XP-Probe-Rechnung: GET /api/xp/probe → { ok, players, meta }
// Rechnet alle beendeten Turniere nach den XP-Regeln (lib/xpRules.ts) durch – NUR LESEN, speichert nichts.
// Login nötig (middleware).
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { computeXpProbe } from "@/lib/xpProbeServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";
export const maxDuration = 120;

export async function GET() {
  try {
    const r = await computeXpProbe(supabaseAdmin());
    return NextResponse.json({ ok: true, ...r }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
