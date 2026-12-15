import { NextResponse } from "next/server";
import { loadSternTvStats } from "@/lib/stern/tv";

// 📺 GET /api/public/stern-tv/stats – „Meine Statistik“ für /s/stern/statistik. Öffentlich, nur aus der DB,
// nur Anzeige-Felder (keine E-Mail, Adresse, QR-Daten).

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ ok: true, ...(await loadSternTvStats()) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
