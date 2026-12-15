"use client";
// 🏆 Super-Finale starten: Finalisten-Vorschau, Gleichstand-Auswahl (Stechen) und Race to 4 / 5
// Ruft /api/finals/start erst mit preview, dann zum Starten. onStarted bekommt die Server-Antwort.
// 🔄 Mit onStageStarted gibt es oben die Wahl „👑 Super-Finale | 🔄 Jeder gegen jeden | ⚔️ K.-o.“ (FinalStageStartPanel).

import { useEffect, useState } from "react";
import FinalStageStartPanel from "@/components/FinalStageStartPanel";

type Finalist = { player_id: string; name: string; seed: number; start_points: number; points: number; wins: number };
type Tie = { slots: number; candidates: { id: string; name: string }[] };
type Preview = { sure: Finalist[]; tie: Tie | null; notes: string[] };

export type FinalStartResult = {
  ok: true;
  final_id: string;
  target_points: number;
  finalists: { player_id: string; seed: number; start_points: number; points: number }[];
  notes?: string[];
};

export default function FinalStartDialog({
  code,
  onClose,
  onStarted,
  onStageStarted,
}: {
  code: string;
  onClose: () => void;
  onStarted: (j: FinalStartResult) => void | Promise<void>;
  /** gesetzt → Auswahl „Jeder gegen jeden“ anbieten */
  onStageStarted?: (j: { notes?: string[] }) => void | Promise<void>;
}) {
  const [kind, setKind] = useState<"race" | "round_robin" | "knockout">("race");
  // 👑 Super-Finale: nur Top 4 (bisheriges Super-Finale) oder 4er-Blöcke (neu, alle spielen)
  const [raceSplit, setRaceSplit] = useState<"top4" | "blocks4">("top4");
  const oldRace = kind === "race" && (!onStageStarted || raceSplit === "top4");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await fetch("/api/finals/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, preview: true }),
        });
        const j = await r.json().catch(() => ({}));
        if (!alive) return;
        if (!r.ok || !j.ok) setErr(j.error ?? "Finalisten konnten nicht geladen werden");
        else setPreview({ sure: j.sure ?? [], tie: j.tie ?? null, notes: j.notes ?? [] });
      } catch {
        if (alive) setErr("Finalisten konnten nicht geladen werden");
      }
    })();
    return () => {
      alive = false;
    };
  }, [code]);

  const tie = preview?.tie ?? null;
  const ready = !!preview && (!tie || picked.length === tie.slots);

  function toggle(id: string) {
    if (!tie) return;
    setPicked((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      if (tie.slots === 1) return [id];
      return cur.length < tie.slots ? [...cur, id] : cur;
    });
  }

  async function start(targetPoints: 4 | 5) {
    if (!ready || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/finals/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, targetPoints, chosenIds: picked }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) {
        setErr(j.error ?? "Super-Finale konnte nicht gestartet werden");
        setBusy(false);
        return;
      }
      await onStarted(j as FinalStartResult);
    } catch {
      setErr("Super-Finale konnte nicht gestartet werden");
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={busy ? undefined : onClose}>
      <div className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="text-lg font-black">🏆 {onStageStarted ? "Finale starten" : "Super-Finale starten"}</div>

        {onStageStarted ? (
          <div>
            <div className="mb-1 text-sm font-semibold text-neutral-700">Wie wird gespielt?</div>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setKind("race")}
                className={
                  "rounded-xl border px-2 py-2 text-left " +
                  (kind === "race" ? "border-amber-600 bg-amber-50 ring-1 ring-amber-600" : "bg-white")
                }
              >
                <div className="text-sm font-bold">👑 Super-Finale</div>
                <div className="text-[11px] leading-tight text-neutral-500">Top 4 an einem Flipper, Startbonus, Race to 4/5</div>
              </button>
              <button
                type="button"
                onClick={() => setKind("round_robin")}
                className={
                  "rounded-xl border px-2 py-2 text-left " +
                  (kind === "round_robin" ? "border-sky-600 bg-sky-50 ring-1 ring-sky-600" : "bg-white")
                }
              >
                <div className="text-sm font-bold">🔄 Jeder gegen jeden</div>
                <div className="text-[11px] leading-tight text-neutral-500">1 gegen 1 in Feldern, kaum Wartezeit</div>
              </button>
              <button
                type="button"
                onClick={() => setKind("knockout")}
                className={
                  "rounded-xl border px-2 py-2 text-left " +
                  (kind === "knockout" ? "border-rose-600 bg-rose-50 ring-1 ring-rose-600" : "bg-white")
                }
              >
                <div className="text-sm font-bold">⚔️ K.-o.</div>
                <div className="text-[11px] leading-tight text-neutral-500">1 gegen 1 im Turnierbaum, Best of 3/5/7</div>
              </button>
            </div>
          </div>
        ) : null}

        {onStageStarted && kind === "race" ? (
          <div>
            <div className="mb-1 text-sm font-semibold text-neutral-700">Wer spielt?</div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["top4", "Nur die Besten", "Top 4 – wie bisher"],
                  ["blocks4", "4er-Blöcke", "A 1–4, B 5–8 … – alle spielen"],
                ] as const
              ).map(([id, label, hint]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setRaceSplit(id)}
                  className={
                    "rounded-xl border px-2 py-2 text-left " +
                    (raceSplit === id ? "border-amber-600 bg-amber-50 ring-1 ring-amber-600" : "bg-white")
                  }
                >
                  <div className="text-sm font-bold">{label}</div>
                  <div className="text-[11px] leading-tight text-neutral-500">{hint}</div>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {onStageStarted && kind === "round_robin" ? (
          <FinalStageStartPanel code={code} onStarted={onStageStarted} />
        ) : null}

        {onStageStarted && kind === "knockout" ? (
          <FinalStageStartPanel code={code} kind="knockout" onStarted={onStageStarted} />
        ) : null}

        {onStageStarted && kind === "race" && raceSplit === "blocks4" ? (
          <FinalStageStartPanel code={code} kind="race" onStarted={onStageStarted} />
        ) : null}

        {oldRace && err ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</div> : null}
        {oldRace && !preview && !err ? <div className="text-sm text-neutral-500">Finalisten werden ermittelt …</div> : null}

        {oldRace && preview ? (
          <>
            <div>
              <div className="mb-1 text-sm font-semibold text-neutral-700">Finalisten (Startpunkte)</div>
              <ul className="space-y-1 text-sm">
                {preview.sure.map((f) => (
                  <li key={f.player_id} className="flex items-center justify-between rounded-lg bg-amber-50 px-3 py-1.5">
                    <span className="font-semibold">{f.name}</span>
                    <span className="text-xs text-neutral-500">
                      {f.points} Pkt · {f.wins} Siege · <b className="text-amber-700">Start {f.start_points}</b>
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            {preview.notes.map((n) => (
              <div key={n} className="rounded-xl bg-sky-50 p-2 text-xs text-sky-900">
                ⚖️ {n}
              </div>
            ))}

            {tie ? (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3">
                <div className="text-sm font-semibold text-amber-900">
                  ⚠️ Gleichstand (Punkte, Siege und Direktvergleich gleich)
                </div>
                <div className="mb-2 text-xs text-amber-800">
                  {tie.slots === 1 ? "Ein Platz" : `${tie.slots} Plätze`} im Finale – Tipp: Stechen spielen. Wer kommt ins Finale?
                </div>
                <div className="flex flex-wrap gap-2">
                  {tie.candidates.map((c) => {
                    const on = picked.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggle(c.id)}
                        className={
                          "rounded-full border px-3 py-1 text-sm " +
                          (on ? "border-amber-600 bg-amber-500 font-semibold text-white" : "bg-white text-neutral-700")
                        }
                      >
                        {on ? "✓ " : ""}
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div>
              <div className="mb-1 text-sm font-semibold text-neutral-700">Ziel</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!ready || busy}
                  onClick={() => start(4)}
                  className="rounded-xl bg-black px-3 py-3 text-white disabled:opacity-40"
                >
                  <div className="font-bold">🏁 Race to 4</div>
                  <div className="text-[11px] opacity-80">schneller</div>
                </button>
                <button
                  type="button"
                  disabled={!ready || busy}
                  onClick={() => start(5)}
                  className="rounded-xl bg-amber-600 px-3 py-3 text-white disabled:opacity-40"
                >
                  <div className="font-bold">🏁 Race to 5</div>
                  <div className="text-[11px] opacity-90">spannender</div>
                </button>
              </div>
              {tie && !ready ? (
                <div className="mt-1 text-[11px] text-neutral-500">Erst beim Gleichstand auswählen.</div>
              ) : null}
            </div>
          </>
        ) : null}

        <div className="flex justify-end">
          <button type="button" disabled={busy} onClick={onClose} className="rounded-xl border px-3 py-2 text-sm disabled:opacity-40">
            Abbrechen
          </button>
        </div>
      </div>
    </div>
  );
}
