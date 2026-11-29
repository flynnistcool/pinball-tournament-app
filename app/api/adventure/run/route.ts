// 🗺️ Abenteuer eines Turniers: Karte, Spielstand, Held, Turniere je Spielweise (für die Karte im Turnier)
// GET /api/adventure/run?code=ABC123 -> { ok: true, runId, map: { id, name, chapter, data }, state, hero, tournaments }

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { loadRunByCode } from "@/lib/adventureServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  try {
    const code = String(new URL(req.url).searchParams.get("code") ?? "").trim().toUpperCase();
    if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });
    const r = await loadRunByCode(supabaseAdmin(), code);
    if (!r.run) return NextResponse.json({ ok: false, error: r.error }, { status: r.status });
    const { id, map, state, hero, companions, tournaments, status, updatedAt } = r.run;
    return NextResponse.json(
      {
        ok: true,
        runId: id,
        status,
        updatedAt,
        map: { id: map.id, name: map.name, chapter: map.chapter, data: map.data },
        state,
        hero,
        companions,
        tournaments,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e: unknown) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
