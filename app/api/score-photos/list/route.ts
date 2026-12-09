// 📷 Admin: Score-Fotos eines Turniers (mit Login – middleware), nur auf Knopfdruck geladen
// GET ?code=XYZ              → { ok: true, photos: ScorePhotoItem[] }   (alle Fotos)
// GET ?code=XYZ&match_id=ID  → { ok: true, photos }                     (nur dieses Match)
// GET ?code=XYZ&counts=1     → { ok: true, counts: { "matchId:playerId": n } }  (nur Zahlen, ohne Bilder)
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { countScorePhotos, loadScorePhotos } from "@/lib/scorePhotosServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const code = String(sp.get("code") ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });
  const matchId = String(sp.get("match_id") ?? "").trim() || undefined;

  const sb = supabaseAdmin();
  const { data: t, error: tErr } = await sb.from("tournaments").select("id").eq("code", code).maybeSingle();
  if (tErr) return NextResponse.json({ ok: false, error: tErr.message }, { status: 500 });
  if (!t) return NextResponse.json({ ok: false, error: "Turnier nicht gefunden" }, { status: 404 });

  if (sp.get("counts") === "1") {
    const counts = await countScorePhotos(sb, String(t.id));
    return NextResponse.json({ ok: true, counts }, { headers: { "Cache-Control": "no-store" } });
  }

  const r = await loadScorePhotos(sb, String(t.id), undefined, matchId);
  if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 500 });
  return NextResponse.json({ ok: true, photos: r.photos }, { headers: { "Cache-Control": "no-store" } });
}
