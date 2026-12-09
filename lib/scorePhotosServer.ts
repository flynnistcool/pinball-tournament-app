// 📷 Score-Fotos laden (nur Server): Foto-Einträge + Runde/Flipper/Spieler/Scores + zeitlich begrenzte Links.
// Wird vom Admin (/api/score-photos/list) und vom Handy (/api/public/me/photos) genutzt.

import type { SupabaseClient } from "@supabase/supabase-js";
import { SCORE_PHOTO_BUCKET, SCORE_PHOTO_RETENTION_DAYS } from "@/lib/scorePhotos";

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

/**
 * 🗑 Alle Score-Fotos eines Turniers löschen: Bilddateien im Speicher + Einträge in score_photos.
 * Wirft nie – das Turnier-Löschen darf daran nicht scheitern (fehlende Tabelle, Speicherfehler → still weiter).
 * Muss VOR dem Löschen der Matches/des Turniers laufen, sonst sind die Pfade (per Cascade) schon weg.
 */
export async function deleteScorePhotos(sb: SupabaseClient, tournamentId: string): Promise<number> {
  let removed = 0;
  try {
    // in Paketen, damit auch > 1000 Fotos (Supabase-Grenze) vollständig erwischt werden
    for (let round = 0; round < 100; round++) {
      const { data, error } = await sb
        .from("score_photos")
        .select("id, path")
        .eq("tournament_id", tournamentId)
        .limit(500);
      if (error || !data || data.length === 0) break;
      const rows = data as { id: string; path: string | null }[];

      const paths = rows.map((r) => String(r.path ?? "")).filter(Boolean);
      for (let i = 0; i < paths.length; i += 100) {
        const { error: rmErr } = await sb.storage.from(SCORE_PHOTO_BUCKET).remove(paths.slice(i, i + 100));
        if (rmErr) console.error("score photos: Dateien löschen fehlgeschlagen:", rmErr.message);
      }

      const { error: delErr } = await sb
        .from("score_photos")
        .delete()
        .in("id", rows.map((r) => r.id));
      if (delErr) break; // nicht endlos dieselben Zeilen wiederholen
      removed += rows.length;
    }
  } catch (e) {
    console.error("score photos: Löschen fehlgeschlagen:", e);
  }
  return removed;
}

/**
 * 🖼️ Nur Zahlen: wie viele Fotos je Match + Spieler (Schlüssel "matchId:playerId").
 * Gezählt wird, wer das Foto gemacht hat ODER wessen Score damit gespeichert wurde (wie am Handy).
 * Fehlt die Tabelle → leeres Ergebnis.
 */
export async function countScorePhotos(sb: SupabaseClient, tournamentId: string): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (let from = 0; from < 50000; from += 1000) {
    const { data, error } = await sb
      .from("score_photos")
      .select("match_id, uploaded_by, player_ids")
      .eq("tournament_id", tournamentId)
      .order("id")
      .range(from, from + 999);
    if (error || !data) break;
    for (const r of data as { match_id: string; uploaded_by: string | null; player_ids: string[] | null }[]) {
      const ids = new Set<string>();
      if (r.uploaded_by) ids.add(String(r.uploaded_by));
      for (const p of r.player_ids ?? []) if (p) ids.add(String(p));
      for (const p of ids) {
        const key = `${r.match_id}:${p}`;
        counts[key] = (counts[key] ?? 0) + 1;
      }
    }
    if (data.length < 1000) break;
  }
  return counts;
}

/** zuletzt aufgeräumt (je Server-Instanz) – höchstens alle 6 Stunden */
let lastExpiredCleanup = 0;
const CLEANUP_EVERY_MS = 6 * 60 * 60 * 1000;

/**
 * 🧹 Score-Fotos von Turnieren löschen, die vor mehr als 30 Tagen (SCORE_PHOTO_RETENTION_DAYS) beendet wurden.
 * Läuft nebenbei (z. B. beim Laden der Turnierliste), höchstens alle 6 Stunden je Server-Instanz.
 * Kurzer Weg ohne Treffer: nur EINE kleine Abfrage nach Fotos, die älter als 30 Tage sind.
 * Turniere ohne finished_at (vor dieser Spalte beendet): zählt, sobald die Fotos selbst älter als 30 Tage sind.
 * Laufende Turniere werden nie angefasst. Wirft nie.
 */
export async function cleanupExpiredScorePhotos(sb: SupabaseClient): Promise<number> {
  const now = Date.now();
  if (now - lastExpiredCleanup < CLEANUP_EVERY_MS) return 0;
  lastExpiredCleanup = now;

  let removed = 0;
  try {
    const cutoffIso = new Date(now - SCORE_PHOTO_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();

    // Fotos, die alt genug sind (ein Turnier, das vor > 30 Tagen endete, hat nur solche Fotos)
    const { data: old, error } = await sb
      .from("score_photos")
      .select("tournament_id")
      .lt("created_at", cutoffIso)
      .limit(1000);
    if (error || !old || old.length === 0) return 0;
    const tids = Array.from(new Set((old as { tournament_id: string }[]).map((r) => String(r.tournament_id))));

    // Turnier-Status + Ende (finished_at fehlt evtl. als Spalte → ohne)
    let rows: { id: string; status: string | null; finished_at?: string | null }[] = [];
    const withEnd = await sb.from("tournaments").select("id, status, finished_at").in("id", tids);
    if (!withEnd.error) rows = (withEnd.data ?? []) as typeof rows;
    else {
      const plain = await sb.from("tournaments").select("id, status").in("id", tids);
      if (plain.error) return 0;
      rows = (plain.data ?? []) as typeof rows;
    }

    for (const t of rows) {
      if (String(t.status ?? "") !== "finished") continue;
      if (t.finished_at && new Date(t.finished_at).getTime() >= Date.parse(cutoffIso)) continue; // noch keine 30 Tage beendet
      removed += await deleteScorePhotos(sb, String(t.id));
    }
    if (removed) console.log(`score photos: ${removed} abgelaufene Fotos gelöscht`);
  } catch (e) {
    console.error("score photos: Aufräumen fehlgeschlagen:", e);
  }
  return removed;
}
