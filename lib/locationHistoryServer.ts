// 📍 Turnier-Verlauf EINER Location (nur Server): alle echten Turniere dort bis einschließlich des aktuellen.
// „Echt“ = beendet (oder das aktuelle), kein Abenteuer/Arcade, mind. 2 Menschen (🏋️ Training zählt nicht).
// Genutzt von: 👋 Willkommen zurück (XP + Ticker), 📱 Begrüßungskarte am Handy.

import type { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllIn } from "@/lib/supabaseChunks";
import { isExcludedProfile, type StatsExclusions } from "@/lib/statsExclusions";
import type { XpLocationTournament } from "@/lib/xpRules";

type Sb = ReturnType<typeof supabaseAdmin>;

export type LocPlayer = { id: string; profileId: string; name: string };
export type LocTournament = {
  id: string;
  code: string | null;
  name: string | null;
  format: string | null;
  at: string | null;
  current: boolean;
  /** menschliche Spieler (ohne Bots/Platzhalter) */
  players: LocPlayer[];
  /** deren Profile (ohne Doppelte) */
  profiles: string[];
};

/** älteste zuerst; das aktuelle Turnier steht (wenn es mind. 2 Menschen hat) am Ende */
export async function loadLocationTournaments(
  sb: Sb,
  t: { id: string; location_id: string | null; created_at: string | null },
  ex: StatsExclusions
): Promise<LocTournament[]> {
  if (!t.location_id) return [];
  const tid = String(t.id);
  type TR = { id: string; code: string | null; name: string | null; format: string | null; created_at: string | null; status: string | null; adventure_run_id?: string | null; arcade_mode?: boolean | null };
  const sel = (cols: string) =>
    sb
      .from("tournaments")
      .select(cols)
      .eq("location_id", t.location_id as string)
      .lte("created_at", t.created_at ?? new Date().toISOString())
      .order("created_at");
  let r = await sel("id, code, name, format, created_at, status, adventure_run_id, arcade_mode");
  if (r.error) r = await sel("id, code, name, format, created_at, status, adventure_run_id");
  if (r.error) r = await sel("id, code, name, format, created_at, status");
  if (r.error) throw new Error(r.error.message);
  const ts = ((r.data ?? []) as unknown as TR[]).filter(
    (x) => (String(x.id) === tid || x.status === "finished") && !x.adventure_run_id && !x.arcade_mode
  );
  if (!ts.some((x) => String(x.id) === tid)) ts.push({ id: tid, code: null, name: null, format: null, created_at: t.created_at, status: null });

  const pl = await fetchAllIn<{ id: string; tournament_id: string; profile_id: string | null; name: string | null }>(
    ts.map((x) => String(x.id)),
    (chunk) => sb.from("players").select("id, tournament_id, profile_id, name").in("tournament_id", chunk).order("id") as never
  );
  if (pl.error) throw new Error(pl.error.message);
  const byT = new Map<string, LocPlayer[]>();
  for (const p of pl.data) {
    if (!p.profile_id || isExcludedProfile(ex, String(p.profile_id))) continue;
    const arr = byT.get(String(p.tournament_id)) ?? [];
    arr.push({ id: String(p.id), profileId: String(p.profile_id), name: String(p.name ?? "?") });
    byT.set(String(p.tournament_id), arr);
  }
  return ts
    .map((x) => {
      const players = byT.get(String(x.id)) ?? [];
      return {
        id: String(x.id),
        code: x.code,
        name: x.name,
        format: x.format,
        at: x.created_at,
        current: String(x.id) === tid,
        players,
        profiles: Array.from(new Set(players.map((p) => p.profileId))),
      };
    })
    .filter((x) => x.profiles.length >= 2)
    .sort((a, b) => String(a.at ?? "").localeCompare(String(b.at ?? "")) || (a.current ? 1 : b.current ? -1 : 0));
}

/** Form für lib/xpRules welcomeBackEvents */
export const asXpLocationList = (list: readonly LocTournament[]): XpLocationTournament[] =>
  list.map((x) => ({ id: x.id, at: x.at, profiles: x.profiles }));
