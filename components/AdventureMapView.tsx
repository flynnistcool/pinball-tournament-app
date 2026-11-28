"use client";

// 🗺️ Abenteuer-Karte (SVG, Nacht-Optik) – im Spiel (mit Nebel, Held-Figur) und im Admin-Editor (alles sichtbar,
// Orte ziehbar). Koordinaten 0..MAP_W / 0..MAP_H (lib/adventure.ts).

import { useRef } from "react";
import { MAP_H, MAP_W, canEnter, currentEnemy, neighbors, visibility, type AdvMapData, type AdvWorld } from "@/lib/adventure";

const DANGER_COLOR = { safe: "#6ee7b7", normal: "#c8b98a", danger: "#f87171" } as const;

export default function AdventureMapView({
  map,
  world,
  selectedId,
  onSelect,
  edit = false,
  onMove,
  className,
}: {
  map: AdvMapData;
  /** Spielstand (null = Editor: alles sichtbar) */
  world: AdvWorld | null;
  selectedId: string | null;
  onSelect?: (id: string) => void;
  /** Editor: Orte ziehen */
  edit?: boolean;
  onMove?: (id: string, x: number, y: number) => void;
  className?: string;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<string | null>(null);
  const byId = new Map(map.places.map((p) => [p.id, p]));
  const vis = (id: string) => (world ? visibility(map, world, id) : "seen");
  const reachable = world ? new Set(neighbors(map, world.place)) : new Set<string>();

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

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${MAP_W} ${MAP_H}`}
      className={"w-full select-none rounded-2xl " + (className ?? "")}
      style={{ touchAction: edit ? "none" : "manipulation", background: "#0f1a2b" }}
      onPointerMove={(e) => {
        if (!edit || !dragRef.current) return;
        const p = toMap(e);
        if (p) onMove?.(dragRef.current, p.x, p.y);
      }}
      onPointerUp={() => {
        dragRef.current = null;
      }}
      onPointerLeave={() => {
        dragRef.current = null;
      }}
    >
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

      {/* Wege */}
      {map.paths.map((q) => {
        const a = byId.get(q.from);
        const b = byId.get(q.to);
        if (!a || !b) return null;
        const va = vis(a.id);
        const vb = vis(b.id);
        if (va === "hidden" || vb === "hidden") return null;
        const foggy = va === "fog" || vb === "fog";
        const mx = (a.x + b.x) / 2 + (a.y - b.y) * 0.12;
        const my = (a.y + b.y) / 2 + (b.x - a.x) * 0.12;
        return (
          <path
            key={`${q.from}-${q.to}`}
            d={`M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`}
            fill="none"
            stroke={edit ? DANGER_COLOR[q.danger] : "#c8b98a"}
            strokeWidth={3}
            strokeLinecap="round"
            strokeDasharray="10 8"
            opacity={foggy ? 0.3 : 0.75}
          />
        );
      })}

      {/* Orte */}
      {map.places.map((p) => {
        const v = vis(p.id);
        if (v === "hidden") return null;
        const fog = v === "fog";
        const sel = p.id === selectedId;
        const here = world?.place === p.id;
        const locked = world ? !canEnter(p, world).ok : false;
        const cleared = world ? p.enemies.length > 0 && !currentEnemy(p, world) && p.repeat === "once" : false;
        const canGo = world ? reachable.has(p.id) : false;
        const ring = p.type === "boss" ? "#c084fc" : p.type === "fight" ? "#f87171" : p.save ? "#60a5fa" : "#c8b98a";
        return (
          <g
            key={p.id}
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
            {here ? (
              <g transform="translate(0 -46)">
                <text textAnchor="middle" fontSize={30}>
                  🦸
                  <animateTransform attributeName="transform" type="translate" values="0 0; 0 -6; 0 0" dur="1.4s" repeatCount="indefinite" />
                </text>
              </g>
            ) : null}
            {edit && map.start === p.id ? (
              <text x={-34} y={-20} fontSize={16}>
                🚩
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}
