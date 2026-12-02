"use client";

// 🏆 Best-Score: Fenster vor dem Start – zeigt Spieler/aktive Flipper und fragt die Einstellungen ab
// (Versuche je Flipper, Versuche gesamt, Endzeit). Danach erzeugt /api/best-score/start die Flipper-Matches.

import { useEffect, useState } from "react";
import type { BestScoreSettings } from "@/lib/bestScore";

const PER_MACHINE = [0, 1, 2, 3, 4, 5, 6, 8, 10]; // 0 = unbegrenzt

/** "22:00" → ISO (heute; liegt die Zeit schon zurück → morgen) */
function endAtFromTime(hhmm: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const d = new Date();
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
  return d.toISOString();
}

export default function BestScoreStartDialog({
  open,
  players,
  machineNames,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  players: number;
  /** Namen der AKTIVEN Flipper (genau die werden gespielt) */
  machineNames: string[];
  busy?: boolean;
  onConfirm: (settings: BestScoreSettings) => void;
  onCancel: () => void;
}) {
  const [perMachine, setPerMachine] = useState(0);
  const [totalOn, setTotalOn] = useState(false);
  const [total, setTotal] = useState(20);
  const [endOn, setEndOn] = useState(false);
  const [endTime, setEndTime] = useState("22:00");

  useEffect(() => {
    if (open) {
      setPerMachine(0);
      setTotalOn(false);
      setTotal(20);
      setEndOn(false);
    }
  }, [open]);

  if (!open) return null;
  const endAt = endOn ? endAtFromTime(endTime) : null;
  const canStart = players >= 2 && machineNames.length > 0 && (!endOn || !!endAt) && (!totalOn || total >= 1);
  const maxPossible = perMachine > 0 ? perMachine * machineNames.length : null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4" onClick={onCancel}>
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-1 text-lg font-semibold">🏆 Best-Score – Turnier starten</div>
        <div className="mb-4 text-sm text-neutral-500">
          {players} Spieler · {machineNames.length} aktive Flipper
        </div>

        {players < 2 ? (
          <div className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
            ⚠️ Mindestens 2 aktive Spieler nötig – bitte erst Spieler hinzufügen. (Weitere können auch später noch dazukommen.)
          </div>
        ) : null}
        {!machineNames.length ? (
          <div className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
            ⚠️ Kein Flipper aktiv – bitte mindestens einen Flipper aktivieren.
          </div>
        ) : null}
        <div className="mb-4 rounded-xl bg-neutral-50 p-3 text-sm">
          <div className="mb-1 font-medium text-neutral-700">Gespielt wird auf:</div>
          <div className="text-neutral-600">{machineNames.length ? machineNames.join(" · ") : "— kein Flipper aktiv —"}</div>
          <div className="mt-1 text-xs text-neutral-500">
            Nicht mitspielende Flipper vorher in der Flipperliste deaktivieren. Nach dem Start ist die Auswahl fest
            (ein kaputter Flipper kann gesperrt werden).
          </div>
        </div>

        <label className="mb-3 block">
          <div className="mb-1 text-sm font-medium text-neutral-700">Versuche je Flipper</div>
          <select
            className="w-full rounded-xl border px-3 py-2"
            value={perMachine}
            onChange={(e) => setPerMachine(Number(e.target.value) || 0)}
            disabled={busy}
          >
            {PER_MACHINE.map((n) => (
              <option key={n} value={n}>
                {n === 0 ? "unbegrenzt (Standard)" : `${n} Versuch${n === 1 ? "" : "e"}`}
              </option>
            ))}
          </select>
        </label>

        <div className="mb-3">
          <label className="flex items-center gap-2 text-sm font-medium text-neutral-700">
            <input type="checkbox" checked={totalOn} onChange={(e) => setTotalOn(e.target.checked)} disabled={busy} />
            Versuche insgesamt begrenzen
          </label>
          {totalOn ? (
            <div className="mt-2 flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={999}
                className="w-24 rounded-xl border px-3 py-2"
                value={total}
                onChange={(e) => setTotal(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                disabled={busy}
              />
              <span className="text-sm text-neutral-500">
                Versuche pro Spieler{maxPossible != null && total < maxPossible ? ` (von ${maxPossible} möglichen → Taktik!)` : ""}
              </span>
            </div>
          ) : null}
        </div>

        <div className="mb-4">
          <label className="flex items-center gap-2 text-sm font-medium text-neutral-700">
            <input type="checkbox" checked={endOn} onChange={(e) => setEndOn(e.target.checked)} disabled={busy} />
            Endzeit festlegen
          </label>
          {endOn ? (
            <div className="mt-2 flex items-center gap-2">
              <input type="time" className="rounded-xl border px-3 py-2" value={endTime} onChange={(e) => setEndTime(e.target.value)} disabled={busy} />
              <span className="text-sm text-neutral-500">danach kein neuer Versuch – laufende Spiele dürfen fertig gespielt werden</span>
            </div>
          ) : null}
        </div>

        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          📋 Regeln: 1 Versuch = 1 Spiel. Steht jemand an, ist nach dem Spiel der Nächste dran. Pro Flipper zählt der beste Score.
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" className="rounded-xl border px-4 py-2" onClick={onCancel} disabled={busy}>
            Abbrechen
          </button>
          <button
            type="button"
            className="rounded-xl bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-40"
            disabled={busy || !canStart}
            onClick={() =>
              onConfirm({
                attemptsPerMachine: perMachine > 0 ? perMachine : null,
                attemptsTotal: totalOn ? total : null,
                endAt,
              })
            }
          >
            🏆 Turnier starten
          </button>
        </div>
      </div>
    </div>
  );
}
