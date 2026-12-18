"use client";

// ⭐ XP & Ränge im Admin-Reiter: 🎭 Rang-Thema (GLOBAL – gilt überall: Admin, Handy, Profil) + Link zur XP-Seite /xp
// (Übersicht aller Spieler, „💾 XP von Anfang an neu rechnen“). Speichern: /api/xp/theme (app_settings).

import { useEffect, useState } from "react";
import { XP_RANK_THEMES, XP_RANK_THRESHOLDS, xpRankTheme } from "@/lib/xpRanks";

const fmt = (n: number) => Number(n ?? 0).toLocaleString("de-DE");

/** Auswahlfeld fürs globale Rang-Thema (auch oben auf /xp) */
export function XpThemePicker({ onChange }: { onChange?: (theme: string | null) => void }) {
  const [theme, setTheme] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch(`/api/xp/theme?_ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (j?.ok) {
          setTheme(j.theme ?? null);
          onChange?.(j.theme ?? null);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function save(id: string) {
    setBusy(true);
    try {
      const r = await fetch("/api/xp/theme", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ theme: id }) });
      const j = await r.json().catch(() => null);
      if (!j?.ok) alert(`⚠️ ${String(j?.error ?? `Fehler ${r.status}`)}`);
      else {
        setTheme(j.theme ?? null);
        onChange?.(j.theme ?? null);
      }
    } finally {
      setBusy(false);
    }
  }
  if (theme === undefined) return <span className="text-xs text-neutral-400">Lade…</span>;
  return (
    <label className="flex items-center gap-2 text-xs text-neutral-600" title="gilt überall (Admin, Handy, Profil), bis du es zurückstellst">
      🎭 Rang-Namen
      <select className="rounded-md border bg-white px-2 py-1 text-sm" value={xpRankTheme(theme).id} disabled={busy} onChange={(e) => save(e.target.value)}>
        {XP_RANK_THEMES.map((th) => (
          <option key={th.id} value={th.id}>
            {th.icon} {th.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function XpAdminPanel() {
  const [theme, setTheme] = useState<string | null>(null);
  const th = xpRankTheme(theme);
  return (
    <div className="space-y-3 text-sm">
      <div>
        <XpThemePicker onChange={setTheme} />
        <div className="mt-1 text-xs text-neutral-500">
          Gilt sofort überall – Admin, Handy der Spieler, Profilseiten – bis du wieder „⭐ Standard“ wählst. Die XP-Grenzen bleiben gleich, nur die Namen ändern sich.
        </div>
      </div>
      <div className="rounded-xl border bg-neutral-50 p-2">
        <div className="mb-1 text-xs font-semibold text-neutral-600">
          {th.icon} {th.label} – die 10 Stufen (je I–V)
        </div>
        <div className="flex flex-wrap gap-1 text-xs">
          {th.names.map((nm, i) => (
            <span key={nm + i} className="rounded-lg border bg-white px-2 py-0.5">
              <b>{nm}</b> <span className="text-neutral-400">ab {fmt(XP_RANK_THRESHOLDS[i * 5])}</span>
            </span>
          ))}
        </div>
      </div>
      <a href="/xp" className="inline-block rounded-xl border bg-white px-3 py-2 text-sm font-medium hover:bg-neutral-50">
        ⭐ XP-Übersicht aller Spieler &amp; „XP von Anfang an neu rechnen“ →
      </a>
    </div>
  );
}
