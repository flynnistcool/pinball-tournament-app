// 🏞️ Landschaft der Abenteuer-Karte (Nutzer 2026-11-29): Wald, Berge, Fluss, See, Wiese, Sumpf, Wüste –
// nur Optik unter Orten und Wegen, keine Auswirkung aufs Spiel. Gespeichert in den Kartendaten (map.data.terrain).

export type AdvTerrainKind = "forest" | "mountains" | "river" | "lake" | "meadow" | "swamp" | "desert";

export type AdvTerrainPoint = { x: number; y: number };

export type AdvTerrain = {
  id: string;
  kind: AdvTerrainKind;
  /** Mittelpunkt (Fluss: unbenutzt) */
  x: number;
  y: number;
  /** Größe (Radius in Kartenpunkten); Fluss: Breite */
  size: number;
  /** nur Fluss: Punkte von Anfang bis Ende */
  points: AdvTerrainPoint[];
};

export const TERRAIN_KINDS: { kind: AdvTerrainKind; icon: string; label: string; size: number; min: number; max: number }[] = [
  { kind: "forest", icon: "🌲", label: "Wald", size: 110, min: 40, max: 300 },
  { kind: "mountains", icon: "⛰️", label: "Berge", size: 100, min: 40, max: 300 },
  { kind: "river", icon: "🌊", label: "Fluss", size: 14, min: 6, max: 40 },
  { kind: "lake", icon: "💧", label: "See", size: 110, min: 40, max: 300 },
  { kind: "meadow", icon: "🌾", label: "Wiese", size: 120, min: 40, max: 300 },
  { kind: "swamp", icon: "🟤", label: "Sumpf", size: 100, min: 40, max: 300 },
  { kind: "desert", icon: "🏜️", label: "Wüste", size: 130, min: 40, max: 300 },
];

export function terrainKindDef(kind: AdvTerrainKind) {
  return TERRAIN_KINDS.find((k) => k.kind === kind) ?? TERRAIN_KINDS[0];
}

const clampN = (v: unknown, d: number, lo: number, hi: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d;
};

/** Landschaft aus beliebigem JSON prüfen (Admin speichert beliebige Daten) */
export function normalizeTerrain(raw: unknown, w: number, h: number): AdvTerrain[] {
  if (!Array.isArray(raw)) return [];
  const out: AdvTerrain[] = [];
  const ids = new Set<string>();
  for (const r0 of raw.slice(0, 80)) {
    const r = (r0 ?? {}) as Partial<AdvTerrain>;
    const def = TERRAIN_KINDS.find((k) => k.kind === r.kind);
    if (!def) continue;
    let id = typeof r.id === "string" && r.id.trim() ? r.id.trim().slice(0, 40) : `t${out.length + 1}`;
    while (ids.has(id)) id += "x";
    ids.add(id);
    const points = (Array.isArray(r.points) ? r.points : [])
      .slice(0, 30)
      .map((p) => ({ x: clampN((p as AdvTerrainPoint)?.x, 0, 0, w), y: clampN((p as AdvTerrainPoint)?.y, 0, 0, h) }));
    if (def.kind === "river" && points.length < 2) continue;
    out.push({
      id,
      kind: def.kind,
      x: clampN(r.x, w / 2, 0, w),
      y: clampN(r.y, h / 2, 0, h),
      size: clampN(r.size, def.size, def.min, def.max),
      points: def.kind === "river" ? points : [],
    });
  }
  return out;
}

/** neues Gelände-Teil (Mitte der Karte; Fluss als kurze Linie) */
export function newTerrain(kind: AdvTerrainKind, existing: AdvTerrain[], w: number, h: number): AdvTerrain {
  const def = terrainKindDef(kind);
  let n = existing.length + 1;
  while (existing.some((t) => t.id === `t${n}`)) n++;
  const cx = Math.round(w / 2);
  const cy = Math.round(h / 2);
  return {
    id: `t${n}`,
    kind,
    x: cx,
    y: cy,
    size: def.size,
    points: kind === "river" ? [{ x: cx - 150, y: cy + 80 }, { x: cx, y: cy }, { x: cx + 150, y: cy - 80 }] : [],
  };
}

/** gleichmäßiger Pseudo-Zufall je Gelände-Teil (gleiches Bild bei jedem Laden) */
export function seededRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

/** weiche Linie durch alle Punkte (Catmull-Rom → kubische Bézier) als SVG-Pfad */
export function smoothPath(pts: AdvTerrainPoint[]): string {
  if (pts.length < 2) return "";
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += ` C ${Math.round(c1.x)} ${Math.round(c1.y)} ${Math.round(c2.x)} ${Math.round(c2.y)} ${p2.x} ${p2.y}`;
  }
  return d;
}

/** 🗺️ Landschaft für "Das Kugeltal" (passend zu den Orten der Vorlage) */
export const KUGELTAL_TERRAIN: AdvTerrain[] = [
  { id: "wiese", kind: "meadow", x: 185, y: 615, size: 120, points: [] },
  { id: "gruftwald", kind: "forest", x: 160, y: 190, size: 110, points: [] },
  { id: "fluesterwald", kind: "forest", x: 235, y: 445, size: 130, points: [] },
  { id: "minenberge", kind: "mountains", x: 345, y: 280, size: 70, points: [] },
  { id: "passberge", kind: "mountains", x: 575, y: 255, size: 110, points: [] },
  { id: "drachenberge", kind: "mountains", x: 790, y: 150, size: 140, points: [] },
  { id: "moor", kind: "swamp", x: 500, y: 140, size: 110, points: [] },
  { id: "nebelsee", kind: "lake", x: 795, y: 570, size: 125, points: [] },
  {
    id: "silberbach",
    kind: "river",
    x: 0,
    y: 0,
    size: 14,
    points: [
      { x: 385, y: 700 },
      { x: 445, y: 600 },
      { x: 468, y: 505 },
      { x: 482, y: 432 },
      { x: 530, y: 352 },
      { x: 585, y: 290 },
    ],
  },
];
