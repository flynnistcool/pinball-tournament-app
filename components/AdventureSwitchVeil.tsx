"use client";

// 🗺️ Abenteuer: weicher Wechsel zwischen den Turnieren eines Abenteuers (Matchplay ↔ Round the Pinball ↔ Time-Attack).
// Beim Wechsel wird die Seite neu aufgebaut (Dashboard key = Turnier-Code) – das ruckelt und die Scroll-Stelle geht verloren.
// Deshalb: Schleier abdunkeln → darunter lädt das neue Turnier → AdventurePanel springt zum Kampf → Schleier hellt auf.
//   startAdventureSwitch()   – vor dem Wechsel (AdminHome, onOpenCode)
//   takeAdventureSwitch()    – AdventurePanel nach dem ersten Laden: war ein Wechsel offen? (nur einmal true)
//   finishAdventureSwitch()  – Schleier wieder aufhellen

import { useEffect, useState } from "react";

const EVT = "pb-adv-switch";
let pending = false;
/** Sicherheitsnetz: spätestens dann hellt der Schleier auf (z. B. wenn etwas nicht lädt) */
const MAX_MS = 8_000;

export function startAdventureSwitch() {
  pending = true;
  window.dispatchEvent(new CustomEvent(EVT, { detail: true }));
}

export function takeAdventureSwitch(): boolean {
  const p = pending;
  pending = false;
  return p;
}

export function finishAdventureSwitch() {
  pending = false;
  window.dispatchEvent(new CustomEvent(EVT, { detail: false }));
}

export default function AdventureSwitchVeil() {
  // shown = im DOM, visible = abgedunkelt (für Ein-/Ausblenden)
  const [shown, setShown] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let hideT: number | undefined;
    let maxT: number | undefined;
    const on = (e: Event) => {
      const show = !!(e as CustomEvent<boolean>).detail;
      window.clearTimeout(hideT);
      window.clearTimeout(maxT);
      if (show) {
        setShown(true);
        requestAnimationFrame(() => setVisible(true));
        maxT = window.setTimeout(() => finishAdventureSwitch(), MAX_MS);
      } else {
        setVisible(false);
        hideT = window.setTimeout(() => setShown(false), 450);
      }
    };
    window.addEventListener(EVT, on);
    return () => {
      window.removeEventListener(EVT, on);
      window.clearTimeout(hideT);
      window.clearTimeout(maxT);
    };
  }, []);

  if (!shown) return null;
  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center transition-opacity duration-300"
      style={{ opacity: visible ? 1 : 0, background: "radial-gradient(ellipse at center, rgba(30,41,69,0.92), rgba(10,16,28,0.97))" }}
      aria-hidden
    >
      <style>{`@keyframes advVeilPulse { 0%,100% { opacity: 0.55; transform: scale(0.97) } 50% { opacity: 1; transform: scale(1) } }`}</style>
      <div className="text-center" style={{ animation: "advVeilPulse 1.6s ease-in-out infinite" }}>
        <div className="text-5xl">🗺️</div>
        <div className="mt-2 font-serif text-xl italic text-amber-100">Weiter geht&apos;s …</div>
      </div>
    </div>
  );
}
