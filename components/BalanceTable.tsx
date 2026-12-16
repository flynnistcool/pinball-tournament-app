"use client";

// 📈 Bilanz als kompakte Tabelle (hell): je Spieler EIN Wert – wie viel % er im Turnier im Mittel
// über/unter seinem persönlichen Ø (Turniere vor diesem) liegt, dazu "über Ø" (x/y) und 💪 Bestwerte.
// Genutzt im Admin unter "Leaderboard (live)", am Handy (Reiter Turnier) und im Rückblick.
// Rechnung wie TV/Handy: lib/scoreBalance.ts. Ohne Vergleichswert → 🆕 am Ende.
// Tipp auf einen Spieler klappt seine Flipper auf (je Flipper % zum eigenen Ø, neueste Runde oben).

import { useMemo, useState, type ReactNode } from "react";
import { useBalanceRefs } from "@/components/useBalanceRefs";
import { useFinaleBalanceData } from "@/components/useFinaleBalanceData";
import { computeAllBalances } from "@/lib/scoreBalance";

type BalanceData = Partial<
  Pick<Parameters<typeof computeAllBalances>[0], "players" | "profiles" | "machines" | "rounds" | "matches" | "match_players">
> & { final_stage?: { id: string; kind: string; status: string } | null };

export default function BalanceTable({
  code,
  data: dataIn,
  profiles,
  frame,
  compact = false,
}: {
  code: string;
  data: BalanceData | null | undefined;
  /** falls die Profile (🤖 Bots) nicht in data stecken */
  profiles?: BalanceData["profiles"];
  /** Rahmen drumherum (Überschrift/Kachel) – wird nur gezeigt, wenn es etwas anzuzeigen gibt */
  frame: (table: ReactNode, headCols: ReactNode) => ReactNode;
  /** wie "Leaderboard (live)" im Admin: enge Zeilen ohne Trennlinien, Spaltennamen kommen über headCols in den Kartenkopf */
  compact?: boolean;
}) {
  const { ref } = useBalanceRefs(code);
  const data = useFinaleBalanceData(code, dataIn); // 🏆 Finale-Scores mitrechnen
  const entries = useMemo(() => {
    if (!ref?.enabled || !data) return [];
    return computeAllBalances({
      players: data.players ?? [],
      profiles: profiles ?? data.profiles,
      machines: data.machines ?? [],
      rounds: data.rounds ?? [],
      matches: data.matches ?? [],
      match_players: data.match_players ?? [],
      personal: ref.personal,
      personalAvg: ref.personalAvg,
      personalBest: ref.personalBest,
    });
  }, [ref, data, profiles]);

  // aufgeklappte Spieler
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  const toggle = (id: string) =>
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // nur wenn mindestens einer einen Vergleichswert hat
  if (!entries.some((e) => e.summary.meanPct != null)) return null;

  let rank = 0;
  // Spaltennamen rechts im Kartenkopf (wie Pkt / vorl. beim Leaderboard) – gleiche Breiten wie die Zeilen
  const headCols = (
    <div className="flex gap-2 text-[11px] font-medium text-neutral-500">
      <span className="w-10 text-right" title="Scores über dem eigenen Ø / Scores mit Vergleichswert">
        über Ø
      </span>
      <span className="w-6 text-right" title="neue persönliche Bestwerte">
        💪
      </span>
      <span className="w-14 text-right">Bilanz</span>
    </div>
  );
  const table = (
    <div>
      {compact ? null : (
      <div className="flex items-center gap-2 border-b border-neutral-100 pb-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
        <span className="w-5 shrink-0 text-center">#</span>
        <span className="min-w-0 flex-1">Spieler</span>
        <span className="w-10 shrink-0 text-right" title="Scores über dem eigenen Ø / Scores mit Vergleichswert">
          über Ø
        </span>
        <span className="w-6 shrink-0 text-right" title="neue persönliche Bestwerte">
          💪
        </span>
        <span className="w-14 shrink-0 text-right">Bilanz</span>
      </div>
      )}
      <div className={compact ? "space-y-1" : "divide-y divide-neutral-100"}>
        {entries.map((e) => {
          const s = e.summary;
          const p = s.meanPct;
          if (p != null) rank += 1;
          const isOpen = openIds.has(e.playerId);
          return (
            <div key={e.playerId}>
            <button
              type="button"
              onClick={() => toggle(e.playerId)}
              aria-expanded={isOpen}
              className={`flex w-full items-center gap-2 text-left text-sm hover:bg-neutral-50 ${compact ? "py-0.5" : "py-1.5"}`}
            >
              <span className="w-5 shrink-0 text-center text-xs font-bold tabular-nums text-neutral-400">
                {p != null ? rank : ""}
              </span>
              <span className={`min-w-0 flex-1 truncate ${compact ? "font-medium" : "font-semibold"} ${p == null ? "text-neutral-400" : ""}`}>
                {e.name}
                <span className="ml-1 text-[10px] text-neutral-400">{isOpen ? "▾" : "▸"}</span>
              </span>
              <span className="w-10 shrink-0 text-right text-xs tabular-nums text-neutral-500">
                {s.withAvg ? `${s.aboveAvg}/${s.withAvg}` : ""}
              </span>
              <span className="w-6 shrink-0 text-right text-xs tabular-nums text-neutral-500">{s.newBests || ""}</span>
              <span
                className={`w-14 shrink-0 text-right font-black tabular-nums ${
                  p == null ? "text-neutral-400" : p >= 0 ? "text-emerald-600" : "text-red-600"
                }`}
              >
                {p == null ? "🆕" : `${p > 0 ? "+" : ""}${p} %`}
              </span>
            </button>
            {isOpen ? (
              <div className="mb-1 ml-7 mt-0.5 space-y-0.5 rounded-lg bg-neutral-50 px-2 py-1.5">
                {e.rows.map((r) => (
                  <div key={r.matchId} className="flex items-center gap-2 text-xs">
                    <span className="w-5 shrink-0 text-center">{r.icon ?? "🎰"}</span>
                    <span className="min-w-0 flex-1 truncate text-neutral-700">
                      {r.machineName}
                      {r.roundLabel ? <span className="ml-1 text-[10px] font-semibold text-amber-700">🏆 {r.roundLabel}</span> : null}
                    </span>
                    <span className="shrink-0 tabular-nums text-neutral-400">{r.score.toLocaleString("de-DE")}</span>
                    <span
                      className={`w-20 shrink-0 text-right font-bold tabular-nums ${
                        r.newBest
                          ? "text-emerald-600"
                          : r.vsAvgPct == null
                            ? "text-neutral-400"
                            : r.vsAvgPct >= 0
                              ? "text-emerald-600"
                              : "text-red-600"
                      }`}
                      title={r.avg != null ? `eigener Ø ${Math.round(r.avg).toLocaleString("de-DE")}` : "noch kein Vergleichswert"}
                    >
                      {r.newBest
                        ? `🎉 ${r.vsAvgPct != null ? `${r.vsAvgPct > 0 ? "+" : ""}${r.vsAvgPct} %` : "Best"}`
                        : r.vsAvgPct == null
                          ? "🆕"
                          : `${r.vsAvgPct > 0 ? "+" : ""}${r.vsAvgPct} %`}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
            </div>
          );
        })}
      </div>
      <div className="mt-1 text-right text-[10px] text-neutral-400">im Mittel gegenüber eigenem Ø (Turniere vor diesem)</div>
    </div>
  );
  return <>{frame(table, headCols)}</>;
}
