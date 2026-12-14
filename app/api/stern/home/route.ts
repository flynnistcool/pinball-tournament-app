import { NextResponse } from "next/server";
import { getHomeMachines } from "@/lib/stern/homeMachines";
import { sternConfigured, sternRequestCount } from "@/lib/stern/client";

// 🏠 Stern-Heimgeräte mit Highscores + Technik-Meldungen (nur Admins, siehe lib/authRoles.ts ADMIN_ONLY_GET).
// GET /api/stern/home            → gespeicherter Stand (höchstens 10 Min. alt)
// GET /api/stern/home?refresh=1  → neu von Stern holen (frühestens nach 2 Min.)

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  if (!sternConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Stern-Zugangsdaten fehlen: STERN_USERNAME und STERN_PASSWORD in .env.local eintragen" },
      { status: 503 }
    );
  }
  const refresh = new URL(req.url).searchParams.get("refresh") === "1";
  try {
    const data = await getHomeMachines(refresh);
    return NextResponse.json({ ok: true, ...data, sternRequests: sternRequestCount() });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: `Stern nicht erreichbar: ${msg}` }, { status: 502 });
  }
}
