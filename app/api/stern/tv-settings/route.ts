import { NextResponse } from "next/server";
import { loadTvSettings, saveTvSettings } from "@/lib/stern/tv";

// 📺 /api/stern/tv-settings – Einstellungen der Stern-TV-Seite (Kacheln je Bild: 2, 4, 6).
// GET: lesen · POST { perSlide }: speichern (nur Admins, POST ist für Zuschauer gesperrt).

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ ok: true, settings: await loadTvSettings() });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { perSlide?: unknown };
  try {
    return NextResponse.json({ ok: true, settings: await saveTvSettings(body) });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
