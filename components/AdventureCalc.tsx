"use client";

// 🧮 Rechnung des letzten Abenteuer-Kampfs: echte Scores (zählen für die Statistik) + Boni = Ergebnis im Abenteuer.

import { targetOriginText, type AdvCalc } from "@/lib/adventure";

const fmt = (n: number) => Math.round(n).toLocaleString("de-DE");
const pctTxt = (p: number) => `${p > 0 ? "+" : "−"} ${Math.abs(p)} %`;

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;

export default function AdventureCalc({ calc }: { calc: AdvCalc }) {
  if (calc.groupTime?.length) {
    // 👥⏱️ Gruppen-Time-Attack: je Held Aufgabe, Zeit, Limit
    return (
      <div className={"rounded-xl border px-3 py-2 text-sm " + (calc.won ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50")}>
        <div className="mb-0.5 text-xs font-semibold text-neutral-600">👥 ⏱️ Gruppen-Time-Attack ({calc.enemyName})</div>
        {calc.groupTime.map((g, i) => (
          <div key={i}>
            <b>{g.name}</b>: 📋 {g.task} – Zeit <b>{g.timeMs != null ? mmss(g.timeMs / 1000) : "–"}</b> · Limit {mmss(g.limitSec)} {g.won ? "✅" : "❌"}
          </div>
        ))}
        <div className="font-bold">{calc.won ? "🏆 Geschafft – Sieg im Abenteuer" : "💔 Nicht geschafft – Niederlage"}</div>
        {calc.notes.length ? <div className="text-xs text-neutral-600">{calc.notes.join(" · ")}</div> : null}
      </div>
    );
  }
  if (calc.time) {
    const t = calc.time;
    return (
      <div className={"rounded-xl border px-3 py-2 text-sm " + (calc.won ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50")}>
        <div className="mb-0.5 text-xs font-semibold text-neutral-600">⏱️ Time-Attack ({calc.enemyName})</div>
        <div>
          📋 {t.task}: deine Zeit <b>{t.timeMs != null ? mmss(t.timeMs / 1000) : "–"}</b> · Limit <b>{mmss(t.limitSec)}</b>
          {t.limitSec !== t.baseLimitSec ? <span className="text-neutral-500"> (Basis {mmss(t.baseLimitSec)} mit Boni)</span> : null}
        </div>
        <div className="font-bold">{calc.won ? "🏆 Geschafft – Sieg im Abenteuer" : "💔 Nicht geschafft – Niederlage"}</div>
        {calc.notes.length ? <div className="text-xs text-neutral-600">{calc.notes.join(" · ")}</div> : null}
      </div>
    );
  }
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
  if (calc.group?.length) {
    // 👥 Gruppenkampf: je Held seine Rechnung (eigene Boni) und die Gegner-Rechnung Schritt für Schritt
    const step = (pct: number, label: string, cls: string) => (
      <span className={cls}>
        {" "}
        {pctTxt(pct)} {label}
      </span>
    );
    return (
      <div className={"rounded-xl border px-3 py-2 text-sm " + (calc.won ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50")}>
        <div className="mb-0.5 text-xs font-semibold text-neutral-600">👥 Gruppenkampf gegen {calc.enemyName}</div>
        {calc.group.map((g, i) => (
          <div key={i} className="mb-1">
            <div>
              <b>{g.name}</b>: {fmt(g.heroScore)}
              {(g.heroParts ?? []).map((x, j) => (
                <span key={j}>{step(x.pct, x.label, x.pct >= 0 ? "text-emerald-700" : "text-red-600")}</span>
              ))}{" "}
              = <b>{fmt(g.heroAdj)}</b> {g.won ? "✅" : "❌"}
              {calc.teamMode === "avg" && g.enemyAdj > 0 ? <span className="text-xs text-neutral-500"> ({Math.round((g.heroAdj / g.enemyAdj) * 100)} %)</span> : null}
            </div>
            <div className="pl-4 text-neutral-600">
              {calc.groupTarget ? (
                <>
                  🎯 Ziel <b>{fmt(g.enemyAdj)}</b>
                </>
              ) : (
                <>
                  gegen {fmt(g.enemyScore)}
                  {calc.enemyParts.map((x, j) => (
                    <span key={j}>{step(x.pct, x.label, "text-red-600")}</span>
                  ))}
                  {calc.bossPct ? step(calc.bossPct, "👑 Boss", "text-red-700") : null}
                  {calc.groupPct ? step(calc.groupPct, "👥 Gruppe", "text-indigo-700") : null} = <b>{fmt(g.enemyAdj)}</b>
                </>
              )}
            </div>
          </div>
        ))}
        <div className="font-bold">{calc.won ? "🏆 Sieg im Abenteuer" : "💔 Niederlage im Abenteuer"}</div>
        {calc.notes.length ? <div className="text-xs text-neutral-600">{calc.notes.join(" · ")}</div> : null}
        <div className="text-[11px] text-neutral-500">Statistik und Turnier zählen nur die echten Scores.</div>
      </div>
    );
  }
  return (
    <div className={"rounded-xl border px-3 py-2 text-sm " + (calc.won ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50")}>
      <div className="mb-0.5 text-xs font-semibold text-neutral-600">🧮 Rechnung letzter Kampf (gegen {calc.enemyName})</div>
      <div>
        <span className="text-neutral-500">Du:</span> {line(calc.heroScore, calc.heroParts, calc.heroAdj, calc.heroPct)}
      </div>
      {calc.target ? (
        // 🎯 Score-Ziel: kein Gegner-Score, sondern dein Ziel
        <div>
          <span className="text-neutral-500">🎯 Ziel:</span> <b>{fmt(calc.enemyScore)}</b>{" "}
          <span className="text-xs text-neutral-500">({targetOriginText(calc.target.avg, calc.target.pct)})</span>
        </div>
      ) : (
        <div>
          <span className="text-neutral-500">Gegner:</span> {line(calc.enemyScore, calc.enemyParts, calc.enemyAdj, calc.enemyPct, !!calc.bossPct)}
          {calc.bossPct ? <span className="text-red-700"> (inkl. 👑 Boss-Zuschlag + {calc.bossPct} %)</span> : null}
        </div>
      )}
      <div className="font-bold">{calc.won ? "🏆 Sieg im Abenteuer" : "💔 Niederlage im Abenteuer"}</div>
      {calc.notes.length ? <div className="text-xs text-neutral-600">{calc.notes.join(" · ")}</div> : null}
      <div className="text-[11px] text-neutral-500">Statistik und Turnier zählen nur die echten Scores.</div>
    </div>
  );
}
