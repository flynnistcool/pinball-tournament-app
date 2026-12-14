import { NextResponse } from "next/server";
import { syncTournament, tickTournaments } from "@/lib/stern/tournamentBoards";
import { SternTablesMissing } from "@/lib/stern/store";
import { sternConfigured } from "@/lib/stern/client";

// 🔄 POST /api/stern/tournaments/sync { tournamentId? } – Stern-Ranglisten abgleichen (anlegen/abschließen/löschen)
// und Scores holen. Ohne tournamentId: alle laufenden Turniere. Nur Admins (POST).

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!sternConfigured()) return NextResponse.json({ ok: false, error: "Stern-Zugangsdaten fehlen" }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { tournamentId?: string };
  try {
    const one = body.tournamentId ? await syncTournament(String(body.tournamentId)) : null;
    const tick = await tickTournaments(true);
    return NextResponse.json({ ok: true, changed: [...(one?.changed || []), ...tick.changed], deleted: tick.deleted, fetch: tick.fetch });
  } catch (err) {
    const status = err instanceof SternTablesMissing ? 409 : 502;
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status });
  }
}
