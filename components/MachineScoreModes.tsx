"use client";

// 🎯 Spielerprofil → Flipper-Liste: ein Dropdown "Ø für: Modus" über der Liste + je Flipper eine Zeile
// "💪 Bestwert · Ø" für genau diesen Modus (≈ = aus anderen Modi umgerechnet, zu wenige Spiele im Modus).
// Daten: /api/players/machine-scores (einmal je Profil geladen, von Dropdown und Zeilen gemeinsam genutzt).
// Rechnung: lib/machineScoreModes.ts.

import { useEffect, useState } from "react";
import { modeStat, type MachineScoreMode } from "@/lib/machineScoreModes";

type Data = {
  modes: { mode: MachineScoreMode; label: string; n: number; games?: number }[];
  machines: Record<string, [MachineScoreMode, number][]>;
  factors: { timeExponent: number; levelFactor: number };
};

const fmt = new Intl.NumberFormat("de-DE");
const norm = (s: unknown) => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();

// ── gemeinsamer Speicher je Profil: Daten + gewählter Modus ─────────────────
const cache = new Map<string, Promise<Data | null>>();
const chosen = new Map<string, MachineScoreMode>();
const listeners = new Set<() => void>();

function load(profileId: string): Promise<Data | null> {
  let p = cache.get(profileId);
  if (!p) {
    p = fetch(`/api/players/machine-scores?profileId=${encodeURIComponent(profileId)}&ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => (j?.ok ? (j as Data) : null))
      .catch(() => {
        cache.delete(profileId);
        return null;
      });
    cache.set(profileId, p);
  }
  return p;
}

function useData(profileId: string): Data | null {
  const [d, setD] = useState<Data | null>(null);
  useEffect(() => {
    let alive = true;
    load(profileId).then((x) => alive && setD(x));
    return () => {
      alive = false;
    };
  }, [profileId]);
  return d;
}

/** gewählter Modus (Standard: der meistgespielte) */
function useMode(profileId: string, d: Data | null): MachineScoreMode | null {
  const [, tick] = useState(0);
  useEffect(() => {
    const l = () => tick((x) => x + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  const own = chosen.get(profileId);
  if (own && d?.modes.some((m) => m.mode === own)) return own;
  if (!d?.modes.length) return null;
  return [...d.modes].sort((a, b) => b.n - a.n)[0].mode;
}

function setMode(profileId: string, mode: MachineScoreMode) {
  chosen.set(profileId, mode);
  listeners.forEach((l) => l());
}

/** Dropdown über der Flipper-Liste */
export function MachineScoreModeSelect({ profileId }: { profileId: string }) {
  const d = useData(profileId);
  const mode = useMode(profileId, d);
  if (!d || !d.modes.length || !mode) return null;
  return (
    <label className="mb-2 flex flex-wrap items-center gap-2 text-[13px] text-neutral-600">
      <span>💪 Bestwert + Ø für</span>
      <select
        value={mode}
        onChange={(e) => setMode(profileId, e.target.value)}
        className="h-8 rounded-lg border bg-white px-2 text-[13px] text-neutral-800"
        title="Modus: Matchplay mit/ohne Extraball oder Round the Pinball mit Spielzeit. ≈ = zu wenige Spiele in diesem Modus, aus den anderen umgerechnet."
      >
        {d.modes.map((m) => (
          <option key={m.mode} value={m.mode}>
            {m.label} ({m.games != null && m.games > m.n ? `${m.n} Score${m.n === 1 ? "" : "s"} von ${m.games} Spielen` : `${m.n} Spiele`})
          </option>
        ))}
      </select>
    </label>
  );
}

/** Zeile je Flipper: "💪 Bestwert … · Ø … (n Spiele)" im gewählten Modus */
export function MachineScoreLine({ profileId, locationName, machineName }: { profileId: string; locationName: string | null; machineName: string | null }) {
  const d = useData(profileId);
  const mode = useMode(profileId, d);
  if (!d || !mode || !machineName) return null;
  const scores = d.machines[`${norm(String(locationName ?? "").trim() || "Unbekannt")}__${norm(machineName)}`] ?? [];
  if (!scores.length) return null;
  const st = modeStat(scores, mode, d.factors);
  if (st.avg == null) return null;
  const ap = st.converted ? "≈ " : "";
  return (
    <div
      className="tabular-nums text-neutral-600"
      title={
        st.converted
          ? `Zu wenige Spiele in diesem Modus – aus allen ${st.n} Spielen an diesem Flipper umgerechnet (Spielzeit/Extraball wie bei den Bots).`
          : `${st.n} Spiele in diesem Modus`
      }
    >
      💪 {ap}
      {fmt.format(st.best ?? 0)} · Ø {ap}
      {fmt.format(st.avg)}
      <span className="text-neutral-400"> ({st.converted ? "umgerechnet" : `${st.n} Spiele`})</span>
    </div>
  );
}
