"use client";

// 🔵 Round the Pinball: "Durchgang 3 von 6" (Admin, Infobildschirm, Handy).
// Ein Durchgang = eine Vergabe der blauen Felder (lib/rotationTurn.ts → rotationProgress).

import { useEffect, useState } from "react";
import type { RotationProgress } from "@/lib/rotationTurn";
import { Card } from "@/components/ui";

/** 🔽 auf-/zugeklappt merken (je Gerät) */
export function useCollapsed(key: string): [boolean, (v: boolean) => void] {
  const [c, setC] = useState(false);
  useEffect(() => {
    try {
      setC(window.localStorage.getItem(key) === "1");
    } catch {
      /* egal */
    }
  }, [key]);
  const set = (v: boolean) => {
    setC(v);
    try {
      window.localStorage.setItem(key, v ? "1" : "0");
    } catch {
      /* egal */
    }
  };
  return [c, set];
}

/** Admin: wer gerade blau ist (Klick → zum Flipper springen) */
export type RotationActiveItem = {
  key: string;
  player: string;
  machine: string;
  onClick?: () => void;
};

export default function RotationProgressBar({
  progress,
  variant = "light",
  activeItems,
}: {
  progress: RotationProgress;
  variant?: "light" | "tv" | "admin";
  activeItems?: RotationActiveItem[];
}) {
  const { current, total, done } = progress;
  const [collapsed, setCollapsed] = useCollapsed("pb:collapse:durchgang");
  if (total < 1) return null;
  const finishedTurns = done ? total : current - 1;
  const pct = Math.round((finishedTurns / total) * 100);

  // Admin: Karte im Stil der "Rotation Timer"-Karte (rechte Spalte)
  if (variant === "admin") {
    return (
      <Card className="mt-2">
        {/* gleiche Kopf-Abstände wie "Leaderboard (live)" */}
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          className={"flex w-full items-center justify-between gap-2 px-2.5 pb-2.5 pt-4 text-left " + (collapsed ? "" : "border-b")}
          title={collapsed ? "Aufklappen" : "Einklappen"}
        >
          {/* gleiche Beschriftung wie am Handy: "Durchgang 2 von 2" + Balken mit "50 %" */}
          <span className="min-w-0 truncate text-sm font-semibold">
            {done ? "✓ Alle Durchgänge fertig" : collapsed ? "Durchgang" : `Durchgang ${current} von ${total}`}
          </span>
          <span className="flex shrink-0 items-center gap-2">
            {collapsed ? (
              <span className="text-sm font-semibold tabular-nums text-neutral-700">{done ? "✓" : `${current} / ${total}`}</span>
            ) : null}
            <span className="text-xs text-neutral-400">{collapsed ? "▼" : "▲"}</span>
          </span>
        </button>
        {collapsed ? null : (
        <div className="px-2.5 py-2">
          {/* Balken + Prozent in einer Zeile */}
          <div className="flex items-center gap-2">
            <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-sky-100">
              <div className="h-full rounded-full bg-sky-500 transition-all" style={{ width: `${pct}%` }} />
            </div>
            <span className="shrink-0 whitespace-nowrap text-xs font-semibold tabular-nums text-sky-700">{pct} %</span>
          </div>
          {!done && activeItems && activeItems.length ? (
            <div className="mt-2 space-y-1">
              {activeItems.map((it) => (
                <button
                  key={it.key}
                  type="button"
                  onClick={it.onClick}
                  className="flex w-full items-center gap-2 rounded-lg bg-sky-50 px-2 py-1 text-left text-xs ring-1 ring-sky-200 hover:bg-sky-100"
                  title={`Zu ${it.machine} springen`}
                >
                  <span className="min-w-0 flex-1 truncate font-semibold text-neutral-900">{it.player}</span>
                  <span className="min-w-0 max-w-[55%] truncate text-neutral-500">{it.machine}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        )}
      </Card>
    );
  }

  if (variant === "tv") {
    return (
      // gleiche Höhe wie das Kategorie-Badge daneben (text-xl, py-0.5, leading-snug)
      <span className="inline-flex shrink-0 items-center gap-3 rounded-full bg-sky-400/15 px-3.5 py-0.5 text-xl font-semibold leading-snug text-sky-100 ring-1 ring-sky-300/40">
        {done ? `✓ Alle ${total} Durchgänge fertig` : `🔵 Durchgang ${current} / ${total}`}
        <span className="inline-block h-2 w-24 overflow-hidden rounded-full bg-white/15">
          <span className="block h-full rounded-full bg-sky-300" style={{ width: `${pct}%` }} />
        </span>
      </span>
    );
  }

  return (
    <div className="rounded-xl bg-sky-50 px-3 py-2 ring-1 ring-sky-200">
      <div className="flex items-baseline justify-between gap-2 text-sm font-bold text-sky-900">
        <span>{done ? "✓ Alle Durchgänge fertig" : `🔵 Durchgang ${current} von ${total}`}</span>
        <span className="text-xs font-semibold tabular-nums text-sky-700">{pct} %</span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-sky-100">
        <div className="h-full rounded-full bg-sky-500 transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
