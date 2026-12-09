// 📷 Handy: Score-Foto hochladen (Beweisfoto) + Texterkennung in einem Schritt.
// POST { code, t, match_id, imageBase64 }  (öffentlich, aber nur mit gültigem QR-Token)
// → Foto in den privaten Bucket "score-photos", Eintrag in score_photos (player_ids erst beim Speichern),
//   danach OCR wie /api/ocr. Antwort: { ok: true, photo_id, text, ocr_ok }
// Schlägt nur die Texterkennung fehl, bleibt das Foto trotzdem gespeichert (ocr_ok: false).

import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { readPlayerToken } from "@/lib/playerLink";
import { POST as ocrPost } from "@/app/api/ocr/route";
import { SCORE_PHOTO_BUCKET, SCORE_PHOTO_MAX_BYTES, scorePhotoPath } from "@/lib/scorePhotos";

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
  const matchId = String(body.match_id ?? "").trim();
  const raw = String(body.imageBase64 ?? "");
  const b64 = raw.includes("base64,") ? raw.slice(raw.indexOf("base64,") + 7) : raw;

  if (!code) return fail("Code fehlt", 400);
  if (!myId) return fail("Ungültiger QR-Code", 403);
  if (!matchId) return fail("match_id fehlt", 400);
  if (!b64) return fail("Kein Foto", 400);

  const bytes = Buffer.from(b64, "base64");
  if (!bytes.length) return fail("Kein Foto", 400);
  if (bytes.length > SCORE_PHOTO_MAX_BYTES) return fail("Foto zu groß", 413);

  const sb = supabaseAdmin();
  const { data: t, error: tErr } = await sb.from("tournaments").select("id, status").eq("code", code).maybeSingle();
  if (tErr) return fail(tErr.message, 500);
  if (!t) return fail("Turnier nicht gefunden", 404);
  if (String(t.status ?? "") === "finished") return fail("Das Turnier ist beendet", 403);

  // Spieler muss in diesem Match (dieses Turniers) spielen
  const { data: m } = await sb
    .from("matches")
    .select("id, rounds!inner(tournament_id)")
    .eq("id", matchId)
    .eq("rounds.tournament_id", t.id)
    .maybeSingle();
  if (!m) return fail("Match nicht gefunden", 404);
  const { data: mp } = await sb
    .from("match_players")
    .select("player_id")
    .eq("match_id", matchId)
    .eq("player_id", myId)
    .maybeSingle();
  if (!mp) return fail("Du spielst nicht in diesem Match", 403);

  // 1) Foto speichern
  const photoId = randomUUID();
  const path = scorePhotoPath(String(t.id), matchId, photoId);
  const { error: upErr } = await sb.storage
    .from(SCORE_PHOTO_BUCKET)
    .upload(path, bytes, { contentType: "image/jpeg", upsert: false });
  if (upErr) {
    const hint = /bucket/i.test(upErr.message) ? " – bitte zuerst supabase_score_photos.sql ausführen" : "";
    return fail("Foto konnte nicht gespeichert werden: " + upErr.message + hint, 500);
  }
  const { error: insErr } = await sb
    .from("score_photos")
    .insert({ id: photoId, tournament_id: t.id, match_id: matchId, uploaded_by: myId, path });
  if (insErr) {
    await sb.storage.from(SCORE_PHOTO_BUCKET).remove([path]);
    const hint = /score_photos/i.test(insErr.message) ? " – bitte zuerst supabase_score_photos.sql ausführen" : "";
    return fail("Foto konnte nicht gespeichert werden: " + insErr.message + hint, 500);
  }

  // 2) Texterkennung (wie /api/ocr)
  let text = "";
  let ocrOk = false;
  try {
    const res = await ocrPost(
      new Request("http://localhost/internal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: b64 }),
      })
    );
    const j = (await res.json().catch(() => ({}))) as { text?: string };
    ocrOk = res.ok;
    text = String(j?.text ?? "");
  } catch {
    ocrOk = false;
  }

  // erkannten Text merken (für "↩️ Score übernehmen" in der Galerie; fehlt die Spalte: egal)
  if (text) await sb.from("score_photos").update({ ocr_text: text.slice(0, 2000) }).eq("id", photoId);

  return NextResponse.json({ ok: true, photo_id: photoId, text, ocr_ok: ocrOk });
}
