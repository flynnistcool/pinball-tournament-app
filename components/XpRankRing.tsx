"use client";

// 🎖️ Rang am Spieler-Symbol (Admin-Leaderboard, Handy, TV): NUR die Rang-Nummer 1–50 in einem kleinen ⭐ Stern
// (Nutzer 2026-12-18: farbigen Ring wieder weg – „nur die Zahl“). Braucht keinen Platz.
// Antippen (tap) zeigt kurz eine kleine Blase „🎖️ Kugelschubser II · 2.490 XP“ (schwebt, verschiebt nichts).
// Daten: /api/public/xp-ranks (einmal je Turnier und Gerät geteilt, alle 5 Min. neu – nicht im Hintergrund-Tab).

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { XP_RANK_THRESHOLDS, xpRank } from "@/lib/xpRanks";

export type XpRanksData = { ready: boolean; theme: string | null; ranks: Record<string, { xp: number; index: number; up?: number }> };
type Ranks = XpRanksData;
const REFRESH_MS = 5 * 60_000;
const XP_FROM_INDEX = (i: number) => XP_RANK_THRESHOLDS[Math.max(0, Math.min(XP_RANK_THRESHOLDS.length - 1, i))];
const store = new Map<string, { at: number; data: Ranks | null; promise: Promise<Ranks | null> | null }>();
const listeners = new Map<string, Set<(d: Ranks | null) => void>>();

function load(code: string): Promise<Ranks | null> {
  const cur = store.get(code);
  if (cur?.promise) return cur.promise;
  if (cur?.data && Date.now() - cur.at < REFRESH_MS) return Promise.resolve(cur.data);
  const promise = fetch(`/api/public/xp-ranks?code=${encodeURIComponent(code)}&_ts=${Date.now()}`, { cache: "no-store" })
    .then((r) => r.json())
    .then((j) => (j?.ok ? ({ ready: j.ready !== false, theme: j.theme ?? null, ranks: j.ranks ?? {} } as Ranks) : null))
    .catch(() => null)
    .then((data) => {
      store.set(code, { at: Date.now(), data: data ?? cur?.data ?? null, promise: null });
      for (const fn of Array.from(listeners.get(code) ?? [])) fn(data ?? cur?.data ?? null);
      return data;
    });
  store.set(code, { at: cur?.at ?? 0, data: cur?.data ?? null, promise });
  return promise;
}

export function useXpRanks(code: string | null | undefined): Ranks | null {
  const [d, setD] = useState<Ranks | null>(() => (code ? store.get(code)?.data ?? null : null));
  useEffect(() => {
    if (!code) return;
    const set = listeners.get(code) ?? new Set();
    set.add(setD);
    listeners.set(code, set);
    load(code);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") load(code);
    }, REFRESH_MS);
    return () => {
      set.delete(setD);
      window.clearInterval(id);
    };
  }, [code]);
  return d;
}

export default function XpRankRing({
  playerId,
  code,
  tap = false,
  dark = false,
  badge = "md",
  children,
}: {
  playerId: string | null | undefined;
  /** ohne: aus der Adresse (/s/<code>/…) */
  code?: string | null;
  /** Antippen zeigt den Rang */
  tap?: boolean;
  dark?: boolean;
  /** Größe des Eckplättchens mit der Rang-Nummer (sm = kleine Symbole im Admin-Leaderboard) */
  badge?: "sm" | "md" | "lg" | "xl";
  children: ReactNode;
}) {
  const params = useParams() as { code?: string } | null;
  const c = String(code ?? params?.code ?? "").toUpperCase() || null;
  const ranks = useXpRanks(c);
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const r = ranks?.ready && playerId ? ranks.ranks[String(playerId)] : undefined;
  if (!r) return <>{children}</>;
  const info = xpRank(r.xp, ranks?.theme);
  // ein heute gemeldeter Aufstieg kann vor der Buchung liegen → Name aus dem Index
  const label = info.index >= r.index ? info.label : xpRank(XP_FROM_INDEX(r.index), ranks?.theme).label;

  return (
    <span
      className={`relative inline-flex shrink-0 rounded-full ${tap ? "cursor-pointer" : ""}`}
      title={`🎖️ Rang ${r.index + 1} von 50: ${label} · ${r.xp.toLocaleString("de-DE")} XP`}
      onClick={
        tap
          ? (e) => {
              e.stopPropagation();
              setOpen((v) => !v);
              window.clearTimeout(timer.current);
              timer.current = window.setTimeout(() => setOpen(false), 4000);
            }
          : undefined
      }
    >
      {children}
      {/* ⭐ Rang-Nummer 1–50 in einem kleinen Stern (Nutzer 2026-12-18: Stern statt Kreis), liegt halb über dem Symbol */}
      {(() => {
        // ⭐ Gold für alle Ränge mit weißer Zahl + weißem Rand (Nutzer 2026-12-18); Rang-Farben wären xpRankBadgeColors(r.index)
        const sz =
          badge === "sm"
            ? { box: "-bottom-1.5 -right-2 h-5 w-5", txt: "text-[8px]" }
            : badge === "xl"
              ? { box: "-bottom-1 -right-2 h-14 w-14", txt: "text-xl" } // 🃏 Spielerkarte (großes Symbol)
              : badge === "lg"
              ? { box: "-bottom-2 -right-2.5 h-[35px] w-[35px]", txt: "text-[13px]" }
              : { box: "-bottom-2 -right-2.5 h-7 w-7", txt: "text-[11px]" };
        return <XpRankStar index={r.index} className={`pointer-events-none absolute ${sz.box}`} textClass={sz.txt} />;
      })()}
      {open ? (
        <span
          className={`absolute left-0 top-full z-40 mt-1 whitespace-nowrap rounded-lg px-2 py-1 text-xs font-semibold shadow-lg ring-1 ${
            dark ? "bg-neutral-900 text-white ring-white/20" : "bg-white text-neutral-800 ring-neutral-200"
          }`}
        >
          🎖️ Rang {r.index + 1}: {label} · {r.xp.toLocaleString("de-DE")} XP
        </span>
      ) : null}
    </span>
  );
}

/** ⭐ Goldener Stern mit weißem Rand + weißer Rang-Nummer (1–50) – am Symbol (XpRankRing) und in der Rang-Liste.
 *  Größe/Lage über className (h-/w-), Schriftgröße über textClass. */
export function XpRankStar({ index, className = "", textClass = "text-[11px]" }: { index: number; className?: string; textClass?: string }) {
  const gradId = `xpstar${useId().replace(/:/g, "")}`; // Gold-Verlauf je Stern (eindeutige Kennung)
  return (
    <span className={`inline-flex shrink-0 items-center justify-center ${className}`} title={`Rang ${index + 1} von 50`}>
      <span className="relative inline-flex h-full w-full items-center justify-center">
        <svg viewBox="0 0 24 24" className="absolute inset-0 h-full w-full drop-shadow" aria-hidden>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fcd34d" />
              <stop offset="55%" stopColor="#f59e0b" />
              <stop offset="100%" stopColor="#b45309" />
            </linearGradient>
          </defs>
          <polygon
            points="12.0,1.3 15.9,7.6 23.0,9.3 18.3,14.9 18.8,22.3 12.0,19.5 5.2,22.3 5.7,14.9 1.0,9.3 8.1,7.6"
            fill={`url(#${gradId})`}
            stroke="#ffffff"
            strokeWidth={1.6}
            strokeLinejoin="round"
          />
        </svg>
        <span
          className={`relative mt-[8%] font-black leading-none tabular-nums ${textClass}`}
          style={{ color: "#ffffff", textShadow: "0 1px 1px rgba(120,53,15,0.8)" }}
        >
          {index + 1}
        </span>
      </span>
    </span>
  );
}
