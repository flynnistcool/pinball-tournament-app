"use client";

// 🦸 Heldenkarte (Abenteuer, Schritt 7+8): Ausrüstung je Platz, Tränke (trinken / für den Kampf bereitlegen),
// 📜 Zauber (Ladungen, bereitlegen / wirken), ⭐ Fähigkeiten und die Boni im nächsten Kampf (±30 %).

import { fightMods, spellMax, type AdvWorld } from "@/lib/adventure";
import {
  ADV_BONUS_CAP,
  HERO_SPELL_SLOTS,
  POTION_SLOTS,
  RARITY_ICON,
  SLOT_LABEL,
  gearDef,
  heroSpellDef,
  potionDef,
  skillDef,
  spellDef,
  type AdvGearSlot,
} from "@/lib/adventureItems";

const pctTxt = (p: number) => `${p > 0 ? "+" : ""}${p} %`;

export default function AdventureHeroCard({
  world,
  skills = [],
  foe = null,
  finalBoss = false,
  disabled,
  fightRunning,
  leaderName = "dich",
  onAction,
}: {
  world: AdvWorld;
  /** ⭐ Fähigkeiten des Helden */
  skills?: string[];
  /** Gegner am aktuellen Ort (für Element/Boss in der Vorschau) */
  foe?: import("@/lib/adventure").AdvEnemy | null;
  /** Gegner am aktuellen Ort ist der Endboss der Karte (🌟 Herz des Flippers) */
  finalBoss?: boolean;
  disabled?: boolean;
  fightRunning?: boolean;
  /** 👥 Name des eigenen Helden (Heiltrank-Knöpfe in der Gruppe) */
  leaderName?: string;
  onAction: (action: "drink" | "prep" | "cast" | "light", key: string, forHero?: string) => void;
}) {
  const slots: AdvGearSlot[] = ["weapon", "armor", "amulet"];
  const ward = gearDef(world.equip.amulet)?.effect === "ward";
  const spell = world.encounter?.spell ?? null;
  const mods = fightMods(world, world.prep, spell, !!spell && ward, world.castPrep, skills, foe, finalBoss);
  const spellKeys = Object.keys(world.spells);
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
              {p.use === "flee" ? (
                <span className="text-[11px] text-neutral-500">wirkt an Orten ohne Rückzug (🏃 Fliehen)</span>
              ) : p.use === "now" ? (
                <>
                  <button
                    type="button"
                    disabled={disabled || world.hearts >= world.maxHearts}
                    onClick={() => onAction("drink", k)}
                    className="rounded-lg bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800 disabled:opacity-40"
                  >
                    {world.party.length ? `für ${leaderName}` : "trinken"}
                  </button>
                  {/* 👥 Gruppe: dem Mitspieler geben */}
                  {world.party.map((m) => (
                    <button
                      key={m.heroId}
                      type="button"
                      disabled={disabled || m.hearts >= m.maxHearts}
                      onClick={() => onAction("drink", k, m.heroId)}
                      className="rounded-lg bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800 disabled:opacity-40"
                    >
                      für {m.name}
                    </button>
                  ))}
                </>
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

      <div className="space-y-1.5">
        <div className="text-sm font-semibold">
          📜 Zauber <span className="text-xs font-normal text-neutral-500">({spellKeys.length}/{HERO_SPELL_SLOTS} · laden an 💾 Speicherpunkten auf)</span>
        </div>
        {!spellKeys.length ? <div className="text-xs text-neutral-400">noch keine – lernen im Tempel oder als Belohnung</div> : null}
        {spellKeys.map((k) => {
          const hs = heroSpellDef(k);
          if (!hs) return null;
          const charges = world.spells[k] ?? 0;
          const max = spellMax(k, skills);
          const ready = world.castPrep.includes(k);
          return (
            <div key={k} className="flex flex-wrap items-center gap-2 text-sm">
              <span>
                {hs.icon} <b>{hs.name}</b>{" "}
                <span className="tabular-nums text-xs text-indigo-700">
                  {"●".repeat(charges)}
                  {"○".repeat(Math.max(0, max - charges))}
                </span>{" "}
                <span className="text-xs text-neutral-500">{hs.hint}</span>
              </span>
              {hs.use === "fight" ? (
                <button
                  type="button"
                  disabled={disabled || fightRunning || (!ready && charges <= 0)}
                  onClick={() => onAction("cast", k)}
                  className={
                    "rounded-lg px-2 py-0.5 text-xs font-semibold disabled:opacity-40 " +
                    (ready ? "bg-indigo-600 text-white" : "bg-indigo-100 text-indigo-800")
                  }
                >
                  {ready ? "✓ wird gewirkt" : "im Kampf wirken"}
                </button>
              ) : hs.use === "now" ? (
                <button
                  type="button"
                  disabled={disabled || charges <= 0}
                  onClick={() => onAction("light", k)}
                  className="rounded-lg bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-800 disabled:opacity-40"
                >
                  jetzt wirken
                </button>
              ) : (
                <span className="text-[11px] text-neutral-500">nach einem verlorenen Kampf</span>
              )}
            </div>
          );
        })}
      </div>

      <div className="space-y-1.5">
        <div className="text-sm font-semibold">⭐ Fähigkeiten <span className="text-xs font-normal text-neutral-500">(gelten auf allen Karten)</span></div>
        {!skills.length ? <div className="text-xs text-neutral-400">noch keine – bei jedem Stufenaufstieg eine wählen</div> : null}
        {skills.map((k) => {
          const sk = skillDef(k);
          return sk ? (
            <div key={k} className="text-sm">
              {sk.icon} <b>{sk.name}</b> <span className="text-xs text-neutral-500">{sk.hint}</span>
            </div>
          ) : null;
        })}
      </div>

      <div className="rounded-lg bg-indigo-50 px-3 py-2 text-xs text-indigo-900 sm:col-span-2">
        <b>Im nächsten Kampf:</b> dein Score {pctTxt(mods.heroPct)}
        {mods.hero.length ? ` (${mods.hero.map((x) => `${x.label} ${pctTxt(x.pct)}`).join(", ")})` : ""} · Gegner {pctTxt(mods.enemyPct)}
        {mods.enemy.length ? ` (${mods.enemy.map((x) => `${x.label} ${pctTxt(x.pct)}`).join(", ")})` : ""}
        {mods.bossPct ? ` · 👑 Boss-Zuschlag +${mods.bossPct} % (zusätzlich)` : ""}
        {sp ? (ward ? ` · 🧿 Bannring wehrt ${sp.icon} ${sp.name} ab` : ` · 🔮 ${sp.icon} ${sp.name}: ${sp.hint}`) : ""}
        <span className="text-indigo-700/70">
          {" · "}
          {mods.heroCap > ADV_BONUS_CAP
            ? `Grenze: du bis +${mods.heroCap} % (🌟 Herz des Flippers), Gegner ±${ADV_BONUS_CAP} %`
            : `Grenze je Seite ±${ADV_BONUS_CAP} %`}
          {" · Statistik zählt den echten Score"}
        </span>
      </div>
    </div>
  );
}
