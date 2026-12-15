import { NextResponse } from "next/server";
import { loadSternTv } from "@/lib/stern/tv";

// 📺 GET /api/public/stern-tv – Highscores, laufende Ranglisten, Neues für /s/stern/tv. Öffentlich, nur aus der DB.

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ ok: true, ...(await loadSternTv()) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
