"use client";

// 🔮 Admin-Schalter "Tippspiel" pro Turnier (tournaments.tips_enabled, Standard an) – alle Formate (Best-Score mit Endzeit bzw. im 🏆 Finale).
// value null = Spalte fehlt noch (supabase_tournament_tips.sql nicht ausgeführt).

import { useEffect, useState } from "react";

export default function TipsAdminToggle({
  code,
  isAdmin,
  value,
  onChanged,
}: {
  code: string;
  isAdmin: boolean;
  value: boolean | null | undefined;
  onChanged?: () => void | Promise<void>;
}) {
  const [on, setOn] = useState<boolean>(value !== false);
  useEffect(() => setOn(value !== false), [value]);
  const missing = value == null;

  async function set(next: boolean) {
    if (!isAdmin) return;
    setOn(next);
    const res = await fetch("/api/tournaments/set-tips-enabled", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify({ code, enabled: next }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j?.ok) {
      setOn(!next);
      alert(j?.error ?? "Konnte das Tippspiel nicht umschalten.");
    } else {
      await onChanged?.();
    }
  }

  return (
    <label
      className="inline-flex items-center gap-2 text-sm text-neutral-700"
      title={
        missing
          ? "Tippspiel noch nicht eingerichtet – bitte supabase_tournament_tips.sql im Supabase SQL-Editor ausführen"
          : "Spieler können am Handy (Reiter 🔮 Tippen) Rundensieger und Plätze 1–3 tippen"
      }
    >
      <input type="checkbox" checked={on && !missing} onChange={(e) => set(e.target.checked)} disabled={!isAdmin || missing} />
      <span>🔮 Tippspiel{missing ? " (SQL fehlt)" : ""}</span>
    </label>
  );
}
