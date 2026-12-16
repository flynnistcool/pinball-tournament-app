"use client";

// 🌿 Sparmodus fürs Nachladen (nur Browser).
// Hintergrund: jede offene Turnierseite fragt sonst rund um die Uhr alle 6–12 s die Datenbank ab –
// das sprengt beim kostenlosen Supabase-Tarif die Datenmenge („Egress“).
//
// So funktioniert er:
//   - Die Turnierseite meldet nach jedem Abruf, ob sich etwas geändert hat (reportPoll).
//   - 5× nichts Neues (≈ 1 Min.) → Stufe 1: nur noch alle 30 s; weitere 5× nichts → Stufe 2: alle 60 s.
//   - Etwas Neues, Antippen/Tippen auf der Seite oder Zurückkommen in den Tab → sofort wieder Stufe 0 (alle 12 s).
//   - Abschaltbar (Klick auf die Anzeige) – merkt sich das Gerät in localStorage.
//   - ⏱️ Round the Pinball: Ist der Timer abgelaufen, kommen gleich die Scores → boostSaver(): Sparmodus
//     macht ein paar Minuten Pause (immer alle 12 s), danach wieder normal.
// Alle Abfragen der Seite (Turnierstand, Feed, …) richten sich nach derselben Stufe (saverFactor).

import { useEffect, useState } from "react";

const PREF_KEY = "pb_sparmodus";
const SAME_PER_LEVEL = 5;
const FACTORS = [1, 2.5, 5] as const; // 12 s → 30 s → 60 s

type SaverState = { on: boolean; level: 0 | 1 | 2; boostUntil: number };

let state: SaverState = { on: true, level: 0, boostUntil: 0 };
let same = 0;
let prefLoaded = false;
const listeners = new Set<(s: SaverState) => void>();

function loadPref() {
  if (prefLoaded || typeof window === "undefined") return;
  prefLoaded = true;
  try {
    state = { ...state, on: window.localStorage.getItem(PREF_KEY) !== "off" };
  } catch {
    // ohne localStorage: Sparmodus an
  }
}

function set(next: Partial<SaverState>) {
  const merged = { ...state, ...next };
  if (merged.on === state.on && merged.level === state.level && merged.boostUntil === state.boostUntil) return;
  state = merged;
  listeners.forEach((l) => l(state));
}

/** Ist der Sparmodus auf diesem Gerät eingeschaltet? */
export function saverIsOn(): boolean {
  loadPref();
  return state.on;
}

/** Faktor für alle Abfrage-Takte (1 = normal) */
export function saverFactor(): number {
  loadPref();
  return state.on ? FACTORS[state.level] : 1;
}

/** Nach jedem Abruf des Turnierstands: hat sich etwas geändert? */
export function reportPoll(changed: boolean) {
  loadPref();
  if (changed) {
    same = 0;
    set({ level: 0 });
    return;
  }
  if (Date.now() < state.boostUntil) {
    same = 0; // ⏱️ Pause nach Timer-Ende: nicht sparen
    return;
  }
  same += 1;
  if (same >= SAME_PER_LEVEL && state.level < 2) {
    same = 0;
    set({ level: (state.level + 1) as 1 | 2 });
  }
}

/** Jemand benutzt die Seite (Tippen, Klicken, Tab wieder sichtbar) → sofort wieder schnell */
export function wakeSaver() {
  same = 0;
  set({ level: 0 });
}

/** ⏱️ Für ms Millisekunden nicht sparen (z. B. Rotation-Timer abgelaufen → gleich kommen die Scores) */
export function boostSaver(ms: number) {
  same = 0;
  set({ level: 0, boostUntil: Date.now() + ms });
}

export function setSaverOn(on: boolean) {
  loadPref();
  try {
    window.localStorage.setItem(PREF_KEY, on ? "on" : "off");
  } catch {
    // egal
  }
  same = 0;
  set({ on, level: 0 });
}

// ---------- 🏁 Turnier beendet (TV + Handy): nach kurzem Nachlauf gar nicht mehr nachladen ----------

const FINISHED_GRACE_MS = 2 * 60 * 1000; // Sieger-Einblendung & letzte Ticker-Meldungen kommen noch an
let finishedAt: number | null = null;

/** TV/Handy melden bei jedem Laden, ob das Turnier beendet ist (Admin-Seite meldet nichts → läuft normal weiter) */
export function setTournamentFinished(finished: boolean) {
  if (!finished) finishedAt = null;
  else if (finishedAt == null) finishedAt = Date.now();
}

/** Beendet und Nachlauf vorbei → regelmäßige Abfragen (Feed, Ticker, Nachrechnen) ruhen lassen */
export function pollsFrozen(): boolean {
  return finishedAt != null && Date.now() - finishedAt > FINISHED_GRACE_MS;
}

/** Ist ein Takt mit Grundabstand baseMs seit lastAt wieder fällig (Sparmodus + Turnierende berücksichtigt)? */
export function saverDue(lastAt: number, baseMs: number): boolean {
  if (pollsFrozen()) return false;
  return Date.now() - lastAt >= baseMs * saverFactor() - 500;
}

/** Aktueller Stand für die Anzeige */
export function useSaver(): SaverState & { factor: number } {
  const [s, setS] = useState<SaverState>(() => {
    loadPref();
    return state;
  });
  useEffect(() => {
    loadPref();
    setS(state);
    listeners.add(setS);
    return () => {
      listeners.delete(setS);
    };
  }, []);
  return { ...s, factor: s.on ? FACTORS[s.level] : 1 };
}

// ---------- 📣 Feed nur einmal laden, auch wenn ihn mehrere Teile der Seite brauchen ----------

const feedCache = new Map<string, { at: number; p: Promise<any> }>(); // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * /api/public/feed – geteilt: Ist die letzte Antwort jünger als maxAgeMs, bekommt der Aufrufer sie statt eines neuen Abrufs.
 * Die Einblendungen holen frisch (alle 6 s), der Ticker nimmt meist deren Antwort mit (ein Abruf statt zwei).
 */
export function fetchFeedShared(code: string, maxAgeMs = 3000): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const hit = feedCache.get(code);
  if (hit && Date.now() - hit.at < maxAgeMs) return hit.p;
  const p = fetch(`/api/public/feed?code=${encodeURIComponent(code)}&ts=${Date.now()}`, { cache: "no-store" }).then((r) => r.json());
  feedCache.set(code, { at: Date.now(), p });
  p.catch(() => feedCache.delete(code));
  return p;
}
