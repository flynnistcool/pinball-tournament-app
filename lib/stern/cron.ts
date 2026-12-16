// ⏰ Supabase-Wecker (nur Server!)
//
// Supabase ruft alle 5 Min. /api/public/stern-cron auf (pg_cron + pg_net, siehe supabase_stern_wecker.sql) –
// mit dem geheimen Kennwort CRON_SECRET (Vercel-Umgebungsvariable). Dann muss keine Seite mehr offen sein.
// Der Wecker fragt Stern nur, wenn etwas zu tun ist:
//   - ▶ Spielen ist an (oder gerade abgelaufen → letzte Prüfung)       → tickHistory
//   - eine Turnier-Liste läuft (oder ist in der Nachlaufzeit)           → fetchTournamentBoards
//   - abgeschlossene Turnier-Listen sind fällig zum Löschen bei Stern   → cleanupBoards
// Alle drei hängen an festen Sperren in der Datenbank (claimGate) – Browser und Wecker zusammen lösen also
// nie mehr Stern-Anfragen aus als einer allein.

import { timingSafeEqual } from "crypto";
import { sternConfigured } from "./client";
import { claimGate, readState, writeState } from "./store";
import { tickHistory } from "./history";
import { cleanupBoards, fetchTournamentBoards } from "./tournamentBoards";

const CLEANUP_GAP_MS = 4 * 60 * 1000;
const CRON_ALIVE_MS = 12 * 60 * 1000; // so lange gilt der Wecker nach dem letzten Weckruf als „aktiv“

export type CronResult = { at: string; history: string; tournaments: string; cleanup: string };

/** Prüft „Authorization: Bearer <CRON_SECRET>“. Ohne (sinnvolles) Kennwort in Vercel ist der Wecker aus. */
export function cronAuth(header: string | null): "ok" | "not-configured" | "wrong" {
  const secret = process.env.CRON_SECRET || "";
  if (secret.length < 12 || /bitte/i.test(secret)) return "not-configured";
  const given = Buffer.from((header || "").replace(/^Bearer\s+/i, "").trim());
  const want = Buffer.from(secret);
  return given.length === want.length && timingSafeEqual(given, want) ? "ok" : "wrong";
}

const msg = (err: unknown) => `Fehler: ${err instanceof Error ? err.message : String(err)}`.slice(0, 200);

/** Ein Weckruf: macht fast immer nichts (nichts zu tun oder gerade erst geprüft) */
export async function runCron(): Promise<CronResult> {
  const result: CronResult = { at: new Date().toISOString(), history: "–", tournaments: "–", cleanup: "–" };
  if (!sternConfigured()) {
    result.history = result.tournaments = result.cleanup = "keine Stern-Zugangsdaten";
  } else {
    try {
      const t = await tickHistory(false);
      result.history = t.skipped || `geprüft, ${t.newEntries} neu`;
    } catch (err) {
      result.history = msg(err);
    }
    try {
      const f = await fetchTournamentBoards(false);
      result.tournaments = f.skipped || `geholt (${f.boards} Listen)`;
    } catch (err) {
      result.tournaments = msg(err);
    }
    try {
      result.cleanup = (await claimGate("gate:cron_cleanup", CLEANUP_GAP_MS)) ? `${await cleanupBoards()} gelöscht` : "gerade erst";
    } catch (err) {
      result.cleanup = msg(err);
    }
  }
  await writeState("cron_last", result).catch(() => undefined);
  return result;
}

/** Für die Anzeige: Zeit des letzten Weckrufs, wenn der Wecker gerade läuft (sonst null) */
export async function cronAliveAt(): Promise<string | null> {
  const last = await readState<CronResult>("cron_last").catch(() => null);
  return last && Date.now() - Date.parse(last.at) < CRON_ALIVE_MS ? last.at : null;
}
