"use client";
// 🔢 Üblicher Score je Flipper (für die Tippfehler-Prüfung) – einmal je Turnier laden und im Speicher behalten.

import { useEffect, useState } from "react";

const cache = new Map<string, Record<string, number>>();
const pending = new Map<string, Promise<Record<string, number>>>();

function loadTypical(code: string): Promise<Record<string, number>> {
  const hit = cache.get(code);
  if (hit) return Promise.resolve(hit);
  let p = pending.get(code);
  if (!p) {
    p = fetch(`/api/public/typical-scores?code=${encodeURIComponent(code)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        const t: Record<string, number> = j?.ok && j.typical ? j.typical : {};
        cache.set(code, t);
        return t;
      })
      .catch(() => ({} as Record<string, number>))
      .finally(() => pending.delete(code));
    pending.set(code, p);
  }
  return p;
}

/** { machineId: üblicher Score } – leer, solange geladen wird oder keine Daten da sind. */
export function useTypicalScores(code: string | null | undefined): Record<string, number> {
  const [typical, setTypical] = useState<Record<string, number>>(() => (code ? cache.get(code) ?? {} : {}));
  useEffect(() => {
    if (!code) return;
    let alive = true;
    loadTypical(code).then((t) => {
      if (alive) setTypical(t);
    });
    return () => {
      alive = false;
    };
  }, [code]);
  return typical;
}
