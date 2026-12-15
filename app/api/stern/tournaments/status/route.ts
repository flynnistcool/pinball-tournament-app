import { NextResponse } from "next/server";
import { tournamentSternStatus } from "@/lib/stern/tournamentBoards";

// ⭐ GET /api/stern/tournaments/status?code=XXXXXX – Kurzstatus für die Stern-Leiste auf der Turnier-Seite.
// Keine Stern-Anfrage. Nur Admins (ADMIN_ONLY_GET).

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const code = new URL(req.url).searchParams.get("code") || "";
  if (!code) return NextResponse.json({ ok: false, error: "code fehlt" }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, status: await tournamentSternStatus(code) });
  } catch (err) {
    console.warn("[stern] Status für Stern-Leiste fehlgeschlagen:", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: true, status: null }); // Stern ist Zusatz (z. B. SQL fehlt) → Leiste ausblenden
  }
}
