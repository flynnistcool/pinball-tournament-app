import { NextResponse } from "next/server";
import { SternTablesMissing } from "@/lib/stern/store";
import { loadAlerts } from "@/lib/stern/alertsStore";
import { readState } from "@/lib/stern/store";

// 🔧 GET /api/stern/alerts – gesammelte Technik-Meldungen aus Supabase (keine Stern-Anfrage). Nur Admins (ADMIN_ONLY_GET).
// Neue Meldungen kommen beim Highscore-Abgleich (POST /api/stern/sync) dazu.

export const dynamic = "force-dynamic";

function fail(err: unknown, status = 500) {
  if (err instanceof SternTablesMissing) return NextResponse.json({ ok: false, error: err.message, tablesMissing: true }, { status: 409 });
  const msg = err instanceof Error ? err.message : String(err);
  return NextResponse.json({ ok: false, error: msg }, { status });
}

export async function GET() {
  try {
    const [data, sync] = await Promise.all([loadAlerts(), readState<{ at: string }>("home_sync")]);
    return NextResponse.json({ ok: true, ...data, lastFetched: sync?.at ?? null });
  } catch (err) {
    return fail(err);
  }
}
