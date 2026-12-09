"use client";
// 🔄 Alle IFPA-Werte auf einmal aktualisieren (Admin, Spieler-Tab)

import { useState } from "react";

export default function IfpaRefreshAllButton({ onDone }: { onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/ifpa/refresh-all", { method: "POST" });
      const j = await r.json();
      if (!j.ok) setMsg(j.error ?? "Fehler");
      else {
        setMsg(
          `✅ ${j.updated} aktualisiert${j.changed ? ` · 📰 ${j.changed} Rang-Änderung${j.changed === 1 ? "" : "en"}` : ""}${
            j.missing?.length ? ` · nicht gefunden: ${j.missing.join(", ")}` : ""
          }`
        );
        onDone?.();
      }
    } catch {
      setMsg("IFPA nicht erreichbar");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => void run()}
        className="w-full whitespace-nowrap rounded-xl border bg-white px-3 py-2 text-sm font-medium hover:bg-neutral-50 disabled:opacity-50 sm:w-auto"
        title="WPPR-Rang, Punkte, Rating und Landes-Rang aller Spieler mit IFPA-Nummer neu von der IFPA holen"
      >
        {busy ? "🌍 lädt …" : "🌍 IFPA alle aktualisieren"}
      </button>
      {msg ? <span className="text-xs text-neutral-600">{msg}</span> : null}
    </span>
  );
}
