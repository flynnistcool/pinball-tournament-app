"use client";
// 🔢 Knopf + Fenster: Übersicht der Tippfehler-Prüfung (üblicher Score je Flipper + ab wann nachgefragt wird).
// Daten: GET /api/public/typical-scores?code=XXXX → details[]

import { useState } from "react";
// @ts-ignore -- @types/react-dom ist im Projekt nicht installiert (createPortal funktioniert trotzdem)
import { createPortal } from "react-dom";
import { SCORE_CHECK_FACTOR, SCORE_CHECK_MIN_SAMPLES } from "@/lib/scoreCheck";

type Detail = {
  machine_id: string;
  name: string;
  typical: number | null;
  count: number;
  min: number | null;
  max: number | null;
  low: number | null;
  high: number | null;
};

const fmt = (n: number | null) => (n == null ? "–" : n.toLocaleString("de-DE"));

export default function TypicalScoresButton({ code }: { code: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<Detail[] | null>(null);

  async function load() {
    setOpen(true);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/typical-scores?code=${encodeURIComponent(code)}`, { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.ok) throw new Error(j?.error ?? "Laden fehlgeschlagen");
      setDetails(Array.isArray(j.details) ? j.details : []);
    } catch (e: any) {
      setError(String(e?.message ?? e));
    } finally {
      setBusy(false);
    }
  }

  const checked = (details ?? []).filter((d) => d.typical);
  const unchecked = (details ?? []).filter((d) => !d.typical);

  const dialog = open ? (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/40 p-3"
      onClick={() => setOpen(false)}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Kopf */}
        <div className="flex items-start justify-between gap-3 border-b bg-gradient-to-r from-neutral-50 to-white px-5 py-4">
          <div>
            <div className="text-lg font-semibold">🔢 Tippfehler-Prüfung</div>
            <div className="mt-0.5 text-sm text-neutral-500">
              Nachfrage, wenn ein eingetippter Score unter <b>1/{SCORE_CHECK_FACTOR}</b> oder über dem{" "}
              <b>{SCORE_CHECK_FACTOR}-fachen</b> des üblichen Scores liegt.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg border px-2.5 py-1 text-sm text-neutral-600 hover:bg-neutral-100"
          >
            ✕
          </button>
        </div>

        {/* Inhalt */}
        <div className="overflow-y-auto px-5 py-4">
          {busy ? <div className="py-8 text-center text-neutral-500">Lade …</div> : null}
          {error ? <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div> : null}
          {!busy && !error && details && !details.length ? (
            <div className="py-8 text-center text-neutral-500">Keine Flipper in diesem Turnier.</div>
          ) : null}

          {!busy && !error && checked.length ? (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase tracking-wide text-neutral-500">
                  <th className="py-2 pr-2">Flipper</th>
                  <th className="py-2 pr-2 text-right">min</th>
                  <th className="py-2 pr-2 text-right">üblich</th>
                  <th className="py-2 pr-2 text-right">max</th>
                  <th className="py-2 pr-2 text-right">Scores</th>
                  <th className="py-2 pr-2 text-right">Nachfrage unter</th>
                  <th className="py-2 text-right">Nachfrage über</th>
                </tr>
              </thead>
              <tbody>
                {checked.map((d) => (
                  <tr key={d.machine_id} className="border-b border-neutral-100 last:border-0">
                    <td className="py-2 pr-2 font-medium">{d.name}</td>
                    <td className="py-2 pr-2 text-right tabular-nums text-neutral-500">{fmt(d.min)}</td>
                    <td className="py-2 pr-2 text-right font-semibold tabular-nums">{fmt(d.typical)}</td>
                    <td className="py-2 pr-2 text-right tabular-nums text-neutral-500">{fmt(d.max)}</td>
                    <td className="py-2 pr-2 text-right tabular-nums text-neutral-500">{d.count}</td>
                    <td className="py-2 pr-2 text-right tabular-nums text-amber-700">{fmt(d.low)}</td>
                    <td className="py-2 text-right tabular-nums text-amber-700">{fmt(d.high)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}

          {!busy && !error && unchecked.length ? (
            <div className="mt-4 rounded-xl bg-neutral-50 px-3 py-2.5 text-sm">
              <div className="font-medium text-neutral-700">
                ⚪ Ohne Prüfung (weniger als {SCORE_CHECK_MIN_SAMPLES} Scores bisher)
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {unchecked.map((d) => (
                  <span key={d.machine_id} className="rounded-lg border bg-white px-2 py-0.5 text-neutral-600">
                    {d.name} <span className="text-neutral-400">· {d.count}</span>
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Fuß */}
        <div className="border-t bg-neutral-50 px-5 py-2.5 text-xs text-neutral-500">
          „üblich“ = Median (mittlerer Wert), „min“/„max“ = kleinster/größter Score – aus allen Scores beendeter Turniere dieses Flippers (gleicher Name, max. 1000) – ohne Bots, Platzhalter und als falsch markierte Scores.
          Geprüft wird nur, wenn jemand in ein leeres Feld tippt.
        </div>
      </div>
    </div>
  ) : null;

  return (
    <>
      <button
        type="button"
        onClick={load}
        className="rounded-lg border border-neutral-200 bg-white px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-100"
        title="Üblicher Score je Flipper + ab wann bei der Eingabe nachgefragt wird"
      >
        🔢 Tippfehler-Prüfung
      </button>
      {dialog && typeof document !== "undefined" ? createPortal(dialog, document.body) : null}
    </>
  );
}
