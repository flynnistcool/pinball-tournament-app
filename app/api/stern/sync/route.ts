import { NextResponse } from "next/server";
import { syncHome } from "@/lib/stern/sync";
import { SternTablesMissing } from "@/lib/stern/store";
import { sternConfigured } from "@/lib/stern/client";

// 🔄 POST /api/stern/sync – Heimgeräte von Stern holen und in Supabase speichern.
// Nur Admins (POST ist für Zuschauer gesperrt, siehe lib/authRoles.ts). Höchstens alle 2 Minuten.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST() {
  if (!sternConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Stern-Zugangsdaten fehlen: STERN_USERNAME und STERN_PASSWORD eintragen" },
      { status: 503 }
    );
  }
  try {
    const sync = await syncHome();
    return NextResponse.json({ ok: true, sync });
  } catch (err) {
    if (err instanceof SternTablesMissing) {
      return NextResponse.json({ ok: false, error: err.message, tablesMissing: true }, { status: 409 });
    }
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: `Abgleich fehlgeschlagen: ${msg}` }, { status: 502 });
  }
}
