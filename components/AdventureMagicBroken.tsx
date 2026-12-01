"use client";
// ✨ "Der Zauber ist gebrochen!" – große Einblendung über allem (Nebel verfliegt, goldenes Licht, Funken),
// darunter der Zauberpfad im goldenen Licht. Schließt nach 9 s oder per Antippen.

import { useEffect } from "react";
import { RoomMap } from "@/components/AdventureRooms";
import type { AdvRooms } from "@/lib/adventure";

const prand = (i: number) => {
  const x = Math.sin(i * 91.7 + 13.1) * 43758.5453;
  return x - Math.floor(x);
};

export default function AdventureMagicBroken({ name, rooms, onClose }: { name: string; rooms: AdvRooms | null; onClose: () => void }) {
  useEffect(() => {
    const id = window.setTimeout(onClose, 9000);
    return () => window.clearTimeout(id);
  }, [onClose]);

  const sparks = Array.from({ length: 36 }, (_, i) => ({
    angle: prand(i) * 360,
    dist: 120 + prand(i + 50) * 260,
    delay: prand(i + 100) * 0.6,
    size: 6 + prand(i + 150) * 10,
  }));

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <style>{`
        @keyframes mb-pop { 0% { transform: scale(.4); opacity: 0 } 60% { transform: scale(1.08); opacity: 1 } 100% { transform: scale(1) } }
        @keyframes mb-glow { 0%,100% { box-shadow: 0 0 40px 10px rgba(251,191,36,.45) } 50% { box-shadow: 0 0 90px 30px rgba(251,191,36,.75) } }
        @keyframes mb-fog { 0% { opacity: .9; filter: blur(0) } 100% { opacity: 0; filter: blur(30px); transform: scale(1.6) } }
        @keyframes mb-spark { 0% { transform: translate(0,0) scale(1); opacity: 1 } 100% { transform: translate(var(--dx), var(--dy)) scale(.2); opacity: 0 } }
      `}</style>
      <div className="relative w-full max-w-3xl" style={{ animation: "mb-pop .8s ease-out both" }}>
        {/* 🌫️ lila Nebel verfliegt */}
        <div
          className="pointer-events-none absolute inset-0 rounded-3xl"
          style={{ background: "radial-gradient(circle, rgba(196,181,253,.95), rgba(76,29,149,.9))", animation: "mb-fog 2.2s ease-out .3s both" }}
        />
        {/* ✨ Funken */}
        <div className="pointer-events-none absolute left-1/2 top-1/3">
          {sparks.map((s, i) => {
            const rad = (s.angle * Math.PI) / 180;
            return (
              <span
                key={i}
                className="absolute rounded-full"
                style={
                  {
                    width: s.size,
                    height: s.size,
                    background: i % 3 ? "#fde68a" : "#fff",
                    "--dx": `${Math.cos(rad) * s.dist}px`,
                    "--dy": `${Math.sin(rad) * s.dist}px`,
                    animation: `mb-spark 1.8s ease-out ${0.4 + s.delay}s both`,
                  } as React.CSSProperties
                }
              />
            );
          })}
        </div>
        <div className="space-y-3 rounded-3xl bg-gradient-to-b from-amber-100 via-violet-100 to-indigo-200 p-5 text-center" style={{ animation: "mb-glow 3s ease-in-out infinite" }}>
          <div className="text-4xl font-black text-amber-700 drop-shadow sm:text-5xl">✨ Der Zauber ist gebrochen! ✨</div>
          <div className="text-lg font-semibold text-indigo-900">{name} bleibt für immer sichtbar.</div>
          {rooms ? <RoomMap rooms={rooms} progress={null} selectedId={null} theme="broken" /> : null}
          <div className="text-xs text-indigo-800/70">Antippen zum Schließen</div>
        </div>
      </div>
    </div>
  );
}
