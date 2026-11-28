"use client";

// 🏪 Händler im Abenteuer (Schritt 7): Angebot am aktuellen Ort (wechselt je Besuch), kaufen mit Gold.
// Ausrüstung wird sofort angelegt – die alte geht für die Hälfte zurück. Tränke: höchstens 3 in der Tasche.

import { shopHere, type AdvMapData, type AdvWorld } from "@/lib/adventure";
import { POTION_SLOTS, RARITY_ICON, SLOT_LABEL, gearDef, itemPrice, potionDef } from "@/lib/adventureItems";

export default function AdventureShop({
  map,
  world,
  disabled,
  onBuy,
}: {
  map: AdvMapData;
  world: AdvWorld;
  disabled?: boolean;
  onBuy: (key: string) => void;
}) {
  const offer = shopHere(map, world);
  if (!offer.length) return null;
  return (
    <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-2">
      <div className="flex items-center justify-between text-sm font-semibold text-amber-900">
        <span>🛒 Händler</span>
        <span className="tabular-nums">💰 {world.gold}</span>
      </div>
      {offer.map((k) => {
        const p = potionDef(k);
        const g = gearDef(k);
        const price = itemPrice(k) ?? 0;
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
  );
}
