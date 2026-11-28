// 🗺️ Abenteuer-Karten
// GET  /api/adventure/maps            -> { ok: true, maps: [{ id, name, chapter, active, data, updated_at }] }
//      (gibt es noch keine Karte, wird "Das Kugeltal" einmal angelegt)
// POST /api/adventure/maps { id?, name, chapter, active, data } -> { ok: true, id }  (Admin: anlegen / speichern)

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { normalizeMap } from "@/lib/adventure";
import { loadMaps } from "@/lib/adventureServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function GET() {
  try {
    const r = await loadMaps(supabaseAdmin());
    if (r.error) return fail(r.error, 500);
    return NextResponse.json({ ok: true, maps: r.maps }, { headers: { "Cache-Control": "no-store" } });
  } catch (e: unknown) {
    return fail(String((e as Error)?.message ?? e), 500);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const name = String(body?.name ?? "").trim().slice(0, 60);
    if (!name) return fail("Name der Karte fehlt", 400);
    const n = normalizeMap(body?.data);
    if (!n.ok) return fail(n.error, 400);
    const row = {
      name,
      chapter: Math.max(1, Math.min(99, Math.round(Number(body?.chapter) || 1))),
      active: body?.active !== false,
      data: n.data,
      updated_at: new Date().toISOString(),
    };
    const sb = supabaseAdmin();
    const id = String(body?.id ?? "").trim();
    if (id) {
      const { error } = await sb.from("adventure_maps").update(row).eq("id", id);
      if (error) return fail(`Speichern fehlgeschlagen: ${error.message}`, 500);
      return NextResponse.json({ ok: true, id });
    }
    const { data, error } = await sb.from("adventure_maps").insert(row).select("id").single();
    if (error || !data) return fail(`Anlegen fehlgeschlagen: ${error?.message ?? "?"}`, 500);
    return NextResponse.json({ ok: true, id: String((data as { id: string }).id) });
  } catch (e: unknown) {
    return fail(String((e as Error)?.message ?? e), 500);
  }
}
