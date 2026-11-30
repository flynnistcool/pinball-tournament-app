// 🏅 IFPA-Turnierergebnisse eines Profils: GET ?id=<profileId> -> { ok, results: IfpaResult[] }
// (öffentliche Profilseite nutzt /api/public/ifpa?kind=results)

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { ifpaConfigured } from "@/lib/ifpa";
import { fetchIfpaResults } from "@/lib/ifpaMore";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const id = sp.get("id")?.trim() ?? "";
  const direct = Math.round(Number(sp.get("ifpa") ?? 0)) || 0; // 🌍 direkt per IFPA-Nummer (z. B. Weltrangliste)
  if (!id && !direct) return NextResponse.json({ ok: false, error: "id fehlt" }, { status: 400 });
  if (!ifpaConfigured()) return NextResponse.json({ ok: false, error: "IFPA_API_KEY fehlt" }, { status: 503 });
  let ifpaId = direct;
  if (!ifpaId) {
    const sb = supabaseAdmin();
    const { data, error } = await sb.from("profiles").select("ifpa_id").eq("id", id).maybeSingle();
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    ifpaId = Number((data as { ifpa_id?: number | null } | null)?.ifpa_id ?? 0);
  }
  if (!ifpaId) return NextResponse.json({ ok: false, error: "Keine IFPA-Nummer hinterlegt" }, { status: 404 });
  try {
    return NextResponse.json({ ok: true, results: await fetchIfpaResults(ifpaId) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "IFPA nicht erreichbar" }, { status: 502 });
  }
}
