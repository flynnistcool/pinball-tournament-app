// ⭐ XP heute (Admin): GET /api/tournaments/xp?code=XXXX → XP je Spieler in DIESEM Turnier (auch laufend, nur lesen).
// Rechnung: lib/xpTournamentServer.ts (Regeln lib/xpRules.ts). Admin-Login nötig (middleware).
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { computeTournamentXp } from "@/lib/xpTournamentServer";

export const revalidate = 0;
export const fetchCache = "force-no-store";
export const maxDuration = 60;

export async function GET(req: Request) {
  const code = String(new URL(req.url).searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });
  try {
    const res = await computeTournamentXp(supabaseAdmin(), { code });
    if (!res) return NextResponse.json({ ok: false, error: "Turnier nicht gefunden" }, { status: 404 });
    return NextResponse.json({ ok: true, ...res }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
