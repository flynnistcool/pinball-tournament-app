"use client";

// 🎯 Turnier-Chancen (Round the Pinball) für Handy + TV – gleiche Rechnung wie im Admin-Leaderboard:
//   🔒/❌ rechnerisch sicher / unmöglich (lib/finalChances), % per Simulation (lib/finalOdds),
//   📐 Normalfall (jeder spielt seinen Ø), 🎲 Platz-Verteilung.
// Welche Frage (Finale | Podest | Sieg | aus): Automatik nach Spielerzahl (2–3 → Sieg, 4 → Podest, ab 5 → Finale);
// am Handy eigene Wahl je Turnier (localStorage pb_oddsMode:<code>, gilt nur auf diesem Gerät). TV = immer Automatik.
// Rechnet auf dem Gerät – keine zusätzliche Abfrage außer den geteilten Ø-Werten (useBalanceRefs).

import { useEffect, useMemo, useState } from "react";
import { computeFinalChances } from "@/lib/finalChances";
import { computeFinalOddsDetails, type FinalOddsInfo } from "@/lib/finalOdds";
import { machineKey, personalKey } from "@/lib/recordWatch";
import { rotationBlocksFrom, rotationWaveMap } from "@/lib/rotationTurn";
import { useBalanceRefs } from "@/components/useBalanceRefs";

export type OddsMode = "final" | "podium" | "win" | "off";

export function oddsAutoMode(humans: number): Exclude<OddsMode, "off"> {
  return humans >= 5 ? "final" : humans === 4 ? "podium" : "win";
}
export function oddsSizeOf(mode: OddsMode): number {
  return mode === "win" ? 1 : mode === "podium" ? 3 : 4;
}
export function oddsWhatOf(mode: OddsMode): string {
  return mode === "win" ? "Turniersieg" : mode === "podium" ? "Podium (Top 3)" : "Super-Finale (Top 4)";
}

/** Knopf-Wahl: Automatik nach Spielerzahl, eigene Wahl je Turnier gemerkt (allowPick = false → immer Automatik) */
export function useOddsMode(code: string, humans: number, allowPick = true) {
  const [pick, setPick] = useState<OddsMode | null>(null);
  useEffect(() => {
    if (!allowPick) return;
    try {
      const v = window.localStorage.getItem(`pb_oddsMode:${code}`);
      setPick(v === "final" || v === "podium" || v === "win" || v === "off" ? v : null);
    } catch {
      /* ignore */
    }
  }, [code, allowPick]);
  const mode: OddsMode = (allowPick ? pick : null) ?? oddsAutoMode(humans);
  const choose = (m: OddsMode) => {
    setPick(m);
    try {
      window.localStorage.setItem(`pb_oddsMode:${code}`, m);
    } catch {
      /* ignore */
    }
  };
  return { mode, choose };
}

type OddsData = {
  players: { id: string; profile_id?: string | null }[];
  machines: { id: string; name?: string | null }[];
  rounds: any[];
  matches: { id: string; machine_id?: string | null }[];
  match_players: { match_id: string; player_id: string; position?: number | null; score?: number | string | null; absent?: boolean | null }[];
};

export type OddsResult = {
  applicable: boolean;
  size: number;
  what: string;
  chances: Record<string, "safe" | "out" | null>;
  info: Record<string, FinalOddsInfo>;
};

/** Chancen je Spieler (rows: Leaderboard-Zeilen mit Elo zu Turnierbeginn) */
export function useTournamentOdds(p: {
  code: string;
  data: OddsData | null | undefined;
  rows: { id: string; placeholder?: boolean; isBot?: boolean; elo?: number | null }[];
  mode: OddsMode;
  rotation: boolean;
  finished: boolean;
}): OddsResult {
  const size = oddsSizeOf(p.mode);
  const humans = p.rows.filter((r) => !r.placeholder).length;
  const applicable = !!p.data && p.rotation && !p.finished && p.mode !== "off" && !p.rows.some((r) => r.isBot) && humans > size;
  const { ref } = useBalanceRefs(p.code, applicable);
  const data = p.data;
  const rowsSig = p.rows.map((r) => `${r.id}:${r.placeholder ? 1 : 0}:${r.isBot ? 1 : 0}:${r.elo ?? ""}`).join(",");

  const chances = useMemo(() => {
    if (!applicable || !data) return {};
    return computeFinalChances(
      {
        players: p.rows.map((r) => ({ id: String(r.id), placeholder: !!r.placeholder, isBot: !!r.isBot })),
        matches: data.matches,
        match_players: data.match_players,
      },
      { finished: p.finished, size }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applicable, data, rowsSig, size, p.finished]);

  const info = useMemo(() => {
    if (!applicable || !data) return {} as Record<string, FinalOddsInfo>;
    const avgScore: Record<string, number> = {};
    const avgCount: Record<string, number> = {};
    if (ref?.enabled) {
      const profOf = new Map(data.players.map((pl) => [String(pl.id), pl.profile_id ? String(pl.profile_id) : null]));
      const nameOf = new Map(data.machines.map((m) => [String(m.id), String(m.name ?? "").trim()]));
      const machOf = new Map(data.matches.map((m) => [String(m.id), String(m.machine_id ?? "")]));
      for (const mp of data.match_players) {
        const prof = profOf.get(String(mp.player_id));
        const name = nameOf.get(machOf.get(String(mp.match_id)) ?? "");
        if (!prof || !name) continue;
        const a = ref.personalAvg[personalKey(prof, machineKey(name))];
        if (a && a.n > 0 && a.avg > 0) {
          avgScore[`${mp.player_id}|${mp.match_id}`] = a.avg;
          avgCount[`${mp.player_id}|${mp.match_id}`] = a.n;
        }
      }
    }
    const waves = rotationWaveMap(
      data.matches.map((m) => String(m.id)),
      data.match_players as any,
      undefined,
      rotationBlocksFrom(data.rounds as any, data.matches as any)
    );
    const order: Record<string, number> = {};
    waves.forEach((w: number, k: string) => (order[k] = w));
    return computeFinalOddsDetails(
      {
        players: p.rows.map((r) => ({ id: String(r.id), placeholder: !!r.placeholder, isBot: !!r.isBot, elo: r.elo ?? null })),
        matches: data.matches,
        match_players: data.match_players as any,
        avgScore,
        avgCount,
        order,
      },
      { finished: p.finished, size }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applicable, data, rowsSig, size, p.finished, ref]);

  return { applicable, size, what: oddsWhatOf(p.mode), chances, info };
}

/** angezeigte Prozentzahl: nie 0/100, solange es nicht rechnerisch feststeht */
export function shownPct(p: number): number {
  const pct = Math.round(p * 100);
  return Math.min(99, Math.max(pct, p > 0 ? 1 : 0));
}

/** 🎲 "1. 4 % · 2. 58 % · 3. 38 %" */
export function placeDistText(d: FinalOddsInfo): string {
  return (d.placeDist ?? [])
    .map((v, i) => ({ v, i }))
    .filter((x) => x.v >= 0.005)
    .map((x) => `${x.i + 1}. ${x.v < 0.01 ? "<1" : Math.round(x.v * 100)} %`)
    .join(" · ");
}

/** Erklärung (Mouseover / Antippen) */
export function oddsExplain(name: string, d: FinalOddsInfo, what: string, provPoints: number | null): string {
  const s = shownPct(d.p);
  return [
    `${name}: ${s < 1 ? "<1" : s} % Chance auf ${what}`,
    `🎲 Platz am Ende: ${placeDistText(d)}`,
    `• jetzt ${provPoints ?? 0} vorl. Punkte · ${d.open} Flipper noch offen`,
    `• heutige Form: ${d.formPct == null ? "noch kein Vergleich" : `${d.formPct > 0 ? "+" : ""}${d.formPct} % gegenüber den anderen am selben Flipper`}`,
    `• Elo-Anteil: ${Math.round(d.eloShare * 100)} % (sinkt mit jedem Spiel, mind. 20 %)`,
    `• erwartet am Turnierende: ca. ${Math.round(d.avgPoints)} Punkte (Ø aus 2.000 simulierten Abenden)`,
    `• 📐 Normalfall (jeder spielt seinen Ø, ohne heutige Form): ${d.projPoints} Punkte → Platz ${d.projPlace}`,
  ].join("\n");
}

/** 🔒 / ❌ / % + 📐 neben dem Namen */
export function OddsChip({
  odds,
  id,
  name,
  provPoints,
  dark = false,
  showProj = true,
  onClick,
}: {
  odds: OddsResult;
  id: string;
  name: string;
  provPoints?: number | null;
  /** TV (dunkler Hintergrund) */
  dark?: boolean;
  showProj?: boolean;
  onClick?: () => void;
}) {
  if (!odds.applicable) return null;
  const c = odds.chances[id];
  if (c === "safe")
    return (
      <span className="shrink-0 text-[0.8em]" title={`${odds.what} rechnerisch sicher – egal wie die restlichen Flipper ausgehen`}>
        🔒
      </span>
    );
  if (c === "out")
    return (
      <span className="shrink-0 text-[0.7em]" title={`${odds.what} rechnerisch nicht mehr möglich (mit den geplanten Flippern)`}>
        ❌
      </span>
    );
  const d = odds.info[id];
  if (!d) return null;
  const s = shownPct(d.p);
  const tone = dark
    ? s >= 90
      ? "bg-emerald-400/20 text-emerald-200"
      : s < 10
      ? "bg-red-400/20 text-red-200"
      : "bg-white/10 text-white/70"
    : s >= 90
    ? "bg-emerald-50 text-emerald-700"
    : s < 10
    ? "bg-red-50 text-red-600"
    : "bg-neutral-100 text-neutral-500";
  const projTone = d.projPlace <= odds.size ? (dark ? "text-sky-300" : "text-sky-700") : dark ? "text-white/40" : "text-neutral-400";
  return (
    <>
      <span
        className={"shrink-0 rounded px-1 text-[0.7em] font-semibold tabular-nums " + tone + (onClick ? " cursor-pointer" : "")}
        title={oddsExplain(name, d, odds.what, provPoints ?? null)}
        onClick={onClick}
      >
        {s < 1 ? "<1" : s} %
      </span>
      {showProj ? (
        <span
          className={"shrink-0 px-0.5 text-[0.7em] tabular-nums " + projTone}
          title={`📐 Normalfall: Platz ${d.projPlace} (${d.projPoints} Punkte) – wenn jeder an den offenen Flippern genau seinen Ø spielt, ohne heutige Form und Zufall`}
        >
          📐{d.projPlace}.
        </span>
      ) : null}
    </>
  );
}

/** Knopfleiste "Chancen auf Finale | Podest | Sieg | aus" */
export function OddsModeBar({ mode, onPick, className = "" }: { mode: OddsMode; onPick: (m: OddsMode) => void; className?: string }) {
  return (
    <div className={"flex items-center gap-1.5 text-[11px] " + className}>
      <span className="shrink-0 font-medium text-neutral-500">Chancen auf</span>
      <div className="flex flex-1 overflow-hidden rounded-lg border bg-white">
        {(
          [
            ["final", "Finale"],
            ["podium", "Podest"],
            ["win", "Sieg"],
            ["off", "aus"],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            onClick={() => onPick(m)}
            className={
              "flex-1 whitespace-nowrap border-l px-1.5 py-1 first:border-l-0 " +
              (mode === m ? "bg-neutral-900 font-semibold text-white" : "text-neutral-600 active:bg-neutral-50")
            }
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
