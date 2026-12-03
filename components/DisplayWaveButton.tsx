"use client";
// 🌊 Admin: Effekt über alle LED-Displays einer Location starten (La-Ola, hin und zurück, alle gleichzeitig)
// + Reihenfolge der Flipper im Raum festlegen (für die Welle). Server: /api/display-fx

import { useEffect, useState } from "react";
import { INFO_DISPLAY_NAME } from "@/lib/infoDisplay";

type Loc = { id: string; name: string };

export default function DisplayWaveButton({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [locs, setLocs] = useState<Loc[]>([]);
  const [loc, setLoc] = useState<Loc | null>(null);
  const [order, setOrder] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || locs.length) return;
    fetch("/api/locations/list", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        const l = ((j.locations ?? []) as Loc[]).filter((x) => x?.name);
        setLocs(l);
        if (l.length && !loc) setLoc(l[0]);
      })
      .catch(() => setMsg("Locations konnten nicht geladen werden"));
  }, [open, locs.length, loc]);

  // Flipper der Location + gespeicherte Reihenfolge
  useEffect(() => {
    if (!loc) return;
    setMsg(null);
    Promise.all([
      fetch(`/api/locations/machines?locationId=${encodeURIComponent(loc.id)}&ts=${Date.now()}`, { cache: "no-store" }).then((r) => r.json()),
      fetch(`/api/display-fx?location=${encodeURIComponent(loc.name)}&ts=${Date.now()}`, { cache: "no-store" }).then((r) => r.json()),
    ])
      .then(([m, f]) => {
        const names = ((m.machines ?? []) as { name: string | null; active?: boolean | null; is_pinball?: boolean | null }[])
          .filter((x) => x.name && x.is_pinball !== false)
          .map((x) => String(x.name));
        names.push(INFO_DISPLAY_NAME); // 📟 Info-Display (FLIPPER = "Info") macht bei der Welle mit
        const saved = ((f?.order ?? []) as string[]).filter((n) => names.includes(n));
        setOrder([...saved, ...names.filter((n) => !saved.includes(n))]);
      })
      .catch(() => setMsg("Flipper konnten nicht geladen werden"));
  }, [loc]);

  const move = (i: number, d: -1 | 1) =>
    setOrder((o) => {
      const j = i + d;
      if (j < 0 || j >= o.length) return o;
      const n = [...o];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  async function post(body: Record<string, unknown>) {
    if (!loc) return null;
    setBusy(true);
    try {
      const r = await fetch("/api/display-fx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ location: loc.name, ...body }),
      });
      const j = await r.json().catch(() => ({}));
      if (!j.ok) setMsg(`⚠️ ${j.error ?? "Fehler"}`);
      return j;
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={"rounded-lg border bg-white/60 px-2 py-1 text-xs font-semibold text-sky-700 shadow-sm hover:bg-sky-50 " + className}
        title="Effekt über alle LED-Displays (La-Ola-Welle)"
      >
        🌊 Display-Welle
      </button>
      {open ? (
        <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-black/40 p-3 sm:items-center" onClick={() => setOpen(false)}>
          <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div className="text-lg font-black">🌊 Effekt über alle Displays</div>
              <button type="button" className="rounded-full bg-neutral-100 px-2.5 py-1 text-sm" onClick={() => setOpen(false)}>
                ✕
              </button>
            </div>
            <label className="block text-sm">
              <span className="text-xs text-neutral-500">Location</span>
              <select
                className="mt-1 h-9 w-full rounded-lg border px-2"
                value={loc?.id ?? ""}
                onChange={(e) => setLoc(locs.find((l) => l.id === e.target.value) ?? null)}
              >
                {locs.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>

            <div>
              <div className="mb-1 text-xs font-semibold text-neutral-600">Reihenfolge im Raum (so läuft die Welle)</div>
              <div className="max-h-64 space-y-1 overflow-auto">
                {order.map((n, i) => (
                  <div key={n} className="flex items-center gap-2 rounded-lg border bg-neutral-50 px-2 py-1 text-sm">
                    <span className="w-6 text-right font-bold tabular-nums text-sky-700">{i + 1}.</span>
                    <span className="min-w-0 flex-1 truncate">{n}</span>
                    <button type="button" className="rounded px-1.5 hover:bg-neutral-200" onClick={() => move(i, -1)} disabled={i === 0}>
                      ▲
                    </button>
                    <button type="button" className="rounded px-1.5 hover:bg-neutral-200" onClick={() => move(i, 1)} disabled={i === order.length - 1}>
                      ▼
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                disabled={busy || !order.length}
                onClick={async () => {
                  const j = await post({ order });
                  if (j?.ok) setMsg("✅ Reihenfolge gespeichert");
                }}
                className="mt-2 rounded-lg border px-3 py-1 text-xs font-semibold"
              >
                💾 Reihenfolge speichern
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(
                [
                  ["ola", "🌊 La-Ola"],
                  ["olaBack", "↔️ hin & zurück"],
                  ["flash", "✨ alle zugleich"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  disabled={busy || !loc}
                  onClick={async () => {
                    await post({ order }); // Reihenfolge immer mitspeichern
                    const j = await post({ start: k });
                    if (j?.ok) setMsg(`⏳ Startet in ${j.startsInSec ?? 35} Sekunden – Augen auf die Displays!`);
                  }}
                  className="rounded-xl bg-sky-600 px-3 py-2 text-sm font-bold text-white shadow hover:bg-sky-700 disabled:opacity-40"
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="text-[11px] text-neutral-500">
              Die Displays brauchen dafür den neuen Gerätecode. Sie holen den Fahrplan bei ihrer nächsten Abfrage ab (ohne Turnier nur alle 30 s), deshalb startet der Effekt erst nach ~35 s.
            </div>
            {msg ? <div className="text-sm">{msg}</div> : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
