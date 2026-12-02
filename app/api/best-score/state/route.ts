// 🏆 Best-Score: aktueller Stand (Einstellungen, Flipper gesperrt?, alle Spiele, Warteschlangen) – Admin
// GET ?code=…
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { ensureBestScoreRows, loadBestScore } from "@/lib/bestScoreServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  const code = (new URL(req.url).searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ ok: false, error: "code fehlt" }, { status: 400 });
  const r = await loadBestScore(supabaseAdmin(), code);
  if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: r.status });
  // 👤 während des Turniers hinzugefügte Spieler automatisch bei allen Flippern in die Wertung eintragen
  await ensureBestScoreRows(supabaseAdmin(), r.data);
  const { tournamentId: _t, ...state } = r.data;
  return NextResponse.json({ ok: true, state, now: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
