"use client";
// 🌀 Zauberpfad im Karten-Admin: Anzahl Räume, Gegnerstärke, Schatz-Gold, Pfad-Wächter.
// Die Räume selbst werden erst beim Betreten gewürfelt – hier gibt es bewusst KEINE Vorschau (Überraschung).

import { ADV_BOT_KINDS, type AdvBotKind, type AdvMagicPath } from "@/lib/adventure";

const inp = "h-9 w-full rounded-lg border px-2 text-sm";
const lbl = "block text-xs font-medium text-neutral-600";

export const DEFAULT_MAGIC: AdvMagicPath = {
  roomsMin: 2,
  roomsMax: 4,
  eloMin: 1600,
  eloMax: 1900,
  kinds: ["fixed", "gambler", "character", "pro"],
  treasureGold: 40,
  guardian: { name: "Nebelhüter", icon: "🧙", kind: "champion", elo: 2100, spell: null, spellChance: 0, lootChance: null, element: null, bossPct: 15 },
};

export default function AdventureMagicEditor({ magic, onChange }: { magic: AdvMagicPath; onChange: (m: AdvMagicPath) => void }) {
  const set = (patch: Partial<AdvMagicPath>) => onChange({ ...magic, ...patch });
  const setG = (patch: Partial<AdvMagicPath["guardian"]>) => onChange({ ...magic, guardian: { ...magic.guardian, ...patch } });
  const n = (v: string, d: number) => (Number.isFinite(Number(v)) && v !== "" ? Math.round(Number(v)) : d);

  return (
    <div className="space-y-2 rounded-lg border border-violet-200 bg-violet-50/60 p-2 text-sm">
      <div className="text-xs text-violet-900">
        Die Räume werden bei <b>jedem Betreten neu gewürfelt</b> (Eingang → {magic.roomsMin}–{magic.roomsMax} Räume → Pfad-Wächter). Umkehren oder Game Over = Pfad löst
        sich auf. Wächter besiegt = Pfad bleibt für immer + <b>Belohnung dieses Orts</b> (Gold/Erfahrung/Gegenstand oben). Tipp: Ort als 💾 Speicherpunkt anlegen.
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className={lbl}>
          Räume min
          <input type="number" min={1} max={6} className={inp} value={magic.roomsMin} onChange={(e) => set({ roomsMin: Math.max(1, Math.min(6, n(e.target.value, 2))) })} />
        </label>
        <label className={lbl}>
          Räume max
          <input type="number" min={1} max={6} className={inp} value={magic.roomsMax} onChange={(e) => set({ roomsMax: Math.max(1, Math.min(6, n(e.target.value, 4))) })} />
        </label>
        <label className={lbl}>
          Gegner Elo von
          <input type="number" step={100} className={inp} value={magic.eloMin} onChange={(e) => set({ eloMin: n(e.target.value, 1600) })} />
        </label>
        <label className={lbl}>
          Gegner Elo bis
          <input type="number" step={100} className={inp} value={magic.eloMax} onChange={(e) => set({ eloMax: n(e.target.value, 1900) })} />
        </label>
        <label className={lbl}>
          Schatz bis (Gold)
          <input type="number" step={5} className={inp} value={magic.treasureGold} onChange={(e) => set({ treasureGold: Math.max(0, n(e.target.value, 40)) })} />
        </label>
      </div>
      <div>
        <div className={lbl}>Bot-Arten der Pfad-Gegner (leer = feste Elo)</div>
        <div className="flex flex-wrap gap-1">
          {ADV_BOT_KINDS.map((k) => {
            const on = magic.kinds.includes(k.kind);
            return (
              <button
                key={k.kind}
                type="button"
                className={"rounded-full border px-2 py-0.5 text-xs " + (on ? "border-violet-400 bg-violet-100 font-semibold" : "bg-white")}
                onClick={() => set({ kinds: on ? magic.kinds.filter((x) => x !== k.kind) : [...magic.kinds, k.kind as AdvBotKind] })}
              >
                {k.icon} {k.label}
              </button>
            );
          })}
        </div>
      </div>
      <div className="rounded-lg border bg-white p-2">
        <div className="mb-1 text-xs font-semibold">👑 Pfad-Wächter (am Ende)</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <label className={lbl}>
            Name
            <input className={inp} value={magic.guardian.name} onChange={(e) => setG({ name: e.target.value })} />
          </label>
          <label className={lbl}>
            Symbol
            <input className={inp} value={magic.guardian.icon} onChange={(e) => setG({ icon: e.target.value })} />
          </label>
          <label className={lbl}>
            Bot-Art
            <select className={inp} value={magic.guardian.kind} onChange={(e) => setG({ kind: e.target.value as AdvBotKind })}>
              {ADV_BOT_KINDS.map((k) => (
                <option key={k.kind} value={k.kind}>
                  {k.icon} {k.label}
                </option>
              ))}
            </select>
          </label>
          <label className={lbl}>
            Elo
            <input type="number" step={50} className={inp} value={magic.guardian.elo} onChange={(e) => setG({ elo: n(e.target.value, 2000) })} />
          </label>
          <label className={lbl}>
            👑 Boss +%
            <input type="number" min={0} max={200} className={inp} value={magic.guardian.bossPct ?? 0} onChange={(e) => setG({ bossPct: Math.max(0, n(e.target.value, 0)) })} />
          </label>
        </div>
      </div>
    </div>
  );
}
