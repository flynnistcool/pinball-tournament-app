import { NextResponse } from "next/server";
import { SternTablesMissing } from "@/lib/stern/store";
import { startPlay } from "@/lib/stern/history";

// ▶ POST /api/stern/play { hours, away?: { titleIds, location } } – „Spielen“ einschalten. Nur Admins (POST).

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function fail(err: unknown, status = 500) {
  if (err instanceof SternTablesMissing) return NextResponse.json({ ok: false, error: err.message, tablesMissing: true }, { status: 409 });
  const msg = err instanceof Error ? err.message : String(err);
  return NextResponse.json({ ok: false, error: msg }, { status });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { hours?: number; away?: { titleIds?: unknown; location?: unknown } | null };
  try {
    const away = body.away && typeof body.away === "object" ? body.away : null;
    return NextResponse.json({ ok: true, tick: await startPlay(Number(body.hours) || 3, away) });
  } catch (err) {
    return fail(err, 502);
  }
}
