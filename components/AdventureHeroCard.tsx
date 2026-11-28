"use client";

// 🦸 Heldenkarte (Abenteuer, Schritt 7): Ausrüstung je Platz, Tränke in der Tasche (trinken / für den Kampf
// bereitlegen) und die Boni, die im nächsten Kampf gelten (±30 %). Später: Zauber, Fähigkeiten.

import { fightMods, type AdvWorld } from "@/lib/adventure";
import { ADV_BONUS_CAP, POTION_SLOTS, RARITY_ICON, SLOT_LABEL, gearDef, potionDef, spellDef, type AdvGearSlot } from "@/lib/adventureItems";

const pctTxt = (p: number) => `${p > 0 ? "+" : ""}${p} %`;

export default function AdventureHeroCard({
  world,
  disabled,
  fightRunning,
  onAction,
}: {
  world: AdvWorld;
  disabled?: boolean;
  fightRunning?: boolean;
  onAction: (action: "drink" | "prep", key: string) => void;
}) {
  const slots: AdvGearSlot[] = ["weapon", "armor", "amulet"];
  const ward = gearDef(world.equip.amulet)?.effect === "ward";
  const spell = world.encounter?.spell ?? null;
  const mods = fightMods(world, world.prep, spell, !!spell && ward);
  const sp = spellDef(spell);
  // Tränke zählen (mehrere gleiche möglich)
  const counts = new Map<string, number>();
  for (const k of world.potions) counts.set(k, (counts.get(k) ?? 0) + 1);

  return (
    <div className="grid gap-3 rounded-xl border bg-white p-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <div className="text-sm font-semibold">🛡️ Ausrüstung</div>
        {slots.map((slot) => {
          const g = gearDef(world.equip[slot]);
          return (
            <div key={slot} className="flex items-center gap-2 text-sm">
              <span className="w-20 shrink-0 text-xs text-neutral-500">
                {SLOT_LABEL[slot].icon} {SLOT_LABEL[slot].label}
              </span>
              {g ? (
                <span>
                  <b>
                    {g.icon} {g.name}
                  </b>{" "}
                  <span className="text-xs text-neutral-500">
                    {RARITY_ICON[g.rarity]} {g.hint}
                  </span>
                </span>
              ) : (
                <span className="text-xs text-neutral-400">– beim Händler kaufen oder als Beute finden</span>
              )}
            </div>
          );
        })}
      </div>

      <div className="space-y-1.5">
        <div className="text-sm font-semibold">
          🎒 Tränke <span className="text-xs font-normal text-neutral-500">({world.potions.length}/{POTION_SLOTS})</span>
        </div>
        {!world.potions.length ? <div className="text-xs text-neutral-400">leer</div> : null}
        {Array.from(counts.entries()).map(([k, n]) => {
          const p = potionDef(k);
          if (!p) return null;
          const ready = world.prep.filter((x) => x === k).length;
          return (
            <div key={k} className="flex flex-wrap items-center gap-2 text-sm">
              <span>
                {p.icon} <b>{p.name}</b>
                {n > 1 ? ` ×${n}` : ""} <span className="text-xs text-neutral-500">{p.hint}</span>
              </span>
              {p.use === "now" ? (
                <button
                  type="button"
                  disabled={disabled || world.hearts >= world.maxHearts}
                  onClick={() => onAction("drink", k)}
                  className="rounded-lg bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800 disabled:opacity-40"
                >
                  trinken
                </button>
              ) : (
                <button
                  type="button"
                  disabled={disabled || fightRunning}
                  onClick={() => onAction("prep", k)}
                  className={
                    "rounded-lg px-2 py-0.5 text-xs font-semibold disabled:opacity-40 " +
                    (ready ? "bg-emerald-600 text-white" : "bg-emerald-100 text-emerald-800")
                  }
                  title="Wird beim nächsten ⚔️ Kämpfen getrunken"
                >
                  {ready ? `✓ bereit${ready > 1 ? ` ×${ready}` : ""}` : "für den Kampf bereitlegen"}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="rounded-lg bg-indigo-50 px-3 py-2 text-xs text-indigo-900 sm:col-span-2">
        <b>Im nächsten Kampf:</b> dein Score {pctTxt(mods.heroPct)}
        {mods.hero.length ? ` (${mods.hero.map((x) => `${x.label} ${pctTxt(x.pct)}`).join(", ")})` : ""} · Gegner {pctTxt(mods.enemyPct)}
        {mods.enemy.length ? ` (${mods.enemy.map((x) => `${x.label} ${pctTxt(x.pct)}`).join(", ")})` : ""}
        {sp ? (ward ? ` · 🧿 Bannring wehrt ${sp.icon} ${sp.name} ab` : ` · 🔮 ${sp.icon} ${sp.name}: ${sp.hint}`) : ""}
        <span className="text-indigo-700/70"> · Grenze je Seite ±{ADV_BONUS_CAP} % · Statistik zählt den echten Score</span>
      </div>
    </div>
  );
}
