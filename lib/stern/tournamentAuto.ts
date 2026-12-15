// ⚡ Stern-Scores automatisch ins Turnier eintragen (nur Server!)
//
// Schalter je Turnier (stern_state „auto_apply:<turnier-id>“ = true). Turnier-Regel des Veranstalters:
// Während des Turniers sind eingeloggte Trainingsspiele verboten – jedes Stern-Spiel eines Turnier-Spielers auf
// einem Turnier-Flipper ist also ein Turnier-Spiel. Eingetragen wird trotzdem NUR in leere Felder.
//
// pollTournament(code) hängt an der Abfrage, die die Turnier-Seite ohnehin alle 12 s macht (/api/tournaments/load):
// höchstens ~1× pro Minute Stern fragen, dann (wenn Schalter an) neue Scores eintragen.

import { supabaseAdmin } from "@/lib/supabaseServer";
import { sternConfigured } from "./client";
import { deleteState, writeState } from "./store";
import { applySuggestions, loadSuggestions } from "./tournamentApply";
import { fetchTournamentBoards, isSternOff, type BoardRow } from "./tournamentBoards";

const KEY = (id: string) => `auto_apply:${id}`;
const POLL_GAP_MS = 50 * 1000; // je Server-Instanz; die Stern-Anfrage selbst ist zusätzlich in der DB gedrosselt
const BUDGET_MS = 8000;
const lastPoll = new Map<string, number>();

export async function setAutoApply(tournamentId: string, on: boolean): Promise<void> {
  if (on) await writeState(KEY(tournamentId), true);
  else await deleteState(KEY(tournamentId));
}

/** Turnier-IDs mit eingeschaltetem Automatik-Eintragen */
export async function autoApplyIds(): Promise<Set<string>> {
  const r = await supabaseAdmin().from("stern_state").select("key").like("key", "auto_apply:%");
  return new Set(((r.data || []) as { key: string }[]).map((x) => x.key.slice("auto_apply:".length)));
}

/** Neue Stern-Scores eines Turniers eintragen (nur leere Felder) */
export async function autoApply(tournamentId: string): Promise<number> {
  const sb = supabaseAdmin();
  const t = await sb.from("tournaments").select("status, format").eq("id", tournamentId).maybeSingle();
  const info = t.data as { status: string; format: string | null } | null;
  if (!info || info.status === "finished" || info.format === "best_score") return 0;
  if (await isSternOff(tournamentId)) return 0;
  const bs = await sb.from("stern_tournament_boards").select("*").eq("tournament_id", tournamentId);
  if (bs.error) return 0;
  const fresh = (await loadSuggestions(tournamentId, (bs.data || []) as BoardRow[])).filter((s) => s.status === "new");
  if (!fresh.length) return 0;
  const r = await applySuggestions(
    tournamentId,
    fresh.map((s) => ({ matchId: s.matchId!, playerId: s.playerId!, score: s.sternScore }))
  );
  return r.applied;
}

/** Für alle Turniere mit Schalter an (nach dem Abholen im Stern-Reiter) */
export async function autoApplyAll(): Promise<number> {
  let n = 0;
  for (const id of await autoApplyIds()) n += await autoApply(id).catch(() => 0);
  return n;
}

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
    const work = (async () => {
      await fetchTournamentBoards(false);
      if ((await autoApplyIds()).has(tour.id)) await autoApply(tour.id);
    })().catch((err) => console.warn("[stern] Turnier-Abfrage fehlgeschlagen:", err instanceof Error ? err.message : err));
    await Promise.race([work, new Promise((r) => setTimeout(r, BUDGET_MS))]);
  } catch (err) {
    console.warn("[stern] Turnier-Abfrage fehlgeschlagen:", err instanceof Error ? err.message : err);
  }
}
