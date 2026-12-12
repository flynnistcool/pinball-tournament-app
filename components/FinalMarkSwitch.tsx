"use client";

// 🏆 Admin-Schalter: Wie werden die Super-Finale-Plätze (Top 4) in allen Tabellen markiert?
// Antippen schaltet weiter: Linie → Farbe → aus. Gilt für alle Geräte (Admin, Handy, TV).

import { useState } from "react";
import type { FinalMarkStyle } from "@/lib/finalMark";
import { saveFinalMarkStyle, useFinalMarkStyle } from "@/components/useFinalMarkStyle";

const LABEL: Record<FinalMarkStyle, string> = { line: "Linie", bg: "Farbe", off: "aus" };
const NEXT: Record<FinalMarkStyle, FinalMarkStyle> = { line: "bg", bg: "off", off: "line" };
const HINT: Record<FinalMarkStyle, string> = {
  line: "Linie „🏆 Super-Finale“ über Platz 1, Linie unter Platz 4, 🏆 am Namen",
  bg: "Finalisten-Zeilen gelb hinterlegt",
  off: "keine Markierung",
};

export default function FinalMarkSwitch() {
  const style = useFinalMarkStyle();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);

  async function next() {
    if (busy) return;
    setBusy(true);
    setErr(false);
    const ok = await saveFinalMarkStyle(NEXT[style]);
    setBusy(false);
    if (!ok) setErr(true);
  }

  return (
    <button
      type="button"
      onClick={next}
      disabled={busy}
      className={
        "inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0 text-[10px] font-semibold leading-4 transition " +
        (err
          ? "border-red-300 bg-red-50 text-red-700"
          : style === "off"
            ? "border-neutral-200 bg-white text-neutral-400"
            : "border-amber-300 bg-amber-50 text-amber-700") +
        (busy ? " opacity-50" : "")
      }
      title={
        (err ? "⚠️ Speichern fehlgeschlagen – nochmal antippen.\n\n" : "") +
        `🏆 Super-Finale-Markierung (alle Geräte): ${HINT[style]}\nAntippen → ${LABEL[NEXT[style]]}`
      }
    >
      🏆 {LABEL[style]}
    </button>
  );
}
