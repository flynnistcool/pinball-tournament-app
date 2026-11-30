"use client";
// 💰 Preise je Karte (Admin): Tränke, Ausrüstung, Zauber, Herz des Flippers. Leer = Standardpreis.
// Rabatte (🗣️ Handelsgeschick −10 %, 🧳 Wanderhändler −30 %) gelten zusätzlich.

import { useState } from "react";
import { RELIC_KEY, defaultPrice, type AdvMapData } from "@/lib/adventure";
import { ADV_GEAR, ADV_POTIONS, HERO_SPELLS, RARITY_ICON } from "@/lib/adventureItems";

type Row = { key: string; icon: string; name: string; extra?: string };

const GROUPS: { title: string; rows: Row[] }[] = [
  { title: "🧪 Tränke", rows: ADV_POTIONS.map((p) => ({ key: p.key, icon: p.icon, name: p.name })) },
  {
    title: "⚔️ Ausrüstung",
    rows: ADV_GEAR.filter((g) => g.price != null).map((g) => ({ key: g.key, icon: g.icon, name: g.name, extra: RARITY_ICON[g.rarity] })),
  },
  { title: "📜 Zauber (Tempel)", rows: HERO_SPELLS.map((s) => ({ key: s.key, icon: s.icon, name: s.name })) },
  { title: "🌟 Besonderes", rows: [{ key: RELIC_KEY, icon: "🌟", name: "Herz des Flippers" }] },
];

export default function AdventurePricesEditor({ data, onChange }: { data: AdvMapData; onChange: (prices: Record<string, number>) => void }) {
  const [open, setOpen] = useState(false);
  const prices = data.prices ?? {};
  const changed = Object.keys(prices).length;

  const set = (key: string, raw: string) => {
    const next = { ...prices };
    const n = Math.round(Number(raw));
    if (raw.trim() === "" || !Number.isFinite(n) || n < 0) delete next[key];
    else next[key] = Math.min(100000, n);
    onChange(next);
  };

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-sm">
      <button type="button" className="flex w-full items-center gap-2 text-left font-semibold" onClick={() => setOpen((v) => !v)}>
        💰 Preise dieser Karte
        <span className="text-xs font-normal text-neutral-500">
          {changed ? `${changed} geändert` : "alle Standard"} · leer = Standardpreis · Rabatte (Handelsgeschick −10 %, Wanderhändler −30 %) kommen dazu
        </span>
        <span className={"ml-auto text-neutral-400 transition-transform " + (open ? "rotate-90" : "")}>▸</span>
      </button>
      {open ? (
        <div className="mt-2 grid gap-3 md:grid-cols-2">
          {GROUPS.map((g) => (
            <div key={g.title} className="rounded-lg border bg-white p-2">
              <div className="mb-1 text-xs font-semibold text-neutral-600">{g.title}</div>
              <div className="space-y-1">
                {g.rows.map((r) => {
                  const def = defaultPrice(r.key);
                  const own = prices[r.key];
                  return (
                    <div key={r.key} className="grid grid-cols-[minmax(0,1fr)_5.5rem_auto] items-center gap-2">
                      <span className="truncate">
                        {r.icon} {r.name} {r.extra ? <span className="text-xs">{r.extra}</span> : null}
                      </span>
                      <input
                        type="number"
                        min={0}
                        className={"h-8 rounded-md border px-2 text-right tabular-nums " + (own != null ? "border-amber-400 bg-amber-50 font-semibold" : "")}
                        placeholder={def != null ? String(def) : "–"}
                        value={own ?? ""}
                        onChange={(e) => set(r.key, e.target.value)}
                      />
                      <span className="w-20 text-[11px] text-neutral-400">Standard {def ?? "–"}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          {changed ? (
            <button type="button" className="text-left text-xs font-semibold text-red-600 hover:underline" onClick={() => onChange({})}>
              ↺ alle auf Standard zurücksetzen
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
