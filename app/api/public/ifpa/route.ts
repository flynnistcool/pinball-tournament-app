// 🌍 Öffentliche IFPA-Daten (ohne Login): TV-Rangliste + öffentliche Profilseite.
// GET ?kind=club                 -> { ok, players } (nur Name/Optik + zwischengespeicherte IFPA-Werte)
// GET ?kind=results&profile=<id> -> { ok, results } (IFPA-Turnierergebnisse, 6 h zwischengespeichert)

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { ifpaConfigured } from "@/lib/ifpa";
import { fetchIfpaResults } from "@/lib/ifpaMore";
import { avatarOrIfpa } from "@/lib/ifpaShared";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const kind = sp.get("kind") ?? "club";
  const sb = supabaseAdmin();

  if (kind === "results") {
    const id = (sp.get("profile") ?? "").trim();
    if (!id) return NextResponse.json({ ok: false, error: "profile fehlt" }, { status: 400 });
    if (!ifpaConfigured()) return NextResponse.json({ ok: false, error: "IFPA nicht eingerichtet" }, { status: 503 });
    const { data } = await sb.from("profiles").select("ifpa_id").eq("id", id).maybeSingle();
    const ifpaId = Number((data as { ifpa_id?: number | null } | null)?.ifpa_id ?? 0);
    if (!ifpaId) return NextResponse.json({ ok: true, results: [] });
    try {
      return NextResponse.json({ ok: true, results: await fetchIfpaResults(ifpaId) });
    } catch (e) {
      return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "IFPA nicht erreichbar" }, { status: 502 });
    }
  }

  const { data, error } = await sb
    .from("profiles")
    .select("id, name, icon, color, avatar_url, is_bot, ifpa_id, ifpa_data, ifpa_fetched_at")
    .not("ifpa_id", "is", null)
    .order("name");
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  const players = ((data ?? []) as { is_bot?: boolean | null; avatar_url?: string | null; ifpa_data?: unknown }[])
    .filter((p) => p.is_bot !== true)
    .map((p) => ({ ...p, avatar_url: avatarOrIfpa(p.avatar_url, p.ifpa_data) }));
  return NextResponse.json({ ok: true, players });
}
