// 📷 Score-Fotos laden (nur Server): Foto-Einträge + Runde/Flipper/Spieler/Scores + zeitlich begrenzte Links.
// Wird vom Admin (/api/score-photos/list) und vom Handy (/api/public/me/photos) genutzt.

import type { SupabaseClient } from "@supabase/supabase-js";
import { SCORE_PHOTO_BUCKET } from "@/lib/scorePhotos";

export type ScorePhotoItem = {
  id: string;
  match_id: string;
  created_at: string;
  url: string | null;
  round: number | null;
  machine: string | null;
  uploaded_by: { id: string; name: string } | null;
  /** Spieler, deren Scores mit diesem Foto gespeichert wurden (+ aktueller Score im Match) */
  players: { id: string; name: string; score: number | null }[];
  /** Foto hochgeladen, aber (noch) kein Score damit gespeichert */
  unused: boolean;
  /** erkannter Text (für "↩️ Score übernehmen") */
  ocr_text: string | null;
};

/** Links gelten 1 Stunde */
const URL_TTL_SEC = 60 * 60;

export async function loadScorePhotos(
  sb: SupabaseClient,
  tournamentId: string,
  onlyPlayerId?: string,
  onlyMatchId?: string
): Promise<{ ok: true; photos: ScorePhotoItem[] } | { ok: false; error: string }> {
  const query = (cols: string) => {
    let q = sb.from("score_photos").select(cols).eq("tournament_id", tournamentId);
    if (onlyMatchId) q = q.eq("match_id", onlyMatchId);
    return q.order("created_at", { ascending: false }).limit(1000);
  };
  const base = "id, match_id, uploaded_by, player_ids, path, created_at";
  let { data: rows, error } = await query(base + ", ocr_text");
  // Spalte ocr_text noch nicht angelegt (SQL-Nachtrag) → ohne
  if (error && /ocr_text/i.test(error.message)) ({ data: rows, error } = await query(base));
  if (error) {
    const hint = /score_photos/i.test(error.message) ? " – bitte zuerst supabase_score_photos.sql ausführen" : "";
    return { ok: false, error: error.message + hint };
  }

  type Row = {
    id: string;
    match_id: string;
    uploaded_by: string | null;
    player_ids: string[] | null;
    path: string;
    created_at: string;
    ocr_text?: string | null;
  };
  let list = (rows ?? []) as unknown as Row[];
  // Spieler: nur Fotos mit eigenem Score oder selbst hochgeladen
  if (onlyPlayerId) {
    list = list.filter(
      (r) => String(r.uploaded_by ?? "") === onlyPlayerId || (r.player_ids ?? []).map(String).includes(onlyPlayerId)
    );
  }
  if (!list.length) return { ok: true, photos: [] };

  const matchIds = Array.from(new Set(list.map((r) => String(r.match_id))));
  const { data: matches } = await sb.from("matches").select("id, round_id, machine_id").in("id", matchIds);
  const roundIds = Array.from(new Set((matches ?? []).map((m: { round_id: string | null }) => m.round_id).filter(Boolean))) as string[];
  const machineIds = Array.from(new Set((matches ?? []).map((m: { machine_id: string | null }) => m.machine_id).filter(Boolean))) as string[];
  const [{ data: rounds }, { data: machines }, { data: players }, { data: mps }, signed] = await Promise.all([
    roundIds.length ? sb.from("rounds").select("id, number").in("id", roundIds) : Promise.resolve({ data: [] as { id: string; number: number }[] }),
    machineIds.length ? sb.from("machines").select("id, name").in("id", machineIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    sb.from("players").select("id, name").eq("tournament_id", tournamentId),
    sb.from("match_players").select("match_id, player_id, score").in("match_id", matchIds),
    sb.storage.from(SCORE_PHOTO_BUCKET).createSignedUrls(list.map((r) => r.path), URL_TTL_SEC),
  ]);

  const matchById = new Map((matches ?? []).map((m: { id: string; round_id: string | null; machine_id: string | null }) => [String(m.id), m]));
  const roundNo = new Map((rounds ?? []).map((r: { id: string; number: number }) => [String(r.id), Number(r.number)]));
  const machineName = new Map((machines ?? []).map((m: { id: string; name: string }) => [String(m.id), String(m.name ?? "")]));
  const playerName = new Map((players ?? []).map((p: { id: string; name: string }) => [String(p.id), String(p.name ?? "?")]));
  const scoreOf = new Map(
    (mps ?? []).map((x: { match_id: string; player_id: string; score: number | string | null }) => [
      `${x.match_id}:${x.player_id}`,
      x.score == null || x.score === "" ? null : Number(x.score),
    ])
  );
  const urlByPath = new Map<string, string>();
  for (const s of signed.data ?? []) if (s.path && s.signedUrl) urlByPath.set(s.path, s.signedUrl);

  const photos: ScorePhotoItem[] = list.map((r) => {
    const m = matchById.get(String(r.match_id));
    const pids = (r.player_ids ?? []).map(String);
    return {
      id: String(r.id),
      match_id: String(r.match_id),
      created_at: String(r.created_at),
      url: urlByPath.get(r.path) ?? null,
      round: m?.round_id ? roundNo.get(String(m.round_id)) ?? null : null,
      machine: m?.machine_id ? machineName.get(String(m.machine_id)) ?? null : null,
      uploaded_by: r.uploaded_by ? { id: String(r.uploaded_by), name: playerName.get(String(r.uploaded_by)) ?? "?" } : null,
      players: pids.map((id) => ({ id, name: playerName.get(id) ?? "?", score: scoreOf.get(`${r.match_id}:${id}`) ?? null })),
      unused: pids.length === 0,
      ocr_text: r.ocr_text ?? null,
    };
  });
  return { ok: true, photos };
}
