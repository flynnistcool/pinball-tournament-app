"use client";

// 🏞️ Landschaft unter der Abenteuer-Karte (Wald, Berge, Fluss, See, Wiese, Sumpf, Wüste) – nur Optik.
// Zwei Teile: <TerrainShapes> (unter den Wegen) und <TerrainHandles> (Admin: Griffe zum Ziehen, über allem).

import { seededRandom, smoothPath, terrainKindDef, type AdvTerrain } from "@/lib/adventureTerrain";

function Forest({ t }: { t: AdvTerrain }) {
  const rnd = seededRandom(t.id);
  const rx = t.size;
  const ry = t.size * 0.72;
  const trees = Array.from({ length: Math.round(t.size / 7) }, () => {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 0.82;
    return { x: t.x + Math.cos(a) * rx * r, y: t.y + Math.sin(a) * ry * r, h: 14 + rnd() * 12, dark: rnd() < 0.4 };
  }).sort((a, b) => a.y - b.y);
  return (
    <g>
      <ellipse cx={t.x} cy={t.y} rx={rx} ry={ry} fill="#1d4a30" opacity={0.7} />
      <ellipse cx={t.x - rx * 0.15} cy={t.y - ry * 0.1} rx={rx * 0.6} ry={ry * 0.55} fill="#2a5e3c" opacity={0.45} />
      {trees.map((p, i) => (
        <g key={i} opacity={0.85}>
          <rect x={p.x - 1.5} y={p.y - 2} width={3} height={5} fill="#3f2a17" />
          <polygon points={`${p.x},${p.y - p.h} ${p.x - p.h * 0.42},${p.y} ${p.x + p.h * 0.42},${p.y}`} fill={p.dark ? "#14532d" : "#1f6b3a"} />
        </g>
      ))}
    </g>
  );
}

function Mountains({ t }: { t: AdvTerrain }) {
  const rnd = seededRandom(t.id);
  const n = 3 + Math.floor(t.size / 60);
  const base = t.y + t.size * 0.35;
  const peaks = Array.from({ length: n }, (_, i) => {
    const x = t.x - t.size + ((i + 0.5) / n) * 2 * t.size + (rnd() - 0.5) * (t.size / n);
    const h = t.size * (0.55 + rnd() * 0.55) * (i === Math.floor(n / 2) ? 1.15 : 1);
    const w = h * (0.75 + rnd() * 0.3);
    return { x, h, w, back: rnd() < 0.5 };
  }).sort((a, b) => Number(b.back) - Number(a.back) || a.h - b.h);
  return (
    <g>
      {peaks.map((p, i) => {
        const top = base - p.h;
        const snow = 0.24;
        return (
          <g key={i} opacity={p.back ? 0.75 : 0.95}>
            <polygon points={`${p.x},${top} ${p.x - p.w},${base} ${p.x + p.w},${base}`} fill="#3a4258" />
            <polygon points={`${p.x},${top} ${p.x + p.w},${base} ${p.x + p.w * 0.15},${base}`} fill="#2c3346" />
            <polygon
              points={`${p.x},${top} ${p.x - p.w * snow},${top + p.h * snow} ${p.x - p.w * snow * 0.3},${top + p.h * snow * 0.8} ${p.x + p.w * snow * 0.2},${top + p.h * snow} ${p.x + p.w * snow},${top + p.h * snow}`}
              fill="#e2e8f0"
              opacity={0.8}
            />
          </g>
        );
      })}
    </g>
  );
}

function Lake({ t }: { t: AdvTerrain }) {
  const rnd = seededRandom(t.id);
  const rx = t.size;
  const ry = t.size * 0.62;
  return (
    <g>
      <ellipse cx={t.x} cy={t.y} rx={rx} ry={ry} fill="#1b4a6b" opacity={0.85} />
      <ellipse cx={t.x} cy={t.y} rx={rx * 0.62} ry={ry * 0.58} fill="#23608a" opacity={0.6} />
      {Array.from({ length: Math.round(t.size / 25) }, (_, i) => {
        const x = t.x + (rnd() - 0.5) * rx * 1.2;
        const y = t.y + (rnd() - 0.5) * ry * 1.1;
        return <path key={i} d={`M ${x - 10} ${y} q 5 -4 10 0 q 5 4 10 0`} fill="none" stroke="#7dd3fc" strokeWidth={1.5} opacity={0.3} />;
      })}
    </g>
  );
}

function Meadow({ t }: { t: AdvTerrain }) {
  const rnd = seededRandom(t.id);
  const rx = t.size;
  const ry = t.size * 0.6;
  return (
    <g>
      <ellipse cx={t.x} cy={t.y} rx={rx} ry={ry} fill="#3f6b2f" opacity={0.35} />
      {Array.from({ length: Math.round(t.size / 6) }, (_, i) => {
        const a = rnd() * Math.PI * 2;
        const r = Math.sqrt(rnd()) * 0.85;
        const x = t.x + Math.cos(a) * rx * r;
        const y = t.y + Math.sin(a) * ry * r;
        return <path key={i} d={`M ${x - 3} ${y - 5} L ${x} ${y} L ${x + 3} ${y - 5}`} fill="none" stroke="#a3e635" strokeWidth={1.2} opacity={0.35} />;
      })}
    </g>
  );
}

function Swamp({ t }: { t: AdvTerrain }) {
  const rnd = seededRandom(t.id);
  const rx = t.size;
  const ry = t.size * 0.6;
  return (
    <g>
      <ellipse cx={t.x} cy={t.y} rx={rx} ry={ry} fill="#2d3b2b" opacity={0.75} />
      {Array.from({ length: Math.round(t.size / 12) }, (_, i) => {
        const a = rnd() * Math.PI * 2;
        const r = Math.sqrt(rnd()) * 0.8;
        const x = t.x + Math.cos(a) * rx * r;
        const y = t.y + Math.sin(a) * ry * r;
        return rnd() < 0.55 ? (
          <ellipse key={i} cx={x} cy={y} rx={6 + rnd() * 10} ry={3 + rnd() * 4} fill="#1a2a2a" opacity={0.8} />
        ) : (
          <path key={i} d={`M ${x} ${y} l -2 -12 M ${x} ${y} l 1 -14 M ${x} ${y} l 4 -10`} stroke="#6b7f4a" strokeWidth={1.3} opacity={0.6} />
        );
      })}
    </g>
  );
}

function Desert({ t }: { t: AdvTerrain }) {
  const rnd = seededRandom(t.id);
  const rx = t.size;
  const ry = t.size * 0.6;
  return (
    <g>
      <ellipse cx={t.x} cy={t.y} rx={rx} ry={ry} fill="#9a7b45" opacity={0.45} />
      {Array.from({ length: Math.round(t.size / 22) }, (_, i) => {
        const x = t.x + (rnd() - 0.5) * rx * 1.3;
        const y = t.y + (rnd() - 0.5) * ry * 1.2;
        return <path key={i} d={`M ${x - 18} ${y} q 18 -12 36 0`} fill="none" stroke="#e7c37a" strokeWidth={2} opacity={0.4} />;
      })}
    </g>
  );
}

function River({ t }: { t: AdvTerrain }) {
  const d = smoothPath(t.points);
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} stroke="#173c5c" strokeWidth={t.size + 6} opacity={0.9} />
      <path d={d} stroke="#25618f" strokeWidth={t.size} opacity={0.9} />
      <path d={d} stroke="#7dd3fc" strokeWidth={1.5} strokeDasharray="6 14" opacity={0.35} />
    </g>
  );
}

const SHAPES = { forest: Forest, mountains: Mountains, lake: Lake, meadow: Meadow, swamp: Swamp, desert: Desert, river: River } as const;

/** 🏞️ Gelände zeichnen (unter Wegen und Orten, ohne Klicks) – Wiesen/Seen zuerst, Berge zuletzt */
export function TerrainShapes({ terrain }: { terrain: AdvTerrain[] }) {
  const order = { meadow: 0, desert: 0, swamp: 1, lake: 2, river: 3, forest: 4, mountains: 5 } as const;
  const list = [...terrain].sort((a, b) => order[a.kind] - order[b.kind]);
  return (
    <g style={{ pointerEvents: "none" }}>
      {list.map((t) => {
        const S = SHAPES[t.kind];
        return <S key={t.id} t={t} />;
      })}
    </g>
  );
}

/** Admin: Griffe zum Verschieben (Mitte bzw. Fluss-Punkte) */
export function TerrainHandles({
  terrain,
  selectedId,
  onGrab,
}: {
  terrain: AdvTerrain[];
  selectedId: string | null;
  /** idx = −1: Mittelpunkt, sonst Fluss-Punkt */
  onGrab: (id: string, idx: number, e: React.PointerEvent) => void;
}) {
  return (
    <g>
      {terrain.map((t) => {
        const sel = t.id === selectedId;
        const icon = terrainKindDef(t.kind).icon;
        const stroke = sel ? "#f59e0b" : "#475569";
        if (t.kind === "river") {
          return (
            <g key={t.id}>
              {sel ? <path d={smoothPath(t.points)} fill="none" stroke="#f59e0b" strokeWidth={2} strokeDasharray="4 4" /> : null}
              {t.points.map((p, i) => (
                <g key={i} transform={`translate(${p.x} ${p.y})`} style={{ cursor: "grab" }} onPointerDown={(e) => onGrab(t.id, i, e)}>
                  <circle r={i === 0 ? 14 : 10} fill="#f8fafc" opacity={0.9} stroke={stroke} strokeWidth={sel ? 3 : 2} />
                  <text textAnchor="middle" dominantBaseline="central" fontSize={i === 0 ? 14 : 10} fontWeight={700} fill="#0f172a">
                    {i === 0 ? icon : i + 1}
                  </text>
                </g>
              ))}
            </g>
          );
        }
        return (
          <g key={t.id} transform={`translate(${t.x} ${t.y})`} style={{ cursor: "grab" }} onPointerDown={(e) => onGrab(t.id, -1, e)}>
            {sel ? <circle r={t.size} fill="none" stroke="#f59e0b" strokeWidth={2} strokeDasharray="6 6" /> : null}
            <circle r={16} fill="#f8fafc" opacity={0.9} stroke={stroke} strokeWidth={sel ? 3 : 2} />
            <text textAnchor="middle" dominantBaseline="central" fontSize={16}>
              {icon}
            </text>
          </g>
        );
      })}
    </g>
  );
}
