import { NextResponse } from "next/server";
import { markActivity, setSternOn, syncTournament } from "@/lib/stern/tournamentBoards";
import { sternConfigured } from "@/lib/stern/client";

// ⭐ POST /api/stern/tournaments/enable { tournamentId, on } – Stern für ein Turnier ein/aus (Standard: an).
// Aus: keine neuen Listen; laufende werden abgeschlossen und kurz danach bei Stern gelöscht. Eingetragenes bleibt.
// An (auch „Stern-Pause beenden“): dieses Turnier wird das Stern-Turnier, Liste neu angelegt. Nur Admins (POST).

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { tournamentId?: string; on?: boolean };
  if (!body.tournamentId) return NextResponse.json({ ok: false, error: "tournamentId fehlt" }, { status: 400 });
  const id = String(body.tournamentId);
  try {
    await setSternOn(id, Boolean(body.on));
    // Einschalten/Fortsetzen zählt als Aktivität: dieses Turnier wird das Stern-Turnier
    const before = body.on && sternConfigured() ? await markActivity(id) : [];
    const changed = sternConfigured() ? [...before, ...(await syncTournament(id)).changed] : [];
    return NextResponse.json({ ok: true, changed: [body.on ? "Stern eingeschaltet" : "Stern ausgeschaltet", ...changed] });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
