import { NextResponse } from "next/server";
import { SternTablesMissing } from "@/lib/stern/store";
import { loadTrophyDetail } from "@/lib/stern/stats";

// 🏅 GET /api/stern/stats/trophy?title=<id> – alle Achievements eines Spiels aus Supabase. Nur Admins (ADMIN_ONLY_GET).

export const dynamic = "force-dynamic";

function fail(err: unknown, status = 500) {
  if (err instanceof SternTablesMissing) return NextResponse.json({ ok: false, error: err.message, tablesMissing: true }, { status: 409 });
  const msg = err instanceof Error ? err.message : String(err);
  return NextResponse.json({ ok: false, error: msg }, { status });
}

export async function GET(req: Request) {
  const title = new URL(req.url).searchParams.get("title") || "";
  if (!/^\d+$/.test(title)) return NextResponse.json({ ok: false, error: "Ungültige Spiel-Nummer" }, { status: 400 });
  try {
    const detail = await loadTrophyDetail(title);
    if (!detail) return NextResponse.json({ ok: false, error: "Die Achievements dieses Spiels werden noch geladen – bitte gleich noch einmal versuchen." }, { status: 404 });
    return NextResponse.json({ ok: true, detail });
  } catch (err) {
    return fail(err);
  }
}
