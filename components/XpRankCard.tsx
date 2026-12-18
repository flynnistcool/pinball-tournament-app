"use client";

// ⭐ XP + 🎖️ Rang eines Spielers mit Fortschrittsbalken – Profil (/p/<id>) und Handy (Reiter 📈 Bilanz).
// Daten: /api/public/xp (einmal beim Öffnen, kein Takt). Mit code: 🎭 Rang-Thema des Abends.

import { useEffect, useState } from "react";
import { xpRank, xpRankTheme } from "@/lib/xpRanks";

const fmt = (n: number) => Number(n ?? 0).toLocaleString("de-DE");

export default function XpRankCard({ profileId, code, className = "" }: { profileId: string | null | undefined; code?: string; className?: string }) {
  const [res, setRes] = useState<{ xp: number; theme: string | null; ready: boolean } | null>(null);

  useEffect(() => {
    if (!profileId) return;
    let alive = true;
    const q = new URLSearchParams({ profileId: String(profileId) });
    if (code) q.set("code", code);
    fetch(`/api/public/xp?${q.toString()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (alive && j?.ok) setRes({ xp: Number(j.xp) || 0, theme: j.theme ?? null, ready: j.ready !== false });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [profileId, code]);

  if (!profileId || !res || !res.ready) return null;
  const theme = xpRankTheme(res.theme);
  const r = xpRank(res.xp, res.theme);
  const next = r.next != null ? xpRank(r.next, res.theme) : null;

  return (
    <div className={`rounded-2xl border bg-white p-3 shadow-sm ${className}`}>
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-xs text-neutral-500">
          🎖️ Rang{theme.id !== "standard" ? ` · ${theme.icon} heute „${theme.label}“` : ""}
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
