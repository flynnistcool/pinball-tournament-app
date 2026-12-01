// 🌊 Effekte über ALLE Displays einer Location (Nutzer 2026-12-01): La-Ola-Welle usw.
// Server merkt sich "Effekt startet um T" (app_settings "display_fx:<location>") und die Reihenfolge der Flipper im Raum
// ("display_order:<location>"). Jedes Display bekommt bei seiner Abfrage SEINEN Startzeitpunkt (T + Platz × Schritt)
// und die Server-Uhrzeit (now) – es rechnet die Laufzeit heraus und spielt den Effekt zur richtigen Zeit.

import { machineKey } from "@/lib/machineStats";

export type DisplayFxKind = "ola" | "olaBack" | "flash";

export type DisplayFxState = {
  id: string;
  kind: DisplayFxKind;
  /** Server-Zeit (ms), zu der Platz 1 startet */
  startAt: number;
  /** Abstand je Platz (ms) */
  stepMs: number;
  /** Dauer je Display (ms) */
  durMs: number;
  color: number;
  text: string;
};

/** Was ein Display bekommt (null = nichts) */
export type DisplayFxForDevice = {
  id: string;
  kind: DisplayFxKind;
  /** Server-Zeit (ms): Start für DIESES Display (bei olaBack: zweiter Durchgang in at2) */
  at: number;
  at2: number | null;
  durMs: number;
  color: number;
  text: string;
};

export const FX_KEY = (location: string) => `display_fx:${machineKey(location)}`;
export const ORDER_KEY = (location: string) => `display_order:${machineKey(location)}`;

/** so lange vorher ankündigen, damit alle Displays den Fahrplan rechtzeitig abholen (Ruhe-Anzeige fragt nur alle 30 s) */
export const FX_LEAD_MS = 35_000;

/** Startzeitpunkt(e) für ein Display; null = nicht dabei / schon vorbei */
export function fxForDevice(fx: DisplayFxState | null, order: string[], flipper: string, now: number): DisplayFxForDevice | null {
  if (!fx) return null;
  const keys = order.map((n) => machineKey(n));
  const idx = keys.indexOf(machineKey(flipper));
  if (idx < 0) return null;
  const n = keys.length;
  const at = fx.kind === "flash" ? fx.startAt : fx.startAt + idx * fx.stepMs;
  // hin und zurück: auf dem Rückweg in umgekehrter Reihenfolge (das letzte Display leuchtet nur einmal)
  const at2 = fx.kind === "olaBack" && idx < n - 1 ? fx.startAt + (2 * (n - 1) - idx) * fx.stepMs : null;
  const end = Math.max(at, at2 ?? 0) + fx.durMs + 2000;
  if (now > end) return null;
  return { id: fx.id, kind: fx.kind, at, at2, durMs: fx.durMs, color: fx.color, text: fx.text };
}

export function newFx(kind: DisplayFxKind, now: number): DisplayFxState {
  return {
    id: `${now.toString(36)}`,
    kind,
    startAt: now + FX_LEAD_MS,
    stepMs: 500, // Abstand je Platz (Nutzer 2026-12-01: ruhiger)
    durMs: 1500, // so lange leuchtet jedes Display (Nutzer 2026-12-01: 0,9 s war zu kurz)
    color: kind === "flash" ? 0xffaa00 : 0x3399ff,
    text: kind === "flash" ? "TOLL!" : "OLA!", // nur Buchstaben, die das Display kennt (L O S Z E I T G B A M V R !)
  };
}
