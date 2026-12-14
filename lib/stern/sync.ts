// 🔄 Abgleich Stern → Supabase (nur Server!)
// Holt die Heimgeräte bei Stern und speichert sie in Supabase. Wird später auch vom
// Zeitplan (Cron) aufgerufen. Höchstens alle 2 Minuten, egal wie oft man drückt.

import { fetchHomeMachinesRaw, parseHomeMachines } from "./homeMachines";
import { sternRequestCount } from "./client";
import { readState, saveHomeMachines, writeState, type HomeSyncInfo } from "./store";

const MIN_GAP_MS = 2 * 60 * 1000;

export type HomeSyncResult = HomeSyncInfo & { skipped?: boolean };

// Laufen zwei Abgleiche gleichzeitig an (z. B. zwei Browser-Tabs), teilen sie sich einen.
const g = globalThis as typeof globalThis & { __sternHomeSync?: Promise<HomeSyncResult> | null };

export function syncHome(): Promise<HomeSyncResult> {
  if (!g.__sternHomeSync) {
    g.__sternHomeSync = runSync().finally(() => {
      g.__sternHomeSync = null;
    });
  }
  return g.__sternHomeSync;
}

async function runSync(): Promise<HomeSyncResult> {
  const last = await readState<HomeSyncInfo>("home_sync"); // wirft, wenn die Tabellen fehlen
  if (last && Date.now() - Date.parse(last.at) < MIN_GAP_MS) return { ...last, skipped: true };

  const before = sternRequestCount();
  const at = new Date().toISOString();
  try {
    const machines = parseHomeMachines(await fetchHomeMachinesRaw());
    const newHighScores = await saveHomeMachines(machines, at, !last);
    const info: HomeSyncInfo = { at, machines: machines.length, newHighScores, requests: sternRequestCount() - before };
    await writeState("home_sync", info);
    return info;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await writeState("home_sync_error", { at, error: msg }).catch(() => undefined);
    throw err;
  }
}
