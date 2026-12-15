// ⭐ Stern-Scores während des Turniers abholen (nur Server!)
//
// pollTournament(code) hängt an der Abfrage, die die Turnier-Seite ohnehin alle 12 s macht (/api/tournaments/load):
// höchstens ~1× pro Minute Stern fragen. Eingetragen wird NICHTS – die Werte erscheinen als „⭐ von Stern“
// neben dem Score-Feld (Admin) bzw. vorausgefüllt am Handy; gespeichert wird nur von Hand.

import { supabaseAdmin } from "@/lib/supabaseServer";
import { sternConfigured } from "./client";
import { fetchTournamentBoards } from "./tournamentBoards";

const POLL_GAP_MS = 50 * 1000; // je Server-Instanz; die Stern-Anfrage selbst ist zusätzlich in der DB gedrosselt
const BUDGET_MS = 8000;
const lastPoll = new Map<string, number>();

/** Wird bei jeder Turnier-Abfrage aufgerufen – macht fast immer nichts (gedrosselt, nur mit offener Stern-Liste) */
export async function pollTournament(code: string): Promise<void> {
  const c = code.trim().toUpperCase();
  if (!c || !sternConfigured()) return;
  const now = Date.now();
  if (now - (lastPoll.get(c) || 0) < POLL_GAP_MS) return;
  lastPoll.set(c, now);
  try {
    const sb = supabaseAdmin();
    const t = await sb.from("tournaments").select("id, status").eq("code", c).maybeSingle();
    const tour = t.data as { id: string; status: string } | null;
    if (!tour || tour.status === "finished") return;
    const open = await sb
      .from("stern_tournament_boards")
      .select("id", { count: "exact", head: true })
      .eq("tournament_id", tour.id)
      .is("stern_deleted_at", null);
    if (open.error || !open.count) return; // kein Stern-Turnier (oder SQL fehlt)
    const work = fetchTournamentBoards(false).catch((err) =>
      console.warn("[stern] Turnier-Abfrage fehlgeschlagen:", err instanceof Error ? err.message : err)
    );
    await Promise.race([work, new Promise((r) => setTimeout(r, BUDGET_MS))]);
  } catch (err) {
    console.warn("[stern] Turnier-Abfrage fehlgeschlagen:", err instanceof Error ? err.message : err);
  }
}
