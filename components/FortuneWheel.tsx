"use client";

// 🍀 Glücksrad im Abenteuer (Weg-Ereignis): das Rad dreht sich sofort los, der Server würfelt das Ergebnis,
// dann bremst das Rad ab und bleibt genau auf einem passenden Feld stehen (🍀 Gewinn / 🍂 Niete).
// Nur Anzeige – das Ergebnis kommt vom Server (lib/adventure.ts eventChoice "spin").

import { useEffect, useRef, useState } from "react";
// @ts-ignore -- @types/react-dom ist im Projekt nicht installiert (createPortal funktioniert trotzdem)
import { createPortal } from "react-dom";

export type WheelResult = { win: boolean; amount: number };

const SEGMENTS = 8; // abwechselnd 🍀 Gewinn (gerade) / 🍂 Niete (ungerade)
const SEG = 360 / SEGMENTS;
const SPEED = 540; // Grad je Sekunde, solange das Ergebnis noch nicht da ist
const MIN_SPIN_MS = 1200;
const BRAKE_MS = 3200;
const SHOW_MS = 2600;

export default function FortuneWheel({ result, failed, onDone }: { result: WheelResult | null; failed?: boolean; onDone: () => void }) {
  const [angle, setAngle] = useState(0);
  const [stopped, setStopped] = useState(false);
  const angleRef = useRef(0);
  const t0 = useRef(performance.now());
  const brake = useRef<{ from: number; to: number; at: number } | null>(null);
  const resultRef = useRef<WheelResult | null>(result);
  resultRef.current = result;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    if (failed) {
      doneRef.current();
      return;
    }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      const r = resultRef.current;
      if (!brake.current) {
        angleRef.current += (SPEED * dt) / 1000;
        if (r && now - t0.current >= MIN_SPIN_MS) {
          // Zielfeld: passendes Feld (Gewinn = gerade, Niete = ungerade), zufällig, Zeiger nicht genau auf der Kante
          const choices = Array.from({ length: SEGMENTS }, (_, i) => i).filter((i) => (i % 2 === 0) === r.win);
          const seg = choices[Math.floor(Math.random() * choices.length)];
          const center = seg * SEG + SEG / 2 + (Math.random() - 0.5) * SEG * 0.6;
          // Zeiger oben zeigt auf Radwinkel (−Drehung) → Drehung ≡ −center (mod 360), mindestens 2 volle Runden weiter
          let to = -center;
          while (to < angleRef.current + 720) to += 360;
          brake.current = { from: angleRef.current, to, at: now };
        }
      } else {
        const b = brake.current;
        const p = Math.min(1, (now - b.at) / BRAKE_MS);
        const ease = 1 - Math.pow(1 - p, 3);
        angleRef.current = b.from + (b.to - b.from) * ease;
        if (p >= 1) {
          setAngle(angleRef.current);
          setStopped(true);
          return;
        }
      }
      setAngle(angleRef.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [failed]);

  useEffect(() => {
    if (!stopped) return;
    const id = window.setTimeout(() => doneRef.current(), SHOW_MS);
    return () => window.clearTimeout(id);
  }, [stopped]);

  const R = 140;
  const seg = (i: number) => {
    const a0 = ((i * SEG - 90) * Math.PI) / 180;
    const a1 = (((i + 1) * SEG - 90) * Math.PI) / 180;
    return `M0 0 L${R * Math.cos(a0)} ${R * Math.sin(a0)} A${R} ${R} 0 0 1 ${R * Math.cos(a1)} ${R * Math.sin(a1)} Z`;
  };
  const res = stopped ? result : null;

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-4" onClick={() => stopped && onDone()}>
      <div className="flex flex-col items-center gap-3 rounded-3xl bg-white/95 px-6 py-5 shadow-2xl">
        <div className="text-lg font-black text-emerald-800">🍀 Glücksrad</div>
        <div className="relative">
          {/* Zeiger */}
          <div className="absolute left-1/2 top-[-6px] z-10 -translate-x-1/2 text-3xl drop-shadow">🔻</div>
          <svg width={2 * R + 16} height={2 * R + 16} viewBox={`${-R - 8} ${-R - 8} ${2 * R + 16} ${2 * R + 16}`}>
            <circle r={R + 6} fill="#78350f" />
            <g transform={`rotate(${angle})`}>
              {Array.from({ length: SEGMENTS }, (_, i) => (
                <g key={i}>
                  <path d={seg(i)} fill={i % 2 === 0 ? "#22c55e" : "#ef4444"} stroke="#fff7ed" strokeWidth={2} />
                  {(() => {
                    const mid = ((i * SEG + SEG / 2 - 90) * Math.PI) / 180;
                    return (
                      <text
                        x={R * 0.66 * Math.cos(mid)}
                        y={R * 0.66 * Math.sin(mid)}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize={30}
                        transform={`rotate(${i * SEG + SEG / 2} ${R * 0.66 * Math.cos(mid)} ${R * 0.66 * Math.sin(mid)})`}
                      >
                        {i % 2 === 0 ? "🍀" : "🍂"}
                      </text>
                    );
                  })()}
                </g>
              ))}
            </g>
            <circle r={20} fill="#fde68a" stroke="#78350f" strokeWidth={4} />
          </svg>
        </div>
        <div className="h-8 text-center text-xl font-black">
          {res ? (
            res.win ? (
              <span className="text-emerald-700">🍀 Gewonnen! +{res.amount} Gold</span>
            ) : (
              <span className="text-red-700">🍂 Pech gehabt … −{res.amount} Gold</span>
            )
          ) : (
            <span className="text-neutral-500">dreht …</span>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
