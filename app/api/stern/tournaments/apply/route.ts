import { NextResponse } from "next/server";
import { applySuggestions, type ApplyItem } from "@/lib/stern/tournamentApply";

// ✅ POST /api/stern/tournaments/apply { tournamentId, items: [{matchId, playerId, score}] }
// Stern-Vorschläge ins Turnier übernehmen – nur in leere Felder. Nur Admins (POST). Keine Stern-Anfrage.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { tournamentId?: string; items?: ApplyItem[] };
  const items = (Array.isArray(body.items) ? body.items : [])
    .map((x) => ({ matchId: String(x?.matchId || ""), playerId: String(x?.playerId || ""), score: Number(x?.score) }))
    .filter((x) => x.matchId && x.playerId && Number.isFinite(x.score) && x.score >= 0)
    .slice(0, 100);
  if (!body.tournamentId || !items.length) return NextResponse.json({ ok: false, error: "Nichts zum Übernehmen" }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, ...(await applySuggestions(String(body.tournamentId), items)) });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
