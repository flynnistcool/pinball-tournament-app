import { NextResponse } from "next/server";
import { loadLinks } from "@/lib/stern/links";
import { SternTablesMissing } from "@/lib/stern/store";

// 🔗 GET /api/stern/links[?locationId=] – Spieler (Stern-Name), Locations, Flipper (Stern-Gerät), Stern-Geräte.
// Keine Stern-Anfrage. Nur Admins (ADMIN_ONLY_GET).

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const locationId = new URL(req.url).searchParams.get("locationId");
  try {
    return NextResponse.json({ ok: true, ...(await loadLinks(locationId || null)) });
  } catch (err) {
    if (err instanceof SternTablesMissing) return NextResponse.json({ ok: false, error: err.message, tablesMissing: true }, { status: 409 });
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
