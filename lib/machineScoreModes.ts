// 🎯 Spielerprofil → Flipper-Liste: Bestwert + Ø je Modus (Nutzer 2026-11-29).
// Modus = wie gespielt wurde: ganzes Spiel ohne/mit Extraball (Matchplay, Swiss, Round Robin, Elimination …)
// oder 🎰 Round the Pinball mit Spielzeit. Time-Attack und DYP zählen nicht (wie überall bei Score-Statistiken).
// Zu wenig Spiele im gewählten Modus (< MIN_SAME) → aus allen Modi umgerechnet (≈), mit denselben Faktoren
// wie die Bots/Bilanz: Spielzeit (timeFactor, Matchplay = 10 min) und Punkteniveau (levelFactor).
// Reine Funktionen, keine Datenbank.

import { scoreLevel } from "@/lib/botRules";
import { DEFAULT_PLAY_MINUTES, playMinutesOf, timeFactor } from "@/lib/playMinutes";

export type MachineScoreMode = string; // "mp:normal" | "mp:high" | "rtp:5" | …

/** Modus eines Turniers (null = zählt nicht, z. B. Time-Attack/DYP) */
export function scoreModeOf(format: string | null | undefined, extraball: boolean | null | undefined, playMinutes: number | null | undefined): MachineScoreMode | null {
  const lvl = scoreLevel(format, extraball);
  if (!lvl) return null;
  if (String(format ?? "").toLowerCase() === "rotation") return `rtp:${playMinutesOf(format, playMinutes) ?? DEFAULT_PLAY_MINUTES}`;
  return `mp:${lvl}`;
}

export function scoreModeLabel(mode: MachineScoreMode): string {
  if (mode === "mp:normal") return "⚔️ Matchplay ohne Extraball";
  if (mode === "mp:high") return "⚔️ Matchplay mit Extraball";
  const m = /^rtp:(\d+)$/.exec(mode);
  if (m) return `🎰 Round the Pinball · ${m[1]} min`;
  return mode;
}

/** Reihenfolge im Dropdown: Matchplay ohne, mit Extraball, dann RtP nach Minuten */
export function sortModes(modes: MachineScoreMode[]): MachineScoreMode[] {
  const rank = (m: string) => (m === "mp:normal" ? 0 : m === "mp:high" ? 1 : 2);
  const min = (m: string) => Number(/^rtp:(\d+)$/.exec(m)?.[1] ?? 0);
  return [...new Set(modes)].sort((a, b) => rank(a) - rank(b) || min(a) - min(b));
}

function levelOf(mode: MachineScoreMode): "normal" | "high" {
  return mode === "mp:high" ? "high" : "normal"; // RtP gilt wie überall als "normal"
}
function minutesOf(mode: MachineScoreMode): number {
  return Number(/^rtp:(\d+)$/.exec(mode)?.[1] ?? DEFAULT_PLAY_MINUTES);
}

/** Faktor, mit dem ein Score aus Modus `from` auf Modus `to` umgerechnet wird */
export function modeFactor(from: MachineScoreMode, to: MachineScoreMode, opts: { timeExponent: number; levelFactor: number }): number {
  if (from === to) return 1;
  const lf = levelOf(from) === levelOf(to) ? 1 : levelOf(to) === "high" ? opts.levelFactor : 1 / opts.levelFactor;
  return lf * timeFactor(minutesOf(from), minutesOf(to), opts.timeExponent);
}

/** ab so vielen Spielen im gewählten Modus zählen nur diese (wie Ø in der Bilanz) */
export const MIN_SAME = 3;

export type ModeStat = { avg: number | null; best: number | null; n: number; converted: boolean };

/** Ø + Bestwert eines Flippers im Modus `target` aus allen Scores [Modus, Score] */
export function modeStat(
  scores: readonly (readonly [MachineScoreMode, number])[],
  target: MachineScoreMode,
  opts: { timeExponent: number; levelFactor: number }
): ModeStat {
  const same = scores.filter(([m]) => m === target).map(([, s]) => s);
  const use = same.length >= MIN_SAME || same.length === scores.length ? same : scores.map(([m, s]) => s * modeFactor(m, target, opts));
  if (!use.length) return { avg: null, best: null, n: 0, converted: false };
  const converted = use !== same;
  return {
    avg: Math.round(use.reduce((a, b) => a + b, 0) / use.length),
    best: Math.round(Math.max(...use)),
    n: use.length,
    converted,
  };
}
