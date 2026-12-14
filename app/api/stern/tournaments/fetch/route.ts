import { NextResponse } from "next/server";
import { tickTournaments } from "@/lib/stern/tournamentBoards";
import { SternTablesMissing } from "@/lib/stern/store";
import { sternConfigured } from "@/lib/stern/client";

// 🔄 POST /api/stern/tournaments/fetch { force? } – Takt der offenen Stern-Seite: Turniere abgleichen,
// Scores holen (1 Stern-Anfrage, höchstens ~1× pro Minute), Beendetes bei Stern löschen. Nur Admins (POST).

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!sternConfigured()) return NextResponse.json({ ok: false, error: "Stern-Zugangsdaten fehlen" }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { force?: boolean };
  try {
    return NextResponse.json({ ok: true, result: await tickTournaments(Boolean(body.force)) });
  } catch (err) {
    const status = err instanceof SternTablesMissing ? 409 : 502;
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status });
  }
}
