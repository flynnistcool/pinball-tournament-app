"use client";
// 🎰 Direktvergleich: Bilanz je Flipper – an jedem Flipper, wo beide im SELBEN Match einen Score hatten:
// wer lag öfter vorne (geteilter Balken), Ø und Bestwert beider. Daten: /api/players/head-to-head → machines.

import { useState } from "react";

export type H2hMachine = {
  name: string;
  icon: string | null;
  n: number;
  aHigher: number;
  bHigher: number;
  aAvg: number;
  bAvg: number;
  aBest: number;
  bBest: number;
};

const fmt = (n: number) => Math.round(n).toLocaleString("de-DE");

export default function H2hMachineBalance({ machines, leftName, rightName }: { machines: H2hMachine[]; leftName: string; rightName: string }) {
  const [all, setAll] = useState(false);
  if (!machines?.length) return null;
  const shown = all ? machines : machines.slice(0, 8);
  const totA = machines.reduce((s, m) => s + m.aHigher, 0);
  const totB = machines.reduce((s, m) => s + m.bHigher, 0);
  const winsA = machines.filter((m) => m.aHigher > m.bHigher).length;
  const winsB = machines.filter((m) => m.bHigher > m.aHigher).length;

  return (
    <div className="rounded-2xl border bg-neutral-50 p-3">
      <div className="text-center">
        <div className="text-base font-semibold text-neutral-800">🎰 Bilanz je Flipper</div>
        <div className="text-xs text-neutral-500">
          Nur Matches, in denen ihr beide einen Score hattet · {machines.length} Flipper · {fmt(totA + totB)} Duelle
        </div>
        <div className="mt-1 flex items-center justify-center gap-3 text-sm">
          <span>
            <b className="text-emerald-700">{leftName}</b> vorne an <b>{winsA}</b> Flippern
          </span>
          <span className="text-neutral-300">|</span>
          <span>
            <b className="text-sky-700">{rightName}</b> vorne an <b>{winsB}</b> Flippern
          </span>
        </div>
      </div>

      <div className="mt-2 space-y-1.5">
        {shown.map((m) => {
          const tot = Math.max(1, m.aHigher + m.bHigher);
          const pa = Math.round((m.aHigher / tot) * 100);
          const lead = m.aHigher > m.bHigher ? "a" : m.bHigher > m.aHigher ? "b" : null;
          return (
            <div key={m.name} className="rounded-xl border bg-white px-2.5 py-1.5">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate font-semibold">
                  {(m.icon ?? "").trim() || "🎱"} {m.name}
                </span>
                <span className="shrink-0 text-xs text-neutral-500">{m.n} {m.n === 1 ? "Duell" : "Duelle"}</span>
              </div>
              {/* geteilter Balken: links A (grün), rechts B (blau) */}
              <div className="mt-1 flex items-center gap-2">
                <span className={"w-7 text-right text-sm font-extrabold tabular-nums " + (lead === "a" ? "text-emerald-700" : "text-neutral-500")}>{m.aHigher}</span>
                <div className="relative h-3 flex-1 overflow-hidden rounded-full bg-sky-200" title={`${leftName} ${m.aHigher} : ${m.bHigher} ${rightName}`}>
                  <div className="absolute inset-y-0 left-0 rounded-l-full bg-emerald-400" style={{ width: `${pa}%` }} />
                  <div className="absolute inset-y-0 left-1/2 w-px bg-white/80" />
                </div>
                <span className={"w-7 text-sm font-extrabold tabular-nums " + (lead === "b" ? "text-sky-700" : "text-neutral-500")}>{m.bHigher}</span>
              </div>
              <div className="mt-0.5 grid grid-cols-2 gap-2 text-[11px] tabular-nums text-neutral-500">
                <span title="Durchschnitt / Bestwert in diesen gemeinsamen Matches">
                  Ø <b className={m.aAvg >= m.bAvg ? "text-emerald-700" : ""}>{fmt(m.aAvg)}</b> · 💪 {fmt(m.aBest)}
                </span>
                <span className="text-right" title="Durchschnitt / Bestwert in diesen gemeinsamen Matches">
                  Ø <b className={m.bAvg > m.aAvg ? "text-sky-700" : ""}>{fmt(m.bAvg)}</b> · 💪 {fmt(m.bBest)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
      {machines.length > 8 ? (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-2 w-full rounded-lg border bg-white px-2 py-1 text-xs font-medium text-neutral-600">
          {all ? "▴ weniger" : `▾ alle ${machines.length} Flipper`}
        </button>
      ) : null}
      <div className="mt-1 text-center text-[10px] text-neutral-400">
        <span className="text-emerald-700">■</span> {leftName} vorne · <span className="text-sky-700">■</span> {rightName} vorne · Ø/💪 nur aus euren gemeinsamen Matches
      </div>
    </div>
  );
}
