// 📷 Score-Fotos: gemeinsame Konstanten (Bucket, Pfade, Aufbewahrung)
// SQL: supabase_score_photos.sql (Tabelle score_photos, tournaments.photo_required, Bucket score-photos)

export const SCORE_PHOTO_BUCKET = "score-photos";

/** Fotos werden so viele Tage nach Turnierende gelöscht */
export const SCORE_PHOTO_RETENTION_DAYS = 30;

/** So lange nach dem Hochladen darf ein Foto beim Speichern verwendet werden */
export const SCORE_PHOTO_MAX_AGE_MS = 3 * 60 * 60 * 1000;

/** max. Größe eines (verkleinerten) Fotos */
export const SCORE_PHOTO_MAX_BYTES = 2_500_000;

/** Speicherpfad: <turnier>/<match>/<foto-id>.jpg – so lässt sich ein ganzes Turnier am Stück löschen */
export function scorePhotoPath(tournamentId: string, matchId: string, photoId: string): string {
  return `${tournamentId}/${matchId}/${photoId}.jpg`;
}
