import { NextResponse } from "next/server";
import { loadTournamentBoards } from "@/lib/stern/tournamentBoards";
import { SternTablesMissing } from "@/lib/stern/store";

// 🏁 GET /api/stern/tournaments – Turniere der letzten 14 Tage mit Stern-Rangliste und zugeordneten Scores.
// Keine Stern-Anfrage. Nur Admins (ADMIN_ONLY_GET).

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ ok: true, tournaments: await loadTournamentBoards() });
  } catch (err) {
    if (err instanceof SternTablesMissing) return NextResponse.json({ ok: false, error: err.message, tablesMissing: true }, { status: 409 });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
