// 🎒 Abenteuer – Ausrüstung, Tränke, Händler-Angebote und Gegner-Zauber (reine Daten + kleine Helfer).
// Abgestimmt mit dem Nutzer am 2026-11-28 (Schritt 7). Boni wirken NUR im Abenteuer – Statistik bleibt echt.
// Grenze: eigener Score und Gegner-Score je höchstens ±30 % (ADV_BONUS_CAP).

export const ADV_BONUS_CAP = 30;

export type AdvRarity = "common" | "rare" | "epic" | "legendary";
export const RARITY_ICON: Record<AdvRarity, string> = { common: "⚪", rare: "🔵", epic: "🟣", legendary: "🟡" };

export type AdvGearSlot = "weapon" | "armor" | "amulet";
export const SLOT_LABEL: Record<AdvGearSlot, { icon: string; label: string }> = {
  weapon: { icon: "⚔️", label: "Waffe" },
  armor: { icon: "🛡️", label: "Rüstung" },
  amulet: { icon: "💍", label: "Amulett" },
};

export type AdvGear = {
  key: string;
  slot: AdvGearSlot;
  icon: string;
  name: string;
  rarity: AdvRarity;
  /** Preis beim Händler (null = nicht kaufbar, z. B. Ritterrüstung aus dem Schloss) */
  price: number | null;
  /** eigener Score +x % */
  heroPct?: number;
  /** Gegner-Score −x % (positiv angeben) */
  enemyPct?: number;
  /** Amulett-Wirkungen */
  effect?: "kickback" | "goldplus" | "seer" | "ward";
  hint: string;
};

export const ADV_GEAR: AdvGear[] = [
  { key: "holzflipper", slot: "weapon", icon: "🗡️", name: "Holzflipper", rarity: "common", price: 30, heroPct: 5, hint: "+5 % Score" },
  { key: "stahlflipper", slot: "weapon", icon: "⚔️", name: "Stahlflipper", rarity: "rare", price: 70, heroPct: 10, hint: "+10 % Score" },
  { key: "glutklinge", slot: "weapon", icon: "🔥", name: "Glutklinge", rarity: "epic", price: 120, heroPct: 15, hint: "+15 % Score" },
  { key: "sternenklinge", slot: "weapon", icon: "✨", name: "Sternenklinge", rarity: "legendary", price: null, heroPct: 20, hint: "+20 % Score (nur an besonderen Orten / bei Endbossen)" },
  { key: "lederweste", slot: "armor", icon: "🧥", name: "Lederweste", rarity: "common", price: 30, enemyPct: 5, hint: "Gegner −5 %" },
  { key: "magnetschild", slot: "armor", icon: "🛡️", name: "Magnet-Schild", rarity: "rare", price: 80, enemyPct: 10, hint: "Gegner −10 %" },
  { key: "ritterruestung", slot: "armor", icon: "🏰", name: "Ritterrüstung", rarity: "epic", price: null, enemyPct: 15, hint: "Gegner −15 % (aus Schloss Schwarzstahl)" },
  { key: "kickbackring", slot: "amulet", icon: "🔁", name: "Kickback-Ring", rarity: "rare", price: 90, effect: "kickback", hint: "knapp verloren (unter 5 %) → kein ❤️ weg" },
  { key: "glueckspfennig", slot: "amulet", icon: "🪙", name: "Glückspfennig", rarity: "common", price: 60, effect: "goldplus", hint: "+25 % Gold" },
  { key: "seherauge", slot: "amulet", icon: "👁️", name: "Seherauge", rarity: "rare", price: 50, effect: "seer", hint: "zeigt im Kampf, was der Gegner würfelt" },
  { key: "bannring", slot: "amulet", icon: "🧿", name: "Bannring", rarity: "epic", price: 100, effect: "ward", hint: "schützt vor Gegner-Zaubern" },
];

export type AdvPotion = {
  key: string;
  icon: string;
  name: string;
  price: number;
  /** "now" = sofort (Heiltrank), "fight" = für den nächsten Kampf bereitlegen */
  use: "now" | "fight";
  heroPct?: number;
  enemyPct?: number;
  /** Glückstrank: Flipper neu auslosen (im Kampf, vor dem ersten Score) */
  reroll?: boolean;
  hint: string;
};

export const ADV_POTIONS: AdvPotion[] = [
  { key: "heiltrank", icon: "🧪", name: "Heiltrank", price: 15, use: "now", hint: "+1 ❤️ (sofort)" },
  { key: "kraftrank", icon: "💪", name: "Kraftrank", price: 25, use: "fight", heroPct: 15, hint: "+15 % Score für einen Kampf" },
  { key: "nebeltrank", icon: "🌀", name: "Nebeltrank", price: 25, use: "fight", enemyPct: 15, hint: "Gegner −15 % für einen Kampf" },
  { key: "glueckstrank", icon: "🎲", name: "Glückstrank", price: 20, use: "fight", reroll: true, hint: "Flipper im Kampf neu auslosen (vor dem ersten Score)" },
];

export const POTION_SLOTS = 3;

export function gearDef(key: string | null | undefined): AdvGear | null {
  return ADV_GEAR.find((g) => g.key === key) ?? null;
}
export function potionDef(key: string | null | undefined): AdvPotion | null {
  return ADV_POTIONS.find((p) => p.key === key) ?? null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 🔮 Gegner-Zauber (im Editor je Gegner + Chance; vor dem Kampf angekündigt)

export type AdvSpellKey = "weaken" | "shield" | "drain" | "steal" | "ban";
export type AdvSpell = { key: AdvSpellKey; icon: string; name: string; hint: string; heroPct?: number; enemyPct?: number };

export const ADV_SPELLS: AdvSpell[] = [
  { key: "weaken", icon: "🌀", name: "Schwächefluch", hint: "dein Score −10 % in diesem Kampf", heroPct: -10 },
  { key: "shield", icon: "🛡️", name: "Schutzzauber", hint: "Gegner-Score +10 % in diesem Kampf", enemyPct: 10 },
  { key: "drain", icon: "🩸", name: "Lebensraub", hint: "verlierst du, kostet es 2 ❤️" },
  { key: "steal", icon: "💰", name: "Diebstahl", hint: "verlierst du, klaut er 15 % deines Golds" },
  { key: "ban", icon: "🕸️", name: "Bann", hint: "deine Tränke wirken in diesem Kampf nicht" },
];

export function spellDef(key: string | null | undefined): AdvSpell | null {
  return ADV_SPELLS.find((s) => s.key === key) ?? null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 🏪 Händler-Angebot: ein paar Dinge immer, dazu wechselnde Ausrüstung (fester Zufall je Besuch)

export type AdvShopSize = "none" | "small" | "big";

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function shopOffer(size: AdvShopSize, seed: string): string[] {
  if (size === "none") return [];
  if (size === "small") return ["heiltrank", "kraftrank", "holzflipper", "lederweste"];
  const always = ["heiltrank", "kraftrank", "nebeltrank", "glueckstrank"];
  const pool = ADV_GEAR.filter((g) => g.price != null)
    .map((g) => ({ k: g.key, h: hash(seed + "|" + g.key) }))
    .sort((a, b) => a.h - b.h)
    .slice(0, 4)
    .map((x) => x.k);
  return [...always, ...pool];
}

export function itemPrice(key: string): number | null {
  return potionDef(key)?.price ?? gearDef(key)?.price ?? null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 🎁 Beute nach gewonnenen Kämpfen (Nutzer 2026-11-28)
//   normale Gegner 10 % (meist ⚪, manchmal Trank) · starke (Elo ab 2000) 25 % (🔵/🟣) · Bosse immer (🟣)
//   🟡 legendär NIE zufällig – nur als feste Belohnung besonderer Orte (z. B. Moorpfad) oder beim Endboss des Kapitels

/** Wert eines Fundes (für den Verkauf, wenn er nicht besser ist): Preis, sonst nach Seltenheit */
export function gearValue(key: string): number {
  const g = gearDef(key);
  if (!g) return potionDef(key)?.price ?? 0;
  return g.price ?? { common: 30, rare: 80, epic: 140, legendary: 250 }[g.rarity];
}

export function defaultLootChance(elo: number, boss: boolean): number {
  if (boss) return 100;
  return elo >= 2000 ? 25 : 10;
}

/** würfelt einen Fund (null = nichts). finalBoss: legendär möglich */
export function rollLoot(
  opts: { elo: number; boss: boolean; finalBoss: boolean; chance: number | null | undefined },
  rnd: () => number = Math.random
): string | null {
  const chance = opts.chance != null ? Math.max(0, Math.min(100, opts.chance)) : defaultLootChance(opts.elo, opts.boss);
  if (rnd() * 100 >= chance) return null;
  let rarities: AdvRarity[];
  if (opts.finalBoss) rarities = rnd() < 0.5 ? ["legendary"] : ["epic"];
  else if (opts.boss) rarities = ["epic"];
  else if (opts.elo >= 2000) rarities = rnd() < 0.7 ? ["rare"] : ["epic"];
  else {
    if (rnd() < 0.3) {
      const pots = ADV_POTIONS;
      return pots[Math.floor(rnd() * pots.length)].key;
    }
    rarities = ["common"];
  }
  const pool = ADV_GEAR.filter((g) => rarities.includes(g.rarity) && g.key !== "ritterruestung");
  if (!pool.length) return null;
  return pool[Math.floor(rnd() * pool.length)].key;
}
