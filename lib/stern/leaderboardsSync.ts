// 🔄 Abgleich der Stern-Ranglisten → Supabase (nur Server!)
//
// Läuft in Etappen (höchstens ~40 s je Aufruf, wegen der Zeitgrenze auf Vercel):
//  1) Übersicht (höchstens alle 30 Min., mit "force" alle 5 Min.): laufende Ranglisten mit dir →
//     neue Orte automatisch; dann alle Ranglisten jedes verfolgten Ortes (Stammdaten)
//  2) Scores: laufende Ranglisten bei jeder neuen Übersicht, beendete nur EINMAL
// Solange "remaining" > 0 ist, ruft die Seite einfach noch einmal auf.

import {
  eventCodeFromInput,
  fetchEventScores,
  fetchLocationEvents,
  fetchLocationInfo,
  fetchLocationOfEvent,
  fetchRunning,
  locationIdFromInput,
  type LbLocationInfo,
} from "./leaderboards";
import {
  addLocation,
  eventsToFetch,
  listLocations,
  saveEventScores,
  setLocationFetched,
  upsertEvents,
} from "./leaderboardsStore";
import { readState, writeState } from "./store";
import { sternRequestCount } from "./client";

const OVERVIEW_MAX_AGE_MS = 30 * 60 * 1000;
const OVERVIEW_MIN_GAP_MS = 5 * 60 * 1000;
const BUDGET_MS = 40 * 1000;

export type LbSyncState = { overviewAt: string | null; username: string | null; eventLocations: Record<string, string> };
export type LbSyncResult = { overviewAt: string | null; overviewRan: boolean; scoresFetched: number; remaining: number; requests: number };

async function readSyncState(): Promise<LbSyncState> {
  const s = await readState<LbSyncState>("lb_sync");
  return { overviewAt: s?.overviewAt ?? null, username: s?.username ?? null, eventLocations: s?.eventLocations ?? {} };
}

async function runOverview(st: LbSyncState, at: string): Promise<void> {
  // Laufende Ranglisten mit dir → Stern-Name + Orte
  const running = await fetchRunning();
  st.username = running.find((r) => r.username)?.username || st.username;
  for (const r of running) {
    if (st.eventLocations[r.code]) continue;
    try {
      const loc = await fetchLocationOfEvent(r.code);
      if (loc) {
        st.eventLocations[r.code] = loc.id;
        await addLocation(loc, "auto");
      }
    } catch {
      // nächster Versuch beim nächsten Abgleich
    }
  }
  // Alle Ranglisten jedes Ortes
  for (const loc of await listLocations()) {
    try {
      const info: LbLocationInfo | null = loc.name ? null : await fetchLocationInfo(loc.id);
      const events = await fetchLocationEvents(loc.id, info?.city || loc.city);
      await upsertEvents(events, at);
      await setLocationFetched(loc.id, at, info);
    } catch {
      // Ort beim nächsten Mal erneut versuchen
    }
  }
  st.overviewAt = at;
  await writeState("lb_sync", st);
}

async function runSync(force: boolean): Promise<LbSyncResult> {
  const startedAt = Date.now();
  const before = sternRequestCount();
  const st = await readSyncState(); // wirft, wenn supabase_stern.sql fehlt
  await listLocations(); // wirft, wenn supabase_stern_ranglisten.sql fehlt – bevor Stern gefragt wird
  const age = st.overviewAt ? Date.now() - Date.parse(st.overviewAt) : Infinity;
  let overviewRan = false;
  if (age > (force ? OVERVIEW_MIN_GAP_MS : OVERVIEW_MAX_AGE_MS)) {
    await runOverview(st, new Date().toISOString());
    overviewRan = true;
  }

  let todo = await eventsToFetch(st.overviewAt || new Date(0).toISOString());
  let scoresFetched = 0;
  for (const e of todo) {
    if (Date.now() - startedAt > BUDGET_MS) break;
    try {
      const games = await fetchEventScores(e.code, st.username);
      await saveEventScores(e.code, games, new Date().toISOString());
    } catch {
      // diese Rangliste beim nächsten Mal erneut versuchen
    }
    scoresFetched += 1;
  }
  todo = todo.slice(scoresFetched);
  return { overviewAt: st.overviewAt, overviewRan, scoresFetched, remaining: todo.length, requests: sternRequestCount() - before };
}

const g = globalThis as typeof globalThis & { __sternLbSync?: Promise<LbSyncResult> | null };

/** Ein Abgleich-Schritt; parallele Aufrufe teilen sich einen. */
export function syncLeaderboards(force = false): Promise<LbSyncResult> {
  if (!g.__sternLbSync) {
    g.__sternLbSync = runSync(force).finally(() => {
      g.__sternLbSync = null;
    });
  }
  return g.__sternLbSync;
}

/** Ort per eingefügtem Stern-Link (Orts- oder Ranglisten-Link) verfolgen. Lädt beim nächsten Abgleich. */
export async function addLocationFromLink(link: string): Promise<LbLocationInfo> {
  const st = await readSyncState();
  let info: LbLocationInfo | null = null;
  const id = locationIdFromInput(link);
  if (id) {
    info = await fetchLocationInfo(id);
  } else {
    const code = eventCodeFromInput(link);
    if (code) {
      info = await fetchLocationOfEvent(code);
      if (info) st.eventLocations[code] = info.id;
    }
  }
  if (!info) throw new Error("Im Link wurde kein Stern-Ort gefunden. Bitte den Link einer Stern-Rangliste oder eines Ortes einfügen.");
  await addLocation(info, "manual");
  st.overviewAt = null; // beim nächsten Abgleich gleich alle Ranglisten dieses Ortes holen
  await writeState("lb_sync", st);
  return info;
}

export async function leaderboardUsername(): Promise<string | null> {
  return (await readSyncState()).username;
}
