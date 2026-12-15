import { NextResponse } from "next/server";
import { fetchTournamentBoardsNow } from "@/lib/stern/tournamentBoards";
import { clearSlotCache } from "@/lib/stern/slotScores";
import { sternConfigured } from "@/lib/stern/client";

// ⭐ POST /api/stern/tournaments/check { code } – Knopf „⭐ prüfen“ im Match: sofort Stern-Scores holen
// (1 Stern-Anfrage, höchstens alle 15 s). Speichert nichts im Turnier. Nur Admins (POST).

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request) {
  if (!sternConfigured()) return NextResponse.json({ ok: false, error: "Stern-Zugangsdaten fehlen" }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { code?: string };
  try {
    const result = await fetchTournamentBoardsNow();
    if (body.code) clearSlotCache(String(body.code));
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
}
