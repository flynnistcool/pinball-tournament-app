// ⭐ Stern-Abgleich nach Turnier-Änderungen (nur Server!)
// Wird um bestehende Turnier-Routen gelegt (Runde anlegen, Platzierung, Best-Score-Start, Timer, Turnier beenden):
//   export const POST = withSternSync(handlePost);
// Jede dieser Aktionen zählt als Aktivität: das Turnier wird DAS Stern-Turnier (andere gehen in Stern-Pause).
// Ausnahmen: Turnier beenden ({ activity: false }) und Einträge, die Stern selbst macht (entered_by „⭐ Stern“).
// Ohne Stern-Zugangsdaten oder ohne verknüpfte Flipper an der Location passiert nichts. Fehler werden nur geloggt –
// die eigentliche Turnier-Aktion ist dann längst gespeichert und bleibt davon unberührt.

import { supabaseAdmin } from "@/lib/supabaseServer";
import { sternConfigured } from "./client";
import { cleanupBoards, markActivity, syncTournament } from "./tournamentBoards";

const BUDGET_MS = 8000; // länger wartet die Turnier-Aktion nie auf Stern (der nächste Abgleich holt Fehlendes nach)

export const STERN_ENTERED_BY = "⭐ Stern";

export function withSternSync(handler: (req: Request) => Promise<Response>, opts: { activity?: boolean } = {}) {
  return async (req: Request): Promise<Response> => {
    const body = (await req.clone().json().catch(() => null)) as { code?: unknown; entered_by?: unknown } | null;
    const res = await handler(req);
    const code = String(body?.code ?? "").trim().toUpperCase();
    const activity = opts.activity !== false && body?.entered_by !== STERN_ENTERED_BY;
    if (res.status < 400 && code) await sternAfterChange(code, activity);
    return res;
  };
}

export async function sternAfterChange(code: string, activity = true): Promise<void> {
  if (!sternConfigured()) return;
  try {
    const sb = supabaseAdmin();
    const t = await sb.from("tournaments").select("id, location_id").eq("code", code).maybeSingle();
    const tour = t.data as { id: string; location_id: string | null } | null;
    if (t.error || !tour?.location_id) return;
    const lm = await sb
      .from("location_machines")
      .select("id", { count: "exact", head: true })
      .eq("location_id", tour.location_id)
      .not("stern_machine_id", "is", null);
    if (lm.error || !lm.count) return; // keine Stern-Flipper an dieser Location (oder SQL noch nicht ausgeführt)
    const work = (async () => {
      if (activity) await markActivity(tour.id);
      await syncTournament(tour.id);
      await cleanupBoards();
    })().catch((err) => console.warn("[stern] Turnier-Abgleich fehlgeschlagen:", err instanceof Error ? err.message : err));
    await Promise.race([work, new Promise((r) => setTimeout(r, BUDGET_MS))]);
  } catch (err) {
    console.warn("[stern] Turnier-Abgleich fehlgeschlagen:", err instanceof Error ? err.message : err);
  }
}
