import { NextResponse } from "next/server";
import { SternTablesMissing } from "@/lib/stern/store";
import { loadHistory } from "@/lib/stern/history";
import { cronAliveAt } from "@/lib/stern/cron";

// 🕒 GET /api/stern/history – Spielverlauf + Spielen-Status aus Supabase (keine Stern-Anfrage). Nur Admins (ADMIN_ONLY_GET).

export const dynamic = "force-dynamic";

function fail(err: unknown, status = 500) {
  if (err instanceof SternTablesMissing) return NextResponse.json({ ok: false, error: err.message, tablesMissing: true }, { status: 409 });
  const msg = err instanceof Error ? err.message : String(err);
  return NextResponse.json({ ok: false, error: msg }, { status });
}

export async function GET() {
  try {
    const [history, cron] = await Promise.all([loadHistory(), cronAliveAt()]);
    return NextResponse.json({ ok: true, ...history, cron }); // cron = letzter Weckruf des Supabase-Weckers (oder null)
  } catch (err) {
    return fail(err);
  }
}
