"use client";

// 📈 Kurz-Bilanz unter der TV-Tabelle: je Spieler EIN Wert – wie viel % er heute im Mittel
// über/unter seinem persönlichen Ø (Turniere vor diesem) liegt. Rechnung wie im Reiter Bilanz.

import { useMemo } from "react";
import { useBalanceRefs } from "@/components/useBalanceRefs";
import { useFinaleBalanceData } from "@/components/useFinaleBalanceData";
import { computeAllBalances } from "@/lib/scoreBalance";

type TvData = Partial<
  Pick<Parameters<typeof computeAllBalances>[0], "players" | "profiles" | "machines" | "rounds" | "matches" | "match_players">
> & { final_stage?: { id: string; kind: string; status: string } | null };

export default function BalanceBadgesTv({ code, data: dataIn }: { code: string; data: TvData | null }) {
  const { ref } = useBalanceRefs(code);
  const data = useFinaleBalanceData(code, dataIn); // 🏆 Finale-Scores mitrechnen
  const items = useMemo(() => {
    if (!ref?.enabled || !data) return [];
    return computeAllBalances({
      players: data.players ?? [],
      profiles: data.profiles,
      machines: data.machines ?? [],
      rounds: data.rounds ?? [],
      matches: data.matches ?? [],
      match_players: data.match_players ?? [],
      personal: ref.personal,
      personalAvg: ref.personalAvg,
      personalBest: ref.personalBest,
    }); // ohne Vergleichswert (meanPct null) stehen schon am Ende → grau mit 🆕
  }, [ref, data]);

  if (!items.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white/[0.03] px-4 py-3 ring-1 ring-white/10">
      <span className="mr-1 text-lg font-bold text-white/60">📈 Bilanz zum eigenen Ø</span>
      {items.map((e) => {
        const p = e.summary.meanPct;
        if (p == null)
          return (
            <span
              key={e.playerId}
              className="inline-flex items-center gap-2 rounded-full bg-white/[0.03] px-3 py-1 text-lg text-white/45 ring-1 ring-white/10"
            >
              <span className="font-semibold">{e.name}</span>
              <span>🆕</span>
            </span>
          );
        return (
          <span
            key={e.playerId}
            className="inline-flex items-center gap-2 rounded-full bg-white/[0.06] px-3 py-1 text-lg ring-1 ring-white/10"
          >
            <span className="font-semibold text-white/85">{e.name}</span>
            <span className={`font-extrabold tabular-nums ${p >= 0 ? "text-emerald-300" : "text-red-300"}`}>
              {p > 0 ? "+" : ""}
              {p} %
            </span>
          </span>
        );
      })}
    </div>
  );
}
