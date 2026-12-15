import { NextResponse } from "next/server";
import { autoApply, setAutoApply } from "@/lib/stern/tournamentAuto";

// ⚡ POST /api/stern/tournaments/auto { tournamentId, on } – Stern-Scores automatisch eintragen ein/aus.
// Beim Einschalten werden vorhandene neue Scores sofort eingetragen (nur leere Felder). Nur Admins (POST).

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { tournamentId?: string; on?: boolean };
  if (!body.tournamentId) return NextResponse.json({ ok: false, error: "tournamentId fehlt" }, { status: 400 });
  try {
    await setAutoApply(String(body.tournamentId), Boolean(body.on));
    const applied = body.on ? await autoApply(String(body.tournamentId)) : 0;
    return NextResponse.json({ ok: true, applied, changed: applied ? [`${applied} Score${applied === 1 ? "" : "s"} eingetragen`] : [] });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
