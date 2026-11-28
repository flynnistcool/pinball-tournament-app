"use client";

// 🏰 Admin → Abenteuer → Ort → Ortskarte bearbeiten (Schritt 11): Räume (Name, Art, Platz im Raster, Inhalt),
// Türen zwischen Räumen (optional verschlossen mit Schlüssel).

import { useState } from "react";
import { RoomMap } from "@/components/AdventureRooms";
import {
  ADV_BOT_KINDS,
  ADV_ITEMS,
  ROOM_COLS,
  ROOM_KEYS,
  ROOM_ROWS,
  ROOM_TYPES,
  type AdvBotKind,
  type AdvRoom,
  type AdvRoomType,
  type AdvRooms,
} from "@/lib/adventure";
import { ADV_GEAR, ADV_POTIONS, RARITY_ICON } from "@/lib/adventureItems";

const inp = "h-9 w-full rounded-lg border px-2 text-sm";
const lbl = "block text-[11px] font-medium text-neutral-500";

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

export default function AdventureRoomsEditor({ rooms, onChange }: { rooms: AdvRooms; onChange: (r: AdvRooms) => void }) {
  const [sel, setSel] = useState<string | null>(rooms.list[0]?.id ?? null);
  const room = rooms.list.find((r) => r.id === sel) ?? null;

  const upd = (fn: (r: AdvRooms) => void) => {
    const n = clone(rooms);
    fn(n);
    onChange(n);
  };
  const updRoom = (fn: (r: AdvRoom) => void) =>
    upd((n) => {
      const r = n.list.find((x) => x.id === sel);
      if (r) fn(r);
    });

  const addRoom = () => {
    let i = rooms.list.length + 1;
    while (rooms.list.some((r) => r.id === `raum-${i}`)) i++;
    const id = `raum-${i}`;
    // freien Platz im Raster suchen
    let x = 0;
    let y = 0;
    outer: for (let yy = 0; yy < ROOM_ROWS; yy++)
      for (let xx = 0; xx < ROOM_COLS; xx++)
        if (!rooms.list.some((r) => r.x === xx && r.y === yy)) {
          x = xx;
          y = yy;
          break outer;
        }
    upd((n) =>
      n.list.push({ id, name: `Raum ${i}`, icon: "🚪", x, y, type: "empty", text: "", enemies: [], together: false, treasureGold: 0, treasureItem: null, givesKey: null, trapHeart: false, trapGold: 0 })
    );
    setSel(id);
  };

  const myLinks = room ? rooms.links.filter((l) => l.from === room.id || l.to === room.id) : [];

  return (
    <div className="space-y-2 rounded-lg border border-stone-300 bg-stone-50 p-2">
      <div className="text-xs font-semibold">🏰 Ortskarte – Räume antippen zum Bearbeiten</div>
      <RoomMap rooms={rooms} progress={null} selectedId={sel} onSelect={setSel} />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={addRoom} className="rounded-lg border bg-white px-2 py-1 text-xs">
          ＋ Raum
        </button>
        {room ? (
          <button
            type="button"
            onClick={() => {
              if (!confirm(`„${room.name}“ mit seinen Türen löschen?`)) return;
              const id = room.id;
              upd((n) => {
                n.list = n.list.filter((r) => r.id !== id);
                n.links = n.links.filter((l) => l.from !== id && l.to !== id);
              });
              setSel(null);
            }}
            className="rounded-lg border bg-white px-2 py-1 text-xs text-red-600"
          >
            🗑 Raum löschen
          </button>
        ) : null}
      </div>

      {room ? (
        <div className="space-y-2 rounded-lg bg-white p-2">
          <div className="grid grid-cols-[4rem_minmax(0,1fr)_minmax(0,1fr)] gap-2">
            <label className={lbl}>
              Icon
              <input className={inp + " text-center"} value={room.icon} maxLength={4} onChange={(e) => updRoom((r) => void (r.icon = e.target.value))} />
            </label>
            <label className={lbl}>
              Name
              <input className={inp} value={room.name} onChange={(e) => updRoom((r) => void (r.name = e.target.value))} />
            </label>
            <label className={lbl}>
              Art
              <select className={inp} value={room.type} onChange={(e) => updRoom((r) => void (r.type = e.target.value as AdvRoomType))}>
                {ROOM_TYPES.map((t) => (
                  <option key={t.type} value={t.type}>
                    {t.icon} {t.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className={lbl}>
              Spalte
              <select className={inp} value={room.x} onChange={(e) => updRoom((r) => void (r.x = Number(e.target.value)))}>
                {Array.from({ length: ROOM_COLS }, (_, i) => (
                  <option key={i} value={i}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </label>
            <label className={lbl}>
              Reihe
              <select className={inp} value={room.y} onChange={(e) => updRoom((r) => void (r.y = Number(e.target.value)))}>
                {Array.from({ length: ROOM_ROWS }, (_, i) => (
                  <option key={i} value={i}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className={lbl}>
            Text
            <input className={inp} value={room.text} onChange={(e) => updRoom((r) => void (r.text = e.target.value))} />
          </label>

          {room.type === "fight" || room.type === "boss" ? (
            <div className="space-y-1">
              <div className="text-xs font-semibold">⚔️ Gegner</div>
              {room.enemies.map((en, i) => (
                <div key={i} className="grid grid-cols-[3rem_minmax(0,1fr)_7rem_5rem_auto] items-center gap-1">
                  <input className={inp + " text-center"} value={en.icon} maxLength={4} onChange={(e) => updRoom((r) => void (r.enemies[i].icon = e.target.value))} />
                  <input className={inp} value={en.name} onChange={(e) => updRoom((r) => void (r.enemies[i].name = e.target.value))} />
                  <select className={inp} value={en.kind} onChange={(e) => updRoom((r) => void (r.enemies[i].kind = e.target.value as AdvBotKind))}>
                    {ADV_BOT_KINDS.map((k) => (
                      <option key={k.kind} value={k.kind}>
                        {k.icon} {k.label}
                      </option>
                    ))}
                  </select>
                  <input type="number" step={50} className={inp} value={en.elo} onChange={(e) => updRoom((r) => void (r.enemies[i].elo = Number(e.target.value) || 1400))} />
                  <button type="button" className="px-1 text-red-600" onClick={() => updRoom((r) => void r.enemies.splice(i, 1))}>
                    ✕
                  </button>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <button
                  type="button"
                  className="font-semibold text-indigo-600"
                  onClick={() => updRoom((r) => void r.enemies.push({ name: "Gegner", icon: "👹", kind: "fixed", elo: 1500 }))}
                >
                  ＋ Gegner
                </button>
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={room.together} onChange={(e) => updRoom((r) => void (r.together = e.target.checked))} />
                  ⚔️ alle gleichzeitig
                </label>
              </div>
            </div>
          ) : null}

          {room.type === "treasure" ? (
            <div className="grid grid-cols-3 gap-2">
              <label className={lbl}>
                💰 Gold
                <input type="number" className={inp} value={room.treasureGold} onChange={(e) => updRoom((r) => void (r.treasureGold = Number(e.target.value) || 0))} />
              </label>
              <label className={lbl}>
                🎁 Gegenstand
                <select className={inp} value={room.treasureItem ?? ""} onChange={(e) => updRoom((r) => void (r.treasureItem = e.target.value || null))}>
                  <option value="">–</option>
                  <optgroup label="Ausrüstung">
                    {ADV_GEAR.map((g) => (
                      <option key={g.key} value={g.key}>
                        {g.icon} {g.name} {RARITY_ICON[g.rarity]}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Tränke">
                    {ADV_POTIONS.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.icon} {p.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Geschichte">
                    {ADV_ITEMS.filter((it) => it.key !== "ritterruestung").map((it) => (
                      <option key={it.key} value={it.key}>
                        {it.icon} {it.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>
              <label className={lbl}>
                🗝️ Schlüssel
                <select className={inp} value={room.givesKey ?? ""} onChange={(e) => updRoom((r) => void (r.givesKey = e.target.value || null))}>
                  <option value="">–</option>
                  {ROOM_KEYS.map((k) => (
                    <option key={k.key} value={k.key}>
                      {k.icon} {k.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : null}

          {room.type === "trap" ? (
            <div className="flex flex-wrap items-end gap-3 text-sm">
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={room.trapHeart} onChange={(e) => updRoom((r) => void (r.trapHeart = e.target.checked))} />
                −1 ❤️
              </label>
              <label className={lbl}>
                Gold weg
                <input type="number" className={inp} value={room.trapGold} onChange={(e) => updRoom((r) => void (r.trapGold = Number(e.target.value) || 0))} />
              </label>
            </div>
          ) : null}

          {/* Türen */}
          <div className="space-y-1">
            <div className="text-xs font-semibold">🚪 Türen von hier</div>
            {myLinks.map((l) => {
              const other = l.from === room.id ? l.to : l.from;
              return (
                <div key={`${l.from}-${l.to}`} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">→ {rooms.list.find((r) => r.id === other)?.name ?? other}</span>
                  <select
                    className="h-8 rounded-lg border px-1 text-xs"
                    value={l.lockedBy ?? ""}
                    onChange={(e) =>
                      upd((n) => {
                        const x = n.links.find((y) => y.from === l.from && y.to === l.to);
                        if (x) x.lockedBy = e.target.value || null;
                      })
                    }
                  >
                    <option value="">offen</option>
                    {ROOM_KEYS.map((k) => (
                      <option key={k.key} value={k.key}>
                        🔒 {k.icon} {k.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="text-red-600"
                    onClick={() => upd((n) => void (n.links = n.links.filter((y) => !(y.from === l.from && y.to === l.to))))}
                  >
                    ✕
                  </button>
                </div>
              );
            })}
            <select
              className="h-8 w-full rounded-lg border px-1 text-xs"
              value=""
              onChange={(e) => {
                const to = e.target.value;
                if (to) upd((n) => void n.links.push({ from: room.id, to, lockedBy: null }));
              }}
            >
              <option value="">＋ Tür hinzufügen zu …</option>
              {rooms.list
                .filter((r) => r.id !== room.id && !myLinks.some((l) => l.from === r.id || l.to === r.id))
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.icon} {r.name}
                  </option>
                ))}
            </select>
          </div>
        </div>
      ) : null}
    </div>
  );
}
