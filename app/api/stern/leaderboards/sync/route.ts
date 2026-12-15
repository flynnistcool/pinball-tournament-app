import { NextResponse } from "next/server";
import { syncLeaderboards } from "@/lib/stern/leaderboardsSync";
import { SternTablesMissing } from "@/lib/stern/store";
import { sternConfigured } from "@/lib/stern/client";

// 🔄 POST /api/stern/leaderboards/sync  { force?: boolean } – ein Abgleich-Schritt (höchstens ~40 s).
// Antwort enthält "remaining": solange > 0, einfach erneut aufrufen. Nur Admins (POST).

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!sternConfigured()) {
    return NextResponse.json({ ok: false, error: "Stern-Zugangsdaten fehlen: STERN_USERNAME und STERN_PASSWORD eintragen" }, { status: 503 });
  }
  const body = (await req.json().catch(() => ({}))) as { force?: boolean };
  try {
    const sync = await syncLeaderboards(Boolean(body.force));
    return NextResponse.json({ ok: true, sync });
  } catch (err) {
    if (err instanceof SternTablesMissing) {
      return NextResponse.json({ ok: false, error: err.message, tablesMissing: true }, { status: 409 });
    }
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: `Abgleich fehlgeschlagen: ${msg}` }, { status: 502 });
  }
}
