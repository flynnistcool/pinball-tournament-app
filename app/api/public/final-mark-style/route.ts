// 🏆 Darstellung der Super-Finale-Markierung (Top 4) lesen – öffentlich (TV + Handy ohne Login).
// GET → { ok, style }   (Speichern: POST /api/final-mark-style, nur Admin)

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { DEFAULT_FINAL_MARK_STYLE, FINAL_MARK_STYLE_KEY, normalizeFinalMarkStyle } from "@/lib/finalMark";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function GET() {
  const sb = supabaseAdmin();
  const { data, error } = await sb.from("app_settings").select("value").eq("key", FINAL_MARK_STYLE_KEY).maybeSingle();
  const style = error || !data ? DEFAULT_FINAL_MARK_STYLE : normalizeFinalMarkStyle((data as any).value?.style);
  return NextResponse.json({ ok: true, style }, { headers: NO_STORE });
}
