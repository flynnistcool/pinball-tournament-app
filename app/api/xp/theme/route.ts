// 🎭 Globales Rang-Thema (Admin): GET → { ok, theme } · POST { theme } → speichern ("" / "standard" = normal).
// Gilt überall (Admin, Handy, Profil). Gespeichert in app_settings (lib/xpThemeServer). Login nötig (middleware).
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { loadXpRankTheme, saveXpRankTheme } from "@/lib/xpThemeServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET() {
  const theme = await loadXpRankTheme(supabaseAdmin());
  return NextResponse.json({ ok: true, theme }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { theme?: unknown };
  const r = await saveXpRankTheme(supabaseAdmin(), String(body.theme ?? "").trim());
  if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 400 });
  return NextResponse.json({ ok: true, theme: r.theme }, { headers: { "Cache-Control": "no-store" } });
}
