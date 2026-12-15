// ⏱ Messung: Wie lange dauert es, bis ein Spiel in der Stern-Liste steht?
// Jeder Stern-Score hat die Uhrzeit des Spielendes („when“). Beim Abholen merken wir uns, wann die App ihn ZUM
// ERSTEN MAL gesehen hat. Beim vorigen Abholen war er noch nicht da → er kam bei Stern irgendwann dazwischen an:
//   frühestens = voriges Abholen − Spielende   ·   spätestens = jetziges Abholen − Spielende
// Je öfter abgeholt wird (z. B. „⭐ prüfen“), desto genauer. Gespeichert in stern_state (letzte 300), keine Namen.

import { readState, writeState } from "./store";
import type { BoardTitleScores } from "./tournamentBoards";

const KEY = "stern_delay_log";
const MAX = 300;

export type DelayEntry = { title: string; when: string; seen: string; minSec: number; maxSec: number };

const keyOf = (title: string, s: { userId: string; when: string; score: number }) => `${title}|${s.userId}|${s.when}|${s.score}`;

/** neue Scores (in `now`, aber nicht in `before`) als Ankunft vermerken */
export async function recordArrivals(before: BoardTitleScores[], now: BoardTitleScores[], prevFetchAt: string | null, at: string): Promise<void> {
  const known = new Set(before.flatMap((t) => t.scores.map((s) => keyOf(t.title, s))));
  const atMs = Date.parse(at);
  const prevMs = prevFetchAt ? Date.parse(prevFetchAt) : NaN;
  const add: DelayEntry[] = [];
  for (const t of now) {
    for (const s of t.scores) {
      if (known.has(keyOf(t.title, s))) continue;
      const whenMs = Date.parse(s.when);
      if (!Number.isFinite(whenMs)) continue;
      const maxSec = Math.round((atMs - whenMs) / 1000);
      if (maxSec < 0 || maxSec > 6 * 3600) continue; // Uhr-Unsinn oder uraltes Spiel (z. B. nach Pause) → nicht werten
      const minSec = Number.isFinite(prevMs) ? Math.max(0, Math.round((prevMs - whenMs) / 1000)) : 0;
      add.push({ title: t.title, when: s.when, seen: at, minSec: Math.min(minSec, maxSec), maxSec });
    }
  }
  if (!add.length) return;
  const old = (await readState<DelayEntry[]>(KEY)) || [];
  await writeState(KEY, [...old, ...add].slice(-MAX));
}

export type DelaySummary = { count: number; typicalSec: number; slowSec: number; maxSec: number; recent: DelayEntry[] } | null;

/** Auswertung: typisch (Median), langsam (9 von 10 schneller), längste – jeweils Mitte zwischen frühestens/spätestens */
export async function delaySummary(): Promise<DelaySummary> {
  const log = (await readState<DelayEntry[]>(KEY)) || [];
  if (!log.length) return null;
  const mids = log.map((e) => (e.minSec + e.maxSec) / 2).sort((a, b) => a - b);
  const pick = (p: number) => Math.round(mids[Math.min(mids.length - 1, Math.floor(p * mids.length))]);
  return {
    count: log.length,
    typicalSec: pick(0.5),
    slowSec: pick(0.9),
    maxSec: Math.max(...log.map((e) => e.minSec)),
    recent: log.slice(-10).reverse(),
  };
}
