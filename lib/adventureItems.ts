// 🎒 Abenteuer – Ausrüstung, Tränke, Händler-Angebote und Gegner-Zauber (reine Daten + kleine Helfer).
// Abgestimmt mit dem Nutzer am 2026-11-28 (Schritt 7). Boni wirken NUR im Abenteuer – Statistik bleibt echt.
// Grenze: eigener Score und Gegner-Score je höchstens ±30 % (ADV_BONUS_CAP).

export const ADV_BONUS_CAP = 30;

export type AdvRarity = "common" | "rare" | "epic" | "legendary";
export const RARITY_ICON: Record<AdvRarity, string> = { common: "⚪", rare: "🔵", epic: "🟣", legendary: "🟡" };

// 🔥🧊💀🌿 Elemente der Gegner (Schritt 9) – manche Ausrüstung/Tränke wirken dagegen stärker
export type AdvElement = "fire" | "ice" | "undead" | "nature";
export const ELEMENTS: { key: AdvElement; icon: string; name: string }[] = [
  { key: "fire", icon: "🔥", name: "Feuer" },
  { key: "ice", icon: "🧊", name: "Eis" },
  { key: "undead", icon: "💀", name: "Untot" },
  { key: "nature", icon: "🌿", name: "Natur" },
];
export function elementDef(key: string | null | undefined) {
  return ELEMENTS.find((e) => e.key === key) ?? null;
}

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
  /** zusätzlicher Bonus gegen ein Element (z. B. Glutklinge gegen Eis +10 %) */
  vs?: { element: AdvElement; pct: number };
  hint: string;
};

export const ADV_GEAR: AdvGear[] = [
  { key: "holzflipper", slot: "weapon", icon: "🗡️", name: "Holzflipper", rarity: "common", price: 60, heroPct: 5, hint: "+5 % Score" },
  { key: "stahlflipper", slot: "weapon", icon: "⚔️", name: "Stahlflipper", rarity: "rare", price: 140, heroPct: 10, hint: "+10 % Score" },
  { key: "glutklinge", slot: "weapon", icon: "🔥", name: "Glutklinge", rarity: "epic", price: 240, heroPct: 15, vs: { element: "ice", pct: 10 }, hint: "+15 % Score, gegen 🧊 Eis +25 %" },
  { key: "sternenklinge", slot: "weapon", icon: "✨", name: "Sternenklinge", rarity: "legendary", price: null, heroPct: 20, hint: "+20 % Score (nur an besonderen Orten / bei Endbossen)" },
  { key: "lederweste", slot: "armor", icon: "🧥", name: "Lederweste", rarity: "common", price: 60, enemyPct: 5, hint: "Gegner −5 %" },
  { key: "magnetschild", slot: "armor", icon: "🛡️", name: "Magnet-Schild", rarity: "rare", price: 160, enemyPct: 10, hint: "Gegner −10 %" },
  { key: "ritterruestung", slot: "armor", icon: "🏰", name: "Ritterrüstung", rarity: "epic", price: null, enemyPct: 15, hint: "Gegner −15 % (aus Schloss Schwarzstahl)" },
  { key: "kickbackring", slot: "amulet", icon: "🔁", name: "Kickback-Ring", rarity: "rare", price: 180, effect: "kickback", hint: "knapp verloren (unter 5 %) → kein ❤️ weg" },
  { key: "glueckspfennig", slot: "amulet", icon: "🪙", name: "Glückspfennig", rarity: "common", price: 120, effect: "goldplus", hint: "+25 % Gold" },
  { key: "seherauge", slot: "amulet", icon: "👁️", name: "Seherauge", rarity: "rare", price: 100, effect: "seer", hint: "zeigt im Kampf, was der Gegner würfelt" },
  { key: "bannring", slot: "amulet", icon: "🧿", name: "Bannring", rarity: "epic", price: 200, effect: "ward", hint: "schützt vor Gegner-Zaubern" },
];

export type AdvPotion = {
  key: string;
  icon: string;
  name: string;
  price: number;
  /** "now" = sofort (Heiltrank), "fight" = für den nächsten Kampf bereitlegen, "flee" = Flucht (Ort ohne Rückzug) */
  use: "now" | "fight" | "flee";
  /** wirkt nur gegen dieses Element (Gegner −pct %) */
  vs?: { element: AdvElement; pct: number };
  heroPct?: number;
  enemyPct?: number;
  /** Glückstrank: Flipper neu auslosen (im Kampf, vor dem ersten Score) */
  reroll?: boolean;
  hint: string;
};

export const ADV_POTIONS: AdvPotion[] = [
  { key: "heiltrank", icon: "🧪", name: "Heiltrank", price: 30, use: "now", hint: "+1 ❤️ (sofort)" },
  { key: "kraftrank", icon: "💪", name: "Kraftrank", price: 50, use: "fight", heroPct: 15, hint: "+15 % Score für einen Kampf" },
  { key: "nebeltrank", icon: "🌀", name: "Nebeltrank", price: 50, use: "fight", enemyPct: 15, hint: "Gegner −15 % für einen Kampf" },
  { key: "glueckstrank", icon: "🎲", name: "Glückstrank", price: 40, use: "fight", reroll: true, hint: "Flipper im Kampf neu auslosen (vor dem ersten Score)" },
  { key: "fluchttrank", icon: "🏃", name: "Fluchttrank", price: 50, use: "flee", hint: "aus einem Ort ohne Rückzug fliehen" },
  { key: "weihwasser", icon: "💧", name: "Weihwasser", price: 50, use: "fight", vs: { element: "undead", pct: 20 }, hint: "gegen 💀 Untote: Gegner −20 % (sonst ohne Wirkung)" },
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

export type AdvSpellKey = "weaken" | "shield" | "drain" | "steal" | "ban" | "curse";
export type AdvSpell = { key: AdvSpellKey; icon: string; name: string; hint: string; heroPct?: number; enemyPct?: number };

export const ADV_SPELLS: AdvSpell[] = [
  { key: "weaken", icon: "🌀", name: "Schwächefluch", hint: "dein Score −10 % in diesem Kampf", heroPct: -10 },
  { key: "shield", icon: "🛡️", name: "Schutzzauber", hint: "Gegner-Score +10 % in diesem Kampf", enemyPct: 10 },
  { key: "drain", icon: "🩸", name: "Lebensraub", hint: "verlierst du, kostet es 2 ❤️" },
  { key: "steal", icon: "💰", name: "Diebstahl", hint: "verlierst du, klaut er 15 % deines Golds" },
  { key: "ban", icon: "🕸️", name: "Bann", hint: "deine Tränke wirken in diesem Kampf nicht" },
  { key: "curse", icon: "💀", name: "Fluch", hint: "bleibt an dir haften: −5 % Score, bis du im Tempel rastest" },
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

// ─────────────────────────────────────────────────────────────────────────────
// 📜 Zauber des Helden (Schritt 8): einmal lernen (Tempel / Belohnung), laden an jedem 💾 Speicherpunkt auf.
// Höchstens HERO_SPELL_SLOTS verschiedene. Zeitschleife: 1× je Karte (lädt nicht auf).

export type HeroSpellKey = "blitz" | "ballsperre" | "zeitschleife" | "licht";
export type HeroSpell = {
  key: HeroSpellKey;
  icon: string;
  name: string;
  price: number;
  /** "fight" = für den nächsten Kampf bereitlegen · "now" = sofort wirken · "afterLoss" = nach verlorenem Kampf */
  use: "fight" | "now" | "afterLoss";
  heroPct?: number;
  enemyPct?: number;
  /** lädt am Speicherpunkt nicht auf (1× je Karte) */
  oncePerMap?: boolean;
  hint: string;
};

export const HERO_SPELL_SLOTS = 3;

export const HERO_SPELLS: HeroSpell[] = [
  { key: "blitz", icon: "⚡", name: "Blitzschlag", price: 100, use: "fight", heroPct: 20, hint: "+20 % Score in einem Kampf" },
  { key: "ballsperre", icon: "🛑", name: "Ballsperre", price: 100, use: "fight", enemyPct: 15, hint: "Gegner −15 % in einem Kampf" },
  { key: "zeitschleife", icon: "⏳", name: "Zeitschleife", price: 180, use: "afterLoss", oncePerMap: true, hint: "verlorenen Kampf sofort wiederholen, ohne ❤️-Verlust (1× je Karte)" },
  { key: "licht", icon: "🕯️", name: "Lichtzauber", price: 60, use: "now", hint: "lichtet den Nebel rund um deinen Ort – du siehst, was dort wartet" },
];

export function heroSpellDef(key: string | null | undefined): HeroSpell | null {
  return HERO_SPELLS.find((s) => s.key === key) ?? null;
}

// ─────────────────────────────────────────────────────────────────────────────
// ⭐ Fähigkeiten (Schritt 8): bei jedem Stufenaufstieg eine aus zwei wählen – gelten für immer, auf allen Karten

export type SkillKey = "praezision" | "schatzsucher" | "zaeh" | "zauberkundig" | "handel";
export type Skill = { key: SkillKey; icon: string; name: string; hint: string };

export const SKILLS: Skill[] = [
  { key: "praezision", icon: "🏹", name: "Präzision", hint: "+3 % Score in jedem Kampf" },
  { key: "schatzsucher", icon: "💎", name: "Schatzsucher", hint: "+10 % Gold" },
  { key: "zaeh", icon: "🩹", name: "Zäh", hint: "Rasten heilt 1 ❤️ mehr" },
  { key: "zauberkundig", icon: "🧙", name: "Zauberkundig", hint: "+1 Ladung für jeden Zauber (außer Zeitschleife)" },
  { key: "handel", icon: "🗣️", name: "Handelsgeschick", hint: "Händler und Tempel 10 % billiger" },
];

export function skillDef(key: string | null | undefined): Skill | null {
  return SKILLS.find((s) => s.key === key) ?? null;
}

/** zwei Fähigkeiten zur Wahl (fester Zufall je Held + Anzahl schon gewählter), ohne bereits gewählte */
export function skillChoices(heroId: string, have: readonly string[]): SkillKey[] {
  const left = SKILLS.filter((s) => !have.includes(s.key));
  return left
    .map((s) => ({ k: s.key, h: hash(`${heroId}|${have.length}|${s.key}`) }))
    .sort((a, b) => a.h - b.h)
    .slice(0, 2)
    .map((x) => x.k);
}

/** Preis mit Handelsgeschick */
export function priceFor(base: number, skills: readonly string[] | undefined): number {
  return skills?.includes("handel") ? Math.ceil(base * 0.9) : base;
}
