"use client";

// 📈 Verlauf im Turnier-Rückblick: gleicher "Rennen"-Graph wie am TV (Punkte nach jeder Runde, lib/raceChart),
// aber kompakt und hell im Stil der Rückblick-Seite. Viele Runden → seitlich wischen.

import { useEffect, useMemo, useRef, useState } from "react";
import { buildRaceData } from "@/lib/raceChart";
import { solidColor } from "@/lib/playerColor";
import type { MmData } from "@/lib/myMatch";

export type RecapRacePlayer = { id: string; name: string; icon: string | null; color: string | null };

// gut unterscheidbar auf Weiß (nach Endstand vergeben)
const PALETTE = [
  "#f59e0b", // amber
  "#0ea5e9", // himmelblau
  "#ec4899", // pink
  "#10b981", // grün
  "#f97316", // orange
  "#8b5cf6", // lila
  "#14b8a6", // türkis
  "#ef4444", // rot
  "#64748b", // schiefer
  "#65a30d", // limette
  "#6366f1", // indigo
  "#ca8a04", // senf
];

function initials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

function niceStep(max: number) {
  for (const s of [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000]) if (max / s <= 4) return s;
  return Math.ceil(max / 4);
}

export default function RecapRaceChart({ data, players }: { data: MmData; players: RecapRacePlayer[] }) {
  const isRotation = String(data.tournament?.format ?? "").toLowerCase() === "rotation";
  const finished = String(data.tournament?.status ?? "") === "finished";

  const race = useMemo(
    () =>
      buildRaceData(
        players.map((p) => p.id),
        data.rounds as any,
        data.matches as any,
        data.match_players as any,
        isRotation
      ),
    [data, players, isRotation]
  );

  // Round the Pinball: jede Runde = ein Flipper → Icon (Name als Tooltip)
  const roundMachine = useMemo(() => {
    const out: Record<number, { icon: string; name: string }> = {};
    if (!isRotation) return out;
    const machineById = new Map(data.machines.map((m) => [String(m.id), m]));
    for (const r of data.rounds) {
      const no = Number(r.number ?? 0);
      if (!no || out[no]) continue;
      const m = data.matches.find((x) => String(x.round_id) === String(r.id) && x.machine_id);
      const mach = m?.machine_id ? machineById.get(String(m.machine_id)) : undefined;
      if (!mach) continue;
      const name = String(mach.name ?? "");
      out[no] = { icon: (mach.icon_emoji ?? "").trim() || initials(name), name };
    }
    return out;
  }, [data, isRotation]);

  const boxRef = useRef<HTMLDivElement | null>(null);
  const [boxW, setBoxW] = useState(320);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setBoxW(el.clientWidth || 320);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const R = race.rounds.length;

  // beim Öffnen ganz nach rechts (Endstand sichtbar) – nur einmal, danach darf man frei wischen
  const scrolledRef = useRef(false);
  useEffect(() => {
    const el = boxRef.current;
    if (!el || scrolledRef.current || el.scrollWidth <= el.clientWidth) return;
    el.scrollLeft = el.scrollWidth;
    scrolledRef.current = true;
  });

  if (!R) return null;

  // Endstand → Farbe, Platz
  const ranked = players
    .map((p) => {
      const arr = race.cumulative[p.id] ?? [0];
      return { p, arr, final: arr[arr.length - 1] ?? 0 };
    })
    .sort((a, b) => b.final - a.final || a.p.name.localeCompare(b.p.name));
  const colorOf: Record<string, string> = {};
  ranked.forEach((x, i) => (colorOf[x.p.id] = PALETTE[i % PALETTE.length]));
  const placeOf: Record<string, number> = {};
  ranked.forEach((x, i) => {
    const prev = ranked[i - 1];
    placeOf[x.p.id] = prev && prev.final === x.final ? placeOf[prev.p.id] : i + 1;
  });

  // Geometrie (klein, Handy)
  const nameW = (n: string) => Math.min(n.length, 10) * 6.2;
  const maxNameW = Math.max(24, ...players.map((p) => nameW(p.name)));
  const padL = 26;
  const padR = 14 + 18 + 4 + maxNameW + 6 + 22;
  const padT = 10;
  const padB = 28;
  const minStep = 30;
  const width = Math.max(boxW, padL + padR + R * minStep);
  const height = Math.max(200, Math.min(320, 90 + players.length * 22));
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const step = niceStep(Math.max(1, race.maxValue));
  const yMax = Math.max(step, Math.ceil(race.maxValue / step) * step);
  const ticks: number[] = [];
  for (let v = 0; v <= yMax; v += step) ticks.push(v);
  const x = (i: number) => padL + (i / R) * plotW;
  const y = (v: number) => padT + plotH - (v / yMax) * plotH;

  // Beschriftungen rechts: Überlappungen auflösen
  const GAP = 18;
  const labels = ranked.map((r) => ({ ...r, want: y(r.final), at: y(r.final) })).sort((a, b) => a.want - b.want);
  for (let i = 1; i < labels.length; i++) if (labels[i].at - labels[i - 1].at < GAP) labels[i].at = labels[i - 1].at + GAP;
  const over = labels.length ? labels[labels.length - 1].at - (padT + plotH + 6) : 0;
  if (over > 0) {
    for (const l of labels) l.at -= over;
    for (let i = labels.length - 2; i >= 0; i--) if (labels[i + 1].at - labels[i].at < GAP) labels[i].at = labels[i + 1].at - GAP;
  }

  const labelEvery = Math.max(1, Math.ceil(R / Math.max(1, Math.floor(plotW / 24))));
  const drawOrder = [...ranked].reverse();

  return (
    <div ref={boxRef} className="overflow-x-auto">
      <svg width={width} height={height} className="block select-none">
        {/* Gitter + Y-Achse */}
        {ticks.map((v) => (
          <g key={v}>
            <line x1={padL} x2={padL + plotW} y1={y(v)} y2={y(v)} stroke={v === 0 ? "#d4d4d4" : "#f1f1f1"} strokeWidth={1} />
            <text x={padL - 6} y={y(v) + 3.5} textAnchor="end" fontSize={10} fill="#a3a3a3" fontWeight={600}>
              {v}
            </text>
          </g>
        ))}

        {/* X-Achse: Flipper-Icon (Rotation) bzw. Rundennummer */}
        {race.rounds.map((rd, i) => {
          const show = (i + 1) % labelEvery === 0 || i === R - 1;
          if (!show) return null;
          const mach = roundMachine[rd.no];
          return (
            <text
              key={i}
              x={x(i + 1)}
              y={padT + plotH + 18}
              textAnchor="middle"
              fontSize={mach ? ([...mach.icon].length <= 2 ? 13 : 9) : 10}
              fontWeight={700}
              fill="#a3a3a3"
            >
              {mach ? <title>{mach.name}</title> : null}
              {mach ? mach.icon : rd.no}
            </text>
          );
        })}

        {/* Linien */}
        {drawOrder.map(({ p, arr }) => {
          const c = colorOf[p.id];
          const top = (placeOf[p.id] ?? 99) <= 3;
          return (
            <g key={p.id} opacity={top ? 1 : 0.8}>
              {arr.slice(1).map((v, i) => {
                const prov = !finished && race.rounds[i]?.provisional;
                return (
                  <line
                    key={i}
                    x1={x(i)}
                    y1={y(arr[i])}
                    x2={x(i + 1)}
                    y2={y(v)}
                    stroke={c}
                    strokeWidth={top ? 2.5 : 1.6}
                    strokeLinecap="round"
                    strokeDasharray={prov ? "4 4" : undefined}
                  />
                );
              })}
              {top ? arr.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={2.5} fill={c} />) : null}
            </g>
          );
        })}

        {/* Name + Punkte am Linienende */}
        {labels.map(({ p, final, want, at }) => {
          const c = colorOf[p.id];
          const ex = x(R);
          const lx = padL + plotW + 14;
          const place = placeOf[p.id];
          return (
            <g key={p.id}>
              <path
                d={`M ${ex + 3} ${want} C ${ex + 8} ${want}, ${lx - 6} ${at}, ${lx - 1} ${at}`}
                fill="none"
                stroke={c}
                strokeOpacity={0.5}
                strokeWidth={1}
              />
              <circle cx={lx + 9} cy={at} r={8} fill={solidColor(p.color) || "#e5e5e5"} stroke={c} strokeWidth={1.5} />
              <text x={lx + 9} y={at + 3.5} textAnchor="middle" fontSize={p.icon ? 9 : 7} fontWeight={800} fill="#404040">
                {p.icon || initials(p.name)}
              </text>
              <text x={lx + 22} y={at + 3.5} fontSize={10.5} fontWeight={place <= 3 ? 800 : 600} fill="#404040">
                {p.name.length > 10 ? p.name.slice(0, 9) + "…" : p.name}
              </text>
              <text x={width - 2} y={at + 4} textAnchor="end" fontSize={11} fontWeight={900} fill={c}>
                {final}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
