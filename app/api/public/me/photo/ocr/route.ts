// 🔍 Handy: Texterkennung für ein schon gespeichertes Score-Foto noch einmal laufen lassen
// ("Score auslesen" in der Galerie – z. B. alte Fotos ohne erkannten Text).
// POST { code, t, photo_id }  (öffentlich, aber nur mit gültigem QR-Token)
// Erlaubt nur für eigene Fotos: selbst hochgeladen ODER mit eigenem Score gespeichert.
// → { ok: true, text }  (Text wird in score_photos.ocr_text gemerkt; fehlt die Spalte: egal)

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { readPlayerToken } from "@/lib/playerLink";
import { POST as ocrPost } from "@/app/api/ocr/route";
import { SCORE_PHOTO_BUCKET } from "@/lib/scorePhotos";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const code = String(body.code ?? "").trim().toUpperCase();
  const myId = readPlayerToken(String(body.t ?? ""));
  const photoId = String(body.photo_id ?? "").trim();

  if (!code) return fail("Code fehlt", 400);
  if (!myId) return fail("Ungültiger QR-Code", 403);
  if (!photoId) return fail("photo_id fehlt", 400);

  const sb = supabaseAdmin();
  const { data: t, error: tErr } = await sb.from("tournaments").select("id").eq("code", code).maybeSingle();
  if (tErr) return fail(tErr.message, 500);
  if (!t) return fail("Turnier nicht gefunden", 404);

  const { data: ph, error: phErr } = await sb
    .from("score_photos")
    .select("id, tournament_id, uploaded_by, player_ids, path")
    .eq("id", photoId)
    .eq("tournament_id", t.id)
    .maybeSingle();
  if (phErr) return fail(phErr.message, 500);
  if (!ph) return fail("Foto nicht gefunden", 404);
  const row = ph as { uploaded_by: string | null; player_ids: string[] | null; path: string | null };
  const mine = String(row.uploaded_by ?? "") === myId || (row.player_ids ?? []).map(String).includes(myId);
  if (!mine) return fail("Das ist nicht dein Foto", 403);
  if (!row.path) return fail("Foto fehlt", 404);

  // Bild aus dem privaten Speicher holen
  const { data: blob, error: dlErr } = await sb.storage.from(SCORE_PHOTO_BUCKET).download(row.path);
  if (dlErr || !blob) return fail("Foto konnte nicht geladen werden", 500);
  const b64 = Buffer.from(await blob.arrayBuffer()).toString("base64");

  // Texterkennung (wie /api/ocr)
  let text = "";
  try {
    const res = await ocrPost(
      new Request("http://localhost/internal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: b64 }),
      })
    );
    const j = (await res.json().catch(() => ({}))) as { text?: string };
    if (!res.ok) return fail("Texterkennung gerade nicht möglich – bitte Score eintippen", 502);
    text = String(j?.text ?? "");
  } catch {
    return fail("Texterkennung gerade nicht möglich – bitte Score eintippen", 502);
  }

  // merken (fehlt die Spalte ocr_text: egal, dann nur diese Antwort)
  if (text) await sb.from("score_photos").update({ ocr_text: text.slice(0, 2000) }).eq("id", photoId);

  return NextResponse.json({ ok: true, text }, { headers: { "Cache-Control": "no-store" } });
}
