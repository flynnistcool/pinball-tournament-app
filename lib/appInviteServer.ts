// 📲 Einladung „App-Konto anlegen“ (nur Server): Spielerprofil ist mit KEINEM App-Login verknüpft (profile_links).
// Genutzt von der 📱 Begrüßungskarte (Hinweis-Text) und /api/public/me/app-invite (feste Leiste unten am Handy).
// Fehler → false (dann eben keine Einladung).
import type { supabaseAdmin } from "@/lib/supabaseServer";

type Sb = ReturnType<typeof supabaseAdmin>;

export async function needsAppInvite(sb: Sb, profileId: string): Promise<boolean> {
  try {
    const r = await sb.from("profile_links").select("profile_id", { count: "exact", head: true }).eq("profile_id", profileId);
    return !r.error && (r.count ?? 0) === 0;
  } catch {
    return false;
  }
}
