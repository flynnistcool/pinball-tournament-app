"use client";

// 🎖️ Rang-Liste aller Spieler des Abends: TV-Seite „🎖️ Ränge“ (nur per Antippen) + Handy-Reiter Turnier.
// Sortiert nach Rang (höchster oben), mit Fortschritt bis zum nächsten Rang und ⬆️ „heute aufgestiegen“.
// Daten: geteilter Speicher aus XpRankRing (/api/public/xp-ranks, alle 5 Min. – keine Extra-Abfrage).

import { useMemo, type ReactNode } from "react";
import { useXpRanks, XpRankStar } from "@/components/XpRankRing";
import { xpRankListRows, type XpRankListPlayer } from "@/lib/xpRankList";
import { xpRankTheme } from "@/lib/xpRanks";

const fmt = (n: number) => Number(n ?? 0).toLocaleString("de-DE");

export default function XpRankList({
  code,
  players,
  variant,
  meId,
  theme: themeProp,
  frame,
}: {
  code: string;
  players: readonly XpRankListPlayer[];
  variant: "tv" | "phone";
  meId?: string | null;
  /** undefined = globales Thema aus /api/public/xp-ranks */
  theme?: string | null;
  /** Handy: Rahmen mit Überschrift – nur gezeigt, wenn es Ränge gibt */
  frame?: (list: ReactNode) => ReactNode;
}) {
  const ranks = useXpRanks(code ? code.toUpperCase() : null);
  const themeId = themeProp !== undefined ? themeProp : ranks?.theme ?? null;
  const rows = useMemo(() => xpRankListRows(players, ranks?.ranks, themeId), [players, ranks, themeId]);
  const theme = xpRankTheme(themeId);
  const tv = variant === "tv";

  if (!ranks || !ranks.ready || !rows.length) {
    if (!tv) return null;
    return (
      <div className="w-[1500px] py-24 text-center text-2xl text-white/50">
        {!ranks ? "Lade Ränge …" : !ranks.ready ? "Die Ränge erscheinen, sobald die XP gespeichert sind." : "Noch keine Ränge."}
      </div>
    );
  }
  const ups = rows.filter((r) => r.upFrom).length;

  if (tv) {
    const twoCols = rows.length > 8;
    return (
      <div className="w-[1500px]">
        <div className="mb-4 flex items-baseline justify-between px-2">
          <div className="text-3xl font-black text-white">
            🎖️ Ränge{theme.id !== "standard" ? <span className="ml-3 text-2xl font-bold text-white/60">{theme.icon} {theme.label}</span> : null}
          </div>
          <div className="text-xl text-white/50">
            {ups ? <span className="mr-4 font-bold text-amber-300">⬆️ {ups} heute aufgestiegen</span> : null}
            alle XP seit Beginn · 50 Ränge
          </div>
        </div>
        <div className={twoCols ? "grid grid-cols-2 gap-x-6 gap-y-2" : "flex flex-col gap-2"}>
          {rows.map((r) => {
            return (
              <div
                key={r.id}
                className={`flex items-center gap-4 rounded-2xl px-4 py-2.5 ${r.upFrom ? "bg-amber-400/15 ring-2 ring-amber-300/60" : "bg-white/5"}`}
              >
                <XpRankStar index={r.index} className="h-16 w-16" textClass="text-2xl" />
                <span
                  className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-2xl ring-2 ring-white/20 ${r.color ? "" : "bg-white/10"}`}
                  style={r.color ? { background: r.color } : undefined}
                >
                  {r.icon || <span className="text-base font-bold text-white/80">{initials(r.name)}</span>}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-2xl font-bold text-white">{r.name}</span>
                    <span className="shrink-0 text-lg tabular-nums text-white/60">⭐ {fmt(r.xp)} XP</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-xl font-semibold text-amber-200">
                      {r.label}
                      {r.upFrom ? <span className="ml-2 text-base font-bold text-amber-300">⬆️ heute{r.upSteps > 1 ? ` +${r.upSteps}` : ""}</span> : null}
                    </span>
                    <span className="shrink-0 text-sm text-white/45">
                      {r.toNext != null ? `noch ${fmt(r.toNext)} bis ${r.nextLabel}` : "höchster Rang 🏆"}
                    </span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full rounded-full bg-amber-400" style={{ width: `${Math.round(r.progress * 100)}%` }} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const list = (
    <div className="overflow-hidden rounded-2xl bg-white shadow-sm">
      <div className="flex items-center justify-between px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-widest text-neutral-400">
        <span>{theme.id !== "standard" ? `${theme.icon} ${theme.label}` : "Rang"}</span>
        <span>{ups ? `⬆️ ${ups} heute` : "XP"}</span>
      </div>
      {rows.map((r) => {
        const isMe = meId != null && String(meId) === r.id;
        return (
          <div
            key={r.id}
            className={`flex items-center gap-2.5 border-t border-neutral-100 px-3 py-2 ${isMe ? "bg-sky-50" : r.upFrom ? "bg-amber-50" : ""}`}
          >
            <XpRankStar index={r.index} className="h-10 w-10" textClass="text-sm" />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className={`truncate text-sm ${isMe ? "font-black" : "font-semibold"}`}>{r.name}</span>
                <span className="shrink-0 text-[11px] tabular-nums text-neutral-500">{fmt(r.xp)} XP</span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-xs font-semibold text-amber-700">
                  {r.label}
                  {r.upFrom ? <span className="ml-1.5 text-[11px] font-bold text-amber-600">⬆️ heute{r.upSteps > 1 ? ` +${r.upSteps}` : ""}</span> : null}
                </span>
                <span className="shrink-0 text-[10px] text-neutral-400">{r.toNext != null ? `noch ${fmt(r.toNext)}` : "🏆"}</span>
              </div>
              <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-neutral-200">
                <div className="h-full rounded-full bg-amber-400" style={{ width: `${Math.round(r.progress * 100)}%` }} />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
  return <>{frame ? frame(list) : list}</>;
}

function initials(name: string): string {
  return (
    String(name ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}
