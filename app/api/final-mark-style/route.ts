// 🏆 Darstellung der Super-Finale-Markierung speichern – nur Admin (POST außerhalb /api/public → middleware.ts prüft Admin).
// POST { style: "line" | "bg" | "off" } → { ok, style }

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { FINAL_MARK_STYLE_KEY, FINAL_MARK_STYLES, type FinalMarkStyle } from "@/lib/finalMark";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const style = body?.style as FinalMarkStyle;
  if (!FINAL_MARK_STYLES.includes(style)) {
    return NextResponse.json({ ok: false, error: "style muss line, bg oder off sein" }, { status: 400 });
  }
  const sb = supabaseAdmin();
  const { error } = await sb
    .from("app_settings")
    .upsert({ key: FINAL_MARK_STYLE_KEY, value: { style }, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) {
    return NextResponse.json({ ok: false, error: `Speichern fehlgeschlagen: ${error.message}` }, { status: 500 });
  }
  return NextResponse.json({ ok: true, style }, { headers: { "Cache-Control": "no-store" } });
}
