"use client";
// ⏱️ Laufender Abenteuer-Kampf → Match-Karte + Stoppuhr (gleiche Seite): Zeitlimit je Match (Time-Attack).
// Das Abenteuer-Panel meldet den Kampf (publishAdvFight), die Match-Karte liest ihn (useAdvFight).

import { useEffect, useState } from "react";

export type AdvFightInfo = {
  /** Time-Attack: Limit (Sekunden) je Match-ID (Held + Mitspieler) */
  limits: Record<string, number>;
  /** Score-Ziel (Herausforderung) je Match-ID */
  targets: Record<string, number>;
};

const EVT = "pb-adv-fight";
let current: AdvFightInfo | null = null;

export function publishAdvFight(info: AdvFightInfo | null) {
  const same = JSON.stringify(info) === JSON.stringify(current);
  current = info;
  if (!same && typeof window !== "undefined") window.dispatchEvent(new Event(EVT));
}

export function useAdvFight(): AdvFightInfo | null {
  const [v, setV] = useState<AdvFightInfo | null>(current);
  useEffect(() => {
    const on = () => setV(current);
    window.addEventListener(EVT, on);
    on();
    return () => window.removeEventListener(EVT, on);
  }, []);
  return v;
}

export const mmss = (sec: number) => `${Math.floor(Math.max(0, sec) / 60)}:${String(Math.floor(Math.max(0, sec) % 60)).padStart(2, "0")}`;
