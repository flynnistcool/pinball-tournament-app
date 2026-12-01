// 🛤️ Abenteuer – Weg-Ereignisse (Schritt 10a, Nutzer 2026-11-28) + 🎚️ Schwierigkeit. Reine Daten/Würfel.
// Unterwegs (je nach Gefahr des Wegs) hält der Held an: Räuber, wilde Tiere, wandernder Händler, Schatz, Falle,
// Glücksrad, Abkürzung. Zufallskämpfe: Gegner + Spielweise werden ausgelost: 40 % Matchplay, 40 % Round the
// Pinball (5 min), 20 % ⏱️ Time-Attack (hat kein Flipper Aufgaben, wird daraus Matchplay).

import type { AdvBotKind, AdvDanger, AdvEnemy } from "@/lib/adventure";
import { ADV_GEAR, ADV_POTIONS } from "@/lib/adventureItems";

export type AdvDifficulty = "easy" | "normal" | "hard";
export const DIFFICULTIES: { key: AdvDifficulty; icon: string; label: string; elo: number; gold: number; hint: string }[] = [
  { key: "easy", icon: "🟢", label: "Easy", elo: -150, gold: 1.2, hint: "Gegner −150 Elo, +20 % Gold" },
  { key: "normal", icon: "🟡", label: "Normal", elo: 0, gold: 1, hint: "wie eingestellt" },
  { key: "hard", icon: "🔴", label: "Hard", elo: 150, gold: 0.8, hint: "Gegner +150 Elo, −20 % Gold" },
];
export function difficultyDef(k: string | null | undefined) {
  return DIFFICULTIES.find((d) => d.key === k) ?? DIFFICULTIES[1];
}

export type AdvEventKind = "robbers" | "beasts" | "merchant" | "treasure" | "trap" | "wheel" | "shortcut";

export const EVENT_INFO: Record<AdvEventKind, { icon: string; label: string }> = {
  robbers: { icon: "🗡️", label: "Räuber!" },
  beasts: { icon: "🐺", label: "Wilde Tiere!" },
  merchant: { icon: "🧳", label: "Wandernder Händler" },
  treasure: { icon: "💰", label: "Schatzfund!" },
  trap: { icon: "🕳️", label: "Falle!" },
  wheel: { icon: "🍀", label: "Glücksrad" },
  shortcut: { icon: "🧭", label: "Abkürzung entdeckt" },
};

export type AdvEvent = {
  kind: AdvEventKind;
  /** Kampf (Räuber / Tiere): Gegner, Spielweise, Belohnung */
  enemy?: AdvEnemy;
  style?: "matchplay" | "rotation" | "timeplay";
  playMinutes?: number | null;
  gold?: number;
  xp?: number;
  /** Räuber: Wegzoll */
  toll?: number;
  /** Händler: Angebot (−30 %) */
  offer?: string[];
  /** Schatz: Gold oder Trank */
  treasureGold?: number;
  treasurePotion?: string | null;
  /** Falle: ❤️ oder Gold */
  trapHeart?: boolean;
  trapGold?: number;
  /** Glücksrad: Einsatz */
  bet?: number;
};

/** Wahrscheinlichkeit für ein Ereignis je Gefahr des Wegs */
export const EVENT_CHANCE: Record<AdvDanger, number> = { safe: 0, normal: 0.33, danger: 0.75 };
const WEIGHTS: [AdvEventKind, number][] = [
  ["robbers", 20],
  ["beasts", 20],
  ["merchant", 12],
  ["treasure", 18],
  ["trap", 12],
  ["wheel", 10],
  ["shortcut", 8],
];

const ROBBERS = [
  { name: "Wegelagerer", icon: "🗡️" },
  { name: "Strauchdieb", icon: "🥷" },
  { name: "Banditenboss", icon: "🏴" },
];
const BEASTS = [
  { name: "Wolf", icon: "🐺" },
  { name: "Wildschwein", icon: "🐗" },
  { name: "Riesenspinne", icon: "🕷️" },
  { name: "Bär", icon: "🐻" },
];
const KINDS: AdvBotKind[] = ["fixed", "fixed", "pro", "gambler", "character"];

function pick<T>(list: readonly T[], rnd: () => number): T {
  return list[Math.floor(rnd() * list.length)] ?? list[0];
}

/** Würfelt, ob und was unterwegs passiert. null = ruhiger Weg */
export function rollPathEvent(
  danger: AdvDanger,
  opts: { difficulty: AdvDifficulty; gold: number },
  rnd: () => number = Math.random
): AdvEvent | null {
  if (rnd() >= EVENT_CHANCE[danger]) return null;
  const total = WEIGHTS.reduce((t, [, w]) => t + w, 0);
  let x = rnd() * total;
  let kind: AdvEventKind = "treasure";
  for (const [k, w] of WEIGHTS) {
    if (x < w) {
      kind = k;
      break;
    }
    x -= w;
  }
  const diff = difficultyDef(opts.difficulty);
  const hard = danger === "danger";
  const goldF = diff.gold;

  if (kind === "robbers" || kind === "beasts") {
    const lo = hard ? 1600 : 1300;
    const hi = hard ? 2100 : 1700;
    // Elo auf 100 runden → wenige verschiedene Bots
    const elo = Math.max(900, Math.round((lo + rnd() * (hi - lo) + diff.elo) / 100) * 100);
    const who = pick(kind === "robbers" ? ROBBERS : BEASTS, rnd);
    const roll = rnd(); // 40 % Matchplay · 40 % RtP · 20 % Time-Attack
    const rotation = roll >= 0.4 && roll < 0.8;
    const timeplay = roll >= 0.8;
    // 🗡️ Räuber: Stärke 0 (Elo 1300) … 1 (Elo 2100) – stärkere Räuber bringen mehr Beute UND verlangen mehr Zoll
    //    Beute ≈ 25 … 60 Gold (+ bis 5 Zufall), Zoll 20 % … 40 % des eigenen Golds (Nutzer 2026-11-29)
    const strength = Math.min(1, Math.max(0, (elo - 1300) / 800));
    const gold = Math.round((kind === "robbers" ? 25 + strength * 35 + rnd() * 5 : 10 + rnd() * 10) * goldF);
    return {
      kind,
      enemy: { name: who.name, icon: who.icon, kind: pick(KINDS, rnd), elo },
      style: timeplay ? "timeplay" : rotation ? "rotation" : "matchplay",
      playMinutes: rotation ? (rnd() < 0.5 ? 5 : 8) : null, // 🔄 unterwegs: 5 oder 8 Minuten (Nutzer 2026-11-29)
      gold,
      xp: kind === "robbers" ? 20 : 15,
      toll: kind === "robbers" ? Math.max(5, Math.round(opts.gold * (0.2 + 0.2 * strength))) : undefined,
    };
  }
  if (kind === "merchant") {
    const pool = [...ADV_POTIONS.map((p) => p.key), ...ADV_GEAR.filter((g) => g.price != null).map((g) => g.key)];
    const a = pick(pool, rnd);
    let b = pick(pool, rnd);
    if (b === a) b = pick(pool, rnd);
    return { kind, offer: Array.from(new Set([a, b])) };
  }
  if (kind === "treasure") {
    if (rnd() < 0.35) return { kind, treasurePotion: pick(ADV_POTIONS, rnd).key, treasureGold: 0 };
    return { kind, treasureGold: Math.round((5 + rnd() * 25) * goldF), treasurePotion: null };
  }
  if (kind === "trap") {
    const heart = rnd() < 0.5;
    return { kind, trapHeart: heart, trapGold: heart ? 0 : Math.max(3, Math.round(opts.gold * 0.15)) };
  }
  if (kind === "wheel") return { kind, bet: Math.max(5, Math.min(50, Math.round(opts.gold * 0.25))) };
  return { kind: "shortcut" };
}

/** Händler unterwegs: 30 % billiger */
export const MERCHANT_DISCOUNT = 0.7;

// ─────────────────────────────────────────────────────────────────────────────
// 🎲 Zufallsorte (Schritt 10b): Gegner werden bei jedem Besuch neu ausgewürfelt (im Editor nur grob eingestellt)

export type AdvRandomSpec = { count: number; eloMin: number; eloMax: number; kinds: AdvBotKind[] };

const MONSTERS = [
  { name: "Goblin", icon: "👺" },
  { name: "Skelett", icon: "💀" },
  { name: "Kobold", icon: "👹" },
  { name: "Schleim", icon: "🟢" },
  { name: "Riesenfledermaus", icon: "🦇" },
  { name: "Ork", icon: "🧌" },
  { name: "Ghul", icon: "🧟" },
  { name: "Wolf", icon: "🐺" },
  { name: "Riesenspinne", icon: "🕷️" },
  { name: "Wegelagerer", icon: "🗡️" },
];

/** Zufallsgegner für einen Ort (Elo auf 100 gerundet → wenige verschiedene Bots) */
export function generateEnemies(spec: AdvRandomSpec, rnd: () => number = Math.random): AdvEnemy[] {
  const kinds = spec.kinds.length ? spec.kinds : (["fixed"] as AdvBotKind[]);
  const lo = Math.min(spec.eloMin, spec.eloMax);
  const hi = Math.max(spec.eloMin, spec.eloMax);
  const out: AdvEnemy[] = [];
  for (let i = 0; i < Math.max(1, Math.min(4, spec.count)); i++) {
    const m = MONSTERS[Math.floor(rnd() * MONSTERS.length)];
    out.push({
      name: m.name,
      icon: m.icon,
      kind: kinds[Math.floor(rnd() * kinds.length)],
      elo: Math.round((lo + rnd() * (hi - lo)) / 100) * 100,
    });
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// 📋 Anschlagbrett (Schritt 12): 3 Aufträge je Tag und Ort, einer gleichzeitig

export type AdvQuestKind = "winTag" | "winStyle" | "boss" | "winAny";
export type AdvQuest = {
  id: string;
  kind: AdvQuestKind;
  text: string;
  need: number;
  have: number;
  /** winTag: Flipper-Tag (lib/machineTags) */
  tag?: string;
  /** winStyle: Spielweise */
  style?: "rotation" | "timeplay" | "matchplay";
  rewardGold: number;
  rewardXp: number;
  /** boss: Belohnung ein epischer Gegenstand */
  rewardEpic?: boolean;
  done: boolean;
};

const QUEST_TAGS: { tag: string; label: string }[] = [
  { tag: "wasser", label: "🌊 Wasser" },
  { tag: "monster", label: "👹 Monster" },
  { tag: "musik", label: "🎸 Musik" },
  { tag: "natur", label: "🌿 Wald/Natur" },
  { tag: "horror", label: "🦇 Horror" },
  { tag: "magie", label: "✨ Magie" },
];

function seedRnd(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  let x = h >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 100000) / 100000;
  };
}

/** 3 Aufträge (fester Zufall je Tag + Ort) */
/** availableTags = Tags der Flipper an der Location (Nutzer 2026-12-01: nur machbare Aufträge); undefined = alle */
export function questOffers(day: string, placeId: string, availableTags?: string[]): AdvQuest[] {
  const rnd = seedRnd(`${day}|${placeId}`);
  const pool = availableTags ? QUEST_TAGS.filter((x) => availableTags.includes(x.tag)) : QUEST_TAGS;
  const pickT = rnd();
  const t = pool.length ? pool[Math.floor(pickT * pool.length)] : null;
  const rtp = rnd() < 0.5;
  const list: AdvQuest[] = [
    t
      ? { id: `${day}-tag-${t.tag}`, kind: "winTag", tag: t.tag, need: 3, have: 0, text: `Besiege 3 Gegner an Flippern mit ${t.label}`, rewardGold: 60, rewardXp: 25, done: false }
      : // kein passender Flipper an der Location → stattdessen "3 Kämpfe gewinnen"
        { id: `${day}-any3`, kind: "winAny", need: 3, have: 0, text: "Gewinne 3 Kämpfe", rewardGold: 45, rewardXp: 20, done: false },
    rtp
      ? { id: `${day}-rtp`, kind: "winStyle", style: "rotation", need: 2, have: 0, text: "Gewinne 2 Kämpfe im 🔄 Round the Pinball", rewardGold: 40, rewardXp: 30, done: false }
      : { id: `${day}-ta`, kind: "winStyle", style: "timeplay", need: 1, have: 0, text: "Schaffe einen ⏱️ Time-Attack", rewardGold: 45, rewardXp: 30, done: false },
    rnd() < 0.5
      ? { id: `${day}-boss`, kind: "boss", need: 1, have: 0, text: "Besiege einen 👑 Boss", rewardGold: 30, rewardXp: 40, rewardEpic: true, done: false }
      : { id: `${day}-any`, kind: "winAny", need: 4, have: 0, text: "Gewinne 4 Kämpfe", rewardGold: 50, rewardXp: 20, done: false },
  ];
  return list;
}
