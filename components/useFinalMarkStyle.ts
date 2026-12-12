"use client";

// 🏆 Darstellung der Super-Finale-Markierung (global, Admin-Schalter) – einmal laden,
// zwischen allen Komponenten geteilt, alle 10 Minuten aktualisiert (spart Vercel-Rechenzeit).
// Bis zum Laden: Standard ("line").

import { useEffect, useState } from "react";
import { DEFAULT_FINAL_MARK_STYLE, normalizeFinalMarkStyle, type FinalMarkStyle } from "@/lib/finalMark";

const REFRESH_MS = 10 * 60_000;
let cache: { at: number; style: FinalMarkStyle } | null = null;
let inflight: Promise<FinalMarkStyle> | null = null;
const listeners = new Set<(s: FinalMarkStyle) => void>();

function load(): Promise<FinalMarkStyle> {
  if (cache && Date.now() - cache.at < REFRESH_MS) return Promise.resolve(cache.style);
  if (inflight) return inflight;
  inflight = fetch(`/api/public/final-mark-style?ts=${Date.now()}`, { cache: "no-store" })
    .then((r) => r.json())
    .then((j) => (j?.ok ? normalizeFinalMarkStyle(j.style) : cache?.style ?? DEFAULT_FINAL_MARK_STYLE))
    .catch(() => cache?.style ?? DEFAULT_FINAL_MARK_STYLE)
    .then((s) => {
      cache = { at: Date.now(), style: s };
      inflight = null;
      listeners.forEach((l) => l(s));
      return s;
    });
  return inflight;
}

/** Handy/TV: Wert aus dem normalen Turnier-Laden (/api/public/tournament → final_mark_style) übernehmen */
export function applyFinalMarkStyle(raw: unknown): void {
  if (raw == null) return;
  const style = normalizeFinalMarkStyle(raw);
  const changed = cache?.style !== style;
  cache = { at: Date.now(), style };
  if (changed) listeners.forEach((l) => l(style));
}

/** Admin: speichern + sofort in allen Komponenten dieses Geräts übernehmen */
export async function saveFinalMarkStyle(style: FinalMarkStyle): Promise<boolean> {
  try {
    const r = await fetch("/api/final-mark-style", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ style }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) return false;
    cache = { at: Date.now(), style };
    listeners.forEach((l) => l(style));
    return true;
  } catch {
    return false;
  }
}

export function useFinalMarkStyle(): FinalMarkStyle {
  const [style, setStyle] = useState<FinalMarkStyle>(cache?.style ?? DEFAULT_FINAL_MARK_STYLE);
  useEffect(() => {
    listeners.add(setStyle);
    load().then(setStyle);
    const t = setInterval(() => {
      if (!document.hidden) load();
    }, REFRESH_MS);
    return () => {
      listeners.delete(setStyle);
      clearInterval(t);
    };
  }, []);
  return style;
}
