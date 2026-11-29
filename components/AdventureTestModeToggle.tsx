"use client";

// 🧪 Admin → Abenteuer: Testmodus an/aus = ⏪ Zurück-Knopf + Schrittzähler im Abenteuer.
// Gespeichert in den Mitteilungs-Einstellungen (app_settings "notification_settings", id "adventure:undo"),
// damit es auf allen Geräten gleich gilt; dieselbe Zeile steht auch unter 🔔 Meldungen & Sounds → 🗺️ Abenteuer.

import { useState } from "react";
import { ADVENTURE_UNDO_ID, adventureUndoOn, normalizeNotificationSettings } from "@/lib/notifications";
import { publishNotificationSettings, useNotificationSettings } from "@/components/useNotificationSettings";

export default function AdventureTestModeToggle() {
  const ns = useNotificationSettings();
  const on = adventureUndoOn(ns);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function toggle() {
    setBusy(true);
    setErr(null);
    try {
      const next = normalizeNotificationSettings(JSON.parse(JSON.stringify(ns)));
      const cur = next[ADVENTURE_UNDO_ID]?.admin;
      if (!cur) throw new Error("Einstellung fehlt");
      next[ADVENTURE_UNDO_ID] = { ...next[ADVENTURE_UNDO_ID], admin: { ...cur, enabled: !on } };
      const res = await fetch("/api/notification-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: next }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.ok) throw new Error(j?.error ?? "Speichern fehlgeschlagen");
      publishNotificationSettings(normalizeNotificationSettings(j.settings));
    } catch (e: unknown) {
      setErr(String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={"flex flex-wrap items-center gap-3 rounded-xl border p-2 " + (on ? "border-amber-300 bg-amber-50" : "border-neutral-200 bg-neutral-50")}>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={busy}
        onClick={toggle}
        className={"relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-50 " + (on ? "bg-amber-500" : "bg-neutral-300")}
      >
        <span className={"absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all " + (on ? "left-[1.375rem]" : "left-0.5")} />
      </button>
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-semibold">🧪 Testmodus: ⏪ Zurück-Knopf {on ? "an" : "aus"}</div>
        <div className="text-xs text-neutral-500">
          Zeigt im Abenteuer ⏪ Zurück + Schrittzähler – zum Testen neuer Karten oder wenn ein Flipper kaputtgeht (Kampf zurücknehmen, Runde
          wird gelöscht). Aus = kein Zurück möglich.
        </div>
        {err ? <div className="text-xs text-red-600">{err}</div> : null}
      </div>
    </div>
  );
}
