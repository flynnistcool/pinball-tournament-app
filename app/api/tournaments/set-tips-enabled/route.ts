// 🔮 Tippspiel pro Turnier an/aus (tournaments.tips_enabled, supabase_tournament_tips.sql)
// POST { code, enabled: boolean }
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { code?: unknown; enabled?: unknown };
  const code = String(body.code ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });
  if (typeof body.enabled !== "boolean") {
    return NextResponse.json({ ok: false, error: "enabled fehlt" }, { status: 400 });
  }

  const sb = supabaseAdmin();
  const { error } = await sb.from("tournaments").update({ tips_enabled: body.enabled }).eq("code", code);
  if (error) {
    const hint = /tips_enabled/i.test(error.message) ? " – bitte zuerst supabase_tournament_tips.sql ausführen" : "";
    return NextResponse.json({ ok: false, error: error.message + hint }, { status: 500 });
  }
  return NextResponse.json({ ok: true, tips_enabled: body.enabled }, { headers: { "Cache-Control": "no-store" } });
}
