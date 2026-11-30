"use client";

// 🏪 Händler im Abenteuer (Schritt 7): Angebot am aktuellen Ort (wechselt je Besuch), kaufen mit Gold.
// Ausrüstung wird sofort angelegt – die alte geht für die Hälfte zurück. Tränke: höchstens 3 in der Tasche.

import { RELIC_HERO_CAP, RELIC_KEY, RELIC_PRICE, mapPrice, placeById, shopHere, type AdvMapData, type AdvWorld } from "@/lib/adventure";
import { HERO_SPELL_SLOTS, POTION_SLOTS, RARITY_ICON, SLOT_LABEL, gearDef, heroSpellDef, itemPrice, potionDef, priceFor } from "@/lib/adventureItems";

export default function AdventureShop({
  map,
  world,
  skills = [],
  disabled,
  onBuy,
  onLearn,
  onRelic,
}: {
  map: AdvMapData;
  world: AdvWorld;
  skills?: string[];
  disabled?: boolean;
  onBuy: (key: string) => void;
  onLearn?: (key: string) => void;
  /** 🌟 Herz des Flippers kaufen */
  onRelic?: () => void;
}) {
  const offer = shopHere(map, world);
  const teach = placeById(map, world.place)?.teach ?? [];
  if (!offer.length && !teach.length) return null;
  return (
    <div className="space-y-2">
    {teach.length ? (
      <div className="space-y-1 rounded-lg border border-indigo-200 bg-indigo-50 p-2">
        <div className="flex items-center justify-between text-sm font-semibold text-indigo-900">
          <span>📜 Zauber lernen</span>
          <span className="tabular-nums">💰 {world.gold}</span>
        </div>
        {teach.map((k) => {
          const hs = heroSpellDef(k);
          if (!hs) return null;
          const price = priceFor(mapPrice(map, k) ?? hs.price, skills);
          const known = world.spells[k] != null;
          const full = Object.keys(world.spells).length >= HERO_SPELL_SLOTS;
          return (
            <div key={k} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">
                {hs.icon} <b>{hs.name}</b> <span className="text-xs text-neutral-600">{hs.hint}</span>
              </span>
              <span className="w-10 text-right tabular-nums text-indigo-800">{price}</span>
              <button
                type="button"
                disabled={disabled || known || full || world.gold < price}
                onClick={() => onLearn?.(k)}
                className="rounded-lg bg-indigo-600 px-2 py-0.5 text-xs font-bold text-white disabled:opacity-40"
                title={known ? "kannst du schon" : full ? `höchstens ${HERO_SPELL_SLOTS} Zauber` : world.gold < price ? "zu wenig Gold" : "lernen"}
              >
                {known ? "gelernt" : "lernen"}
              </button>
            </div>
          );
        })}
        {/* 🌟 Herz des Flippers – teures Ziel zum Sparen, wirkt nur gegen den Endboss */}
        {(() => {
          const price = priceFor(mapPrice(map, RELIC_KEY) ?? RELIC_PRICE, skills);
          const own = world.items.includes(RELIC_KEY);
          return (
            <div className="mt-1 flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-sm">
              <span className="min-w-0 flex-1">
                🌟 <b>Herz des Flippers</b>{" "}
                <span className="text-xs text-neutral-600">
                  legendär · nur gegen den Endboss: deine Boni zählen bis +{RELIC_HERO_CAP} % statt +30 %
                </span>
              </span>
              <span className="w-10 text-right tabular-nums text-amber-800">{price}</span>
              <button
                type="button"
                disabled={disabled || own || world.gold < price}
                onClick={() => onRelic?.()}
                className="rounded-lg bg-amber-500 px-2 py-0.5 text-xs font-bold text-white disabled:opacity-40"
                title={own ? "hast du schon" : world.gold < price ? "zu wenig Gold" : "kaufen"}
              >
                {own ? "gekauft" : "kaufen"}
              </button>
            </div>
          );
        })()}
      </div>
    ) : null}
    {offer.length ? (
    <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-2">
      <div className="flex items-center justify-between text-sm font-semibold text-amber-900">
        <span>🛒 Händler</span>
        <span className="tabular-nums">💰 {world.gold}</span>
      </div>
      {offer.map((k) => {
        const p = potionDef(k);
        const g = gearDef(k);
        const price = priceFor(mapPrice(map, k) ?? 0, skills); // 💰 Kartenpreis (Admin) oder Standard
        const equipped = g ? world.equip[g.slot] === k : false;
        const old = g ? gearDef(world.equip[g.slot]) : null;
        const refund = old ? Math.floor((old.price ?? 0) / 2) : 0;
        const full = !!p && world.potions.length >= POTION_SLOTS;
        const tooPoor = world.gold + refund < price;
        return (
          <div key={k} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1">
              {p ? (
                <>
                  {p.icon} <b>{p.name}</b> <span className="text-xs text-neutral-600">{p.hint}</span>
                </>
              ) : g ? (
                <>
                  {g.icon} <b>{g.name}</b> {RARITY_ICON[g.rarity]}{" "}
                  <span className="text-xs text-neutral-600">
                    {SLOT_LABEL[g.slot].label}: {g.hint}
                    {old && !equipped ? ` · ersetzt ${old.name} (+${refund} zurück)` : ""}
                  </span>
                </>
              ) : (
                k
              )}
            </span>
            <span className="w-10 text-right tabular-nums text-amber-800">{price}</span>
            <button
              type="button"
              disabled={disabled || equipped || full || tooPoor}
              onClick={() => onBuy(k)}
              className="rounded-lg bg-amber-500 px-2 py-0.5 text-xs font-bold text-white disabled:opacity-40"
              title={equipped ? "schon angelegt" : full ? "Tasche voll" : tooPoor ? "zu wenig Gold" : "kaufen"}
            >
              {equipped ? "angelegt" : "kaufen"}
            </button>
          </div>
        );
      })}
    </div>
    ) : null}
    </div>
  );
}
