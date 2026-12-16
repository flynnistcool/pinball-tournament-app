"use client";

// 📈 Bilanz + 🏆 Finale: hängt die Finale-Spiele mit Scores (als Runde „Finale“) an die Turnierdaten an,
// damit jede Bilanz-Anzeige (Handy, TV, Tabelle) sie ohne eigene Logik mitrechnet.
// Lädt nur, wenn es ein Finale gibt (Signal final_stage aus /api/public/tournament bzw. /api/tournaments/load).

import { useMemo } from "react";
import { finaleBalanceExtras } from "@/lib/finaleBalance";
import { useFinalStageData, type FinalStageSignal } from "@/components/useFinalStageData";

type WithBalanceParts = {
  machines?: readonly { id: string; name: string | null }[] | null;
  rounds?: readonly unknown[] | null;
  matches?: readonly unknown[] | null;
  match_players?: readonly unknown[] | null;
  final_stage?: FinalStageSignal;
};

/** gibt `data` zurück – bei laufendem/fertigem Finale mit angehängten Finale-Spielen (sonst unverändert) */
export function useFinaleBalanceData<T extends WithBalanceParts>(code: string, data: T | null | undefined, enabled = true): T | null | undefined {
  // 60 s Takt reicht für die Bilanz (spart Rechenzeit); nach Eingabe am Handy kommt ohnehin ein Sofort-Neuladen
  const fin = useFinalStageData(code, enabled ? data?.final_stage ?? null : null, 60_000);
  return useMemo(() => {
    if (!data || !fin?.stage) return data;
    const extra = finaleBalanceExtras(fin.stage, data.machines ?? []);
    if (!extra.matches.length) return data;
    return {
      ...data,
      rounds: [...(data.rounds ?? []), ...extra.rounds],
      matches: [...(data.matches ?? []), ...extra.matches],
      match_players: [...(data.match_players ?? []), ...extra.match_players],
    } as T;
  }, [data, fin]);
}
