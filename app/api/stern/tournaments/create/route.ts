import { NextResponse } from "next/server";
import { createTournamentBoard } from "@/lib/stern/tournamentBoards";
import { SternTablesMissing } from "@/lib/stern/store";
import { sternConfigured } from "@/lib/stern/client";

// 🏁 POST /api/stern/tournaments/create { tournamentId, hours? } – Stern-Rangliste für ein Turnier anlegen. Nur Admins (POST).

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!sternConfigured()) return NextResponse.json({ ok: false, error: "Stern-Zugangsdaten fehlen" }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { tournamentId?: string; hours?: number };
  if (!body.tournamentId) return NextResponse.json({ ok: false, error: "tournamentId fehlt" }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, board: await createTournamentBoard(String(body.tournamentId), Number(body.hours) || 12) });
  } catch (err) {
    const status = err instanceof SternTablesMissing ? 409 : 400;
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status });
  }
}
