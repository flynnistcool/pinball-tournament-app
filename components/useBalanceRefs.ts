"use client";

// 📈 Vergleichswerte für die Bilanz + Siegchance (Admin, Handy, TV): persönliche Bestwerte und Ø je Profil|Flipper,
// nur aus Turnieren VOR diesem Turnier (cutoff=start). Lädt einmal und dann alle 5 Minuten neu.
// Geteilt (2026-12-14): Alle Stellen eines Geräts nutzen EINE Abfrage je Turnier (spart Vercel-Rechenzeit).

import { useEffect, useState } from "react";

const REFRESH_MS = 5 * 60_000;

export type BalanceRefs = {
  enabled: boolean;
  personal: Record<string, number>;
  personalAvg: Record<string, { avg: number; n: number; converted?: boolean }>;
  personalBest: Record<string, { best: number; converted?: boolean }>;
};

type Entry = {
  ref: BalanceRefs | null;
  error: boolean;
  /** Zeitpunkt der letzten Antwort (0 = noch keine) */
  at: number;
  loading: Promise<void> | null;
  subs: Set<() => void>;
  timer: number | null;
};

const store = new Map<string, Entry>();

function entryFor(code: string): Entry {
  let e = store.get(code);
  if (!e) {
    e = { ref: null, error: false, at: 0, loading: null, subs: new Set(), timer: null };
    store.set(code, e);
  }
  return e;
}

function load(code: string): Promise<void> {
  const e = entryFor(code);
  if (e.loading) return e.loading;
  e.loading = fetch(`/api/public/machine-records?code=${encodeURIComponent(code)}&cutoff=start&ts=${Date.now()}`, { cache: "no-store" })
    .then((r) => r.json())
    .then((j) => {
      if (!j?.ok) {
        e.error = true;
        return;
      }
      e.error = false;
      e.ref = { enabled: !!j.enabled, personal: j.personal ?? {}, personalAvg: j.personalAvg ?? {}, personalBest: j.personalBest ?? {} };
    })
    .catch(() => {
      e.error = true;
    })
    .finally(() => {
      e.loading = null;
      e.at = Date.now();
      e.subs.forEach((fn) => fn());
    });
  return e.loading;
}

/** ohne Hook (z. B. Sprachansage): gemeinsamen Stand nutzen, nur laden, wenn keiner da oder älter als 5 min */
export async function getBalanceRefs(code: string): Promise<{ ref: BalanceRefs | null; error: boolean }> {
  const e = entryFor(code);
  if (!e.at || Date.now() - e.at >= REFRESH_MS) await load(code);
  return { ref: e.ref, error: e.error };
}

export function useBalanceRefs(code: string, active = true): { ref: BalanceRefs | null; error: boolean } {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active || !code) return;
    const e = entryFor(code);
    const notify = () => setTick((t) => t + 1);
    e.subs.add(notify);
    // noch nie oder vor mehr als 5 min geladen → jetzt laden; sonst den gemeinsamen Stand nutzen
    if (!e.at || Date.now() - e.at >= REFRESH_MS) load(code);
    else notify();
    if (e.timer == null) e.timer = window.setInterval(() => load(code), REFRESH_MS);
    return () => {
      e.subs.delete(notify);
      if (!e.subs.size && e.timer != null) {
        window.clearInterval(e.timer);
        e.timer = null;
      }
    };
  }, [code, active]);
  const e = active && code ? store.get(code) : undefined;
  return { ref: e?.ref ?? null, error: e?.error ?? false };
}
