// 🗺️ Abenteuer-Ausnahme für Bot-Daten, Siegchance, Ø/Bestwerte (Nutzer 2026-11-29):
// Normale Turniere zählen erst, wenn sie beendet sind. Abenteuer-Turniere bleiben aber offen, bis das Kapitel
// abgeschlossen ist – deshalb zählt dort jeder FERTIG gespielte Kampf sofort. Nur der gerade laufende Kampf
// (state.fight.matchId des Spielstands) zählt noch nicht. Bot-Scores werden wie immer an den Aufrufstellen
// aussortiert. ⏪ Zurück / 🗑 Löschen entfernen Runden bzw. Turniere → deren Scores sind dann automatisch raus.

import type { supabaseAdmin } from "@/lib/supabaseServer";

type Sb = ReturnType<typeof supabaseAdmin>;

export type OpenAdventureTournament = {
  id: string;
  name: string | null;
  format: string | null;
  extraball: boolean | null;
  created_at: string | null;
  play_minutes: number | null;
  location_id: string | null;
};

/**
 * Noch offene Abenteuer-Turniere (optional nur einer Location) + die Matches, die gerade als Kampf laufen
 * und deshalb noch nicht zählen. Fehlt die Spalte adventure_run_id o. Ä. → leer (dann gilt die alte Regel).
 */
export async function loadOpenAdventureScope(
  sb: Sb,
  opts?: { locationId?: string | null }
): Promise<{ tournaments: OpenAdventureTournament[]; skipMatchIds: Set<string> }> {
  const empty = { tournaments: [] as OpenAdventureTournament[], skipMatchIds: new Set<string>() };
  let q = sb
    .from("tournaments")
    .select("id, name, format, extraball, created_at, play_minutes, location_id, adventure_run_id")
    .not("adventure_run_id", "is", null)
    .neq("status", "finished");
  if (opts?.locationId) q = q.eq("location_id", opts.locationId);
  const { data, error } = await q;
  if (error || !data?.length) return empty;
  const rows = data as (OpenAdventureTournament & { adventure_run_id: string | null })[];

  const runIds = Array.from(new Set(rows.map((r) => String(r.adventure_run_id ?? "")).filter(Boolean)));
  const skipMatchIds = new Set<string>();
  if (runIds.length) {
    const { data: runs } = await sb.from("adventure_runs").select("id, state").in("id", runIds);
    for (const r of (runs ?? []) as { state: unknown }[]) {
      const st = r.state as { fight?: { matchId?: unknown } | null } | null;
      const mid = st?.fight?.matchId;
      if (mid) skipMatchIds.add(String(mid));
    }
  }
  return {
    tournaments: rows.map(({ adventure_run_id: _ignored, ...t }) => t),
    skipMatchIds,
  };
}
