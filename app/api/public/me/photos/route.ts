// 📷 Handy: eigene Score-Fotos (nur mit gültigem QR-Token; nur Fotos mit eigenem Score oder selbst hochgeladen)
// GET ?code=XYZ&t=TOKEN[&match_id=…] → { ok: true, photos: ScorePhotoItem[] }  (match_id: nur dieser Flipper/Match)
// GET …&match_id=…&count=1 → { ok: true, count }  (nur Anzahl, für das Zähler-Bläschen am 🖼️-Knopf)
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { readPlayerToken } from "@/lib/playerLink";
import { loadScorePhotos } from "@/lib/scorePhotosServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = String(url.searchParams.get("code") ?? "").trim().toUpperCase();
  const myId = readPlayerToken(url.searchParams.get("t"));
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });
  if (!myId) return NextResponse.json({ ok: false, error: "Ungültiger QR-Code" }, { status: 403 });

  const sb = supabaseAdmin();
  const { data: t, error: tErr } = await sb.from("tournaments").select("id").eq("code", code).maybeSingle();
  if (tErr) return NextResponse.json({ ok: false, error: tErr.message }, { status: 500 });
  if (!t) return NextResponse.json({ ok: false, error: "Turnier nicht gefunden" }, { status: 404 });

  const { data: p } = await sb.from("players").select("id").eq("id", myId).eq("tournament_id", t.id).maybeSingle();
  if (!p) return NextResponse.json({ ok: false, error: "Spieler gehört nicht zu diesem Turnier" }, { status: 403 });

  const matchId = String(url.searchParams.get("match_id") ?? "").trim() || undefined;

  // nur zählen (günstig, ohne Links)
  if (url.searchParams.get("count") === "1" && matchId) {
    const { count, error } = await sb
      .from("score_photos")
      .select("id", { count: "exact", head: true })
      .eq("tournament_id", t.id)
      .eq("match_id", matchId)
      .or(`uploaded_by.eq.${myId},player_ids.cs.{${myId}}`);
    if (error) return NextResponse.json({ ok: true, count: 0 }, { headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ ok: true, count: count ?? 0 }, { headers: { "Cache-Control": "no-store" } });
  }

  const r = await loadScorePhotos(sb, String(t.id), String(myId), matchId);
  if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 500 });
  return NextResponse.json({ ok: true, photos: r.photos }, { headers: { "Cache-Control": "no-store" } });
}
