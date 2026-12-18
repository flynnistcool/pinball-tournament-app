// 🎭 Globales Rang-Thema (app_settings, Schlüssel XP_RANK_THEME_KEY) lesen/speichern – nur Server.
import type { supabaseAdmin } from "@/lib/supabaseServer";
import { XP_RANK_THEME_KEY, normalizeXpRankTheme } from "@/lib/xpRanks";

type Sb = ReturnType<typeof supabaseAdmin>;

export async function loadXpRankTheme(sb: Sb): Promise<string | null> {
  const { data, error } = await sb.from("app_settings").select("value").eq("key", XP_RANK_THEME_KEY).maybeSingle();
  if (error) return null;
  return normalizeXpRankTheme((data as { value?: { theme?: unknown } } | null)?.value?.theme);
}

export async function saveXpRankTheme(sb: Sb, theme: unknown): Promise<{ ok: true; theme: string | null } | { ok: false; error: string }> {
  const id = normalizeXpRankTheme(theme);
  if (theme && theme !== "standard" && !id) return { ok: false, error: "Unbekanntes Thema" };
  const { error } = await sb
    .from("app_settings")
    .upsert({ key: XP_RANK_THEME_KEY, value: { theme: id }, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) return { ok: false, error: `Speichern fehlgeschlagen: ${error.message}` };
  return { ok: true, theme: id };
}
