"use client";

// 🏆 Finale-Stand für TV + Handy: holt /api/public/final-stage, aber nur wenn ein Finale existiert
// (Signal kommt mit /api/public/tournament als final_stage). Läuft das Finale: alle everyMs neu,
// im Hintergrund-Tab nicht. Ist es entschieden: einmal laden, dann Ruhe (spart Server-Rechenzeit).

import { useEffect, useState } from "react";
import type { StageView } from "@/lib/finaleFeed";
import type { OverallEntry } from "@/lib/finalStageServer";

export type PublicFinalStage = {
  stage: StageView;
  overall: OverallEntry[];
  elo: Record<string, { now: number; delta: number }>;
};

/** nach dem Speichern sofort neu laden: window.dispatchEvent(new CustomEvent(FINAL_STAGE_RELOAD)) */
export const FINAL_STAGE_RELOAD = "pb:finalStageReload";

export type FinalStageSignal = { id: string; kind: string; status: string } | null | undefined;

export function useFinalStageData(code: string, signal: FinalStageSignal, everyMs = 10_000): PublicFinalStage | null {
  const [data, setData] = useState<PublicFinalStage | null>(null);
  const id = signal?.id ?? null;
  const open = signal?.status !== "finished";

  useEffect(() => {
    if (!code || !id) {
      setData(null);
      return;
    }
    let cancelled = false;
    const load = () =>
      fetch(`/api/public/final-stage?code=${encodeURIComponent(code)}&_ts=${Date.now()}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((j) => {
          if (cancelled || !j?.ok) return;
          if (!j.exists) return setData(null);
          setData({ stage: j.stage, overall: j.overall ?? [], elo: j.elo ?? {} });
        })
        .catch(() => {});
    load();
    window.addEventListener(FINAL_STAGE_RELOAD, load);
    if (!open)
      return () => {
        cancelled = true;
        window.removeEventListener(FINAL_STAGE_RELOAD, load);
      };
    const t = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      load();
    }, everyMs);
    return () => {
      cancelled = true;
      window.clearInterval(t);
      window.removeEventListener(FINAL_STAGE_RELOAD, load);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, id, open, everyMs]);

  return data;
}
