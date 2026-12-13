"use client";

// 📈 Platz-Verlauf für den Turnier-Rückblick: je Spieler eine Linie, x = Durchgang/Runde, y = Platz.
// Top 3 farbig, Rest grau; Namen antippen hebt die Linie hervor. Viele Schritte → seitlich wischen,
// die Platz-Zahlen links bleiben stehen.

import { useEffect, useRef, useState } from "react";
import type { TournamentRecap } from "@/lib/tournamentRecap";

const ROW_H = 22;
const PAD_Y = 12;
const PAD_X = 10;
const MIN_STEP_W = 30;
const MEDAL_COLORS: Record<number, string> = { 1: "#f59e0b", 2: "#64748b", 3: "#c2410c" };
const PICK_COLOR = "#4f46e5";
const REST_COLOR = "#d4d4d4";

export default function RecapPlaceChart({
  history,
  stepLabel,
}: {
  history: TournamentRecap["placeHistory"];
  stepLabel: string;
}) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [boxW, setBoxW] = useState(300);
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const update = () => setBoxW(el.clientWidth || 300);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const steps = history.steps;
  const lines = history.lines;
  if (steps < 2 || lines.length < 2) return null;

  const nPlaces = Math.max(lines.length, ...lines.flatMap((l) => l.places));
  const innerW = Math.max(boxW - 2 * PAD_X, (steps - 1) * MIN_STEP_W);
  const width = innerW + 2 * PAD_X;
  const height = (nPlaces - 1) * ROW_H + 2 * PAD_Y;
  const x = (i: number) => PAD_X + (steps === 1 ? 0 : (i * innerW) / (steps - 1));
  const y = (place: number) => PAD_Y + (place - 1) * ROW_H;
  const labelEvery = Math.max(1, Math.ceil(steps / Math.max(1, Math.floor(innerW / 26))));

  const colorOf = (l: (typeof lines)[number]) =>
    picked === l.id ? PICK_COLOR : picked ? REST_COLOR : MEDAL_COLORS[l.finalPlace] ?? REST_COLOR;
  const isStrong = (l: (typeof lines)[number]) => (picked ? picked === l.id : l.finalPlace >= 1 && l.finalPlace <= 3);
  // schwache Linien zuerst zeichnen, starke oben drauf
  const ordered = lines.slice().sort((a, b) => Number(isStrong(a)) - Number(isStrong(b)) || b.finalPlace - a.finalPlace);

  return (
    <div>
      <div className="flex">
        {/* Platz-Zahlen (bleiben beim Wischen stehen) */}
        <div className="relative shrink-0 pr-1" style={{ height: height + 18, width: 22 }}>
          {Array.from({ length: nPlaces }, (_, i) => (
            <div
              key={i}
              className="absolute right-1 text-[10px] font-semibold tabular-nums text-neutral-400"
              style={{ top: y(i + 1) - 7 }}
            >
              {i + 1}
            </div>
          ))}
        </div>
        <div ref={boxRef} className="min-w-0 flex-1 overflow-x-auto">
          <svg width={width} height={height + 18} className="block">
            {Array.from({ length: nPlaces }, (_, i) => (
              <line key={i} x1={PAD_X} x2={width - PAD_X} y1={y(i + 1)} y2={y(i + 1)} stroke="#f1f1f1" strokeWidth={1} />
            ))}
            {ordered.map((l) => {
              const strong = isStrong(l);
              const c = colorOf(l);
              const pts = l.places.map((p, i) => `${x(i)},${y(p)}`).join(" ");
              return (
                <g key={l.id} onClick={() => setPicked((cur) => (cur === l.id ? null : l.id))} style={{ cursor: "pointer" }}>
                  <polyline
                    points={pts}
                    fill="none"
                    stroke={c}
                    strokeWidth={strong ? 3 : 1.5}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {strong
                    ? l.places.map((p, i) => <circle key={i} cx={x(i)} cy={y(p)} r={3} fill={c} />)
                    : null}
                </g>
              );
            })}
            {Array.from({ length: steps }, (_, i) =>
              i % labelEvery === 0 || i === steps - 1 ? (
                <text key={i} x={x(i)} y={height + 12} textAnchor="middle" fontSize={10} fill="#a3a3a3">
                  {i + 1}
                </text>
              ) : null
            )}
          </svg>
        </div>
      </div>
      <div className="mt-1 text-center text-[10px] text-neutral-400">{stepLabel} →</div>

      {/* Namen antippen = Linie hervorheben */}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {lines
          .slice()
          .sort((a, b) => a.finalPlace - b.finalPlace || a.name.localeCompare(b.name))
          .map((l) => {
            const on = picked === l.id;
            const dot = on ? PICK_COLOR : MEDAL_COLORS[l.finalPlace] ?? "#a3a3a3";
            return (
              <button
                key={l.id}
                type="button"
                onClick={() => setPicked((cur) => (cur === l.id ? null : l.id))}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${
                  on ? "border-indigo-500 bg-indigo-50 font-bold text-indigo-700" : "border-neutral-200 bg-white text-neutral-600"
                }`}
              >
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: dot }} />
                {l.name}
              </button>
            );
          })}
      </div>
      <div className="mt-1 text-[10px] text-neutral-400">Namen antippen, um die eigene Linie zu sehen.</div>
    </div>
  );
}
