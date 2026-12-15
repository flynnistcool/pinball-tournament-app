import { NextResponse } from "next/server";
import { SternTablesMissing } from "@/lib/stern/store";
import { syncStats } from "@/lib/stern/stats";
import { sternConfigured } from "@/lib/stern/client";

// 🔄 POST /api/stern/stats/sync { force?: boolean } – ein Abgleich-Schritt für „Meine Statistiken“ (≤ ~40 s).
// Solange "remaining" > 0, erneut aufrufen. Nur Admins (POST).

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function fail(err: unknown, status = 500) {
  if (err instanceof SternTablesMissing) return NextResponse.json({ ok: false, error: err.message, tablesMissing: true }, { status: 409 });
  const msg = err instanceof Error ? err.message : String(err);
  return NextResponse.json({ ok: false, error: msg }, { status });
}

export async function POST(req: Request) {
  if (!sternConfigured()) return NextResponse.json({ ok: false, error: "Stern-Zugangsdaten fehlen" }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { force?: boolean };
  try {
    return NextResponse.json({ ok: true, sync: await syncStats(Boolean(body.force)) });
  } catch (err) {
    return fail(err, 502);
  }
}
