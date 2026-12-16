// ⭐ Stern-Score je Turnier-Platz (Spieler + Flipper + Runde) – für „⭐ von Stern“ im Admin und am Handy (nur Server!)
// Liefert nur Zahlen je match_id/player_id (keine Stern-Namen). Nichts wird gespeichert – das macht der Mensch.
// 🏆 Finale: Plätze heißen "final:<kind>:<ref>|<Spieler>" (lib/stern/finalBoards.ts); finalOpen = Finale-Plätze
// mit gerade laufender Stern-Liste (nur dort zeigt das Handy „⭐ bei Stern nachsehen“).

import { supabaseAdmin } from "@/lib/supabaseServer";
import { loadSuggestions } from "./tournamentApply";
import type { BoardRow } from "./tournamentBoards";
import { loadFinalSlots } from "./finalBoards";

export type SlotScore = { score: number; when: string };
export type SlotScores = { active: boolean; slots: Record<string, SlotScore>; finalOpen: string[] };
const CACHE_MS = 15 * 1000;
const cache = new Map<string, { at: number; data: SlotScores }>();

/** nach einem Sofort-Abruf: nächste Anfrage frisch aus der Datenbank */
export function clearSlotCache(code: string): void {
  cache.delete(code.trim().toUpperCase());
}

export async function loadSlotScores(code: string): Promise<SlotScores> {
  const c = code.trim().toUpperCase();
  const hit = cache.get(c);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const sb = supabaseAdmin();
  const slots: Record<string, SlotScore> = {};
  let active = false;
  let finalOpen: string[] = [];
  const t = await sb.from("tournaments").select("id, status, format").eq("code", c).maybeSingle();
  const tour = t.data as { id: string; status: string; format: string | null } | null;
  if (tour && tour.status !== "finished" && tour.format !== "best_score") {
    const bs = await sb.from("stern_tournament_boards").select("*").eq("tournament_id", tour.id);
    if (!bs.error && bs.data?.length) {
      active = (bs.data as BoardRow[]).some((b) => !b.closed_at);
      for (const s of await loadSuggestions(tour.id, bs.data as BoardRow[])) {
        if (!s.matchId || !s.playerId) continue;
        const key = `${s.matchId}|${s.playerId}`;
        if (!slots[key] || slots[key].score < s.sternScore) slots[key] = { score: s.sternScore, when: s.when };
      }
      const fin = await loadFinalSlots(tour.id, bs.data as BoardRow[]).catch(() => ({ slots: {}, open: [] as string[] }));
      Object.assign(slots, fin.slots);
      finalOpen = fin.open;
    }
  }
  const data = { active, slots, finalOpen };
  cache.set(c, { at: Date.now(), data });
  return data;
}
