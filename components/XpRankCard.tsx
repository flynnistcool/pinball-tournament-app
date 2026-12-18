"use client";

// ⭐ XP + 🎖️ Rang eines Spielers mit Fortschrittsbalken – Profil (/p/<id>) und Handy (Reiter 📈 Bilanz).
// Daten: /api/public/xp (einmal beim Öffnen, kein Takt). 🎭 globales Rang-Thema: kommt mit; am Handy zusätzlich
// über die Turnier-Daten (prop theme) → schaltet sofort um, wenn der Admin es ändert.

import { useEffect, useState } from "react";
import { xpRank, xpRankTheme } from "@/lib/xpRanks";

const fmt = (n: number) => Number(n ?? 0).toLocaleString("de-DE");

export default function XpRankCard({
  profileId,
  theme: themeProp,
  className = "",
}: {
  profileId: string | null | undefined;
  /** undefined = aus /api/public/xp nehmen; null/Kennung = so anzeigen */
  theme?: string | null;
  className?: string;
}) {
  const [res, setRes] = useState<{ xp: number; theme: string | null; ready: boolean } | null>(null);

  useEffect(() => {
    if (!profileId) return;
    let alive = true;
    const q = new URLSearchParams({ profileId: String(profileId) });
    fetch(`/api/public/xp?${q.toString()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (alive && j?.ok) setRes({ xp: Number(j.xp) || 0, theme: j.theme ?? null, ready: j.ready !== false });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [profileId]);

  if (!profileId || !res || !res.ready) return null;
  const themeId = themeProp !== undefined ? themeProp : res.theme;
  const theme = xpRankTheme(themeId);
  const r = xpRank(res.xp, themeId);
  const next = r.next != null ? xpRank(r.next, themeId) : null;

  return (
    <div className={`rounded-2xl border bg-white p-3 shadow-sm ${className}`}>
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-xs text-neutral-500">
          🎖️ Rang{theme.id !== "standard" ? ` · ${theme.icon} ${theme.label}` : ""}
        </div>
        <div className="text-xs font-semibold tabular-nums text-neutral-600">⭐ {fmt(res.xp)} XP</div>
      </div>
      <div className="mt-0.5 text-lg font-black">{r.label}</div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-neutral-200">
        <div className="h-full rounded-full bg-amber-400" style={{ width: `${Math.round(r.progress * 100)}%` }} />
      </div>
      <div className="mt-1 text-[11px] text-neutral-500">
        {next ? `noch ${fmt((r.next as number) - res.xp)} XP bis ${next.label}` : "höchster Rang erreicht 🏆"} · Rang {r.index + 1} von 50
      </div>
    </div>
  );
}
