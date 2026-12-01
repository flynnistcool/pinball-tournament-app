"use client";

// 🏰 Ortskarte (Abenteuer Schritt 11): Grundriss mit Räumen (Raster 5×3), Türen (🔒 mit Schlüssel), Held läuft
// animiert von Raum zu Raum. Darunter: Infos zum angetippten Raum + Aktionen (hineingehen, kämpfen, verlassen).

import { useState } from "react";
import FloatingWindow from "@/components/FloatingWindow";
import {
  ADV_BOT_KINDS,
  ROOM_COLS,
  ROOM_ROWS,
  advItem,
  currentEnemy,
  entryRoom,
  roomById,
  roomKeyDef,
  roomLinks,
  roomVisibility,
  type AdvPlace,
  type AdvRooms,
  type AdvWorld,
} from "@/lib/adventure";
import { elementDef, gearDef, potionDef, spellDef } from "@/lib/adventureItems";

const W = 1000;
const H = 420;
const CW = W / ROOM_COLS;
const CH = H / ROOM_ROWS;
const RW = 150;
const RH = 96;

const center = (r: { x: number; y: number }) => ({ x: r.x * CW + CW / 2, y: r.y * CH + CH / 2 });

/** 🌀 Aussehen: Stein (Ortskarte) · Zauber (Zauberpfad, lila Nebel) · gebrochen (goldenes Licht) */
export type RoomTheme = "stone" | "magic" | "broken";

/** feste Pseudo-Zufallszahlen (Sterne/Nebel sehen bei jedem Neuzeichnen gleich aus) */
const prand = (i: number) => {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** ✨ Hintergrund für Zauberpfad (lila, Nebel zieht, Sterne funkeln) bzw. gebrochen (golden, friedlich) */
function MagicBackdrop({ theme }: { theme: "magic" | "broken" }) {
  const magic = theme === "magic";
  const stars = Array.from({ length: 46 }, (_, i) => ({ x: prand(i) * W, y: prand(i + 100) * H, r: 1 + prand(i + 200) * 2.2, d: 2 + prand(i + 300) * 4 }));
  const fogs = Array.from({ length: 6 }, (_, i) => ({
    y: 40 + prand(i + 400) * (H - 80),
    rx: 220 + prand(i + 500) * 180,
    d: 26 + prand(i + 600) * 24,
    o: 0.18 + prand(i + 700) * 0.18,
  }));
  return (
    <>
      <defs>
        <radialGradient id={`mbg-${theme}`} cx="50%" cy="50%" r="75%">
          {magic ? (
            <>
              <stop offset="0%" stopColor="#4c1d95" />
              <stop offset="55%" stopColor="#2e1065" />
              <stop offset="100%" stopColor="#0b0420" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#fde68a" />
              <stop offset="45%" stopColor="#a78bfa" />
              <stop offset="100%" stopColor="#312e81" />
            </>
          )}
        </radialGradient>
        <filter id="mblur" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="28" />
        </filter>
        <filter id="mglow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>
      <rect width={W} height={H} fill={`url(#mbg-${theme})`} />
      {/* ⭐ Sterne / Funken */}
      {stars.map((st, i) => (
        <circle key={i} cx={st.x} cy={st.y} r={st.r} fill={magic ? "#e9d5ff" : "#fffbeb"}>
          <animate attributeName="opacity" values="0.15;1;0.15" dur={`${st.d}s`} repeatCount="indefinite" begin={`${prand(i + 800) * 4}s`} />
        </circle>
      ))}
      {/* 🌫️ ziehender Nebel (nur solange der Zauber wirkt) */}
      {magic
        ? fogs.map((f, i) => (
            <ellipse key={i} cx={0} cy={f.y} rx={f.rx} ry={f.rx * 0.28} fill="#c4b5fd" opacity={f.o} filter="url(#mblur)">
              <animateTransform
                attributeName="transform"
                type="translate"
                values={`${-f.rx} 0; ${W + f.rx} 0`}
                dur={`${f.d}s`}
                repeatCount="indefinite"
                begin={`-${prand(i + 900) * f.d}s`}
              />
            </ellipse>
          ))
        : null}
      {/* ☀️ gebrochen: sanfter Lichtschein in der Mitte */}
      {!magic ? (
        <circle cx={W / 2} cy={H / 2} r={260} fill="#fef3c7" opacity={0.25} filter="url(#mblur)">
          <animate attributeName="opacity" values="0.15;0.35;0.15" dur="6s" repeatCount="indefinite" />
        </circle>
      ) : null}
    </>
  );
}

/** Grundriss (auch im Editor: progress = null → alles sichtbar) */
export function RoomMap({
  rooms,
  progress,
  selectedId,
  onSelect,
  theme = "stone",
}: {
  rooms: AdvRooms;
  progress: { room: string; visited: string[]; done: string[]; keys: string[] } | null;
  selectedId: string | null;
  onSelect?: (id: string) => void;
  theme?: RoomTheme;
}) {
  const place = { rooms } as AdvPlace;
  const vis = (id: string) => (progress ? roomVisibility(place, progress as never, id) : "seen");
  const hero = progress ? rooms.list.find((r) => r.id === progress.room) : null;
  const hc = hero ? center(hero) : null;
  const magic = theme === "magic";
  const broken = theme === "broken";
  const fancy = magic || broken;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full select-none rounded-2xl" style={{ background: fancy ? "#0b0420" : "#1c1917" }}>
      <defs>
        <pattern id="stone" width="40" height="40" patternUnits="userSpaceOnUse">
          <rect width="40" height="40" fill="#1c1917" />
          <path d="M0 20 H40 M20 0 V20 M0 40 V20 M40 40 V20" stroke="#292524" strokeWidth="2" />
        </pattern>
      </defs>
      {fancy ? <MagicBackdrop theme={magic ? "magic" : "broken"} /> : <rect width={W} height={H} fill="url(#stone)" />}
      {rooms.links.map((l) => {
        const a = rooms.list.find((r) => r.id === l.from);
        const b = rooms.list.find((r) => r.id === l.to);
        if (!a || !b || vis(a.id) === "hidden" || vis(b.id) === "hidden") return null;
        const pa = center(a);
        const pb = center(b);
        const open = !l.lockedBy || (progress?.keys ?? []).includes(l.lockedBy);
        if (fancy) {
          // ✨ leuchtende Energie-Wege (Zauber: lila, fließend · gebrochen: golden, ruhig)
          const glow = magic ? "#a855f7" : "#fbbf24";
          const core = magic ? "#f5d0fe" : "#fffbeb";
          return (
            <g key={`${l.from}-${l.to}`} style={{ pointerEvents: "none" }}>
              <line x1={pa.x} y1={pa.y} x2={pb.x} y2={pb.y} stroke={glow} strokeWidth={22} strokeLinecap="round" opacity={0.45} filter="url(#mglow)">
                {magic ? <animate attributeName="opacity" values="0.25;0.6;0.25" dur="2.4s" repeatCount="indefinite" /> : null}
              </line>
              <line
                x1={pa.x}
                y1={pa.y}
                x2={pb.x}
                y2={pb.y}
                stroke={core}
                strokeWidth={4}
                strokeLinecap="round"
                strokeDasharray={magic ? "14 18" : undefined}
                opacity={0.9}
              >
                {magic ? <animate attributeName="stroke-dashoffset" values="64;0" dur="1.2s" repeatCount="indefinite" /> : null}
              </line>
            </g>
          );
        }
        return (
          <g key={`${l.from}-${l.to}`}>
            <line x1={pa.x} y1={pa.y} x2={pb.x} y2={pb.y} stroke={l.lockedBy ? (open ? "#a3e635" : "#ef4444") : "#a8a29e"} strokeWidth={10} strokeLinecap="round" opacity={0.55} />
            {l.lockedBy ? (
              <text x={(pa.x + pb.x) / 2} y={(pa.y + pb.y) / 2} textAnchor="middle" dominantBaseline="central" fontSize={30}>
                {open ? "🔓" : "🔒"}
              </text>
            ) : null}
          </g>
        );
      })}
      {rooms.list.map((r) => {
        const v = vis(r.id);
        if (v === "hidden") return null;
        const c = center(r);
        const fog = v === "fog";
        const done = !!progress?.done.includes(r.id);
        const sel = r.id === selectedId;
        const color = r.type === "boss" ? "#a855f7" : r.type === "fight" ? "#ef4444" : r.type === "treasure" ? "#f59e0b" : r.type === "trap" ? "#78716c" : "#a8a29e";
        // 🌀 Zauber: dunkle Runen-Steine (unbekannt = im Nebel) · gebrochen: helle Steine mit Goldrand
        const fill = fancy ? (broken ? "#4338ca" : fog ? "#2e1065" : "#3b0764") : fog ? "#292524" : "#44403c";
        const stroke = sel ? "#fde68a" : fancy ? (broken ? "#fbbf24" : r.type === "boss" ? "#f0abfc" : "#c084fc") : color;
        return (
          <g key={r.id} style={{ cursor: "pointer" }} onPointerDown={() => onSelect?.(r.id)}>
            {fancy && r.type === "boss" && !fog ? (
              // 👑 Zauberkreis um den Wächter
              <circle cx={c.x} cy={c.y} r={RW * 0.62} fill="none" stroke={broken ? "#fbbf24" : "#f0abfc"} strokeWidth={3} strokeDasharray="6 10" opacity={0.8}>
                <animateTransform attributeName="transform" type="rotate" from={`0 ${c.x} ${c.y}`} to={`360 ${c.x} ${c.y}`} dur="18s" repeatCount="indefinite" />
              </circle>
            ) : null}
            <rect
              x={c.x - RW / 2}
              y={c.y - RH / 2}
              width={RW}
              height={RH}
              rx={14}
              fill={fill}
              stroke={stroke}
              strokeWidth={sel ? 6 : 4}
              opacity={fog ? 0.7 : 1}
            />
            {magic && fog ? (
              // 🌫️ dichter Nebel über unbekannten Räumen
              <ellipse cx={c.x} cy={c.y} rx={RW * 0.7} ry={RH * 0.75} fill="#c4b5fd" opacity={0.35} filter="url(#mblur)">
                <animate attributeName="opacity" values="0.25;0.45;0.25" dur="3.5s" repeatCount="indefinite" />
              </ellipse>
            ) : null}
            <text x={c.x} y={c.y - 12} textAnchor="middle" dominantBaseline="central" fontSize={34} opacity={fog ? 0.5 : 1}>
              {fog ? "❔" : r.icon}
            </text>
            {!fog ? (
              <text x={c.x} y={c.y + 28} textAnchor="middle" fontSize={17} fontWeight={600} fill="#fafaf9">
                {r.name}
              </text>
            ) : null}
            {done && r.type !== "entry" ? (
              <text x={c.x + RW / 2 - 14} y={c.y - RH / 2 + 18} textAnchor="middle" fontSize={20}>
                ✅
              </text>
            ) : null}
          </g>
        );
      })}
      {hc ? (
        // 🦸 Held – gleitet zum neuen Raum (CSS-Übergang)
        <g style={{ transform: `translate(${hc.x}px, ${hc.y - RH / 2 - 14}px)`, transition: "transform 1.6s ease-in-out", pointerEvents: "none" }}>
          <text textAnchor="middle" fontSize={34}>
            🦸
          </text>
        </g>
      ) : null}
    </svg>
  );
}

const kindOf = (k: string) => ADV_BOT_KINDS.find((x) => x.kind === k);

export default function AdventureRooms({
  place,
  world,
  disabled,
  fightRunning,
  onAction,
}: {
  place: AdvPlace;
  world: AdvWorld;
  disabled?: boolean;
  fightRunning?: boolean;
  onAction: (action: string, target?: string, extra?: Record<string, unknown>) => unknown;
}) {
  const [sel, setSel] = useState<string | null>(null);
  const rooms = place.rooms;
  const prog = world.rooms?.[place.id];
  if (!rooms || !prog) return null;
  const here = roomById(place, prog.room);
  const selRoom = roomById(place, sel && roomVisibility(place, prog, sel) !== "hidden" ? sel : prog.room);
  const isHere = selRoom?.id === prog.room;
  const link = selRoom && !isHere ? roomLinks(place, prog.room).find((l) => l.from === selRoom.id || l.to === selRoom.id) : null;
  const locked = !!link?.lockedBy && !prog.keys.includes(link.lockedBy);
  const enemy = currentEnemy(place, world);
  const guard = enemy && selRoom && !isHere && !prog.visited.includes(selRoom.id);
  const atEntry = here?.id === entryRoom(place)?.id;
  const selVis = selRoom ? roomVisibility(place, prog, selRoom.id) : "hidden";
  const off = disabled || fightRunning;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className={"font-bold " + (place.magic ? "text-violet-800" : "")}>{place.magic ? `🌀 ${place.name} – Zauberpfad` : `🏰 ${place.name} – Ortskarte`}</span>
        {prog.keys.map((k) => (
          <span key={k} className="rounded-full border bg-white px-2 py-0.5 text-xs">
            {roomKeyDef(k)?.icon} {roomKeyDef(k)?.name}
          </span>
        ))}
        <span className="text-xs text-neutral-500">In der Ortskarte wird nicht gespeichert.</span>
      </div>
      <RoomMap rooms={rooms} progress={prog} selectedId={selRoom?.id ?? null} onSelect={setSel} theme={place.magic ? "magic" : "stone"} />

      {/* 📍 Raum-Info: breiter Bildschirm → schwebendes Fenster (gleiche Stelle wie die Ortsinfo auf der Karte) */}
      {(() => {
        const roomInfo = (
          <>
        {!selRoom ? null : selVis === "fog" ? (
          <div className="text-lg font-bold">❔ Unbekannter Raum</div>
        ) : (
          <>
            <div className="text-lg font-bold">
              {selRoom.icon} {selRoom.name}
              {isHere ? <span className="ml-2 text-xs font-semibold text-indigo-600">🦸 du bist hier</span> : null}
              {prog.done.includes(selRoom.id) && selRoom.type !== "entry" ? <span className="ml-2 text-xs text-emerald-700">✅ geschafft</span> : null}
            </div>
            {selRoom.text ? <div className="text-sm text-neutral-600">{selRoom.text}</div> : null}
            {selRoom.enemies.length ? (
              <div className="space-y-1">
                {selRoom.together && selRoom.enemies.length > 1 ? (
                  <div className="text-xs font-semibold text-red-700">⚔️ Alle gleichzeitig – ein Matchplay-Match.</div>
                ) : null}
                {selRoom.enemies.map((e, i) => {
                  const done = prog.done.includes(selRoom.id) || i < (prog.defeated[selRoom.id] ?? 0);
                  const k = kindOf(e.kind);
                  return (
                    <div key={i} className={"flex items-center gap-2 text-sm " + (done ? "text-neutral-400 line-through" : "")}>
                      <span className="text-lg">{e.icon}</span>
                      <b>{e.name}</b>
                      <span className="text-xs text-neutral-500">
                        {k?.icon} {k?.label} · Elo {e.elo}
                        {e.element ? ` · ${elementDef(e.element)?.icon} ${elementDef(e.element)?.name}` : ""}
                        {e.bossPct ? ` · 👑 +${e.bossPct} %` : ""}
                        {e.spell ? ` · 🔮 ${spellDef(e.spell)?.name}` : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : null}
            {selRoom.type === "treasure" && !prog.done.includes(selRoom.id) ? <div className="text-xs text-amber-800">💰 Hier steht eine Truhe.</div> : null}
            {selRoom.type === "treasure" && prog.done.includes(selRoom.id) && (selRoom.treasureGold || selRoom.treasureItem || selRoom.givesKey) ? (
              <div className="text-xs text-neutral-500">
                Leer geräumt:{" "}
                {[
                  selRoom.treasureGold ? `💰 ${selRoom.treasureGold}` : "",
                  selRoom.treasureItem ? (gearDef(selRoom.treasureItem)?.name ?? potionDef(selRoom.treasureItem)?.name ?? advItem(selRoom.treasureItem)?.name ?? "") : "",
                  selRoom.givesKey ? `${roomKeyDef(selRoom.givesKey)?.icon} ${roomKeyDef(selRoom.givesKey)?.name}` : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            ) : null}
          </>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          {isHere && enemy ? (
            <button
              type="button"
              disabled={off}
              onClick={() => onAction("fight")}
              className="rounded-xl bg-red-600 px-3 py-2 text-sm font-bold text-white shadow disabled:opacity-40"
            >
              ⚔️ Kämpfen gegen {enemy.enemy.name}
            </button>
          ) : null}
          {!isHere && link ? (
            <button
              type="button"
              disabled={off || locked || !!guard}
              onClick={() => Promise.resolve(onAction("room", selRoom?.id)).then(() => setSel(null))}
              className="rounded-xl bg-indigo-600 px-3 py-2 text-sm font-bold text-white shadow disabled:opacity-40"
            >
              ➡️ Hineingehen
            </button>
          ) : null}
          {!isHere && !link && selRoom ? <div className="text-xs text-neutral-500">Von hier führt keine Tür dorthin.</div> : null}
          {/* 🌀 Zauberpfad: überall umkehren – der Pfad löst sich auf */}
          {place.magic && isHere && !world.cleared.includes(place.id) ? (
            <button
              type="button"
              disabled={off}
              onClick={() => {
                if (confirm("🌀 Umkehren? Der Zauberpfad löst sich auf – beim nächsten Betreten sieht er anders aus. Gold und Erfahrung von unterwegs behältst du."))
                  onAction("leaveRooms");
              }}
              className="rounded-xl bg-violet-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40"
            >
              🌀 Umkehren (Pfad löst sich auf)
            </button>
          ) : atEntry && isHere ? (
            place.noRetreat && !world.cleared.includes(place.id) ? (
              <button
                type="button"
                disabled={off || !world.potions.includes("fluchttrank")}
                onClick={() => {
                  if (confirm("🏃 Mit dem Fluchttrank fliehen?")) onAction("leaveRooms", undefined, { flee: true });
                }}
                className="rounded-xl bg-amber-600 px-3 py-2 text-sm font-bold text-white shadow disabled:opacity-40"
              >
                🏃 Fliehen {world.potions.includes("fluchttrank") ? "" : "(kein Fluchttrank)"}
              </button>
            ) : (
              <button
                type="button"
                disabled={off}
                onClick={() => onAction("leaveRooms")}
                className="rounded-xl bg-neutral-800 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40"
              >
                🚪 Ortskarte verlassen
              </button>
            )
          ) : null}
        </div>
        {locked && link?.lockedBy ? (
          <div className="text-xs font-semibold text-red-700">
            🔒 Verschlossen – du brauchst den {roomKeyDef(link.lockedBy)?.icon} {roomKeyDef(link.lockedBy)?.name}.
          </div>
        ) : null}
        {guard ? <div className="text-xs font-semibold text-red-700">🚧 {enemy?.enemy.name} versperrt den Weg – erst besiegen oder zurückgehen.</div> : null}
        {place.noRetreat && !world.cleared.includes(place.id) ? <div className="text-[11px] text-red-700">🚪 Kein Rückzug – raus erst nach dem Boss-Raum.</div> : null}
          </>
        );
        const winTitle = !selRoom ? `🏰 ${place.name}` : selVis === "fog" ? "❔ Unbekannter Raum" : `${selRoom.icon} ${selRoom.name}`;
        return (
          <FloatingWindow
            storageKey="pb_advPlaceWin"
            title={winTitle}
            restoreLabel="📍 Raum"
            fallback={<div className="space-y-2 rounded-xl border bg-white p-3">{roomInfo}</div>}
          >
            <div className="space-y-2">{roomInfo}</div>
          </FloatingWindow>
        );
      })()}
    </div>
  );
}
