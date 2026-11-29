"use client";

// 🗺️ Abenteuer-Karte (SVG, Nacht-Optik) – im Spiel (mit Nebel, Held-Figur) und im Admin-Editor (alles sichtbar,
// Orte ziehbar). Koordinaten 0..MAP_W / 0..MAP_H (lib/adventure.ts).
//
// 🚶 Laufen (Nutzer 2026-11-28): Wechselt world.place zu einem Nachbarort, läuft der Held animiert den Weg entlang.
// Bis er ankommt, bleibt der Nebel wie vorher; erst dann lichtet er sich langsam (neue Orte/Wege blenden ein).
// walkStop: unterwegs anhalten (z. B. Weg-Ereignis "Räuber" – kommt mit Schritt 10), kurz stehen, dann weiter.

import { useEffect, useRef, useState } from "react";
import { MAP_H, MAP_W, canEnter, currentEnemy, enemiesOf, hasPortal, neighbors, visibility, type AdvMapData, type AdvWorld } from "@/lib/adventure";
import { EVENT_INFO } from "@/lib/adventureEvents";
import { TerrainHandles, TerrainShapes } from "@/components/AdventureTerrainLayer";

const DANGER_COLOR = { safe: "#6ee7b7", normal: "#c8b98a", danger: "#f87171" } as const;
/** Lauftempo in Kartenpunkten je Sekunde (Karte ist 1000 breit) */
const WALK_SPEED = 90;
const WALK_MIN_MS = 2500;
const WALK_MAX_MS = 6000;

export type WalkStop = { at: number; ms: number; icon: string; label: string };

/** 👥 Figuren der Helden (je Held eine; allein nur 🦸) */
export const HERO_FIGURES = ["🦸", "🧙", "🧝", "🥷"] as const;

/** Heldenfiguren nebeneinander (Gruppe) – Mitte = Position des Helden */
function HeroFigures({ count, size = 30 }: { count: number; size?: number }) {
  const n = Math.max(1, Math.min(HERO_FIGURES.length, count));
  const fs = n > 1 ? Math.round(size * 0.85) : size;
  const gap = fs * 0.85;
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <text key={i} x={(i - (n - 1) / 2) * gap} textAnchor="middle" fontSize={fs}>
          {HERO_FIGURES[i]}
        </text>
      ))}
    </>
  );
}

/** Laufen auf dem Weg from → to, von Stelle tStart bis tEnd (0..1) – unterwegs-Halt: bis "at", danach ab "at" weiter */
type Walk = {
  from: string;
  to: string;
  t0: number;
  dur: number;
  prev: AdvWorld;
  stop: WalkStop | null;
  tStart: number;
  tEnd: number;
  /** 🧭 Abkürzung: Start mitten auf dem Weg, dann auf einem unsichtbaren Pfad direkt zum Ziel */
  start?: { x: number; y: number } | null;
};

function curve(a: { x: number; y: number }, b: { x: number; y: number }) {
  return { mx: (a.x + b.x) / 2 + (a.y - b.y) * 0.12, my: (a.y + b.y) / 2 + (b.x - a.x) * 0.12 };
}

// 🛤️ Weg-Ereignis: Held hält immer auf halber Strecke (auch bei älteren Spielständen mit anderer gespeicherter Stelle)
const TRAVEL_AT = 0.5;

function pointOn(a: { x: number; y: number }, b: { x: number; y: number }, t: number) {
  const { mx, my } = curve(a, b);
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * mx + t * t * b.x, y: u * u * a.y + 2 * u * t * my + t * t * b.y };
}

export default function AdventureMapView({
  map,
  world,
  selectedId,
  onSelect,
  edit = false,
  onMove,
  walkStop = null,
  onWalkChange,
  className,
  heroCount = 1,
  terrainEdit = false,
  selectedTerrain = null,
  onSelectTerrain,
  onMoveTerrain,
}: {
  map: AdvMapData;
  /** Spielstand (null = Editor: alles sichtbar) */
  world: AdvWorld | null;
  selectedId: string | null;
  onSelect?: (id: string) => void;
  /** Editor: Orte ziehen */
  edit?: boolean;
  onMove?: (id: string, x: number, y: number) => void;
  /** beim nächsten Laufen unterwegs anhalten (Weg-Ereignis) */
  walkStop?: WalkStop | null;
  /** true während der Held läuft (Panel sperrt so lange die Knöpfe) */
  onWalkChange?: (walking: boolean) => void;
  className?: string;
  /** 👥 so viele Heldenfiguren laufen gemeinsam (Gruppe) */
  heroCount?: number;
  /** 🏞️ Admin: Landschaft bearbeiten (Griffe zeigen, ziehen) */
  terrainEdit?: boolean;
  selectedTerrain?: string | null;
  onSelectTerrain?: (id: string) => void;
  /** idx = −1: Mittelpunkt, sonst Fluss-Punkt */
  onMoveTerrain?: (id: string, idx: number, x: number, y: number) => void;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<string | null>(null);
  const byId = new Map(map.places.map((p) => [p.id, p]));

  // 🚶 Laufen erkennen: Ort hat sich zu einem Nachbarort geändert
  const [walk, setWalk] = useState<Walk | null>(null);
  // 🌫️ nach der Ankunft neu sichtbar gewordene Orte/Wege (nur DIE blenden langsam ein)
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const worldRef = useRef<AdvWorld | null>(world);
  worldRef.current = world;
  const [now, setNow] = useState(0);
  const prevRef = useRef<AdvWorld | null>(null);
  const stopRef = useRef<WalkStop | null>(walkStop);
  stopRef.current = walkStop;
  const travelKey = world?.travel ? `${world.travel.from}>${world.travel.to}@${world.travel.at}` : "";
  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = world;
    if (!world || !prev) return;
    let seg: { from: string; to: string; tStart: number; tEnd: number; start?: { x: number; y: number } | null } | null = null;
    if (!prev.travel && world.travel && world.travel.from === prev.place) {
      // 🛤️ los, aber unterwegs passiert etwas: nur bis zur Stelle des Ereignisses laufen
      seg = { from: world.travel.from, to: world.travel.to, tStart: 0, tEnd: TRAVEL_AT };
    } else if (prev.travel && !world.travel && world.place === prev.travel.to) {
      // Ereignis geklärt: von der Stelle weiter bis zum Ziel
      seg = { from: prev.travel.from, to: prev.travel.to, tStart: TRAVEL_AT, tEnd: 1 };
    } else if (prev.travel && !world.travel && world.place !== prev.travel.to && prev.travel.event?.kind === "shortcut") {
      // 🧭 Abkürzung genommen: von der Stelle auf dem Weg über einen unsichtbaren Pfad zum versteckten Ort
      const pa = byId.get(prev.travel.from);
      const pb = byId.get(prev.travel.to);
      if (pa && pb) seg = { from: prev.travel.from, to: world.place, tStart: 0, tEnd: 1, start: pointOn(pa, pb, TRAVEL_AT) };
    } else if (!prev.travel && !world.travel && prev.place !== world.place && neighbors(map, prev.place).includes(world.place)) {
      seg = { from: prev.place, to: world.place, tStart: 0, tEnd: 1 };
    }
    if (!seg) return; // z. B. Game Over → Sprung zum Speicherpunkt
    const a = seg.start ?? byId.get(seg.from);
    const b = byId.get(seg.to);
    if (!a || !b) return;
    const dist = Math.hypot(b.x - a.x, b.y - a.y) * 1.08 * (seg.tEnd - seg.tStart);
    const dur = Math.max(WALK_MIN_MS * (seg.tEnd - seg.tStart), Math.min(WALK_MAX_MS, (dist / WALK_SPEED) * 1000));
    const t0 = performance.now();
    setWalk({ ...seg, t0, dur, prev, stop: !seg.start && seg.tStart === 0 && seg.tEnd === 1 ? stopRef.current : null });
    setNow(t0);
    onWalkChange?.(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world?.place, travelKey]);
  useEffect(() => {
    if (!walk) return;
    let raf = 0;
    const total = walk.dur + (walk.stop?.ms ?? 0);
    const step = () => {
      const t = performance.now();
      setNow(t);
      if (t - walk.t0 >= total) {
        // was ist jetzt sichtbar, war es vorher nicht (oder nur im Nebel)?
        const cur = worldRef.current;
        if (cur) {
          const next = new Set<string>();
          for (const pl of map.places) {
            if (visibility(map, walk.prev, pl.id) !== visibility(map, cur, pl.id)) next.add("p:" + pl.id);
          }
          for (const q of map.paths) {
            const before = [visibility(map, walk.prev, q.from), visibility(map, walk.prev, q.to)];
            const after = [visibility(map, cur, q.from), visibility(map, cur, q.to)];
            if (before.join() !== after.join()) next.add("w:" + q.from + "-" + q.to);
          }
          setRevealed(next);
        }
        setWalk(null);
        onWalkChange?.(false);
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walk]);

  // während des Laufens: Nebel + Erreichbarkeit wie vor dem Losgehen
  // (auch im allerersten Bild nach dem Ortswechsel, bevor die Animation startet – sonst blitzt das Ziel kurz auf)
  const pendingPrev =
    !walk &&
    world &&
    prevRef.current &&
    ((prevRef.current.place !== world.place && neighbors(map, prevRef.current.place).includes(world.place)) ||
      (!prevRef.current.travel && !!world.travel))
      ? prevRef.current
      : null;
  const shown = walk ? walk.prev : pendingPrev ?? world;
  const vis = (id: string) => (shown ? visibility(map, shown, id) : "seen");
  const reachable = shown && !walk ? new Set(neighbors(map, shown.place)) : new Set<string>();

  // Position des laufenden Helden (mit Halt unterwegs)
  let walker: { x: number; y: number; bob: number; lift: number; stopped: WalkStop | null } | null = null;
  // Höhe über dem Weg: am Ort 46 (steht über dem Kreis, wie der stehende Held), in der Wegmitte auf dem Weg
  // → sonst wirkt er unterwegs viel weiter vorne, als er ist
  const liftAt = (tt: number) => 46 - 38 * Math.sin(Math.PI * Math.max(0, Math.min(1, tt)));
  if (walk) {
    const a = walk.start ?? byId.get(walk.from);
    const b = byId.get(walk.to);
    if (a && b) {
      const el = Math.max(0, now - walk.t0);
      const stop = walk.stop;
      const at = stop ? Math.max(0.1, Math.min(0.9, stop.at)) : 1;
      const firstPart = walk.dur * at;
      let t: number;
      let stopped: WalkStop | null = null;
      if (!stop || el < firstPart) t = el / walk.dur;
      else if (el < firstPart + stop.ms) {
        t = at;
        stopped = stop;
      } else t = (el - stop.ms) / walk.dur;
      t = Math.max(0, Math.min(1, t));
      const tt = walk.tStart + (walk.tEnd - walk.tStart) * t;
      const p = pointOn(a, b, tt);
      // 🧭 Abkürzung: startet auf dem Weg (niedrig) und steht am Ende über dem Ort
      const lift = walk.start ? liftAt(TRAVEL_AT) + (46 - liftAt(TRAVEL_AT)) * tt : liftAt(tt);
      walker = { x: p.x, y: p.y, bob: stopped ? 0 : Math.abs(Math.sin(el / 180)) * 4, lift, stopped };
    }
  } else if (shown?.travel) {
    // 🛤️ steht unterwegs (Ereignis offen) – Schild darüber
    const a = byId.get(shown.travel.from);
    const b = byId.get(shown.travel.to);
    if (a && b) {
      const p = pointOn(a, b, TRAVEL_AT);
      const info = EVENT_INFO[shown.travel.event.kind];
      walker = { x: p.x, y: p.y, bob: 0, lift: liftAt(TRAVEL_AT), stopped: { at: TRAVEL_AT, ms: 0, icon: info.icon, label: info.label } };
    }
  }

  const toMap = (e: React.PointerEvent) => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(ctm.inverse());
    return { x: Math.max(20, Math.min(MAP_W - 20, Math.round(p.x))), y: Math.max(20, Math.min(MAP_H - 20, Math.round(p.y))) };
  };

  // nur neu sichtbare Orte/Wege blenden langsam ein (Klasse wird beim Ankommen gesetzt → Animation startet genau dann)
  const fade = (k: string) => (!edit && revealed.has(k) ? "adv-fade" : undefined);

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${MAP_W} ${MAP_H}`}
      className={"w-full select-none rounded-2xl " + (className ?? "")}
      style={{ touchAction: edit ? "none" : "manipulation", background: "#0f1a2b" }}
      onPointerMove={(e) => {
        if (!edit || !dragRef.current) return;
        const p = toMap(e);
        if (!p) return;
        if (dragRef.current.startsWith("t|")) {
          // 🏞️ Gelände-Griff: "t|<id>|<idx>"
          const [, tid, ti] = dragRef.current.split("|");
          onMoveTerrain?.(tid, Number(ti), p.x, p.y);
        } else onMove?.(dragRef.current, p.x, p.y);
      }}
      onPointerUp={() => {
        dragRef.current = null;
      }}
      onPointerLeave={() => {
        dragRef.current = null;
      }}
    >
      <style>{`.adv-fade{animation:advFade 5s ease-out both}@keyframes advFade{from{opacity:0}to{opacity:1}}`}</style>
      <defs>
        <radialGradient id="advGlow" cx="50%" cy="45%" r="70%">
          <stop offset="0%" stopColor="#1d3354" />
          <stop offset="100%" stopColor="#0b1422" />
        </radialGradient>
      </defs>
      <rect x="0" y="0" width={MAP_W} height={MAP_H} fill="url(#advGlow)" />
      {/* ein paar Sterne */}
      {Array.from({ length: 40 }, (_, i) => (
        <circle key={i} cx={(i * 197) % MAP_W} cy={(i * 131) % MAP_H} r={i % 3 === 0 ? 1.6 : 1} fill="#ffffff" opacity={0.25} />
      ))}
      {/* 🏞️ Landschaft (Wald, Berge, Fluss …) – immer sichtbar, unter Wegen und Orten */}
      {map.terrain?.length ? <TerrainShapes terrain={map.terrain} /> : null}

      {/* Wege */}
      {map.paths.map((q) => {
        const a = byId.get(q.from);
        const b = byId.get(q.to);
        if (!a || !b) return null;
        const va = vis(a.id);
        const vb = vis(b.id);
        if (va === "hidden" || vb === "hidden") return null;
        const foggy = va === "fog" || vb === "fog";
        const { mx, my } = curve(a, b);
        return (
          <g key={`${q.from}-${q.to}`} className={fade("w:" + q.from + "-" + q.to)}>
            <path
              d={`M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`}
              fill="none"
              stroke={edit ? DANGER_COLOR[q.danger] : "#c8b98a"}
              strokeWidth={3}
              strokeLinecap="round"
              strokeDasharray="10 8"
              opacity={foggy ? 0.3 : 0.75}
            />
          </g>
        );
      })}

      {/* Orte */}
      {map.places.map((p) => {
        const v = vis(p.id);
        if (v === "hidden") return null;
        const fog = v === "fog";
        const sel = p.id === selectedId;
        const here = !walk && !shown?.travel && shown?.place === p.id;
        const locked = shown ? !canEnter(p, shown).ok : false;
        const cleared = shown
          ? (p.rooms ? shown.cleared.includes(p.id) : enemiesOf(p, shown).length > 0 && !currentEnemy(p, shown) && p.repeat === "once")
          : false;
        const canGo = reachable.has(p.id);
        const ring = p.type === "boss" ? "#c084fc" : p.type === "fight" ? "#f87171" : p.save ? "#60a5fa" : "#c8b98a";
        return (
          <g key={p.id} className={fade("p:" + p.id)}>
            <g
              transform={`translate(${p.x} ${p.y})`}
              style={{ cursor: edit ? "grab" : "pointer" }}
              onPointerDown={(e) => {
                onSelect?.(p.id);
                if (edit) {
                  dragRef.current = p.id;
                  (e.target as Element).setPointerCapture?.(e.pointerId);
                }
              }}
            >
              {canGo && !locked ? <circle r={38} fill="none" stroke="#fde68a" strokeWidth={2} strokeDasharray="4 6" opacity={0.7} /> : null}
              <circle r={30} fill={fog ? "#1f2937" : "#172338"} stroke={sel ? "#fde68a" : ring} strokeWidth={sel ? 5 : 3} opacity={fog ? 0.75 : 1} />
              <text textAnchor="middle" dominantBaseline="central" fontSize={28} opacity={fog ? 0.45 : 1}>
                {fog ? "❔" : p.icon}
              </text>
              {!fog ? (
                <text y={50} textAnchor="middle" fontSize={17} fontWeight={600} fill="#f8fafc" stroke="#0b1422" strokeWidth={4} paintOrder="stroke">
                  {p.name}
                </text>
              ) : null}
              {locked && !fog ? (
                <text x={24} y={-22} fontSize={18}>
                  🔒
                </text>
              ) : null}
              {cleared ? (
                <text x={22} y={-20} fontSize={18}>
                  ✅
                </text>
              ) : null}
              {/* 🌀 Heimweh-Portal (weit weg von zu Hause) */}
              {!fog && !edit && hasPortal(map, p.id) ? (
                <text x={-42} y={-20} fontSize={18}>
                  🌀
                </text>
              ) : null}
              {here ? (
                <g transform="translate(0 -46)">
                  <g>
                    <HeroFigures count={heroCount} />
                    <animateTransform attributeName="transform" type="translate" values="0 0; 0 -6; 0 0" dur="1.4s" repeatCount="indefinite" />
                  </g>
                </g>
              ) : null}
              {edit && map.start === p.id ? (
                <text x={-34} y={-20} fontSize={16}>
                  🚩
                </text>
              ) : null}
            </g>
          </g>
        );
      })}

      {/* 🏞️ Admin: Griffe der Landschaft (über den Orten, nur im Landschafts-Modus) */}
      {edit && terrainEdit && map.terrain?.length ? (
        <TerrainHandles
          terrain={map.terrain}
          selectedId={selectedTerrain}
          onGrab={(id, idx, e) => {
            onSelectTerrain?.(id);
            dragRef.current = `t|${id}|${idx}`;
            (e.target as Element).setPointerCapture?.(e.pointerId);
          }}
        />
      ) : null}

      {/* 🚶 laufender Held (über allem) */}
      {walker ? (
        // an den Orten gleiche Höhe + Größe wie der stehende Held (translate 0 -46, Schrift 30) → kein Sprung am Anfang/Ende
        <g transform={`translate(${walker.x} ${walker.y - walker.lift - walker.bob})`} style={{ pointerEvents: "none" }}>
          <HeroFigures count={heroCount} />
          {walker.stopped ? (
            <g transform="translate(0 -40)">
              {(() => {
                // Breite nach Textlänge (Schrift 18 fett ≈ 11 px je Zeichen + Icon + Rand), mindestens 120
                const w = Math.max(120, Array.from(walker.stopped.label).length * 11 + 56);
                return <rect x={-w / 2} y={-24} width={w} height={34} rx={10} fill="#fde68a" stroke="#92400e" strokeWidth={2} />;
              })()}
              <text textAnchor="middle" y={0} fontSize={18} fontWeight={700} fill="#78350f">
                {walker.stopped.icon} {walker.stopped.label}
              </text>
            </g>
          ) : null}
        </g>
      ) : null}
    </svg>
  );
}
