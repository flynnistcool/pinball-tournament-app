import { NextResponse } from "next/server";
import { removeLocation } from "@/lib/stern/leaderboardsStore";

// ✖️ POST /api/stern/leaderboards/locations/remove  { id } – Ort nicht mehr verfolgen
// (löscht den Ort und seine gespeicherten Ranglisten; dein Platz-Verlauf bleibt). Nur Admins (POST).

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { id?: string };
  const id = String(body.id || "");
  if (!/^\d+$/.test(id)) return NextResponse.json({ ok: false, error: "Ungültige Orts-Nummer" }, { status: 400 });
  try {
    await removeLocation(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
