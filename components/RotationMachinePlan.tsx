"use client";

// 🧩 Round the Pinball: Flipper-Plan (Nutzer 2026-12-12) – welcher Flipper in welcher Runde / welchem Block.
// Tauschen nur, solange an diesem Flipper noch niemand einen Score hat (gleiche Route wie der Tausch je Runde:
// /api/matches/set-machine). Doppelte Flipper im selben Block werden markiert.

import { useMemo, useState } from "react";
import { rotationBlocksFrom } from "@/lib/rotationTurn";

type Round = { id: string | number; number?: number | null; created_at?: string | null; status?: string | null };
type Match = { id: string | number; round_id?: string | number | null; machine_id?: string | number | null; status?: string | null };
type Mp = { match_id: string | number; score?: unknown; absent?: boolean | null };
type Machine = { id: string | number; name?: string | null; active?: boolean | null; icon_emoji?: string | null };

type Row = {
  matchId: string;
  roundNo: number;
  machineId: string;
  name: string;
  icon: string;
  scored: number;
  editable: boolean;
};

function hasScore(v: unknown): boolean {
  return v != null && v !== "" && Number.isFinite(Number(v));
}

const nameKey = (n: string) => n.trim().toLowerCase();

export default function RotationMachinePlan({
  rounds,
  matches,
  matchPlayers,
  machines,
  locked,
  onSaved,
}: {
  rounds: readonly Round[];
  matches: readonly Match[];
  matchPlayers: readonly Mp[];
  machines: readonly Machine[];
  locked?: boolean;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);

  const machineById = useMemo(() => new Map(machines.map((m) => [String(m.id), m])), [machines]);

  const blocks = useMemo(() => {
    const roundById = new Map(rounds.map((r) => [String(r.id), r]));
    const blockOf = rotationBlocksFrom(
      rounds.map((r) => ({ id: String(r.id), created_at: r.created_at ?? null })),
      matches.map((m) => ({ id: String(m.id), round_id: m.round_id != null ? String(m.round_id) : null }))
    );
    const scoredBy = new Map<string, number>();
    for (const mp of matchPlayers) {
      if (hasScore(mp.score)) scoredBy.set(String(mp.match_id), (scoredBy.get(String(mp.match_id)) ?? 0) + 1);
    }
    const groups = new Map<string, Row[]>();
    for (const m of matches) {
      const r = roundById.get(String(m.round_id ?? ""));
      if (!r) continue;
      const key = blockOf?.[String(m.id)] ?? "";
      const mach = machineById.get(String(m.machine_id ?? ""));
      const scored = scoredBy.get(String(m.id)) ?? 0;
      const st = String(m.status ?? "");
      const row: Row = {
        matchId: String(m.id),
        roundNo: Number(r.number) || 0,
        machineId: String(m.machine_id ?? ""),
        name: String(mach?.name ?? "– kein Flipper –"),
        icon: String(mach?.icon_emoji ?? "").trim(),
        scored,
        editable: scored === 0 && st !== "finished" && st !== "complete",
      };
      const list = groups.get(key);
      if (list) list.push(row);
      else groups.set(key, [row]);
    }
    return Array.from(groups.entries())
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([key, rows], i) => {
        rows.sort((a, b) => a.roundNo - b.roundNo);
        const count = new Map<string, number>();
        for (const x of rows) count.set(nameKey(x.name), (count.get(nameKey(x.name)) ?? 0) + 1);
        const done = rows.every((x) => !x.editable);
        const started = rows.some((x) => x.scored > 0);
        return { key, no: i + 1, rows, dupes: count, done, started };
      });
  }, [rounds, matches, matchPlayers, machineById]);

  // in diesem Turnier schon gespielt (mind. ein Score) – zur Info in der Auswahl
  const playedNames = useMemo(() => {
    const out = new Set<string>();
    for (const b of blocks) for (const x of b.rows) if (x.scored > 0) out.add(nameKey(x.name));
    return out;
  }, [blocks]);

  const activeMachines = useMemo(
    () =>
      machines
        .filter((m) => m.active !== false)
        .map((m) => ({ id: String(m.id), name: String(m.name ?? "?"), icon: String(m.icon_emoji ?? "").trim() }))
        .sort((a, b) => a.name.localeCompare(b.name, "de")),
    [machines]
  );

  // welche aktiven Flipper sind im Plan dabei – und wie oft (über alle Blöcke)
  const usage = useMemo(() => {
    const cnt = new Map<string, number>();
    for (const b of blocks) for (const x of b.rows) cnt.set(nameKey(x.name), (cnt.get(nameKey(x.name)) ?? 0) + 1);
    const list = activeMachines.map((m) => ({ ...m, n: cnt.get(nameKey(m.name)) ?? 0 }));
    return {
      list: list.sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, "de")),
      inPlan: list.filter((m) => m.n > 0).length,
    };
  }, [blocks, activeMachines]);

  if (!blocks.length) return null;
  const total = blocks.reduce((n, b) => n + b.rows.length, 0);
  const editableCount = blocks.reduce((n, b) => n + b.rows.filter((x) => x.editable).length, 0);

  async function change(matchId: string, machineId: string) {
    if (locked || !machineId) return;
    setSaving(matchId);
    try {
      const res = await fetch("/api/matches/set-machine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matchId, machineId }),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        alert(j.error ?? "Konnte Flipper nicht tauschen");
        return;
      }
      onSaved();
    } catch {
      alert("Netzwerkfehler beim Tauschen");
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="mb-4 rounded-2xl border bg-white shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <div>
          <div className="font-semibold">🧩 Flipper-Plan</div>
          <div className="text-xs text-neutral-500">
            {total} Runden{blocks.length > 1 ? ` · ${blocks.length} Blöcke` : ""} · {usage.inPlan} von{" "}
            {activeMachines.length} Flippern dabei
            {!locked && editableCount ? ` · ${editableCount} noch tauschbar` : ""}
          </div>
        </div>
        <span className="text-neutral-400">{open ? "▲" : "▼"}</span>
      </button>

      {open ? (
        <div className="space-y-4 border-t px-4 pb-4 pt-3">
          <div>
            <div className="mb-1.5 text-sm font-semibold">
              Dabei: {usage.inPlan} von {activeMachines.length} Flippern
            </div>
            <div className="flex flex-wrap gap-1.5">
              {usage.list.map((m) => (
                <span
                  key={m.id}
                  title={m.n === 0 ? "nicht im Plan" : `${m.n}× im Plan`}
                  className={
                    "rounded-full px-2 py-0.5 text-xs font-semibold ring-1 " +
                    (m.n === 0
                      ? "bg-neutral-50 text-neutral-400 ring-neutral-200 line-through"
                      : m.n > 1
                        ? "bg-amber-50 text-amber-800 ring-amber-300"
                        : "bg-emerald-50 text-emerald-800 ring-emerald-200")
                  }
                >
                  {(m.icon ? m.icon + " " : "") + m.name}
                  {m.n > 1 ? ` ${m.n}×` : ""}
                </span>
              ))}
            </div>
            <div className="mt-1 text-[11px] text-neutral-400">
              grün = 1× · gelb = mehrfach · durchgestrichen = nicht dabei
            </div>
          </div>
          {blocks.map((b) => (
            <div key={b.key || b.no}>
              {blocks.length > 1 ? (
                <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold">
                  🧱 Block {b.no}
                  <span
                    className={
                      "rounded-full px-2 py-0.5 text-xs font-semibold " +
                      (b.done
                        ? "bg-neutral-100 text-neutral-500"
                        : b.started
                          ? "bg-sky-100 text-sky-800"
                          : "bg-emerald-50 text-emerald-700")
                    }
                  >
                    {b.done ? "fertig" : b.started ? "läuft" : "kommt noch"}
                  </span>
                </div>
              ) : null}
              <div className="divide-y rounded-xl border">
                {b.rows.map((x) => {
                  const dup = (b.dupes.get(nameKey(x.name)) ?? 0) > 1;
                  return (
                    <div key={x.matchId} className="flex items-center gap-3 px-3 py-2 text-sm">
                      <div className="w-16 shrink-0 text-xs text-neutral-500">Runde {x.roundNo}</div>
                      {x.editable && !locked ? (
                        <select
                          value={x.machineId}
                          disabled={saving === x.matchId}
                          onChange={(e) => void change(x.matchId, e.target.value)}
                          className={
                            "min-w-0 flex-1 rounded-lg border px-2 py-1.5 " + (dup ? "border-amber-400 bg-amber-50" : "bg-white")
                          }
                        >
                          {!machineById.has(x.machineId) ? <option value="">– kein Flipper –</option> : null}
                          {activeMachines.map((m) => {
                            const inBlock = b.rows.some((r) => r.matchId !== x.matchId && nameKey(r.name) === nameKey(m.name));
                            const played = playedNames.has(nameKey(m.name));
                            // 🚫 Flipper, der in diesem Block schon vorkommt, ist nicht wählbar (aktuelle Auswahl bleibt sichtbar)
                            const blocked = inBlock && String(m.id) !== String(x.machineId);
                            return (
                              <option key={m.id} value={m.id} disabled={blocked}>
                                {(m.icon ? m.icon + " " : "") + m.name}
                                {inBlock ? " · schon in diesem Block" : played ? " · schon gespielt" : ""}
                              </option>
                            );
                          })}
                        </select>
                      ) : (
                        <div className="min-w-0 flex-1 truncate">
                          {x.icon ? x.icon + " " : ""}
                          {x.name}
                        </div>
                      )}
                      <div className="w-24 shrink-0 text-right text-xs">
                        {saving === x.matchId ? (
                          <span className="text-neutral-400">speichert …</span>
                        ) : x.scored > 0 ? (
                          <span className="text-neutral-400">🔒 {x.scored} Score{x.scored === 1 ? "" : "s"}</span>
                        ) : dup ? (
                          <span className="font-semibold text-amber-700">⚠️ doppelt</span>
                        ) : (
                          <span className="text-emerald-700">tauschbar</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="text-xs text-neutral-500">
            Tauschen geht nur, solange an diesem Flipper noch niemand einen Score hat. Die Startreihenfolge der Spieler
            bleibt beim Tauschen gleich.
          </div>
        </div>
      ) : null}
    </div>
  );
}
