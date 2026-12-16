import { NextResponse } from "next/server";
import { loadSlotScores } from "@/lib/stern/slotScores";

// ⭐ GET /api/public/stern-scores?code=XXXXXX – { active, slots }: Stern-Score je Platz („matchId|playerId“ → { score, when }),
// active = eine Stern-Liste dieses Turniers läuft gerade.
// Öffentlich wie die Handy-Eingabe; enthält nur Zahlen, keine Stern-Namen. Keine Stern-Anfrage (nur Datenbank).

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const code = new URL(req.url).searchParams.get("code") || "";
  if (!code) return NextResponse.json({ ok: false, error: "code fehlt" }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, ...(await loadSlotScores(code)) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    // Stern ist Zusatz: bei Fehlern (z. B. SQL noch nicht ausgeführt) einfach nichts anzeigen
    return NextResponse.json({ ok: true, active: false, slots: {}, finalOpen: [] }, { headers: { "Cache-Control": "no-store" } });
  }
}
