import { NextResponse } from "next/server";
import { SternTablesMissing } from "@/lib/stern/store";
import { tickHistory } from "@/lib/stern/history";

// ⏱️ POST /api/stern/history/tick – eine Prüfung, solange „Spielen“ an ist (höchstens alle ~5 Min.).
// Die geöffnete Stern-Seite ruft das regelmäßig auf. Nur Admins (POST).

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function fail(err: unknown, status = 500) {
  if (err instanceof SternTablesMissing) return NextResponse.json({ ok: false, error: err.message, tablesMissing: true }, { status: 409 });
  const msg = err instanceof Error ? err.message : String(err);
  return NextResponse.json({ ok: false, error: msg }, { status });
}

export async function POST() {
  try {
    return NextResponse.json({ ok: true, tick: await tickHistory(false) });
  } catch (err) {
    return fail(err, 502);
  }
}
