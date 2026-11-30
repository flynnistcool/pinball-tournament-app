"use client";

// 🛤️ Weg-Ereignis (Abenteuer Schritt 10a): der Held steht mitten auf dem Weg – was passiert, was kann man tun.

import { mapPrice, placeById, shortcutPlace, type AdvMapData, type AdvWorld } from "@/lib/adventure";
import { ADV_BOT_KINDS } from "@/lib/adventure";
import { EVENT_INFO, MERCHANT_DISCOUNT } from "@/lib/adventureEvents";
import { POTION_SLOTS, RARITY_ICON, gearDef, itemPrice, potionDef, priceFor } from "@/lib/adventureItems";

const btn = "rounded-xl px-3 py-2 text-sm font-bold shadow disabled:opacity-40";

export default function AdventureEventCard({
  map,
  world,
  skills = [],
  disabled,
  onChoice,
}: {
  map: AdvMapData;
  world: AdvWorld;
  skills?: string[];
  disabled?: boolean;
  onChoice: (choice: string) => void;
}) {
  const t = world.travel;
  if (!t) return null;
  const ev = t.event;
  const info = EVENT_INFO[ev.kind];
  const to = placeById(map, t.to);
  const e = ev.enemy;
  const k = e ? ADV_BOT_KINDS.find((x) => x.kind === e.kind) : null;

  return (
    <div className="space-y-2">
      <div className="text-xs text-neutral-500">🛤️ Unterwegs nach {to?.name ?? "?"}</div>
      <div className="text-lg font-bold">
        {info.icon} {info.label}
      </div>

      {ev.kind === "robbers" || ev.kind === "beasts" ? (
        <>
          <div className="text-sm text-neutral-700">
            {ev.kind === "robbers" ? "Ein Räuber stellt sich dir in den Weg und will Wegzoll." : "Etwas Wildes springt aus dem Gebüsch!"}
          </div>
          {e ? (
            <div className="flex items-center gap-2 text-sm">
              <span className="text-lg">{e.icon}</span>
              <b>{e.name}</b>
              <span className="text-xs text-neutral-500">
                {k?.icon} {k?.label} · Elo {e.elo} · {ev.style === "rotation" ? `🔄 Round the Pinball ${ev.playMinutes ?? 5} min` : "⚔️ Matchplay"}
              </span>
            </div>
          ) : null}
          <div className="text-xs text-amber-800">
            Sieg: 💰 {ev.gold ?? 0} · ⭐ {ev.xp ?? 0} · 🎁 vielleicht Beute
            {ev.kind === "robbers" ? ` · Niederlage: −1 ❤️ und ${ev.toll ?? 0} Gold weg` : " · Niederlage: −1 ❤️"}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={disabled} onClick={() => onChoice("fight")} className={btn + " bg-red-600 text-white"}>
              ⚔️ Kämpfen
            </button>
            {ev.kind === "robbers" ? (
              <button type="button" disabled={disabled} onClick={() => onChoice("pay")} className={btn + " bg-amber-100 text-amber-900"}>
                💰 Wegzoll zahlen ({Math.min(world.gold, ev.toll ?? 0)} Gold)
              </button>
            ) : null}
          </div>
          <div className="text-[11px] text-neutral-500">Tränke und Zauber für den Kampf vorher in 🎒 Held bereitlegen.</div>
        </>
      ) : ev.kind === "merchant" ? (
        <>
          <div className="text-sm text-neutral-700">Ein Händler mit Bauchladen – nur jetzt und 30 % billiger.</div>
          {(ev.offer ?? []).map((key) => {
            const p = potionDef(key);
            const g = gearDef(key);
            const price = priceFor(Math.ceil((mapPrice(map, key) ?? 0) * MERCHANT_DISCOUNT), skills);
            const equipped = g ? world.equip[g.slot] === key : false;
            const full = !!p && world.potions.length >= POTION_SLOTS;
            return (
              <div key={key} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="min-w-0 flex-1">
                  {p ? `${p.icon} ${p.name}` : g ? `${g.icon} ${g.name} ${RARITY_ICON[g.rarity]}` : key}{" "}
                  <span className="text-xs text-neutral-600">{p?.hint ?? g?.hint}</span>
                </span>
                <span className="tabular-nums text-amber-800">{price}</span>
                <button
                  type="button"
                  disabled={disabled || equipped || full || world.gold < price}
                  onClick={() => onChoice("buy:" + key)}
                  className="rounded-lg bg-amber-500 px-2 py-0.5 text-xs font-bold text-white disabled:opacity-40"
                >
                  {equipped ? "angelegt" : "kaufen"}
                </button>
              </div>
            );
          })}
          <button type="button" disabled={disabled} onClick={() => onChoice("ok")} className={btn + " bg-indigo-600 text-white"}>
            ➡️ Weiterziehen
          </button>
        </>
      ) : ev.kind === "treasure" ? (
        <>
          <div className="text-sm text-neutral-700">
            Am Wegrand glitzert etwas:{" "}
            <b>{ev.treasurePotion ? `${potionDef(ev.treasurePotion)?.icon} ${potionDef(ev.treasurePotion)?.name}` : `💰 ${ev.treasureGold ?? 0} Gold`}</b>
          </div>
          <button type="button" disabled={disabled} onClick={() => onChoice("take")} className={btn + " bg-emerald-600 text-white"}>
            ✋ Aufheben und weiter
          </button>
        </>
      ) : ev.kind === "trap" ? (
        <>
          <div className="text-sm text-neutral-700">
            Schnapp! {ev.trapHeart ? "Das kostet dich ❤️ 1 Herz" : `Beim Befreien verlierst du ${Math.min(world.gold, ev.trapGold ?? 0)} Gold`}.
          </div>
          <button type="button" disabled={disabled} onClick={() => onChoice("ok")} className={btn + " bg-indigo-600 text-white"}>
            😖 Weiter
          </button>
        </>
      ) : ev.kind === "wheel" ? (
        <>
          <div className="text-sm text-neutral-700">
            Ein Schausteller lädt ein: Einsatz <b>{Math.min(world.gold, ev.bet ?? 0)} Gold</b> – Gewinn verdoppelt, sonst ist er weg.
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={disabled || world.gold <= 0} onClick={() => onChoice("spin")} className={btn + " bg-emerald-600 text-white"}>
              🍀 Drehen
            </button>
            <button type="button" disabled={disabled} onClick={() => onChoice("ok")} className={btn + " bg-neutral-100 text-neutral-800"}>
              Weitergehen
            </button>
          </div>
        </>
      ) : (
        (() => {
          // 🧭 echte Abkürzung: dem Pfad folgen (direkt zum versteckten Ort) oder nur ansehen und weiter
          const sc = shortcutPlace(map, world, t.to);
          return (
            <>
              <div className="text-sm text-neutral-700">
                {sc
                  ? "Ein versteckter, überwucherter Pfad zweigt ab – wohin er führt, siehst du erst, wenn du ihm folgst."
                  : "Ein schöner Pfad – aber hier gibt es nichts Neues mehr."}
              </div>
              <div className="flex flex-wrap gap-2">
                {sc ? (
                  <button
                    type="button"
                    disabled={disabled || !sc.canGo}
                    onClick={() => onChoice("follow")}
                    className={btn + " bg-emerald-600 text-white"}
                    title={sc.canGo ? "Direkt zum versteckten Ort – nur dieses eine Mal" : sc.reason ?? ""}
                  >
                    🧭 Dem Pfad folgen
                  </button>
                ) : null}
                <button type="button" disabled={disabled} onClick={() => onChoice("ok")} className={btn + " bg-indigo-600 text-white"}>
                  {sc ? `👀 Nur umschauen, weiter nach ${to?.name ?? "?"}` : `➡️ Weiter nach ${to?.name ?? "?"}`}
                </button>
              </div>
              {sc && !sc.canGo ? (
                <div className="text-xs text-amber-800">Der Pfad endet an einem verschlossenen Tor ({sc.reason}) – du kannst nur hinüberschauen.</div>
              ) : sc ? (
                <div className="text-[11px] text-neutral-500">Nur dieses eine Mal – zurück geht es über die normalen Wege.</div>
              ) : null}
            </>
          );
        })()
      )}
    </div>
  );
}
