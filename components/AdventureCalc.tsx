"use client";

// 🧮 Rechnung des letzten Abenteuer-Kampfs: echte Scores (zählen für die Statistik) + Boni = Ergebnis im Abenteuer.

import type { AdvCalc } from "@/lib/adventure";

const fmt = (n: number) => Math.round(n).toLocaleString("de-DE");
const pctTxt = (p: number) => `${p > 0 ? "+" : "−"} ${Math.abs(p)} %`;

export default function AdventureCalc({ calc }: { calc: AdvCalc }) {
  const line = (score: number, parts: AdvCalc["heroParts"], adj: number, capped: number, force = false) => {
    const sum = parts.reduce((t, x) => t + x.pct, 0);
    return (
      <>
        {fmt(score)}
        {parts.map((x, i) => (
          <span key={i} className={x.pct >= 0 ? "text-emerald-700" : "text-red-600"}>
            {" "}
            {pctTxt(x.pct)} {x.label}
          </span>
        ))}
        {sum !== capped ? <span className="text-neutral-500"> (begrenzt auf {capped > 0 ? "+" : ""}{capped} %)</span> : null}
        {parts.length || force ? <b> = {fmt(adj)}</b> : null}
      </>
    );
  };
  return (
    <div className={"rounded-xl border px-3 py-2 text-sm " + (calc.won ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50")}>
      <div className="mb-0.5 text-xs font-semibold text-neutral-600">🧮 Rechnung letzter Kampf (gegen {calc.enemyName})</div>
      <div>
        <span className="text-neutral-500">Du:</span> {line(calc.heroScore, calc.heroParts, calc.heroAdj, calc.heroPct)}
      </div>
      <div>
        <span className="text-neutral-500">Gegner:</span> {line(calc.enemyScore, calc.enemyParts, calc.enemyAdj, calc.enemyPct, !!calc.bossPct)}
        {calc.bossPct ? <span className="text-red-700"> (inkl. 👑 Boss-Zuschlag + {calc.bossPct} %)</span> : null}
      </div>
      <div className="font-bold">{calc.won ? "🏆 Sieg im Abenteuer" : "💔 Niederlage im Abenteuer"}</div>
      {calc.notes.length ? <div className="text-xs text-neutral-600">{calc.notes.join(" · ")}</div> : null}
      <div className="text-[11px] text-neutral-500">Statistik und Turnier zählen nur die echten Scores.</div>
    </div>
  );
}
