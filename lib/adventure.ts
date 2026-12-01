// 🗺️ Abenteuer-Modus – reine Spiellogik (keine Datenbank). Abgestimmt mit dem Nutzer am 2026-11-28.
// Ein Abenteuer = ein Spielstand (adventure_runs) + bis zu einem Turnier je Spielweise (⚔️ Matchplay, 🔄 RtP je
// Spielzeit, ⏱️ Time-Attack), damit Statistik und Bots sauber bleiben (ein Turnier = eine Spielweise).
// Jeder Kampf = 1 Runde mit 1 Match im Turnier seiner Spielweise: Held gegen einen Bot. Die Karte (Orte + Wege)
// liegt als JSON in adventure_maps.data und wird im Admin bearbeitet. Eigene Welt – keine Namen/Figuren anderer Spiele.
//
// Etappe 1 (Bauplan Schritte 2–6): Karte, Nebel, Bewegung, Kämpfe (auch mehrere Gegner hintereinander),
// ❤️ Herzen, 💰 Gold, ⭐ Erfahrung/Stufe/Titel, 🗝️ Schlüssel-Gegenstände, 💾 Speicherpunkte, 💀 Game Over.
// Schritt 7: 🏪 Händler, 🎒 Ausrüstung/Tränke, 🔮 Gegner-Zauber, Bonus-Rechnung (±30 %, Statistik bleibt echt).
// Später: Zauber/Fähigkeiten des Helden, Weg-Ereignisse, Gruppe, TV-Karte …

import {
  ADV_BONUS_CAP,
  HERO_SPELL_SLOTS,
  heroSpellDef,
  priceFor,
  POTION_SLOTS,
  RARITY_ICON,
  gearDef,
  gearValue,
  itemPrice,
  potionDef,
  rollLoot,
  shopOffer,
  spellDef,
  elementDef,
  type AdvElement,
  type AdvShopSize,
  type AdvSpellKey,
} from "@/lib/adventureItems";
import { berlinDay } from "@/lib/arcade";
import { KUGELTAL_TERRAIN, normalizeTerrain, type AdvTerrain } from "@/lib/adventureTerrain";
import {
  EVENT_INFO,
  MERCHANT_DISCOUNT,
  difficultyDef,
  generateEnemies,
  rollPathEvent,
  questOffers,
  type AdvQuest,
  type AdvDifficulty,
  type AdvEvent,
  type AdvRandomSpec,
} from "@/lib/adventureEvents";

// ─────────────────────────────────────────────────────────────────────────────
// Karte


export type AdvBotKind = "fixed" | "pro" | "gambler" | "specialist" | "character" | "champion";

export const ADV_BOT_KINDS: { kind: AdvBotKind; icon: string; label: string }[] = [
  { kind: "fixed", icon: "🤖", label: "Fest (Elo)" },
  { kind: "pro", icon: "🟣", label: "Pro" },
  { kind: "gambler", icon: "🔴", label: "Gambler" },
  { kind: "specialist", icon: "🟠", label: "Specialist" },
  { kind: "character", icon: "🎭", label: "Charakter" },
  { kind: "champion", icon: "👑", label: "Champion" },
];

export type AdvEnemy = {
  name: string;
  icon: string;
  kind: AdvBotKind;
  elo: number;
  /** 🔮 Zauber dieses Gegners (lib/adventureItems ADV_SPELLS) und wie oft er ihn wirkt (0–100 %) */
  spell?: AdvSpellKey | null;
  spellChance?: number;
  /** 🎁 Beute-Chance in % (leer = Standard: normal 10, stark 25, Boss 100) */
  lootChance?: number | null;
  /** 🔥🧊💀🌿 Element (manche Ausrüstung/Tränke wirken dagegen stärker) */
  element?: AdvElement | null;
  /** 👑 Boss-Zuschlag auf seinen Score in % (zusätzlich zur ±30-%-Grenze) */
  bossPct?: number;
};

/** Spielweise eines Kampfs (Nutzer 2026-11-28: je Ort einstellbar; Zufallskämpfe später 40/40/20) */
export type AdvStyle = "matchplay" | "rotation" | "timeplay";

export const ADV_STYLES: { style: AdvStyle; icon: string; label: string; hint: string }[] = [
  { style: "matchplay", icon: "⚔️", label: "Matchplay", hint: "Duell, ohne Extraball" },
  { style: "rotation", icon: "🔄", label: "Round the Pinball", hint: "mit Extraball, feste Spielzeit" },
  { style: "timeplay", icon: "⏱️", label: "Time-Attack", hint: "Aufgabe am Flipper gegen die Uhr (Flipper braucht Timeplay-Aufgaben)" },
];

export function advStyleDef(s: string | null | undefined) {
  return ADV_STYLES.find((x) => x.style === s) ?? ADV_STYLES[0];
}

export type AdvPlaceType = "town" | "fight" | "boss" | "save" | "shop" | "event" | "challenge" | "empty";

/** 🎸 Herausforderung (Schritt 12): eine Figur bietet etwas an – Score-Ziel, Aufgabe oder Duell */
export type AdvChallenge = {
  npc: string;
  npcIcon: string;
  /** Angebot in Worten (z. B. "Spiel mir was Schönes vor!") */
  offer: string;
  kind: "score" | "task" | "duel";
  /** Score-Ziel: eigener Ø am Flipper + so viel % (ohne Ø: fallbackScore) */
  scorePct: number;
  fallbackScore: number;
  /** 🎯 Ausnahmen für "ohne Ø" je Flipper (z. B. Royal Flush 50.000 – Flipper mit ganz anderem Punkteniveau) */
  fallbackByMachine?: { machine: string; score: number }[];
  /** Einsatz (Gold); gewonnen → doppelt zurück, verloren → weg (kein ❤️) */
  stake: number;
  rewardGold: number;
  rewardItem: string | null;
  rewardSpell: string | null;
  /** 🧭 Hinweis: deckt einen versteckten Ort auf */
  reveal: boolean;
  /** einmal je Ort oder einmal je Besuch */
  /** once = bis geschafft (beliebig oft versuchen) · visit = je Besuch einmal (Belohnung jedes Mal)
   *  · visitOnce = je Besuch ein Versuch, Belohnung nur einmal (Nutzer 2026-11-29) */
  repeat: "once" | "visit" | "visitOnce";
};

export const ADV_PLACE_TYPES: { type: AdvPlaceType; icon: string; label: string }[] = [
  { type: "town", icon: "🏘️", label: "Ort / Dorf" },
  { type: "fight", icon: "⚔️", label: "Kampf" },
  { type: "boss", icon: "💀", label: "Boss" },
  { type: "save", icon: "💾", label: "Speicherpunkt" },
  { type: "shop", icon: "🛒", label: "Händler" },
  { type: "event", icon: "✨", label: "Ereignis (kommt später)" },
  { type: "challenge", icon: "🎸", label: "Herausforderung (Figur mit Angebot)" },
  { type: "empty", icon: "·", label: "Weg / leer" },
];

export type AdvPlace = {
  id: string;
  name: string;
  icon: string;
  /** Position auf der Karte (0..MAP_W / 0..MAP_H) */
  x: number;
  y: number;
  type: AdvPlaceType;
  text: string;
  /** Gegner nacheinander (z. B. Dungeon mit 3 Kämpfen); leer = kein Kampf.
   *  (Kampf-)Spielweise siehe style. */
  enemies: AdvEnemy[];
  /** Spielweise der Kämpfe hier */
  style: AdvStyle;
  /** nur Round the Pinball: Spielzeit je Kampf (Minuten) */
  playMinutes: number | null;
  /** Gold, wenn alle Gegner hier besiegt sind (bei Wiederkehrern: je Sieg) */
  rewardGold: number;
  /** Erfahrung je gewonnenem Kampf */
  rewardXp: number;
  /** Gegenstand, wenn alle Gegner hier besiegt sind (z. B. "bergschluessel") */
  rewardItem: string | null;
  /** Voraussetzung: so viele gewonnene Kämpfe insgesamt */
  requiresWins: number;
  /** Voraussetzung: dieser Gegenstand */
  requiresItem: string | null;
  /** 💾 Speicherpunkt (beim Ankommen wird gespeichert) */
  save: boolean;
  /** Rasten: so viele Herzen heilen (0 = keine Heilung, 99 = alle) … */
  healHearts: number;
  /** … für so viel Gold (0 = gratis) */
  healCost: number;
  /** 👑 einmalig (bleibt besiegt) oder 🐀 Wiederkehrer (bei jedem Betreten wieder da) */
  repeat: "once" | "respawn";
  /** Kapitel geschafft, wenn dieser Ort besiegt ist */
  final: boolean;
  /** Flipper-Wahl: 1) Wunschflipper (Name) 2) Wunsch-Tags (lib/machineTags) 3) zufällig */
  wishMachine: string | null;
  wishTags: string[];
  /** 🏪 Händler hier: kein / klein (Tränke + Einfaches) / groß (wechselndes Angebot) */
  shop: AdvShopSize;
  /** 📜 Zauber, die man hier lernen kann (z. B. im Tempel) */
  teach: string[];
  /** 📜 Zauber als Belohnung, wenn alle Gegner hier besiegt sind */
  rewardSpell: string | null;
  /** 🚪 kein Rückzug: wer hier ist, kommt erst raus, wenn alle Gegner besiegt sind (oder mit 🏃 Fluchttrank) */
  noRetreat: boolean;
  /** ⚔️ alle Gegner gleichzeitig in EINEM Matchplay-Match (höchstens 3 + Held); sonst nacheinander */
  together: boolean;
  /** ⏱️ Time-Attack: so viel % vom normalen Zeitlimit (100 = normal, Boss z. B. 80 = knapper) */
  timeTight: number;
  /** 🏰 Ortskarte: eigener Grundriss mit Räumen (null = normaler Ort) */
  rooms: AdvRooms | null;
  /** 🎸 Herausforderung hier (Figur mit Angebot) */
  challenge: AdvChallenge | null;
  /** 📋 Anschlagbrett mit Aufträgen */
  board: boolean;
  /** 🎲 Zufallsort: Gegner werden bei jedem Besuch neu ausgewürfelt (enemies wird dann nicht benutzt) */
  random: AdvRandomSpec | null;
  /** 🌀 Zauberpfad: Räume werden bei jedem Betreten neu gewürfelt; erst mit dem Pfad-Wächter wird er fest (null = normaler Ort) */
  magic?: AdvMagicPath | null;
};

/**
 * 🌀 Zauberpfad (Nutzer 2026-12-01): hinter dem Ort liegen 2–4 Räume + Pfad-Wächter, bei jedem Betreten neu gewürfelt.
 * Umkehren oder Game Over → der Pfad löst sich auf (nächstes Mal anders). Wächter besiegt → "Zauber gebrochen",
 * der Pfad bleibt für immer so (world.magicRooms) + Belohnung des Orts. Im Pfad kein Speichern (Speicherpunkt = der Ort davor).
 */
export type AdvMagicPath = {
  roomsMin: number;
  roomsMax: number;
  eloMin: number;
  eloMax: number;
  kinds: AdvBotKind[];
  /** höchstens so viel Gold je Schatzraum */
  treasureGold: number;
  /** 👑 Pfad-Wächter am Ende */
  guardian: AdvEnemy;
};

// 🏰 Ortskarten (Schritt 11): Räume auf einem kleinen Raster (x 0..4, y 0..2), Wege dazwischen, Türen mit Schlüssel
export type AdvRoomType = "entry" | "fight" | "treasure" | "trap" | "boss" | "empty";
export const ROOM_TYPES: { type: AdvRoomType; icon: string; label: string }[] = [
  { type: "entry", icon: "🚪", label: "Eingang" },
  { type: "fight", icon: "⚔️", label: "Kampf" },
  { type: "treasure", icon: "💰", label: "Schatz" },
  { type: "trap", icon: "🕳️", label: "Falle" },
  { type: "boss", icon: "👑", label: "Boss-Raum (geschafft = Ort geschafft)" },
  { type: "empty", icon: "·", label: "Gang / leer" },
];
export type AdvRoom = {
  id: string;
  name: string;
  icon: string;
  x: number;
  y: number;
  type: AdvRoomType;
  text: string;
  enemies: AdvEnemy[];
  together: boolean;
  /** Schatz: Gold, Gegenstand (Ausrüstung/Trank/Geschichte) und/oder Schlüssel */
  treasureGold: number;
  treasureItem: string | null;
  givesKey: string | null;
  /** Falle */
  trapHeart: boolean;
  trapGold: number;
};
export type AdvRoomLink = { from: string; to: string; lockedBy: string | null };
export type AdvRooms = { list: AdvRoom[]; links: AdvRoomLink[] };
export const ROOM_COLS = 5;
export const ROOM_ROWS = 3;
/** Schlüssel, die nur in einer Ortskarte gelten */
export const ROOM_KEYS: { key: string; icon: string; name: string }[] = [
  { key: "eisenschluessel", icon: "🗝️", name: "Eisenschlüssel" },
  { key: "goldschluessel", icon: "🔑", name: "Goldschlüssel" },
  { key: "kristallschluessel", icon: "💠", name: "Kristallschlüssel" },
  { key: "knochenschluessel", icon: "🦴", name: "Knochenschlüssel" },
];
export function roomKeyDef(k: string | null | undefined) {
  return ROOM_KEYS.find((x) => x.key === k) ?? null;
}
export type AdvRoomProgress = { room: string; visited: string[]; done: string[]; keys: string[]; defeated: Record<string, number> };

export type AdvDanger = "safe" | "normal" | "danger";
export type AdvPath = { from: string; to: string; danger: AdvDanger };

export type AdvMapData = {
  start: string;
  places: AdvPlace[];
  paths: AdvPath[];
  /** 🏞️ Landschaft (nur Optik: Wald, Berge, Fluss …) – siehe lib/adventureTerrain.ts */
  terrain?: AdvTerrain[];
  /** 👥 Gruppen-Zuschlag dieser Karte in % (Gegner stärker / Time-Attack-Limits knapper), Standard GROUP_ENEMY_PCT */
  groupPct?: number;
  /** 💰 eigene Preise dieser Karte (Schlüssel = Gegenstand/Trank/Zauber/RELIC_KEY); fehlt = Standardpreis */
  prices?: Record<string, number>;
};

export const MAP_W = 1000;
export const MAP_H = 700;

// ─────────────────────────────────────────────────────────────────────────────
// Gegenstände (Etappe 1: nur Story-Gegenstände – Schlüssel, Siegel, Herz-Kristall)

export type AdvItemDef = { key: string; icon: string; name: string; hint: string };

export const ADV_ITEMS: AdvItemDef[] = [
  { key: "bergschluessel", icon: "🗝️", name: "Bergschlüssel", hint: "öffnet das Tor am Bergpass" },
  { key: "schlosssiegel", icon: "🔮", name: "Schlosssiegel", hint: "öffnet die Tore von Schloss Schwarzstahl" },
  { key: "ritterruestung", icon: "🛡️", name: "Ritterrüstung", hint: "wird als Rüstung angelegt (Gegner −15 %)" },
  { key: "herzkristall", icon: "💎", name: "Herz-Kristall", hint: "+1 ❤️ für immer (auf dieser Karte)" },
  { key: "herzdesflippers", icon: "🌟", name: "Herz des Flippers", hint: "nur gegen den Endboss: deine Boni zählen bis +60 % statt +30 %" },
];

// 🌟 Herz des Flippers (Nutzer 2026-11-29): teures Ziel zum Gold-Sparen – zu kaufen, wo Zauber gelehrt werden
// (Kugeltempel). Wirkt NUR gegen den Endboss der Karte (place.final): Grenze für den Helden +60 % statt +30 %.
// Bleibt bis zum Ende des Abenteuers (wird nicht verbraucht – neue Abenteuer starten ohne Ausrüstung).
export const RELIC_KEY = "herzdesflippers";
export const RELIC_PRICE = 400;

/** 💰 Standardpreis (ohne Karten-Einstellung): Trank/Ausrüstung, Zauber, Herz des Flippers */
export function defaultPrice(key: string): number | null {
  if (key === RELIC_KEY) return RELIC_PRICE;
  return itemPrice(key) ?? heroSpellDef(key)?.price ?? null;
}

/** 💰 Preis auf dieser Karte (Admin-Einstellung, sonst Standard) – vor Rabatten (Handelsgeschick, Wanderhändler) */
export function mapPrice(map: AdvMapData, key: string): number | null {
  const own = map.prices?.[key];
  if (typeof own === "number" && Number.isFinite(own) && own >= 0) return own;
  return defaultPrice(key);
}
export const RELIC_HERO_CAP = 60;

export function advItem(key: string | null | undefined): AdvItemDef | null {
  return ADV_ITEMS.find((i) => i.key === key) ?? null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Held: Erfahrung → Stufe → Titel

export const MAX_LEVEL = 20;

/** Erfahrung, ab der Stufe L erreicht ist (L2 = 50, L3 = 150, L4 = 300 …) */
export function xpForLevel(level: number): number {
  const l = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  return 25 * (l - 1) * l;
}

export function levelForXp(xp: number): number {
  let l = 1;
  while (l < MAX_LEVEL && xp >= xpForLevel(l + 1)) l++;
  return l;
}

/** ❤️ Stufen-Herzen (Nutzer 2026-11-30): +1 Herz je 5 Stufen (Stufe 5 = +1, 10 = +2, 15 = +3, 20 = +4) */
export function levelHearts(level: number): number {
  return Math.floor(Math.max(1, Math.min(MAX_LEVEL, level)) / 5);
}

/** nächste Stufe, die ein Herz bringt (null = keine mehr) */
export function nextHeartLevel(level: number): number | null {
  const n = (Math.floor(level / 5) + 1) * 5;
  return n <= MAX_LEVEL ? n : null;
}

/**
 * ❤️ Stufen-Herzen in den Spielstand einrechnen – beim Laden des Abenteuers (auch alte Stände):
 * fehlen Herzen (Stufe gestiegen) → max. Herzen + aktuelle Herzen erhöhen; zu viele (⏪ Erfahrung zurück) → wieder abziehen.
 * Gilt für den laufenden Stand UND den Speicherstand (Game Over bringt sie nicht wieder weg).
 */
export function syncLevelHearts(st: AdvState, leaderXp: number, mates: { id: string; xp: number }[]): AdvState {
  const fix = (w: AdvWorld): AdvWorld => {
    const out = cloneWorld(w);
    const want = levelHearts(levelForXp(leaderXp));
    const d = want - (out.lvHearts ?? 0);
    if (d) {
      out.maxHearts = Math.max(1, out.maxHearts + d);
      out.hearts = Math.max(0, Math.min(out.maxHearts, out.hearts + Math.max(0, d)));
      out.lvHearts = want;
    }
    out.party = (out.party ?? []).map((m) => {
      const mate = mates.find((x) => String(x.id) === String(m.heroId));
      if (!mate) return m;
      const mw = levelHearts(levelForXp(mate.xp));
      const md = mw - (m.lvHearts ?? 0);
      if (!md) return m;
      const max = Math.max(1, m.maxHearts + md);
      return { ...m, maxHearts: max, hearts: Math.max(0, Math.min(max, m.hearts + Math.max(0, md))), lvHearts: mw };
    });
    return out;
  };
  return { ...st, world: fix(st.world), saved: st.saved ? fix(st.saved) : st.saved };
}

export function heroTitle(level: number): string {
  if (level >= 20) return "Legende";
  if (level >= 15) return "Held";
  if (level >= 10) return "Ritter";
  if (level >= 5) return "Abenteurer";
  return "Lehrling";
}

// ─────────────────────────────────────────────────────────────────────────────
// Spielstand

export type AdvWorld = {
  place: string;
  hearts: number;
  maxHearts: number;
  gold: number;
  visited: string[];
  /** je Ort: so viele Gegner (der Reihe nach) besiegt */
  defeated: Record<string, number>;
  /** Orte, deren Gegner (einmalig) alle besiegt sind */
  cleared: string[];
  items: string[];
  /** gewonnene Kämpfe insgesamt (für Voraussetzungen wie "3 Siege") */
  wins: number;
  /** 🎒 angelegte Ausrüstung (je Platz eine) */
  equip: { weapon: string | null; armor: string | null; amulet: string | null };
  /** 🧪 Tränke in der Tasche (höchstens POTION_SLOTS) */
  potions: string[];
  /** Tränke, die für den nächsten Kampf bereitliegen */
  prep: string[];
  /** Besuche je Ort (Händler-Angebot wechselt je Besuch) */
  visits: Record<string, number>;
  /** 🔮 angekündigter Gegner-Zauber am aktuellen Ort (vor dem Kampf) */
  encounter: { placeId: string; enemyIndex: number; spell: AdvSpellKey | null } | null;
  /** 📜 gelernte Zauber → Ladungen */
  spells: Record<string, number>;
  /** 📜 Zauber, die im nächsten Kampf gewirkt werden */
  castPrep: string[];
  /** 🕯️ per Lichtzauber aufgedeckte Orte (sichtbar ohne Besuch) */
  revealed: string[];
  /** 💀 verflucht: −5 % Score, bis man im Tempel (volle Heilung) rastet */
  cursed: boolean;
  /** 💰 Gold-Bremse: Siege gegen Wiederkehrer je Ort und Tag */
  respawnWins: Record<string, { day: string; n: number }>;
  /** 🛤️ unterwegs angehalten (Weg-Ereignis): von → nach, Stelle auf dem Weg (0..1) */
  travel: { from: string; to: string; at: number; event: AdvEvent } | null;
  /** 🎲 ausgewürfelte Gegner je Zufallsort */
  generated: Record<string, AdvEnemy[]>;
  /** 🏰 Fortschritt je Ortskarte + in welcher man gerade ist */
  rooms: Record<string, AdvRoomProgress>;
  /** 🌀 gewürfelte Räume der Zauberpfade (je Ort) – nach dem Umkehren weg, nach dem Sieg für immer */
  magicRooms?: Record<string, AdvRooms>;
  insideAt: string | null;
  /** 🎸 geschaffte Herausforderungen (einmalig) + je Ort: bei welchem Besuch zuletzt gespielt */
  challengesDone: string[];
  challengeVisit: Record<string, number>;
  /** 📋 angenommener Auftrag + heute schon genommene */
  quest: AdvQuest | null;
  questsTaken: string[];
  /** 👥 Gruppe (Schritt 13): die MITSPIELER (ohne den Anführer, dessen Herzen sind hearts/maxHearts).
   *  Herzen je Held; Gold, Tasche, Ausrüstung gehören allen. Fällt einer auf 0 → Game Over für alle. */
  party: AdvPartyMember[];
  /** ❤️ schon eingerechnete Stufen-Herzen des Helden, der gestartet hat (levelHearts) */
  lvHearts?: number;
};

/** 👥 Kampf eines Mitspielers (eigenes Match im selben Kampf) */
export type AdvFightMate = {
  heroId: string;
  name: string;
  profileId: string;
  matchId: string;
  machineName: string | null;
  /** ⏱️ Time-Attack: eigene Aufgabe + eigenes Limit (Sekunden, mit Boni und Gruppen-Zuschlag) */
  task?: { id: string; title: string; difficulty: string; baseLimitSec: number; limitSec: number; learned: boolean } | null;
  /** 🎯 Score-Ziel (Herausforderung): eigenes Ziel + Herkunft */
  target?: number | null;
  avg?: number | null;
  pct?: number | null;
};

/** 👥 Mitspieler in der Gruppe (Herzen je Held) */
export type AdvPartyMember = {
  heroId: string;
  name: string;
  hearts: number;
  maxHearts: number;
  /** ❤️ schon eingerechnete Stufen-Herzen (levelHearts) */
  lvHearts?: number;
};

export type AdvFight = {
  /** Turnier, in dem der Kampf läuft (je Spielweise eins) */
  code: string;
  style: AdvStyle;
  placeId: string;
  enemyIndex: number;
  enemyName: string;
  matchId: string;
  roundNumber: number;
  machineName: string | null;
  /** 🔄 Ausweich-Flipper (kein passender Flipper frei) */
  fallback: boolean;
  /** 🧪 für diesen Kampf benutzte Tränke */
  potions?: string[];
  /** 🔮 Zauber des Gegners in diesem Kampf (spellBlocked = vom Bannring abgewehrt) */
  spell?: AdvSpellKey | null;
  spellBlocked?: boolean;
  /** 🎲 Glückstrank schon benutzt (Flipper neu ausgelost) */
  rerolled?: boolean;
  /** Spieler-ID des Bots im Match (👁️ Seherauge zeigt seine Würfe) */
  botPlayerId?: string | null;
  /** 📜 in diesem Kampf gewirkte Zauber des Helden */
  spellsCast?: string[];
  /** 🛤️ Kampf unterwegs (Weg-Ereignis) – Gegner steht hier statt auf der Karte */
  pathEnemy?: AdvEnemy | null;
  /** ⚔️ alle restlichen Gegner des Orts gleichzeitig in einem Match */
  together?: boolean;
  /** Spieler-IDs aller Bots im Match (gleichzeitig) */
  botPlayerIds?: string[];
  /** 🏰 Kampf in diesem Raum der Ortskarte */
  roomId?: string | null;
  /** 👥 Gruppe (Schritt 13b): Matches der Mitspieler – parallel an eigenen Flippern gegen dieselben Gegner */
  mates?: AdvFightMate[];
  /** 🎸 Herausforderung: Art, Score-Ziel, Einsatz */
  challenge?: {
    placeId: string;
    kind: "score" | "task" | "duel";
    target: number | null;
    stake: number;
    /** 🎯 Score-Ziel: woher das Ziel kommt (dein Ø + Aufschlag, oder fester Wert) */
    avg?: number | null;
    pct?: number | null;
  } | null;
  /** 🏷️ Tags des Kampf-Flippers (für 📋 Aufträge) */
  machineTags?: string[];
  /** ⏱️ Time-Attack: Aufgabe + Zeitlimit (Sekunden; limitSec = mit Boni) */
  task?: { id: string; title: string; difficulty: string; baseLimitSec: number; limitSec: number; learned: boolean } | null;
};

/** 🧮 Bonus-Rechnung eines Kampfs (immer sichtbar – Statistik bleibt echt) */
export type AdvCalcPart = { label: string; pct: number };
export type AdvCalc = {
  enemyName: string;
  heroScore: number;
  heroPct: number;
  heroAdj: number;
  heroParts: AdvCalcPart[];
  enemyScore: number;
  enemyPct: number;
  enemyAdj: number;
  enemyParts: AdvCalcPart[];
  /** 👑 Boss-Zuschlag (zusätzlich zur Grenze) */
  bossPct?: number;
  /** ⏱️ Time-Attack: Zeit gegen Limit */
  time?: { timeMs: number | null; baseLimitSec: number; limitSec: number; task: string } | null;
  /** 👥 Gruppenkampf: Ergebnis je Held (Anführer zuerst), Gruppen-Zuschlag der Gegner, Wertung */
  group?: { name: string; heroScore: number; heroAdj: number; enemyScore: number; enemyAdj: number; won: boolean; heroPct?: number; heroParts?: AdvCalcPart[] }[] | null;
  /** 👥🎯 Gruppe beim Score-Ziel: "gegen" ist das eigene Ziel */
  groupTarget?: boolean;
  groupPct?: number;
  teamMode?: "any" | "avg";
  /** 👥 Gruppen-Time-Attack: je Held Aufgabe, Zeit und Limit */
  groupTime?: { name: string; task: string; timeMs: number | null; limitSec: number; won: boolean }[] | null;
  /** 🎯 Score-Ziel (Herausforderung): "Gegner" ist hier das Ziel – Erklärung, wie es entstanden ist */
  target?: { avg: number | null; pct: number | null } | null;
  won: boolean;
  notes: string[];
};

export type AdvLogEntry = { at: string; icon: string; text: string };

/** 📟 Display-Meldung nach einem Kampf: an welchen Flippern, was passiert ist */
export type AdvDisplayNews = {
  at: string;
  kind: "win" | "loss" | "levelup" | "gameover" | "chapter";
  /** Flipper, an denen gekämpft wurde (leer = an allen Displays des Abenteuers) */
  machines: string[];
  lines: [string, string, string];
  boss?: boolean;
};

export type AdvState = {
  v: 1;
  world: AdvWorld;
  /** 💾 Stand am letzten Speicherpunkt */
  saved: AdvWorld;
  savedAt: string | null;
  fight: AdvFight | null;
  /** Matches, deren Ergebnis schon verbucht ist */
  resolved: string[];
  /** in diesem Abenteuer verdiente Erfahrung (der Held behält sie auf allen Karten) */
  xpGained: number;
  finished: boolean;
  /** 🐉 Endboss besiegt, Kapitel aber noch nicht abgeschlossen (man darf noch umherlaufen – Nutzer 2026-11-29) */
  bossBeaten?: boolean;
  log: AdvLogEntry[];
  /** ⏪ Schrittzähler (Nutzer 2026-11-28): startet bei 0, jedes Ereignis +1, "Zurück" −1 */
  step: number;
  /** ⏪ Stände VOR den bisherigen Schritten (neuester zuletzt) – zum Zurückgehen */
  history: AdvHistoryEntry[];
  /** ⏪ Stand vor dem laufenden Kampf (Zurück bricht ihn ab; nach dem Verbuchen wird daraus der Schritt) */
  fightBase: AdvSnapshot | null;
  /** 🧮 Rechnung des letzten Kampfs */
  lastCalc: AdvCalc | null;
  /** letzter Kampf verloren (⏳ Zeitschleife möglich) */
  lastFightLost: boolean;
  /** 🎚️ Schwierigkeit (beim Start gewählt) */
  difficulty: AdvDifficulty;
  /** ⭐ Fähigkeiten des Helden (vom Server aus adventure_heroes.skills übernommen – nicht Teil des Spielstands) */
  heroSkills?: string[];
  /** 👥 alle Helden der Gruppe (Anführer zuerst) – zum Finden des Abenteuers je Held */
  partyHeroIds?: string[];
  /** 🏷️ Tags der Flipper an der Location (vom Server beim Laden, nicht Teil des Spielstands) – nur machbare Aufträge */
  locationTags?: string[];
  /** 📟 kurze Meldungen fürs LED-Display (Sieg/Niederlage/Stufe) – das Display zeigt sie ~1 Minute groß an */
  displayNews?: AdvDisplayNews[];
  /** 👥 ⭐ Fähigkeiten je Held (vom Server, nicht gespeichert). heroSkills = alle zusammen (für Gemeinsames: Preise, Gold, Zauber) */
  partySkills?: Record<string, string[]>;
};

/** ⭐ eigene Fähigkeiten eines Helden (heroId null = der Held, der das Abenteuer gestartet hat) */
export function skillsOf(st: AdvState, heroId: string | null): string[] {
  const id = heroId ?? st.partyHeroIds?.[0] ?? "";
  return st.partySkills?.[id] ?? st.heroSkills ?? [];
}

/** Spielstand ohne Verlauf (für den Verlauf selbst) */
export type AdvSnapshot = Omit<AdvState, "history" | "fightBase">;
export type AdvHistoryEntry = {
  /** Zählerstand VOR diesem Schritt */
  step: number;
  kind: "move" | "heal" | "endEvening" | "fight" | "buy" | "potion" | "spell" | "event";
  snap: AdvSnapshot;
  /** nur Kampf: Turnier + Match, die beim Zurückgehen gelöscht werden, und die verbuchte Erfahrung */
  code?: string;
  matchId?: string;
  xp?: number;
};

const LOG_MAX = 40;
/** so viele Schritte kann man zurück */
const HISTORY_MAX = 40;
/** im Verlauf gespeicherte Tagebuch-Einträge je Stand (spart Platz) */
const SNAP_LOG = 12;
const START_HEARTS = 3;
/** deutlicher Sieg: eigener Score mindestens 130 % vom Gegner → Extra-Gold */
const CLEAR_WIN_FACTOR = 1.3;
const CLEAR_WIN_GOLD = 10; // deutlicher Sieg (vorher 15, Nutzer 2026-11-29)

function cloneWorld(w: AdvWorld): AdvWorld {
  return {
    ...w,
    visited: [...w.visited],
    defeated: { ...w.defeated },
    cleared: [...w.cleared],
    items: [...w.items],
    equip: { ...w.equip },
    potions: [...w.potions],
    prep: [...w.prep],
    visits: { ...w.visits },
    encounter: w.encounter ? { ...w.encounter } : null,
    spells: { ...w.spells },
    castPrep: [...w.castPrep],
    revealed: [...w.revealed],
    respawnWins: { ...w.respawnWins },
    travel: w.travel ? { ...w.travel, event: { ...w.travel.event } } : null,
    generated: { ...w.generated },
    challengesDone: [...(w.challengesDone ?? [])],
    challengeVisit: { ...(w.challengeVisit ?? {}) },
    quest: w.quest ? { ...w.quest } : null,
    questsTaken: [...(w.questsTaken ?? [])],
    party: (w.party ?? []).map((m) => ({ ...m })),
    magicRooms: { ...(w.magicRooms ?? {}) },
    rooms: Object.fromEntries(
      Object.entries(w.rooms ?? {}).map(([k, v]) => [k, { ...v, visited: [...v.visited], done: [...v.done], keys: [...v.keys], defeated: { ...v.defeated } }])
    ),
  };
}

function withLog(st: AdvState, icon: string, text: string, now: Date): AdvState {
  return { ...st, log: [...st.log, { at: now.toISOString(), icon, text }].slice(-LOG_MAX) };
}

export function placeById(map: AdvMapData, id: string | null | undefined): AdvPlace | null {
  return map.places.find((p) => p.id === id) ?? null;
}

export function initialState(map: AdvMapData, now = new Date(), difficulty: AdvDifficulty = "normal"): AdvState {
  const start = placeById(map, map.start) ?? map.places[0];
  const world: AdvWorld = {
    place: start?.id ?? "",
    hearts: START_HEARTS,
    maxHearts: START_HEARTS,
    gold: 0,
    visited: start ? [start.id] : [],
    defeated: {},
    cleared: [],
    items: [],
    wins: 0,
    equip: { weapon: null, armor: null, amulet: null },
    potions: [],
    prep: [],
    visits: start ? { [start.id]: 1 } : {},
    encounter: null,
    spells: {},
    castPrep: [],
    revealed: [],
    cursed: false,
    respawnWins: {},
    travel: null,
    generated: {},
    rooms: {},
    insideAt: null,
    challengesDone: [],
    challengeVisit: {},
    quest: null,
    questsTaken: [],
    party: [],
  };
  return withLog(
    {
      v: 1,
      world,
      saved: cloneWorld(world),
      savedAt: now.toISOString(),
      fight: null,
      resolved: [],
      xpGained: 0,
      finished: false,
      log: [],
      step: 0,
      history: [],
      fightBase: null,
      lastCalc: null,
      lastFightLost: false,
      difficulty,
    },
    "🗺️",
    `Das Abenteuer beginnt in ${start?.name ?? "?"}.`,
    now
  );
}

/** Spielstand aus der DB lesen (fehlertolerant) */
export function parseState(raw: unknown, map: AdvMapData): AdvState {
  const s = raw as Partial<AdvState> | null;
  if (!s || typeof s !== "object" || !s.world) return initialState(map);
  const fixWorld = (w: Partial<AdvWorld> | undefined): AdvWorld => ({
    place: String(w?.place ?? map.start),
    hearts: Number(w?.hearts ?? START_HEARTS),
    maxHearts: Number(w?.maxHearts ?? START_HEARTS),
    gold: Number(w?.gold ?? 0),
    visited: Array.isArray(w?.visited) ? w!.visited.map(String) : [map.start],
    defeated: w?.defeated && typeof w.defeated === "object" ? { ...w.defeated } : {},
    cleared: Array.isArray(w?.cleared) ? w!.cleared.map(String) : [],
    items: Array.isArray(w?.items) ? w!.items.map(String) : [],
    wins: Number(w?.wins ?? 0),
    equip: {
      weapon: w?.equip?.weapon ?? null,
      armor: w?.equip?.armor ?? null,
      amulet: w?.equip?.amulet ?? null,
    },
    potions: Array.isArray(w?.potions) ? w!.potions.map(String) : [],
    prep: Array.isArray(w?.prep) ? w!.prep.map(String) : [],
    visits: w?.visits && typeof w.visits === "object" ? { ...w.visits } : {},
    encounter: w?.encounter ?? null,
    spells: w?.spells && typeof w.spells === "object" ? { ...w.spells } : {},
    castPrep: Array.isArray(w?.castPrep) ? w!.castPrep.map(String) : [],
    revealed: Array.isArray(w?.revealed) ? w!.revealed.map(String) : [],
    cursed: w?.cursed === true,
    respawnWins: w?.respawnWins && typeof w.respawnWins === "object" ? { ...w.respawnWins } : {},
    travel: w?.travel && w.travel.event ? w.travel : null,
    generated: w?.generated && typeof w.generated === "object" ? { ...w.generated } : {},
    rooms: w?.rooms && typeof w.rooms === "object" ? { ...w.rooms } : {},
    magicRooms: w?.magicRooms && typeof w.magicRooms === "object" ? { ...w.magicRooms } : {},
    insideAt: typeof w?.insideAt === "string" ? w.insideAt : null,
    challengesDone: Array.isArray(w?.challengesDone) ? w!.challengesDone.map(String) : [],
    challengeVisit: w?.challengeVisit && typeof w.challengeVisit === "object" ? { ...w.challengeVisit } : {},
    quest: w?.quest ?? null,
    questsTaken: Array.isArray(w?.questsTaken) ? w!.questsTaken.map(String) : [],
    party: Array.isArray(w?.party)
      ? w!.party
          .filter((m) => m && typeof m.heroId === "string")
          .map((m) => ({
            heroId: String(m.heroId),
            name: String(m.name ?? "Held"),
            hearts: Number(m.hearts ?? START_HEARTS),
            maxHearts: Number(m.maxHearts ?? START_HEARTS),
            lvHearts: Number(m.lvHearts ?? 0) || 0,
          }))
      : [],
    lvHearts: Number(w?.lvHearts ?? 0) || 0,
  });
  const world = fixWorld(s.world);
  return {
    v: 1,
    world,
    saved: s.saved ? fixWorld(s.saved) : cloneWorld(world),
    savedAt: s.savedAt ?? null,
    fight: s.fight ?? null,
    resolved: Array.isArray(s.resolved) ? s.resolved.map(String) : [],
    xpGained: Number(s.xpGained ?? 0),
    finished: s.finished === true,
    bossBeaten: s.bossBeaten === true,
    log: Array.isArray(s.log) ? s.log.slice(-LOG_MAX) : [],
    step: Number(s.step ?? 0),
    history: Array.isArray(s.history) ? (s.history as AdvHistoryEntry[]).slice(-HISTORY_MAX) : [],
    fightBase: (s.fightBase as AdvSnapshot | null | undefined) ?? null,
    lastCalc: (s.lastCalc as AdvCalc | null | undefined) ?? null,
    lastFightLost: s.lastFightLost === true,
    difficulty: s.difficulty === "easy" || s.difficulty === "hard" ? s.difficulty : "normal",
    heroSkills: Array.isArray(s.heroSkills) ? s.heroSkills.map(String) : [],
    partyHeroIds: Array.isArray(s.partyHeroIds) ? s.partyHeroIds.map(String) : undefined,
    displayNews: Array.isArray(s.displayNews) ? (s.displayNews as AdvDisplayNews[]).slice(-4) : [],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 👥 Gruppe (Schritt 13a)

/** Gruppe beim Start eintragen: Mitspieler mit vollen Herzen (wie der Anführer) */
export function withParty(st: AdvState, leaderHeroId: string, members: { heroId: string; name: string }[]): AdvState {
  // ❤️ ohne die Stufen-Herzen des Anführers – die eigenen rechnet syncLevelHearts beim Laden dazu
  const base = Math.max(1, st.world.maxHearts - (st.world.lvHearts ?? 0));
  const party: AdvPartyMember[] = members.map((m) => ({ heroId: m.heroId, name: m.name, hearts: base, maxHearts: base, lvHearts: 0 }));
  return {
    ...st,
    world: { ...cloneWorld(st.world), party: party.map((m) => ({ ...m })) },
    saved: { ...cloneWorld(st.saved), party: party.map((m) => ({ ...m })) },
    partyHeroIds: [leaderHeroId, ...members.map((m) => m.heroId)],
  };
}

/** 👥 alle Herzen voll (Gruppe) – z. B. nach Game Over */
function fullHearts(w: AdvWorld): AdvWorld {
  return { ...w, hearts: w.maxHearts, party: (w.party ?? []).map((m) => ({ ...m, hearts: m.maxHearts })) };
}

/** 👥 hat irgendwer in der Gruppe noch nicht alle Herzen? */
export function partyNeedsHearts(w: AdvWorld): boolean {
  return w.hearts < w.maxHearts || (w.party ?? []).some((m) => m.hearts < m.maxHearts);
}

// ─────────────────────────────────────────────────────────────────────────────
// ⏪ Schritte zählen + zurückgehen (zum Testen; "als ob es nie passiert wäre" – Nutzer 2026-11-28)

export function snapshotOf(st: AdvState): AdvSnapshot {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { history, fightBase, heroSkills, partySkills, ...rest } = st;
  return { ...rest, world: cloneWorld(st.world), saved: cloneWorld(st.saved), log: st.log.slice(-SNAP_LOG) };
}

/** nach einer Aktion: Zähler +1, Stand davor in den Verlauf (Kampf: Stand vor dem Kampf) */
export function recordStep(
  prev: AdvState,
  next: AdvState,
  kind: AdvHistoryEntry["kind"],
  extra?: { code?: string; matchId?: string; xp?: number }
): AdvState {
  const snap = kind === "fight" && prev.fightBase ? prev.fightBase : snapshotOf(prev);
  return {
    ...next,
    step: prev.step + 1,
    history: [...prev.history, { step: prev.step, kind, snap, ...(extra ?? {}) }].slice(-HISTORY_MAX),
    fightBase: null,
  };
}

/** ⏪ Ein Schritt zurück. Laufender Kampf → abbrechen (Zähler bleibt). Sonst letzten Schritt rückgängig (−1).
 *  deleteMatch: Runde/Match, die gelöscht werden müssen; xp: Erfahrung, die der Held wieder abgeben muss. */
export function undoStep(
  st: AdvState
): { ok: true; state: AdvState; deleteMatch: { code: string; matchId: string } | null; xp: number; text: string } | { ok: false; error: string } {
  if (st.fight) {
    const base = st.fightBase;
    if (!base) return { ok: false, error: "Für diesen Kampf gibt es keinen Stand davor." };
    return {
      ok: true,
      state: { ...base, history: st.history, fightBase: null, heroSkills: st.heroSkills },
      deleteMatch: { code: st.fight.code, matchId: st.fight.matchId },
      xp: 0,
      text: `Kampf gegen ${st.fight.enemyName} abgebrochen`,
    };
  }
  const last = st.history[st.history.length - 1];
  if (!last) return { ok: false, error: "Weiter zurück geht es nicht (Schritt 0)." };
  const label = { move: "Weg", heal: "Rasten", endEvening: "Abend beenden", fight: "Kampf", buy: "Einkauf", potion: "Trank", spell: "Zauber", event: "Ereignis" }[last.kind];
  return {
    ok: true,
    state: { ...last.snap, step: last.step, history: st.history.slice(0, -1), fightBase: null, heroSkills: st.heroSkills },
    deleteMatch: last.kind === "fight" && last.code && last.matchId ? { code: last.code, matchId: last.matchId } : null,
    xp: last.xp ?? 0,
    text: `Schritt ${st.step} zurückgenommen (${label})`,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Karte: Nachbarn, Nebel, Zutritt

export function pathBetween(map: AdvMapData, a: string, b: string): AdvPath | null {
  return map.paths.find((p) => (p.from === a && p.to === b) || (p.from === b && p.to === a)) ?? null;
}

export function neighbors(map: AdvMapData, id: string): string[] {
  const out: string[] = [];
  for (const p of map.paths) {
    if (p.from === id) out.push(p.to);
    else if (p.to === id) out.push(p.from);
  }
  return Array.from(new Set(out));
}

/** 🌫️ sichtbar: besucht ("seen") · Nachbar eines besuchten Orts ("fog") · sonst versteckt */
export function visibility(map: AdvMapData, world: AdvWorld, id: string): "seen" | "fog" | "hidden" {
  if (world.visited.includes(id) || (world.revealed ?? []).includes(id)) return "seen";
  if (world.visited.some((v) => neighbors(map, v).includes(id))) return "fog";
  return "hidden";
}

export function canEnter(place: AdvPlace, world: AdvWorld): { ok: boolean; reason: string | null } {
  if (place.requiresItem && !world.items.includes(place.requiresItem)) {
    const it = advItem(place.requiresItem);
    return { ok: false, reason: `🔒 braucht ${it ? `${it.icon} ${it.name}` : place.requiresItem}` };
  }
  if (place.requiresWins > 0 && world.wins < place.requiresWins) {
    return { ok: false, reason: `🔒 erst nach ${place.requiresWins} gewonnenen Kämpfen (bisher ${world.wins})` };
  }
  return { ok: true, reason: null };
}

/** Gegner eines Orts: fest eingestellt oder (🎲 Zufallsort) beim Betreten ausgewürfelt */
export function enemiesOf(place: AdvPlace, world: AdvWorld): AdvEnemy[] {
  if (place.rooms) {
    // 🏰 Ortskarte: die Gegner des Raums, in dem der Held gerade steht
    const room = currentRoom(place, world);
    return room ? room.enemies : [];
  }
  return place.random ? world.generated?.[place.id] ?? [] : place.enemies;
}

/** 🏰 Raum, in dem der Held gerade steht (nur, wenn er in dieser Ortskarte ist) */
export function currentRoom(place: AdvPlace, world: AdvWorld): AdvRoom | null {
  if (!place.rooms || world.insideAt !== place.id) return null;
  const prog = world.rooms?.[place.id];
  return place.rooms.list.find((r) => r.id === prog?.room) ?? null;
}

/** ⚔️ kämpfen hier alle gleichzeitig? (Ortskarte: Einstellung des Raums) */
export function togetherHere(place: AdvPlace, world: AdvWorld): boolean {
  return place.rooms ? !!currentRoom(place, world)?.together : place.together;
}

/** Gegner, der an diesem Ort gerade wartet (null = keiner / alle besiegt) */
export function currentEnemy(place: AdvPlace, world: AdvWorld): { enemy: AdvEnemy; index: number } | null {
  const list = enemiesOf(place, world);
  if (!list.length) return null;
  if (place.rooms) {
    const room = currentRoom(place, world);
    const prog = world.rooms?.[place.id];
    if (!room || !prog || prog.done.includes(room.id)) return null;
    const ri = prog.defeated[room.id] ?? 0;
    return ri < list.length ? { enemy: list[ri], index: ri } : null;
  }
  if (place.repeat === "once" && world.cleared.includes(place.id)) return null;
  const idx = world.defeated[place.id] ?? 0;
  if (idx >= list.length) return null;
  return { enemy: list[idx], index: idx };
}

/** ⚔️ alle noch nicht besiegten Gegner (für "gleichzeitig") */
export function remainingEnemies(place: AdvPlace, world: AdvWorld): AdvEnemy[] {
  const cur = currentEnemy(place, world);
  return cur ? enemiesOf(place, world).slice(cur.index) : [];
}

/** 🚧 Ein einmaliger Gegner hier versperrt den Weg zu NEUEN Orten (zurück geht immer; Wiederkehrer sind freiwillig) */
export function blockedBy(map: AdvMapData, world: AdvWorld, target: string): AdvEnemy | null {
  const here = placeById(map, world.place);
  if (!here || here.challenge || here.repeat !== "once" || world.visited.includes(target)) return null;
  return currentEnemy(here, world)?.enemy ?? null;
}

/** 🎸 Kampf einer Herausforderung ohne Gegner auf der Karte (Score-Ziel / Aufgabe) – Tränke bleiben in der Tasche */
export function startChallengeFight(
  st: AdvState,
  placeId: string,
  npcName: string,
  fight: Omit<AdvFight, "placeId" | "enemyIndex" | "enemyName">,
  now = new Date()
): AdvResult {
  if (st.fight) return { ok: false, error: "Es läuft schon ein Kampf." };
  return {
    ok: true,
    state: withLog(
      { ...st, fight: { ...fight, placeId, enemyIndex: -1, enemyName: npcName, potions: [], spellsCast: [], spell: null } },
      "🎸",
      `Herausforderung von ${npcName}${fight.machineName ? ` an ${fight.machineName}` : ""}.`,
      now
    ),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Aktionen (alle geben einen neuen Stand zurück oder einen Fehler)

export type AdvResult = { ok: true; state: AdvState; message?: string } | { ok: false; error: string };

function saveHere(st: AdvState, now: Date): AdvState {
  return { ...st, saved: cloneWorld(st.world), savedAt: now.toISOString() };
}

/** 🔮 Würfelt, ob der Gegner hier (vor dem Kampf) einen Zauber wirkt */
export function rollEncounter(place: AdvPlace, world: AdvWorld, rnd: () => number = Math.random): AdvWorld["encounter"] {
  const cur = currentEnemy(place, world);
  if (!cur) return null;
  const sp = cur.enemy.spell && spellDef(cur.enemy.spell) ? cur.enemy.spell : null;
  const chance = Math.max(0, Math.min(100, Number(cur.enemy.spellChance ?? 0)));
  return { placeId: place.id, enemyIndex: cur.index, spell: sp && rnd() * 100 < chance ? sp : null };
}

/** ➡️ zu einem benachbarten Ort ziehen */
/** 🚪 Hier gibt es keinen Rückzug und noch Gegner → Ort verlassen geht nur mit 🏃 Fluchttrank */
// 🌀 Heimweh-Portal (Nutzer 2026-11-29): an Orten weit weg von zu Hause (kürzester Weg auf der Karte – auch durch
// verschlossene Tore – mindestens PORTAL_MIN_STEPS Schritte) geht es gratis direkt zurück zum Start (Heimatdorf).
export const PORTAL_MIN_STEPS = 5;

/** Schritte vom Start (kürzester Weg über alle Wege der Karte); null = nicht verbunden */
/** ❤️ Nächster Ort zum Heilen (Rasten) – kürzester Weg über die Karte, nur betretbare Orte. null = keiner erreichbar */
export function nearestHealPlace(map: AdvMapData, world: AdvWorld): { place: AdvPlace; steps: number } | null {
  const dist = new Map<string, number>([[world.place, 0]]);
  const queue = [world.place];
  while (queue.length) {
    const cur = queue.shift() as string;
    const p = placeById(map, cur);
    if (p && p.healHearts > 0) return { place: p, steps: dist.get(cur) ?? 0 };
    for (const n of neighbors(map, cur)) {
      if (dist.has(n)) continue;
      const np = placeById(map, n);
      if (!np || !canEnter(np, world).ok) continue;
      dist.set(n, (dist.get(cur) ?? 0) + 1);
      queue.push(n);
    }
  }
  return null;
}

/** ⚠️ Helden mit nur noch 1 Herz (Warnung + Tipps) */
export function lowHeartHeroes(world: AdvWorld, firstName: string): string[] {
  return [...(world.hearts === 1 ? [firstName] : []), ...(world.party ?? []).filter((m) => m.hearts === 1).map((m) => m.name)];
}

export function homeDistance(map: AdvMapData, id: string): number | null {
  const dist = new Map<string, number>([[map.start, 0]]);
  const queue = [map.start];
  while (queue.length) {
    const cur = queue.shift() as string;
    if (cur === id) return dist.get(cur) ?? 0;
    for (const n of neighbors(map, cur)) {
      if (dist.has(n)) continue;
      dist.set(n, (dist.get(cur) ?? 0) + 1);
      queue.push(n);
    }
  }
  return dist.get(id) ?? null;
}

/** 🌀 hat dieser Ort ein Heimweh-Portal? */
export function hasPortal(map: AdvMapData, id: string): boolean {
  const d = homeDistance(map, id);
  return d != null && d >= PORTAL_MIN_STEPS;
}

/** 🌀 Heimweh-Portal benutzen: sofort zum Start (ohne Weg-Ereignis), gratis */
export function usePortal(map: AdvMapData, st: AdvState, now = new Date(), rnd: () => number = Math.random): AdvResult {
  if (st.finished) return { ok: false, error: "Das Abenteuer ist geschafft." };
  if (st.fight) return { ok: false, error: "Erst den laufenden Kampf zu Ende spielen." };
  if (st.world.travel) return { ok: false, error: "Du bist unterwegs – erst das Ereignis klären." };
  if (st.world.insideAt) return { ok: false, error: "Erst die Ortskarte über den Eingang verlassen." };
  if (!hasPortal(map, st.world.place)) return { ok: false, error: "Hier gibt es kein Heimweh-Portal." };
  if (trappedHere(map, st.world)) return { ok: false, error: "🚪 Kein Rückzug! Erst alle Gegner hier besiegen." };
  const home = placeById(map, map.start);
  if (!home) return { ok: false, error: "Heimatort nicht gefunden." };
  const from = placeById(map, st.world.place);
  const pre = withLog(st, "🌀", `Heimweh-Portal: von ${from?.name ?? "hier"} zurück nach ${home.name}.`, now);
  return { ok: true, state: arrive(map, pre, cloneWorld(st.world), home, now, rnd) };
}

export function trappedHere(map: AdvMapData, world: AdvWorld): boolean {
  const here = placeById(map, world.place);
  return !!here && here.noRetreat && !!currentEnemy(here, world);
}

export function moveTo(
  map: AdvMapData,
  st: AdvState,
  target: string,
  now = new Date(),
  rnd: () => number = Math.random,
  flee = false
): AdvResult {
  if (st.finished) return { ok: false, error: "Das Abenteuer ist geschafft." };
  if (st.fight) return { ok: false, error: "Erst den laufenden Kampf zu Ende spielen." };
  if (st.world.travel) return { ok: false, error: "Du bist unterwegs – erst das Ereignis klären." };
  if (st.world.insideAt) return { ok: false, error: "Erst die Ortskarte über den Eingang verlassen." };
  const here = st.world.place;
  if (!neighbors(map, here).includes(target)) return { ok: false, error: "Dorthin führt von hier kein Weg." };
  const place = placeById(map, target);
  if (!place) return { ok: false, error: "Ort nicht gefunden." };
  const gate = canEnter(place, st.world);
  if (!gate.ok) return { ok: false, error: gate.reason ?? "Gesperrt." };
  const trapped = trappedHere(map, st.world);
  if (trapped && !flee) return { ok: false, error: "🚪 Kein Rückzug! Erst alle Gegner hier besiegen – oder mit einem 🏃 Fluchttrank fliehen." };
  if (trapped && !st.world.potions.includes("fluchttrank")) return { ok: false, error: "Du hast keinen 🏃 Fluchttrank." };
  const guard = blockedBy(map, st.world, target);
  if (guard && !trapped) return { ok: false, error: `${guard.icon} ${guard.name} versperrt den Weg – erst besiegen oder zurückgehen.` };
  if (trapped && !st.world.visited.includes(target)) return { ok: false, error: "Fliehen geht nur zurück, woher du kamst." };

  const world = cloneWorld(st.world);
  if (trapped) world.potions.splice(world.potions.indexOf("fluchttrank"), 1);
  // 🛤️ Weg-Ereignis? (nicht bei der Flucht) – dann bleibt der Held mitten auf dem Weg stehen
  if (!trapped) {
    const path = pathBetween(map, here, target);
    const ev = path ? rollPathEvent(path.danger, { difficulty: st.difficulty, gold: world.gold }, rnd) : null;
    if (ev) {
      world.travel = { from: here, to: target, at: 0.5, event: ev }; // 🛤️ immer auf halber Strecke (Nutzer 2026-11-29)
      const info = EVENT_INFO[ev.kind];
      return { ok: true, state: withLog({ ...st, world }, info.icon, `Unterwegs nach ${place.name}: ${info.label}`, now) };
    }
  }
  return { ok: true, state: arrive(map, st, world, place, now, rnd, trapped) };
}

/** Ankommen am Ort (Besuche, Wiederkehrer, Zauber-Ankündigung, Speicherpunkt). world wird verändert. */
function arrive(map: AdvMapData, st: AdvState, world: AdvWorld, place: AdvPlace, now: Date, rnd: () => number, fled = false): AdvState {
  const target = place.id;
  const trapped = fled;
  world.travel = null;
  world.place = target;
  if (!world.visited.includes(target)) world.visited.push(target);
  // 🐀 Wiederkehrer: beim Betreten sind die Gegner wieder da
  if (place.repeat === "respawn") world.defeated[target] = 0;
  // 🏰 Ortskarte: hinein (Fortschritt bleibt, wenn man schon mal drin war)
  if (place.rooms && !world.cleared.includes(target)) enterRoomsWorld(place, world);
  // 🎲 Zufallsort: neue Gegner (Wiederkehrer: jedes Mal; einmalig: bis der Ort geschafft ist)
  if (place.random && (place.repeat === "respawn" || (!world.cleared.includes(target) && !world.generated[target]?.length))) {
    world.generated[target] = generateEnemies(place.random, rnd);
    world.defeated[target] = 0;
  }
  world.visits[target] = (world.visits[target] ?? 0) + 1;
  world.encounter = rollEncounter(place, world, rnd);
  let next: AdvState = withLog(
    { ...st, world },
    trapped ? "🏃" : place.icon || "📍",
    trapped ? `Mit dem Fluchttrank entkommen – ${place.name} erreicht.` : `${place.name} erreicht.`,
    now
  );
  if (place.noRetreat && currentEnemy(place, world)) next = withLog(next, "🚪", `Die Tür fällt hinter dir zu – in ${place.name} gibt es keinen Rückzug!`, now);
  const sp = spellDef(world.encounter?.spell);
  const foe = currentEnemy(place, world)?.enemy;
  if (sp && foe) next = withLog(next, "🔮", `${foe.name} murmelt einen Zauber … ${sp.icon} ${sp.name}! (${sp.hint})`, now);
  if (place.save) {
    if (rechargeSpells(world, st.heroSkills)) next = withLog(next, "📜", "Deine Zauber haben sich aufgeladen.", now);
    next = withLog(saveHere(next, now), "💾", `Gespeichert in ${place.name}.`, now);
  }
  return next;
}

// ─────────────────────────────────────────────────────────────────────────────
// 🛤️ Weg-Ereignisse (Schritt 10a)

/** 🧭 Abkürzung: wohin führt der geheime Pfad? Der noch versteckte Ort, der dem Ziel am nächsten liegt (null = keiner).
 *  canGo = man darf dort hin (verschlossene Orte nur ansehen, nicht betreten). */
export function shortcutPlace(map: AdvMapData, world: AdvWorld, targetId: string): { place: AdvPlace; canGo: boolean; reason: string | null } | null {
  const target = placeById(map, targetId);
  if (!target) return null;
  const hidden = map.places.filter((pl) => visibility(map, world, pl.id) === "hidden");
  const near = hidden.sort((a, b) => Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y))[0];
  if (!near) return null;
  const gate = canEnter(near, world);
  return { place: near, canGo: gate.ok, reason: gate.reason };
}

/** Ereignis klären (ohne Kampf): Wegzoll zahlen, Schatz nehmen, Falle, Glücksrad, Händler, Abkürzung → weiter zum Ziel.
 *  "buy:<key>" kauft beim wandernden Händler (bleibt stehen), "ok" zieht weiter. "fight" erledigt die Route. */
export function eventChoice(map: AdvMapData, st: AdvState, choice: string, now = new Date(), rnd: () => number = Math.random): AdvResult {
  const t = st.world.travel;
  if (!t) return { ok: false, error: "Gerade passiert unterwegs nichts." };
  if (st.fight) return { ok: false, error: "Erst den Kampf zu Ende spielen." };
  const target = placeById(map, t.to);
  if (!target) return { ok: false, error: "Ziel nicht gefunden." };
  const ev = t.event;
  const world = cloneWorld(st.world);
  let msg = "";
  let icon = EVENT_INFO[ev.kind].icon;

  if (ev.kind === "robbers") {
    if (choice !== "pay") return { ok: false, error: "Kämpfen oder Wegzoll zahlen." };
    const toll = Math.min(world.gold, ev.toll ?? 0);
    world.gold -= toll;
    msg = `Wegzoll an die Räuber gezahlt (−${toll} Gold).`;
  } else if (ev.kind === "beasts") {
    return { ok: false, error: "Wilde Tiere lassen sich nicht bestechen – kämpfen!" };
  } else if (ev.kind === "merchant") {
    if (choice.startsWith("buy:")) {
      const key = choice.slice(4);
      if (!(ev.offer ?? []).includes(key)) return { ok: false, error: "Das hat er nicht." };
      const pot = potionDef(key);
      const gear = gearDef(key);
      const base = mapPrice(map, key);
      if (base == null) return { ok: false, error: "Nicht zu kaufen." };
      const price = priceFor(Math.ceil(base * MERCHANT_DISCOUNT), st.heroSkills);
      let refund = 0;
      if (pot && world.potions.length >= POTION_SLOTS) return { ok: false, error: `Die Tasche ist voll (${POTION_SLOTS} Tränke).` };
      if (gear) {
        if (world.equip[gear.slot] === key) return { ok: false, error: "Hast du schon angelegt." };
        const old = gearDef(world.equip[gear.slot]);
        refund = old ? Math.floor((old.price ?? 0) / 2) : 0;
      }
      if (world.gold + refund < price) return { ok: false, error: `Zu wenig Gold (${price} nötig).` };
      world.gold = world.gold + refund - price;
      if (pot) world.potions.push(key);
      else if (gear) world.equip[gear.slot] = key;
      if (world.travel) world.travel.event = { ...ev, offer: (ev.offer ?? []).filter((x) => x !== key) };
      const name = pot ? `${pot.icon} ${pot.name}` : `${gear?.icon} ${gear?.name}`;
      return { ok: true, state: withLog({ ...st, world }, "🧳", `Beim wandernden Händler gekauft: ${name} (−${price} Gold).`, now) };
    }
    msg = "Der Händler zieht weiter.";
  } else if (ev.kind === "treasure") {
    if (ev.treasurePotion) {
      const p = potionDef(ev.treasurePotion);
      if (world.potions.length < POTION_SLOTS) {
        world.potions.push(ev.treasurePotion);
        msg = `Schatz: ${p?.icon} ${p?.name} gefunden!`;
      } else {
        const v = Math.floor((p?.price ?? 0) / 2);
        world.gold += v;
        msg = `Schatz: ${p?.icon} ${p?.name} – Tasche voll, für ${v} Gold verkauft.`;
      }
    } else {
      world.gold += ev.treasureGold ?? 0;
      msg = `Schatz: +${ev.treasureGold ?? 0} Gold!`;
    }
  } else if (ev.kind === "trap") {
    if (ev.trapHeart) {
      world.hearts = Math.max(1, world.hearts - 1); // eine Falle allein kostet nie das letzte Herz
      msg = `Falle! −1 ❤️ (${world.hearts}/${world.maxHearts}).`;
    } else {
      const g = Math.min(world.gold, ev.trapGold ?? 0);
      world.gold -= g;
      msg = `Falle! Beim Befreien ${g} Gold verloren.`;
    }
  } else if (ev.kind === "wheel") {
    if (choice === "spin") {
      const bet = Math.min(world.gold, ev.bet ?? 0);
      if (bet <= 0) return { ok: false, error: "Kein Gold zum Setzen." };
      if (rnd() < 0.5) {
        world.gold += bet;
        msg = `Glücksrad: gewonnen! +${bet} Gold.`;
        icon = "🍀";
      } else {
        world.gold -= bet;
        msg = `Glücksrad: verloren. −${bet} Gold.`;
        icon = "🍂";
      }
    } else msg = "Am Glücksrad vorbeigegangen.";
  } else if (ev.kind === "shortcut") {
    // 🧭 versteckten Ort aufdecken (der nächste noch unsichtbare Ort zum Ziel) – "follow": direkt dorthin gehen
    // (einmalig, als Einbahnstraße; verschlossene Orte nur ansehen – Nutzer 2026-11-29)
    const sc = shortcutPlace(map, world, target.id);
    if (choice === "follow") {
      if (!sc) return { ok: false, error: "Der Pfad führt nirgendwohin." };
      if (!sc.canGo) return { ok: false, error: sc.reason ?? "Dort kommst du (noch) nicht hinein." };
      world.revealed.push(sc.place.id);
      const logged = withLog({ ...st, world }, "🧭", `Abkürzung genommen: über einen geheimen Pfad nach ${sc.place.name}.`, now);
      return { ok: true, state: arrive(map, logged, cloneWorld(logged.world), sc.place, now, rnd) };
    }
    if (sc) {
      world.revealed.push(sc.place.id);
      msg = `Abkürzung entdeckt: ${sc.place.name} ist jetzt auf der Karte zu sehen.`;
    } else msg = "Ein schöner Pfad – aber hier gibt es nichts Neues mehr.";
  }
  const logged = withLog({ ...st, world }, icon, msg, now);
  return { ok: true, state: arrive(map, logged, cloneWorld(logged.world), target, now, rnd) };
}

/** 🍺 rasten / heilen (an Orten mit Heilung) */
export function heal(map: AdvMapData, st: AdvState, now = new Date()): AdvResult {
  if (st.fight) return { ok: false, error: "Erst den laufenden Kampf zu Ende spielen." };
  const place = placeById(map, st.world.place);
  if (!place || place.healHearts <= 0) return { ok: false, error: "Hier kann man nicht heilen." };
  const extra = skillsOf(st, null).includes("zaeh") ? 1 : 0;
  if (!partyNeedsHearts(st.world) && !(st.world.cursed && place.healHearts >= 99)) return { ok: false, error: "Du hast schon alle Herzen." };
  if (st.world.gold < place.healCost) return { ok: false, error: `Zu wenig Gold (${place.healCost} nötig).` };
  const world = cloneWorld(st.world);
  world.gold -= place.healCost;
  world.hearts = Math.min(world.maxHearts, world.hearts + place.healHearts + extra);
  // 👥 Gruppe: alle rasten mit ("Zäh" gilt je Held für sich)
  for (const m of world.party) m.hearts = Math.min(m.maxHearts, m.hearts + place.healHearts + (skillsOf(st, m.heroId).includes("zaeh") ? 1 : 0));
  const cleansed = world.cursed && place.healHearts >= 99;
  if (cleansed) world.cursed = false;
  let next = withLog(
    { ...st, world },
    "❤️",
    `In ${place.name} gerastet${place.healCost ? ` (−${place.healCost} Gold)` : ""}: ${world.hearts}/${world.maxHearts} Herzen.${cleansed ? " 💀 Der Fluch ist gebrochen!" : ""}`,
    now
  );
  if (place.save) {
    if (rechargeSpells(next.world, st.heroSkills)) next = withLog(next, "📜", "Deine Zauber haben sich aufgeladen.", now);
    next = saveHere(next, now);
  }
  return { ok: true, state: next };
}

/** ⚔️ Kampf unterwegs (Weg-Ereignis Räuber / Tiere) beginnt */
export function startPathFight(
  st: AdvState,
  fight: Omit<AdvFight, "placeId" | "enemyIndex" | "enemyName">,
  now = new Date()
): AdvResult {
  const t = st.world.travel;
  if (!t || !t.event.enemy) return { ok: false, error: "Unterwegs wartet kein Gegner." };
  if (st.fight) return { ok: false, error: "Es läuft schon ein Kampf." };
  const world = cloneWorld(st.world);
  const used: string[] = [];
  for (const k of world.prep) {
    const i = world.potions.indexOf(k);
    if (i >= 0) {
      world.potions.splice(i, 1);
      used.push(k);
    }
  }
  world.prep = [];
  const cast: string[] = [];
  for (const k of world.castPrep) {
    if ((world.spells[k] ?? 0) > 0) {
      world.spells[k] -= 1;
      cast.push(k);
    }
  }
  world.castPrep = [];
  const e = t.event.enemy;
  return {
    ok: true,
    state: withLog(
      {
        ...st,
        world,
        fight: { ...fight, placeId: t.to, enemyIndex: -1, enemyName: e.name, potions: used, spellsCast: cast, spell: null, pathEnemy: e },
      },
      "⚔️",
      `Kampf unterwegs gegen ${e.icon} ${e.name}${fight.machineName ? ` an ${fight.machineName}` : ""}.`,
      now
    ),
  };
}

/** ⚔️ Kampf beginnt (die Route legt Runde + Match an und meldet sie hier ein) */
export function startFight(
  map: AdvMapData,
  st: AdvState,
  fight: Omit<AdvFight, "placeId" | "enemyIndex" | "enemyName">,
  now = new Date()
): AdvResult {
  if (st.finished) return { ok: false, error: "Das Abenteuer ist geschafft." };
  if (st.fight) return { ok: false, error: "Es läuft schon ein Kampf." };
  const place = placeById(map, st.world.place);
  if (!place) return { ok: false, error: "Ort nicht gefunden." };
  const cur = currentEnemy(place, st.world);
  if (!cur) return { ok: false, error: "Hier wartet kein Gegner." };
  const world = cloneWorld(st.world);
  // 🧪 bereitgelegte Tränke werden jetzt getrunken
  const used: string[] = [];
  for (const k of world.prep) {
    const i = world.potions.indexOf(k);
    if (i >= 0) {
      world.potions.splice(i, 1);
      used.push(k);
    }
  }
  world.prep = [];
  // 📜 bereitgelegte Zauber des Helden wirken (je 1 Ladung)
  const cast: string[] = [];
  for (const k of world.castPrep) {
    if ((world.spells[k] ?? 0) > 0) {
      world.spells[k] -= 1;
      cast.push(k);
    }
  }
  world.castPrep = [];
  // 🔮 angekündigter Zauber (sonst jetzt würfeln) – 🧿 Bannring wehrt ab
  const enc =
    world.encounter && world.encounter.placeId === place.id && world.encounter.enemyIndex === cur.index ? world.encounter : rollEncounter(place, world);
  const spell = enc?.spell ?? null;
  const ward = gearDef(world.equip.amulet)?.effect === "ward";
  world.encounter = null;
  const next: AdvState = {
    ...st,
    world,
    fight: {
      ...fight,
      placeId: place.id,
      enemyIndex: cur.index,
      enemyName: togetherHere(place, world) && remainingEnemies(place, world).length > 1
        ? remainingEnemies(place, world).map((e) => e.name).join(" + ")
        : cur.enemy.name,
      together: togetherHere(place, world) && remainingEnemies(place, world).length > 1,
      roomId: currentRoom(place, world)?.id ?? null,
      potions: used,
      spellsCast: cast,
      spell,
      spellBlocked: !!spell && ward,
    },
  };
  return {
    ok: true,
    state: withLog(next, "⚔️", `Kampf gegen ${cur.enemy.icon} ${cur.enemy.name}${fight.machineName ? ` an ${fight.machineName}` : ""}.`, now),
  };
}

/** Ergebnis des laufenden Kampfs verbuchen. won = Held hat gewonnen. xp = Erfahrung, die der Held bekommt. */
export function resolveFight(
  map: AdvMapData,
  st: AdvState,
  r: { won: boolean; heroScore: number | null; enemyScore: number | null; enemyScores?: (number | null)[]; timeMs?: number | null; gaveUp?: boolean },
  now = new Date(),
  rnd: () => number = Math.random
): { ok: true; state: AdvState; xp: number; finishedNow: boolean } | { ok: false; error: string } {
  const f0 = st.fight;
  // 🎸 Herausforderung: eigene Wertung (kein ❤️-Verlust, Einsatz/Belohnung)
  if (f0?.challenge) {
    if (st.resolved.includes(f0.matchId)) return { ok: false, error: "Schon verbucht." };
    let won = r.won;
    let calc: AdvCalc | null = null;
    if (f0.challenge.kind === "task" && f0.task) {
      const tc = timeAttackCalc(f0, r.timeMs ?? null, !!r.gaveUp);
      won = tc.won;
      calc = tc.calc;
    } else if (f0.challenge.kind === "score") {
      const target = f0.challenge.target ?? 0;
      won = r.heroScore != null && r.heroScore >= target;
      calc = {
        enemyName: f0.enemyName,
        heroScore: r.heroScore ?? 0,
        heroPct: 0,
        heroAdj: r.heroScore ?? 0,
        heroParts: [],
        enemyScore: target,
        enemyPct: 0,
        enemyAdj: target,
        enemyParts: [],
        target: { avg: f0.challenge.avg ?? null, pct: f0.challenge.pct ?? null },
        won,
        notes: ["🎯 Score-Ziel (echter Score, ohne Boni)"],
      };
    } else if (r.heroScore != null && r.enemyScore != null) {
      const mods = fightMods(st.world, f0.potions ?? [], f0.spell ?? null, !!f0.spellBlocked, f0.spellsCast ?? [], st.heroSkills ?? [], null);
      const heroAdj = r.heroScore * (1 + mods.heroPct / 100);
      const enemyAdj = r.enemyScore * (1 + mods.enemyPct / 100);
      won = heroAdj > enemyAdj;
      calc = { enemyName: f0.enemyName, heroScore: r.heroScore, heroPct: mods.heroPct, heroAdj, heroParts: mods.hero, enemyScore: r.enemyScore, enemyPct: mods.enemyPct, enemyAdj, enemyParts: mods.enemy, won, notes: [] };
    }
    return resolveChallenge(map, st, won, calc, now, rnd);
  }
  // ⏱️ Time-Attack: Zeit innerhalb des Limits (mit Boni) = Sieg
  let res: { ok: true; state: AdvState; xp: number; finishedNow: boolean } | { ok: false; error: string };
  if (f0?.task) {
    const tc = timeAttackCalc(f0, r.timeMs ?? null, !!r.gaveUp);
    const st2 = { ...st, fight: { ...f0 } };
    const r2 = { ...r, won: tc.won, heroScore: null, enemyScore: null };
    res = f0.pathEnemy ? resolvePathFight(map, st2, r2, now, rnd) : resolveFightInner(map, st2, r2, now, rnd);
    if (res.ok) res = { ...res, state: { ...res.state, lastCalc: tc.calc } };
  } else res = resolveFightInner(map, st, r, now, rnd);
  // 📋 Auftrag: Fortschritt bei einem Sieg
  if (res.ok && f0 && !res.state.lastFightLost && res.state.world.quest && !res.state.world.quest.done) {
    const place = placeById(map, f0.placeId);
    const room = place && f0.roomId ? roomById(place, f0.roomId) : null;
    const boss = !f0.pathEnemy && (room ? room.type === "boss" : place?.type === "boss");
    const q = { ...res.state.world.quest };
    const hit =
      q.kind === "winAny" ||
      (q.kind === "winTag" && !!q.tag && (f0.machineTags ?? []).includes(q.tag)) ||
      (q.kind === "winStyle" && f0.style === q.style) ||
      (q.kind === "boss" && boss);
    if (hit) {
      q.have = Math.min(q.need, q.have + 1);
      q.done = q.have >= q.need;
      const world = { ...res.state.world, quest: q };
      res = { ...res, state: withLog({ ...res.state, world }, "📋", `Auftrag: ${q.text} – ${q.have}/${q.need}${q.done ? " ✅ erfüllt! Belohnung am Anschlagbrett abholen." : ""}`, now) };
    }
  }
  return res;
}

// ─────────────────────────────────────────────────────────────────────────────
// 👥 Gruppenkampf (Schritt 13b, Nutzer 2026-11-29): jeder Held spielt parallel an seinem Flipper gegen dieselben Gegner.
// - normale Gegner: einer gewinnt reicht → Gegner besiegt, alle bekommen Gold/Erfahrung
// - Bosse (Boss-Ort, Endboss, Boss-Zuschlag): Team-Durchschnitt (angepasster Score in % vom Gegner) ≥ 100 %
// - jeder Held, der selbst verliert, verliert 1 eigenes ❤️; fällt einer auf 0 → Game Over für alle
// - Gegner bekommen in der Gruppe +GROUP_ENEMY_PCT % (zusätzlich, außerhalb der 30-%-Grenze)

export const GROUP_ENEMY_PCT = 10;

/** 👥 Gruppen-Zuschlag der Karte (im Admin je Karte einstellbar, 0–50 %) */
export function groupPctOf(map: AdvMapData): number {
  const v = Number(map.groupPct);
  return Number.isFinite(v) ? Math.max(0, Math.min(50, Math.round(v))) : GROUP_ENEMY_PCT;
}

export type GroupHeroResult = { heroId: string | null; name: string; heroScore: number | null; enemyScore: number | null };

export function resolveGroupFight(
  map: AdvMapData,
  st: AdvState,
  results: GroupHeroResult[],
  now = new Date(),
  rnd: () => number = Math.random
): { ok: true; state: AdvState; xp: number; finishedNow: boolean } | { ok: false; error: string } {
  const f = st.fight;
  if (!f) return { ok: false, error: "Kein laufender Kampf." };
  if (results.some((r) => r.heroScore == null || r.enemyScore == null)) return { ok: false, error: "Der Kampf hat noch kein Ergebnis." };
  const place = placeById(map, f.placeId);
  const foe = f.pathEnemy ?? (place ? enemiesOf(place, st.world)[f.enemyIndex] ?? null : null);
  const modsFor = (heroId: string | null) =>
    fightMods(st.world, f.potions ?? [], f.spell ?? null, !!f.spellBlocked, f.spellsCast ?? [], skillsOf(st, heroId), foe, !!place?.final && !f.pathEnemy);
  const mods = modsFor(null);
  const rows = results.map((r) => {
    const own = modsFor(r.heroId); // ⭐ eigene Fähigkeiten je Held, Ausrüstung/Tränke/Zauber gemeinsam
    const heroAdj = (r.heroScore as number) * (1 + own.heroPct / 100);
    const enemyAdj = (r.enemyScore as number) * (1 + mods.enemyPct / 100) * (1 + mods.bossPct / 100) * (1 + groupPctOf(map) / 100);
    return { ...r, heroScore: r.heroScore as number, enemyScore: r.enemyScore as number, heroAdj, enemyAdj, won: heroAdj > enemyAdj, heroPct: own.heroPct, heroParts: own.hero };
  });
  const boss = !f.pathEnemy && (place?.type === "boss" || !!place?.final || (foe?.bossPct ?? 0) > 0);
  const avgRatio = rows.reduce((t, r) => t + (r.enemyAdj > 0 ? r.heroAdj / r.enemyAdj : 1), 0) / rows.length;
  const teamWon = boss ? avgRatio >= 1 : rows.some((r) => r.won);

  // Ort/Gegner/Gold/Beute wie bisher – mit dem Team-Ergebnis (ohne Scores → zählt "won")
  const base = resolveFight(map, st, { won: teamWon, heroScore: null, enemyScore: null }, now, rnd);
  if (!base.ok) return base;
  let next = base.state;
  const notes: string[] = [boss ? `👑 Boss: Team-Ø ${Math.round(avgRatio * 100)} % (ab 100 % besiegt)` : "👥 einer gewinnt reicht"];
  const calc: AdvCalc = {
    enemyName: f.enemyName,
    heroScore: rows[0].heroScore,
    heroPct: mods.heroPct,
    heroAdj: rows[0].heroAdj,
    heroParts: mods.hero,
    enemyScore: rows[0].enemyScore,
    enemyPct: mods.enemyPct,
    enemyAdj: rows[0].enemyAdj,
    enemyParts: mods.enemy,
    bossPct: mods.bossPct,
    group: rows.map((r) => ({
      name: r.name,
      heroScore: r.heroScore,
      heroAdj: r.heroAdj,
      enemyScore: r.enemyScore,
      enemyAdj: r.enemyAdj,
      won: r.won,
      heroPct: r.heroPct,
      heroParts: r.heroParts,
    })),
    groupPct: groupPctOf(map),
    teamMode: boss ? "avg" : "any",
    won: teamWon,
    notes,
  };
  const fmt = (n: number) => Math.round(n).toLocaleString("de-DE");
  if (!f.challenge) next = groupHearts(map, st, next, rows.map((r) => ({ heroId: r.heroId, name: r.name, won: r.won, label: fmt(r.heroScore) })), teamWon, f.enemyName, notes, now);
  return { ok: true, state: { ...next, lastCalc: calc, lastFightLost: !teamWon }, xp: teamWon ? base.xp : 0, finishedNow: base.finishedNow };
}

/** 👥 Nach dem Team-Ergebnis: Herzen je Held (wer selbst verliert −1 ❤️), Tagebuch-Zeile, 0 ❤️ bei einem → Game Over für alle */
function groupHearts(
  map: AdvMapData,
  st: AdvState,
  after: AdvState,
  rows: { heroId: string | null; name: string; won: boolean; label: string }[],
  teamWon: boolean,
  enemyName: string,
  notes: string[],
  now: Date
): AdvState {
  let next = after;
  const newLogs = next.log.slice(Math.max(0, next.log.length - 6));
  const gameOverAlready = newLogs.some((l) => l.text.startsWith("Game Over") && !st.log.includes(l));
  if (gameOverAlready) return next;
  const world = cloneWorld(next.world);
  const lead = rows[0];
  // Anführer: das Team-Ergebnis wurde schon verbucht – jetzt sein eigenes Ergebnis
  if (teamWon && !lead.won) world.hearts -= 1;
  if (!teamWon && lead.won) world.hearts = Math.min(world.maxHearts, world.hearts + 1);
  const parts: string[] = [];
  for (const r of rows) {
    if (r.heroId) {
      const m = world.party.find((x) => x.heroId === r.heroId);
      if (m && !r.won) m.hearts -= 1;
      parts.push(`${r.name} ${r.label} ${r.won ? "✅" : `❌ (noch ${m ? Math.max(0, m.hearts) : "?"} ❤️)`}`);
    } else parts.push(`${r.name} ${r.label} ${r.won ? "✅" : `❌ (noch ${Math.max(0, world.hearts)} ❤️)`}`);
  }
  next = withLog({ ...next, world }, "👥", `Gruppenkampf: ${parts.join(" · ")}`, now);
  const down = [...(world.hearts <= 0 ? [lead.name] : []), ...world.party.filter((m) => m.hearts <= 0).map((m) => m.name)];
  if (down.length) {
    // 💀 einer hat keine Herzen mehr → Game Over für alle (zurück zum Speicherpunkt, alle Herzen voll)
    const back = { ...fullHearts(cloneWorld(next.saved)), travel: null, insideAt: null };
    const savePlace = placeById(map, back.place);
    next = withLog({ ...next, world: back, saved: cloneWorld(back) }, "💀", `Game Over gegen ${enemyName}. Zurück in ${savePlace?.name ?? "?"}.`, now);
    notes.push(`💀 ${down.join(" & ")} ohne Herzen – Game Over für alle`);
  }
  return next;
}

/** 👥⏱️ Gruppen-Time-Attack: jeder Held seine Aufgabe gegen sein Limit.
 *  Normale Gegner: einer schafft es → besiegt. Boss: Ø (Zeit in % vom eigenen Limit) ≤ 100 % → besiegt.
 *  Fehlende Zeit = nicht geschafft (nur wenn aufgegeben wurde – sonst wird gewartet). */
export function resolveGroupTimeFight(
  map: AdvMapData,
  st: AdvState,
  results: { heroId: string | null; name: string; timeMs: number | null }[],
  gaveUp: boolean,
  now = new Date(),
  rnd: () => number = Math.random
): { ok: true; state: AdvState; xp: number; finishedNow: boolean } | { ok: false; error: string } {
  const f = st.fight;
  if (!f || !f.task) return { ok: false, error: "Kein laufender Time-Attack." };
  if (!gaveUp && results.some((r) => r.timeMs == null)) return { ok: false, error: "Noch nicht alle Zeiten eingetragen." };
  const taskOf = (r: { heroId: string | null }) => (r.heroId ? f.mates?.find((m) => m.heroId === r.heroId)?.task ?? null : f.task);
  const rows = results.map((r) => {
    const t = taskOf(r);
    const limitMs = (t?.limitSec ?? 300) * 1000;
    const won = r.timeMs != null && r.timeMs <= limitMs;
    return { ...r, task: t?.title ?? "Aufgabe", limitSec: t?.limitSec ?? 300, won, ratio: r.timeMs != null ? r.timeMs / limitMs : 2 };
  });
  const place = placeById(map, f.placeId);
  const foe = f.pathEnemy ?? (place ? enemiesOf(place, st.world)[f.enemyIndex] ?? null : null);
  const boss = !f.pathEnemy && (place?.type === "boss" || !!place?.final || (foe?.bossPct ?? 0) > 0);
  const avg = rows.reduce((t, r) => t + r.ratio, 0) / rows.length;
  const teamWon = boss ? avg <= 1 : rows.some((r) => r.won);
  // Team-Ergebnis verbuchen (ohne Aufgabe, damit "won" zählt)
  const base = resolveFight(map, { ...st, fight: { ...f, task: null } }, { won: teamWon, heroScore: null, enemyScore: null }, now, rnd);
  if (!base.ok) return base;
  const notes: string[] = [
    `👥 Gruppe: Limits −${groupPctOf(map)} %`,
    boss ? `👑 Boss: Team-Ø ${Math.round(avg * 100)} % vom Limit (bis 100 % besiegt)` : "einer schafft es reicht",
  ];
  const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000)).padStart(2, "0")}`;
  const next = f.challenge ? base.state : groupHearts(
    map,
    st,
    base.state,
    rows.map((r) => ({ heroId: r.heroId, name: r.name, won: r.won, label: r.timeMs != null ? mmss(r.timeMs) : "–" })),
    teamWon,
    f.enemyName,
    notes,
    now
  );
  const calc: AdvCalc = {
    enemyName: f.enemyName,
    heroScore: 0,
    heroPct: 0,
    heroAdj: 0,
    heroParts: [],
    enemyScore: 0,
    enemyPct: 0,
    enemyAdj: 0,
    enemyParts: [],
    groupTime: rows.map((r) => ({ name: r.name, task: r.task, timeMs: r.timeMs, limitSec: r.limitSec, won: r.won })),
    groupPct: groupPctOf(map),
    teamMode: boss ? "avg" : "any",
    won: teamWon,
    notes,
  };
  return { ok: true, state: { ...next, lastCalc: calc, lastFightLost: !teamWon }, xp: teamWon ? base.xp : 0, finishedNow: base.finishedNow };
}

/** 👥🎯 Score-Ziel in der Gruppe: jeder hat sein eigenes Ziel (eigener Ø + Aufschlag) – einer schafft es → geschafft */
export function resolveGroupScoreChallenge(
  map: AdvMapData,
  st: AdvState,
  results: { heroId: string | null; name: string; score: number | null; target: number }[],
  now = new Date(),
  rnd: () => number = Math.random
): { ok: true; state: AdvState; xp: number; finishedNow: boolean } | { ok: false; error: string } {
  const f = st.fight;
  if (!f?.challenge) return { ok: false, error: "Keine Herausforderung." };
  if (st.resolved.includes(f.matchId)) return { ok: false, error: "Schon verbucht." };
  if (results.some((r) => r.score == null)) return { ok: false, error: "Noch nicht alle Scores eingetragen." };
  const rows = results.map((r) => ({ ...r, score: r.score as number, won: (r.score as number) >= r.target }));
  const won = rows.some((r) => r.won);
  const calc: AdvCalc = {
    enemyName: f.enemyName,
    heroScore: rows[0].score,
    heroPct: 0,
    heroAdj: rows[0].score,
    heroParts: [],
    enemyScore: rows[0].target,
    enemyPct: 0,
    enemyAdj: rows[0].target,
    enemyParts: [],
    group: rows.map((r) => ({ name: r.name, heroScore: r.score, heroAdj: r.score, enemyScore: r.target, enemyAdj: r.target, won: r.won })),
    groupPct: 0,
    groupTarget: true,
    teamMode: "any",
    won,
    notes: ["🎯 Score-Ziel je Held (echter Score, ohne Boni) – einer schafft es reicht"],
  };
  return resolveChallenge(map, st, won, calc, now, rnd);
}

/** ⏱️ Time-Attack-Rechnung (Limit steht schon mit Boni in fight.task.limitSec) */
export function timeAttackCalc(f: AdvFight, timeMs: number | null, gaveUp: boolean): { won: boolean; calc: AdvCalc } {
  const t = f.task as NonNullable<AdvFight["task"]>;
  const won = !gaveUp && timeMs != null && timeMs <= t.limitSec * 1000;
  const notes: string[] = [];
  if (gaveUp) notes.push("❌ Aufgabe nicht geschafft");
  if (t.learned) notes.push("📏 Limit aus euren bisherigen Zeiten (Ø + 20 %)");
  return {
    won,
    calc: {
      enemyName: f.enemyName,
      heroScore: 0,
      heroPct: 0,
      heroAdj: 0,
      heroParts: [],
      enemyScore: 0,
      enemyPct: 0,
      enemyAdj: 0,
      enemyParts: [],
      time: { timeMs, baseLimitSec: t.baseLimitSec, limitSec: t.limitSec, task: t.title },
      won,
      notes,
    },
  };
}

/** ⏱️ Zeitlimit aus Schwierigkeit der Aufgabe (oder gelernt: Ø + 20 %), Knappheit des Orts und Spiel-Schwierigkeit */
export const TIME_LIMIT_SEC: Record<string, number> = { easy: 180, medium: 300, hard: 480 };
export function baseTimeLimit(
  taskDifficulty: string,
  learnedAvgMs: number | null,
  placeTight: number,
  difficulty: AdvDifficulty
): { sec: number; learned: boolean } {
  const learned = learnedAvgMs != null && learnedAvgMs > 0;
  const raw = learned ? (learnedAvgMs as number) * 1.2 / 1000 : TIME_LIMIT_SEC[taskDifficulty] ?? 300;
  const diff = difficulty === "easy" ? 1.15 : difficulty === "hard" ? 0.85 : 1;
  return { sec: Math.max(30, Math.round(raw * (Math.max(30, Math.min(200, placeTight)) / 100) * diff)), learned };
}

/** ⏱️ Boni aufs Zeitlimit: eigener Bonus und geschwächter Gegner = mehr Zeit, Boss-Zuschlag = weniger */
export function boostedTimeLimit(baseSec: number, mods: { heroPct: number; enemyPct: number; bossPct: number }): number {
  const f = (1 + mods.heroPct / 100 - mods.enemyPct / 100) / (1 + mods.bossPct / 100);
  return Math.max(20, Math.round(baseSec * f));
}

function resolveFightInner(
  map: AdvMapData,
  st: AdvState,
  r: { won: boolean; heroScore: number | null; enemyScore: number | null; enemyScores?: (number | null)[] },
  now: Date,
  rnd: () => number
): { ok: true; state: AdvState; xp: number; finishedNow: boolean } | { ok: false; error: string } {
  const f = st.fight;
  if (!f) return { ok: false, error: "Kein laufender Kampf." };
  if (st.resolved.includes(f.matchId)) return { ok: false, error: "Schon verbucht." };
  const place = placeById(map, f.placeId);
  if (!place) return { ok: false, error: "Ort nicht gefunden." };
  if (f.pathEnemy) return resolvePathFight(map, st, r, now, rnd);
  if (f.roomId && place.rooms) return resolveRoomFight(map, st, place, r, now, rnd);

  let world = cloneWorld(st.world);
  // 🧮 Bonus-Rechnung: angepasste Scores entscheiden (ohne Scores – nur Platz – zählt das echte Ergebnis)
  const list = enemiesOf(place, st.world);
  const foeNow = list[f.enemyIndex] ?? null;
  const mods = fightMods(world, f.potions ?? [], f.spell ?? null, !!f.spellBlocked, f.spellsCast ?? [], st.heroSkills ?? [], foeNow, !!place.final);
  let won = r.won;
  let calc: AdvCalc | null = null;
  const notes: string[] = [];
  if (f.spell && f.spellBlocked) notes.push(`🧿 Bannring wehrt ${spellDef(f.spell)?.name ?? "den Zauber"} ab`);
  if (mods.banned) notes.push("🕸️ Bann: deine Tränke wirken nicht");
  // ⚔️ gleichzeitig: es zählt der stärkste Gegner im Match (alle müssen geschlagen werden)
  const allScores = f.together ? r.enemyScores ?? [] : [];
  const togetherReady = f.together && allScores.length > 0 && allScores.every((x) => x != null);
  const topEnemy = togetherReady ? Math.max(...(allScores as number[])) : r.enemyScore;
  if (f.together && togetherReady) notes.push(`⚔️ gegen ${allScores.length} Gegner gleichzeitig – der beste zählt`);
  if (r.heroScore != null && topEnemy != null) {
    const heroAdj = r.heroScore * (1 + mods.heroPct / 100);
    // 👑 Boss-Zuschlag kommt zusätzlich zur Grenze
    const enemyAdj = topEnemy * (1 + mods.enemyPct / 100) * (1 + mods.bossPct / 100);
    won = heroAdj > enemyAdj;
    calc = {
      enemyName: f.enemyName,
      heroScore: r.heroScore,
      heroPct: mods.heroPct,
      heroAdj,
      heroParts: mods.hero,
      enemyScore: topEnemy,
      enemyPct: mods.enemyPct,
      enemyAdj,
      enemyParts: mods.enemy,
      bossPct: mods.bossPct,
      won,
      notes,
    };
  }
  let next: AdvState = { ...st, fight: null, resolved: [...st.resolved, f.matchId].slice(-200), lastCalc: calc, lastFightLost: !won };
  let xp = 0;
  let finishedNow = false;
  const amulet = gearDef(world.equip.amulet)?.effect ?? null;
  const spellHit = f.spell && !f.spellBlocked ? f.spell : null;
  if (spellHit === "curse" && !world.cursed) {
    world.cursed = true;
    notes.push("💀 Der Fluch haftet an dir (−5 %, bis du im Tempel rastest)");
  }

  if (won) {
    xp = Math.max(0, Math.round(place.rewardXp));
    world.wins += 1;
    // ⚔️ gleichzeitig: alle auf einmal besiegt
    world.defeated[place.id] = f.together ? list.length : (world.defeated[place.id] ?? 0) + 1;
    const allDown = world.defeated[place.id] >= list.length;
    let gold = 0;
    const extras: string[] = [];
    if (place.repeat === "respawn") {
      // 💰 Gold-Bremse: am selben Tag 1. Sieg voll, 2. halb, ab dem 3. ein Viertel
      const day = berlinDay(now);
      const cur = world.respawnWins[place.id];
      const n = cur && cur.day === day ? cur.n : 0;
      const factor = n === 0 ? 1 : n === 1 ? 0.5 : 0.25;
      gold += Math.round(place.rewardGold * factor);
      if (factor < 1) extras.push(`💰 Gold-Bremse: ${factor === 0.5 ? "halbes" : "Viertel"} Gold (heute schon ${n}× gewonnen)`);
      world.respawnWins[place.id] = { day, n: n + 1 };
    }
    if (calc && calc.enemyAdj > 0 && calc.heroAdj >= calc.enemyAdj * CLEAR_WIN_FACTOR) {
      gold += CLEAR_WIN_GOLD;
      extras.push(`deutlicher Sieg +${CLEAR_WIN_GOLD}`);
    }
    if (allDown) {
      if (place.repeat === "once") {
        if (!world.cleared.includes(place.id)) world.cleared.push(place.id);
        gold += place.rewardGold;
      }
      if (place.rewardItem && !world.items.includes(place.rewardItem)) {
        const it = advItem(place.rewardItem);
        // Story-Gegenstand (Schlüssel, Siegel …) in die Tasche
        if (it) world.items.push(place.rewardItem);
        if (place.rewardItem === "herzkristall") {
          world.maxHearts += 1;
          world.hearts += 1;
          for (const m of world.party) {
            m.maxHearts += 1;
            m.hearts += 1;
          }
        }
        if (it && !gearDef(place.rewardItem)) extras.push(`${it.icon} ${it.name}`);
        // 🛡️ Ausrüstung als feste Belohnung (z. B. Ritterrüstung, Sternenklinge): anlegen, wenn besser
        if (gearDef(place.rewardItem)) extras.push(takeFind(world, place.rewardItem));
      }
      // 📜 Zauber als Belohnung
      const rs = heroSpellDef(place.rewardSpell);
      if (rs && world.spells[rs.key] == null) {
        if (Object.keys(world.spells).length < HERO_SPELL_SLOTS) {
          world.spells[rs.key] = spellMax(rs.key, st.heroSkills);
          extras.push(`📜 Zauber gelernt: ${rs.icon} ${rs.name}`);
        } else extras.push(`📜 ${rs.icon} ${rs.name} – kein Platz mehr (höchstens ${HERO_SPELL_SLOTS} Zauber)`);
      }
      if (place.final) finishedNow = true;
    }
    // 🎁 Zufallsbeute (legendär nur beim Endboss)
    const beaten = f.together ? list.slice(f.enemyIndex) : [list[f.enemyIndex]].filter(Boolean);
    for (const foe of beaten) {
      const loot = rollLoot({ elo: foe.elo, boss: place.type === "boss", finalBoss: place.final, chance: foe.lootChance }, rnd);
      if (loot) extras.push(takeFind(world, loot));
    }
    if (amulet === "goldplus" && gold > 0) {
      const plus = Math.round(gold * 0.25);
      gold += plus;
      extras.push(`🪙 Glückspfennig +${plus}`);
    }
    if ((st.heroSkills ?? []).includes("schatzsucher") && gold > 0) {
      const plus = Math.round(gold * 0.1);
      gold += plus;
      extras.push(`💎 Schatzsucher +${plus}`);
    }
    // 🎚️ Schwierigkeit: Easy +20 % / Hard −20 % Gold
    gold = Math.round(gold * difficultyDef(st.difficulty).gold);
    world.gold += gold;
    // nächster Gegner im Dungeon: kündigt vielleicht einen Zauber an
    world.encounter = rollEncounter(place, world);
    next = withLog(
      { ...next, world, xpGained: st.xpGained + xp },
      "🏆",
      `Sieg gegen ${f.enemyName}! +${gold} Gold, +${xp} ⭐${extras.length ? ` · ${extras.join(" · ")}` : ""}` +
        (!allDown ? ` – noch ${list.length - world.defeated[place.id]} Gegner hier.` : ""),
      now
    );
    if (finishedNow) {
      // 🐉 Endboss besiegt → noch NICHT abschließen: der Spieler entscheidet (🏁 Kapitel abschließen / umherlaufen)
      next = withLog({ ...next, bossBeaten: true }, "🎉", `${place.name} bezwungen – der Endboss ist besiegt!`, now);
    }
    return { ok: true, state: next, xp, finishedNow };
  }

  // verloren: ein Herz weniger (🩸 Lebensraub: zwei; 🔁 Kickback-Ring: knapp verloren → keins) – bei 0 Game Over
  const close = calc ? calc.heroAdj >= calc.enemyAdj * 0.95 : false;
  let lose = spellHit === "drain" ? 2 : 1;
  const lossNotes: string[] = [];
  if (amulet === "kickback" && close) {
    lose = 0;
    lossNotes.push("🔁 Kickback-Ring: knapp verloren, kein Herz weg");
  } else if (spellHit === "drain") lossNotes.push("🩸 Lebensraub: 2 Herzen");
  if (spellHit === "steal" && world.gold > 0) {
    const stolen = Math.ceil(world.gold * 0.15);
    world.gold -= stolen;
    lossNotes.push(`💰 Diebstahl: −${stolen} Gold`);
  }
  world.hearts -= lose;
  world.encounter = rollEncounter(place, world);
  if (world.hearts > 0) {
    next = withLog(
      { ...next, world },
      "💔",
      `Niederlage gegen ${f.enemyName}. Noch ${world.hearts} ❤️.${lossNotes.length ? ` ${lossNotes.join(" · ")}` : ""}`,
      now
    );
    return { ok: true, state: next, xp: 0, finishedNow: false };
  }
  // 💀 Game Over (Nutzer 2026-11-29): genau zurück zum Stand am letzten Speicherpunkt (Gold, Gegenstände, Orte …),
  // nur die Herzen sind wieder voll. Erfahrung/Stufe/Fähigkeiten hängen am Helden und bleiben.
  const saved = cloneWorld(st.saved);
  world = fullHearts(saved);
  const savePlace = placeById(map, saved.place);
  next = withLog({ ...next, world, saved: cloneWorld(world) }, "💀", `Game Over gegen ${f.enemyName}. Zurück in ${savePlace?.name ?? "?"}.`, now);
  return { ok: true, state: next, xp: 0, finishedNow: false };
}

/** 🌙 Abend beenden: alles seit dem letzten Speicherpunkt zählt nicht (Erfahrung bleibt beim Helden) */
export function endEvening(map: AdvMapData, st: AdvState, now = new Date()): AdvResult {
  if (st.fight) return { ok: false, error: "Erst den laufenden Kampf zu Ende spielen." };
  const savePlace = placeById(map, st.saved.place);
  const atSave = st.world.place === st.saved.place && JSON.stringify(st.world) === JSON.stringify(st.saved);
  const next: AdvState = { ...st, world: cloneWorld(st.saved) };
  return {
    ok: true,
    state: withLog(
      next,
      "🌙",
      atSave ? `Abend beendet in ${savePlace?.name ?? "?"}.` : `Abend beendet – weiter geht's am Speicherpunkt ${savePlace?.name ?? "?"}.`,
      now
    ),
  };
}

/** 🎁 Fund verarbeiten: Ausrüstung anlegen, wenn besser (sonst für den halben Wert verkaufen), Trank einstecken
 *  (Tasche voll → verkaufen). Gibt den Text für die Meldung zurück. Ändert world. */
function takeFind(world: AdvWorld, key: string): string {
  const g = gearDef(key);
  const p = potionDef(key);
  if (g) {
    const cur = gearDef(world.equip[g.slot]);
    const score = (x: typeof g | null) => (x ? (x.heroPct ?? 0) + (x.enemyPct ?? 0) + (x.effect ? 1 : 0) : -1);
    if (!cur || (g.slot !== "amulet" && score(g) > score(cur)) || (g.slot === "amulet" && !cur)) {
      world.equip[g.slot] = g.key;
      return `🎁 ${g.icon} ${g.name} ${RARITY_ICON[g.rarity]} gefunden und angelegt`;
    }
    const v = Math.floor(gearValue(key) / 2);
    world.gold += v;
    return `🎁 ${g.icon} ${g.name} gefunden – schwächer als deins, für ${v} Gold verkauft`;
  }
  if (p) {
    if (world.potions.length < POTION_SLOTS) {
      world.potions.push(key);
      return `🎁 ${p.icon} ${p.name} gefunden`;
    }
    const v = Math.floor(p.price / 2);
    world.gold += v;
    return `🎁 ${p.icon} ${p.name} gefunden – Tasche voll, für ${v} Gold verkauft`;
  }
  return "";
}

// ─────────────────────────────────────────────────────────────────────────────
// 🧮 Bonus-Rechnung + 🏪 Händler + 🧪 Tränke (Schritt 7)

/** Boni im Kampf: Ausrüstung, Tränke, Gegner-Zauber – je Seite höchstens ±ADV_BONUS_CAP % */
export function fightMods(
  world: AdvWorld,
  potions: string[],
  spell: AdvSpellKey | null,
  spellBlocked: boolean,
  spellsCast: string[] = [],
  skills: readonly string[] = [],
  foe: AdvEnemy | null = null,
  /** Kampf gegen den Endboss der Karte (für 🌟 Herz des Flippers) */
  finalBoss = false
) {
  const hero: AdvCalcPart[] = [];
  const enemy: AdvCalcPart[] = [];
  const el = foe?.element ?? null;
  if (world.cursed) hero.push({ label: "💀 Fluch", pct: -5 });
  if (skills.includes("praezision")) hero.push({ label: "🏹 Präzision", pct: 3 });
  for (const k of spellsCast) {
    const hs = heroSpellDef(k);
    if (hs?.heroPct) hero.push({ label: `${hs.icon} ${hs.name}`, pct: hs.heroPct });
    if (hs?.enemyPct) enemy.push({ label: `${hs.icon} ${hs.name}`, pct: -hs.enemyPct });
  }
  const w = gearDef(world.equip.weapon);
  if (w?.heroPct) hero.push({ label: `${w.icon} ${w.name}`, pct: w.heroPct });
  if (w?.vs && el === w.vs.element) hero.push({ label: `${w.icon} ${w.name} gegen ${elementDef(el)?.icon} ${elementDef(el)?.name}`, pct: w.vs.pct });
  const a = gearDef(world.equip.armor);
  if (a?.enemyPct) enemy.push({ label: `${a.icon} ${a.name}`, pct: -a.enemyPct });
  const sp = spell && !spellBlocked ? spellDef(spell) : null;
  const banned = sp?.key === "ban";
  if (!banned) {
    for (const k of potions) {
      const p = potionDef(k);
      if (p?.heroPct) hero.push({ label: `${p.icon} ${p.name}`, pct: p.heroPct });
      if (p?.enemyPct) enemy.push({ label: `${p.icon} ${p.name}`, pct: -p.enemyPct });
      if (p?.vs && el === p.vs.element) enemy.push({ label: `${p.icon} ${p.name} gegen ${elementDef(el)?.icon} ${elementDef(el)?.name}`, pct: -p.vs.pct });
    }
  }
  if (sp?.heroPct) hero.push({ label: `${sp.icon} ${sp.name}`, pct: sp.heroPct });
  if (sp?.enemyPct) enemy.push({ label: `${sp.icon} ${sp.name}`, pct: sp.enemyPct });
  const clamp = (x: number) => Math.max(-ADV_BONUS_CAP, Math.min(ADV_BONUS_CAP, x));
  // 🌟 Herz des Flippers: gegen den Endboss darf der Held bis +60 % (statt +30 %)
  const heroCap = finalBoss && world.items.includes(RELIC_KEY) ? RELIC_HERO_CAP : ADV_BONUS_CAP;
  const clampHero = (x: number) => Math.max(-ADV_BONUS_CAP, Math.min(heroCap, x));
  const sum = (l: AdvCalcPart[]) => l.reduce((t, x) => t + x.pct, 0);
  const bossPct = Math.max(0, Math.round(foe?.bossPct ?? 0));
  return { hero, enemy, heroPct: clampHero(sum(hero)), enemyPct: clamp(sum(enemy)), banned, bossPct, heroCap };
}

// ─────────────────────────────────────────────────────────────────────────────
// 📜 Zauber des Helden (Schritt 8)

/** volle Ladungen eines Zaubers (Zeitschleife immer 1; Zauberkundig +1) */
export function spellMax(key: string, skills: readonly string[] | undefined): number {
  const hs = heroSpellDef(key);
  if (!hs) return 0;
  if (hs.oncePerMap) return 1;
  return 1 + (skills?.includes("zauberkundig") ? 1 : 0);
}

/** am Speicherpunkt: alle Zauber (außer Zeitschleife) wieder voll. true = es wurde etwas aufgeladen. Ändert world. */
function rechargeSpells(world: AdvWorld, skills: readonly string[] | undefined): boolean {
  let any = false;
  for (const k of Object.keys(world.spells)) {
    const hs = heroSpellDef(k);
    if (!hs || hs.oncePerMap) continue;
    const max = spellMax(k, skills);
    if ((world.spells[k] ?? 0) < max) {
      world.spells[k] = max;
      any = true;
    }
  }
  return any;
}

/** 📜 Zauber lernen (z. B. im Tempel) */
export function learnSpell(map: AdvMapData, st: AdvState, key: string, now = new Date()): AdvResult {
  if (st.fight) return { ok: false, error: "Erst den laufenden Kampf zu Ende spielen." };
  const place = placeById(map, st.world.place);
  const hs = heroSpellDef(key);
  if (!place || !hs || !place.teach.includes(key)) return { ok: false, error: "Diesen Zauber lehrt hier niemand." };
  if (st.world.spells[key] != null) return { ok: false, error: "Den Zauber kannst du schon." };
  if (Object.keys(st.world.spells).length >= HERO_SPELL_SLOTS) return { ok: false, error: `Du kannst höchstens ${HERO_SPELL_SLOTS} Zauber.` };
  const price = priceFor(mapPrice(map, key) ?? hs.price, st.heroSkills);
  if (st.world.gold < price) return { ok: false, error: `Zu wenig Gold (${price} nötig).` };
  const world = cloneWorld(st.world);
  world.gold -= price;
  world.spells[key] = spellMax(key, st.heroSkills);
  return { ok: true, state: withLog({ ...st, world }, "📜", `Zauber gelernt: ${hs.icon} ${hs.name} (−${price} Gold).`, now) };
}

/** 📜 Zauber für den nächsten Kampf bereitlegen / weglegen */
export function toggleCast(st: AdvState, key: string): AdvResult {
  if (st.fight) return { ok: false, error: "Der Kampf läuft schon." };
  const hs = heroSpellDef(key);
  if (!hs || hs.use !== "fight") return { ok: false, error: "Diesen Zauber legt man nicht für den Kampf bereit." };
  const world = cloneWorld(st.world);
  if (world.castPrep.includes(key)) world.castPrep = world.castPrep.filter((x) => x !== key);
  else if ((world.spells[key] ?? 0) > 0) world.castPrep.push(key);
  else return { ok: false, error: "Keine Ladung mehr – am nächsten Speicherpunkt lädt er auf." };
  return { ok: true, state: { ...st, world } };
}

/** 🕯️ Lichtzauber: alle Nebel-Orte rund um den aktuellen Ort aufdecken */
export function castLight(map: AdvMapData, st: AdvState, now = new Date()): AdvResult {
  if ((st.world.spells.licht ?? 0) <= 0) return { ok: false, error: "Keine Ladung mehr – am nächsten Speicherpunkt lädt er auf." };
  const fogged = neighbors(map, st.world.place).filter((id) => visibility(map, st.world, id) === "fog");
  if (!fogged.length) return { ok: false, error: "Hier ist kein Nebel mehr aufzudecken." };
  const world = cloneWorld(st.world);
  world.spells.licht -= 1;
  for (const id of fogged) if (!world.revealed.includes(id)) world.revealed.push(id);
  const names = fogged.map((id) => placeById(map, id)?.name ?? id).join(", ");
  return { ok: true, state: withLog({ ...st, world }, "🕯️", `Lichtzauber: ${names} aufgedeckt.`, now) };
}

/** ⏳ Zeitschleife: den eben verlorenen Kampf ungeschehen machen (Stand vor dem Kampf, kein ❤️-Verlust).
 *  Das Match bleibt im Turnier (echte Scores zählen für die Statistik) – nur das Abenteuer springt zurück. */
export function timeLoop(st: AdvState, now = new Date()): AdvResult {
  if (st.fight) return { ok: false, error: "Erst den laufenden Kampf zu Ende spielen." };
  if (!st.lastFightLost) return { ok: false, error: "Die Zeitschleife wirkt nur direkt nach einem verlorenen Kampf." };
  const last = st.history[st.history.length - 1];
  if (!last || last.kind !== "fight") return { ok: false, error: "Kein verlorener Kampf zum Wiederholen." };
  if ((st.world.spells.zeitschleife ?? 0) <= 0) return { ok: false, error: "Die Zeitschleife ist auf dieser Karte schon verbraucht." };
  const world = cloneWorld(last.snap.world);
  world.spells.zeitschleife = 0;
  const next: AdvState = {
    ...st,
    world,
    saved: cloneWorld(last.snap.saved),
    lastCalc: null,
    lastFightLost: false,
  };
  return { ok: true, state: withLog(next, "⏳", "Zeitschleife! Der Kampf ist ungeschehen – du kannst es noch einmal versuchen.", now) };
}

/** 🏪 Angebot des Händlers am aktuellen Ort (wechselt je Besuch) */
export function shopHere(map: AdvMapData, world: AdvWorld): string[] {
  const place = placeById(map, world.place);
  if (!place || place.shop === "none") return [];
  return shopOffer(place.shop, `${place.id}|${world.visits[place.id] ?? 1}`);
}

/** 💰 Kaufen: Trank in die Tasche (max. POTION_SLOTS) oder Ausrüstung anlegen (die alte geht für die Hälfte zurück) */
export function buy(map: AdvMapData, st: AdvState, key: string, now = new Date()): AdvResult {
  if (st.fight) return { ok: false, error: "Erst den laufenden Kampf zu Ende spielen." };
  if (!shopHere(map, st.world).includes(key)) return { ok: false, error: "Das gibt es hier nicht." };
  const base = mapPrice(map, key);
  if (base == null) return { ok: false, error: "Nicht zu kaufen." };
  const price = priceFor(base, st.heroSkills);
  const world = cloneWorld(st.world);
  const pot = potionDef(key);
  const gear = gearDef(key);
  let refund = 0;
  let oldName = "";
  if (pot) {
    if (world.potions.length >= POTION_SLOTS) return { ok: false, error: `Die Tasche ist voll (${POTION_SLOTS} Tränke).` };
  } else if (gear) {
    if (world.equip[gear.slot] === key) return { ok: false, error: "Hast du schon angelegt." };
    const old = gearDef(world.equip[gear.slot]);
    if (old) {
      refund = Math.floor((old.price ?? 0) / 2);
      oldName = old.name;
    }
  }
  if (world.gold + refund < price) return { ok: false, error: `Zu wenig Gold (${price} nötig).` };
  world.gold = world.gold + refund - price;
  if (pot) world.potions.push(key);
  else if (gear) world.equip[gear.slot] = key;
  const name = pot ? `${pot.icon} ${pot.name}` : `${gear?.icon} ${gear?.name}`;
  return {
    ok: true,
    state: withLog(
      { ...st, world },
      "🛒",
      `${name} gekauft (−${price} Gold)${oldName ? ` · ${oldName} für ${refund} Gold zurückgegeben` : ""}.`,
      now
    ),
  };
}

/** 🏁 Kapitel abschließen (nach dem Endboss): danach geht auf der Karte nichts mehr, alle Turniere werden beendet */
export function finishChapter(st: AdvState, now = new Date()): AdvResult {
  if (st.finished) return { ok: false, error: "Das Kapitel ist schon abgeschlossen." };
  if (!st.bossBeaten) return { ok: false, error: "Erst den Endboss besiegen." };
  if (st.fight) return { ok: false, error: "Erst den laufenden Kampf zu Ende spielen." };
  return { ok: true, state: withLog({ ...st, finished: true }, "🏁", "Kapitel abgeschlossen.", now) };
}

/** 🏁 Bilanz am Ende eines Kapitels (reine Funktion) */
export function chapterSummary(map: AdvMapData, st: AdvState) {
  const w = st.world;
  const places = map.places.filter((p) => p.type !== "empty"); // reine Wegpunkte zählen nicht als Ort
  const visited = places.filter((p) => w.visited.includes(p.id));
  const missed = places.filter((p) => !w.visited.includes(p.id));
  // besucht, aber Gegner nicht (alle) besiegt – ohne Wiederkehrer (🌲 Flüsterwald) und Orte ohne Gegner
  const unbeaten = visited.filter(
    (p) => p.repeat !== "respawn" && !p.random && (p.enemies.length > 0 || !!p.rooms) && !w.cleared.includes(p.id)
  );
  return {
    total: places.length,
    visited: visited.length,
    missed: missed.map((p) => ({ id: p.id, icon: p.icon, name: p.name, boss: p.type === "boss" })),
    unbeaten: unbeaten.map((p) => ({ id: p.id, icon: p.icon, name: p.name, boss: p.type === "boss" })),
    wins: w.wins,
    gold: w.gold,
    xp: st.xpGained,
    items: w.items.slice(),
  };
}

/** 🌟 Herz des Flippers kaufen (nur wo Zauber gelehrt werden, z. B. Kugeltempel) */
export function buyRelic(map: AdvMapData, st: AdvState, now = new Date()): AdvResult {
  if (st.fight) return { ok: false, error: "Erst den laufenden Kampf zu Ende spielen." };
  const place = placeById(map, st.world.place);
  if (!place || !place.teach.length) return { ok: false, error: "Das gibt es hier nicht." };
  if (st.world.items.includes(RELIC_KEY)) return { ok: false, error: "Das Herz des Flippers hast du schon." };
  const price = priceFor(mapPrice(map, RELIC_KEY) ?? RELIC_PRICE, st.heroSkills);
  if (st.world.gold < price) return { ok: false, error: `Zu wenig Gold (${price} nötig).` };
  const world = cloneWorld(st.world);
  world.gold -= price;
  world.items.push(RELIC_KEY);
  return { ok: true, state: withLog({ ...st, world }, "🌟", `Herz des Flippers erworben (−${price} Gold).`, now) };
}

/** 🧪 Heiltrank sofort trinken */
export function drinkNow(st: AdvState, key: string, now = new Date(), forHeroId: string | null = null): AdvResult {
  const pot = potionDef(key);
  if (!pot || pot.use !== "now") return { ok: false, error: "Diesen Trank legt man für den Kampf bereit." };
  const i = st.world.potions.indexOf(key);
  if (i < 0) return { ok: false, error: "Hast du nicht in der Tasche." };
  // 👥 einem Mitspieler geben
  const mate = forHeroId ? st.world.party.find((m) => m.heroId === forHeroId) : null;
  if (forHeroId && !mate) return { ok: false, error: "Diesen Mitspieler gibt es in der Gruppe nicht." };
  if (mate) {
    if (mate.hearts >= mate.maxHearts) return { ok: false, error: `${mate.name} hat schon alle Herzen.` };
    const world = cloneWorld(st.world);
    world.potions.splice(i, 1);
    const m = world.party.find((x) => x.heroId === mate.heroId) as AdvPartyMember;
    m.hearts = Math.min(m.maxHearts, m.hearts + 1);
    return { ok: true, state: withLog({ ...st, world }, "🧪", `Heiltrank für ${m.name}: ${m.hearts}/${m.maxHearts} ❤️.`, now) };
  }
  if (st.world.hearts >= st.world.maxHearts) return { ok: false, error: "Du hast schon alle Herzen." };
  const world = cloneWorld(st.world);
  world.potions.splice(i, 1);
  world.hearts = Math.min(world.maxHearts, world.hearts + 1);
  return { ok: true, state: withLog({ ...st, world }, "🧪", `Heiltrank getrunken: ${world.hearts}/${world.maxHearts} ❤️.`, now) };
}

/** 🧪 Trank für den nächsten Kampf bereitlegen / wieder weglegen */
export function togglePrep(st: AdvState, key: string): AdvResult {
  if (st.fight) return { ok: false, error: "Der Kampf läuft schon." };
  const pot = potionDef(key);
  if (!pot || pot.use !== "fight") return { ok: false, error: "Diesen Trank trinkt man sofort." };
  const world = cloneWorld(st.world);
  const have = world.potions.filter((x) => x === key).length;
  const ready = world.prep.filter((x) => x === key).length;
  if (ready > 0) world.prep.splice(world.prep.indexOf(key), 1);
  else if (have > ready) world.prep.push(key);
  else return { ok: false, error: "Hast du nicht in der Tasche." };
  return { ok: true, state: { ...st, world } };
}

/** 🛤️ Ergebnis eines Kampfs unterwegs: Sieg → Gold/Erfahrung/Beute, Niederlage → ❤️ (Räuber nehmen den Wegzoll);
 *  danach geht es weiter zum Ziel (außer Game Over). */
function resolvePathFight(
  map: AdvMapData,
  st: AdvState,
  r: { won: boolean; heroScore: number | null; enemyScore: number | null },
  now: Date,
  rnd: () => number
): { ok: true; state: AdvState; xp: number; finishedNow: boolean } | { ok: false; error: string } {
  const f = st.fight as AdvFight;
  const t = st.world.travel;
  const target = t ? placeById(map, t.to) : null;
  const foe = f.pathEnemy as AdvEnemy;
  const world = cloneWorld(st.world);
  const mods = fightMods(world, f.potions ?? [], null, false, f.spellsCast ?? [], st.heroSkills ?? [], foe);
  let won = r.won;
  let calc: AdvCalc | null = null;
  const notes: string[] = [];
  if (mods.banned) notes.push("🕸️ Bann: deine Tränke wirken nicht");
  if (r.heroScore != null && r.enemyScore != null) {
    const heroAdj = r.heroScore * (1 + mods.heroPct / 100);
    const enemyAdj = r.enemyScore * (1 + mods.enemyPct / 100) * (1 + mods.bossPct / 100);
    won = heroAdj > enemyAdj;
    calc = { enemyName: f.enemyName, heroScore: r.heroScore, heroPct: mods.heroPct, heroAdj, heroParts: mods.hero, enemyScore: r.enemyScore, enemyPct: mods.enemyPct, enemyAdj, enemyParts: mods.enemy, bossPct: mods.bossPct, won, notes };
  }
  let next: AdvState = { ...st, fight: null, resolved: [...st.resolved, f.matchId].slice(-200), lastCalc: calc, lastFightLost: !won };
  const ev = t?.event;
  if (won) {
    const xp = Math.max(0, ev?.xp ?? 15);
    let gold = ev?.gold ?? 0;
    const extras: string[] = [];
    if (gearDef(world.equip.amulet)?.effect === "goldplus" && gold > 0) gold += Math.round(gold * 0.25);
    if ((st.heroSkills ?? []).includes("schatzsucher") && gold > 0) gold += Math.round(gold * 0.1);
    world.gold += gold;
    world.wins += 1;
    const loot = rollLoot({ elo: foe.elo, boss: false, finalBoss: false, chance: foe.lootChance }, rnd);
    if (loot) extras.push(takeFind(world, loot));
    next = withLog({ ...next, world, xpGained: st.xpGained + xp }, "🏆", `Unterwegs gesiegt gegen ${foe.name}! +${gold} Gold, +${xp} ⭐${extras.length ? ` · ${extras.join(" · ")}` : ""}`, now);
    if (!target) return { ok: true, state: next, xp, finishedNow: false };
    return { ok: true, state: arrive(map, next, cloneWorld(next.world), target, now, rnd), xp, finishedNow: false };
  }
  // verloren
  const lossNotes: string[] = [];
  const close = calc ? calc.heroAdj >= calc.enemyAdj * 0.95 : false;
  let lose = 1;
  if (gearDef(world.equip.amulet)?.effect === "kickback" && close) {
    lose = 0;
    lossNotes.push("🔁 Kickback-Ring: kein Herz weg");
  }
  if (ev?.kind === "robbers" && ev.toll) {
    const g = Math.min(world.gold, ev.toll);
    world.gold -= g;
    lossNotes.push(`die Räuber nehmen ${g} Gold`);
  }
  world.hearts -= lose;
  if (world.hearts > 0) {
    next = withLog({ ...next, world }, "💔", `Unterwegs verloren gegen ${foe.name}. Noch ${world.hearts} ❤️.${lossNotes.length ? ` ${lossNotes.join(" · ")}` : ""}`, now);
    if (!target) return { ok: true, state: next, xp: 0, finishedNow: false };
    return { ok: true, state: arrive(map, next, cloneWorld(next.world), target, now, rnd), xp: 0, finishedNow: false };
  }
  // 💀 Game Over: genau zurück zum Stand am letzten Speicherpunkt
  const saved = cloneWorld(st.saved);
  const back: AdvWorld = { ...fullHearts(saved), travel: null };
  const savePlace = placeById(map, saved.place);
  next = withLog({ ...next, world: back, saved: cloneWorld(back) }, "💀", `Game Over unterwegs gegen ${foe.name}. Zurück in ${savePlace?.name ?? "?"}.`, now);
  return { ok: true, state: next, xp: 0, finishedNow: false };
}

// ─────────────────────────────────────────────────────────────────────────────
// 🏰 Ortskarten (Schritt 11)

export function roomById(place: AdvPlace, id: string | null | undefined): AdvRoom | null {
  return place.rooms?.list.find((r) => r.id === id) ?? null;
}

export function roomLinks(place: AdvPlace, id: string): AdvRoomLink[] {
  return (place.rooms?.links ?? []).filter((l) => l.from === id || l.to === id);
}

/** Eingangsraum (erster mit Art "entry", sonst der erste Raum) */
export function entryRoom(place: AdvPlace): AdvRoom | null {
  const list = place.rooms?.list ?? [];
  return list.find((r) => r.type === "entry") ?? list[0] ?? null;
}

/** 🌫️ Räume: besucht ("seen") · Nachbar eines besuchten ("fog") · sonst versteckt */
export function roomVisibility(place: AdvPlace, prog: AdvRoomProgress | undefined, id: string): "seen" | "fog" | "hidden" {
  if (!prog) return "hidden";
  if (prog.visited.includes(id)) return "seen";
  if (prog.visited.some((v) => roomLinks(place, v).some((l) => l.from === id || l.to === id))) return "fog";
  return "hidden";
}

/** In die Ortskarte (ändert world): Fortschritt anlegen oder fortsetzen */
function enterRoomsWorld(place: AdvPlace, world: AdvWorld) {
  const entry = entryRoom(place);
  if (!entry) return;
  if (!world.rooms[place.id]) world.rooms[place.id] = { room: entry.id, visited: [entry.id], done: entry.type === "entry" || entry.type === "empty" ? [entry.id] : [], keys: [], defeated: {} };
  world.insideAt = place.id;
}

/** 🏰 wieder hineingehen (Held steht am Ort, war schon mal drin oder kommt neu) */
export function enterRooms(map: AdvMapData, st: AdvState, now = new Date(), rnd: () => number = Math.random): AdvResult {
  const place0 = placeById(map, st.world.place);
  if (!place0?.rooms && !place0?.magic) return { ok: false, error: "Hier gibt es keine Ortskarte." };
  if (st.world.cleared.includes(place0.id)) return { ok: false, error: "Hier ist schon alles geschafft." };
  if (st.world.insideAt) return { ok: false, error: "Du bist schon drin." };
  const world = cloneWorld(st.world);
  // 🌀 Zauberpfad: noch nicht gewürfelt → jetzt (jedes Betreten nach dem Umkehren ist neu)
  let place = place0;
  let fresh = false;
  if (place0.magic && !world.magicRooms?.[place0.id]) {
    world.magicRooms = { ...(world.magicRooms ?? {}), [place0.id]: generateMagicRooms(place0.magic, rnd) };
    delete world.rooms[place0.id];
    fresh = true;
  }
  if (place0.magic) place = { ...place0, rooms: world.magicRooms?.[place0.id] ?? null };
  enterRoomsWorld(place, world);
  return {
    ok: true,
    state: withLog(
      { ...st, world },
      place0.magic ? "🌀" : "🏰",
      place0.magic ? (fresh ? `Der Zauberpfad formt sich neu … ${place.rooms?.list.length ?? 0} Räume liegen vor dir.` : `Du betrittst den Zauberpfad.`) : `Du betrittst ${place.name}.`,
      now
    ),
  };
}

/** 🌀 Karte mit den gewürfelten Räumen der Zauberpfade (Server beim Laden, Browser beim Anzeigen) */
export function effectiveMap(map: AdvMapData, world: AdvWorld): AdvMapData {
  if (!map.places.some((p) => p.magic)) return map;
  return { ...map, places: map.places.map((p) => (p.magic ? { ...p, rooms: world.magicRooms?.[p.id] ?? null } : p)) };
}

const MAGIC_NAMES: Record<string, string[]> = {
  fight: ["Verdrehter Hain", "Spiegelhalle", "Schattengang", "Dornenkreis", "Flüsternde Lichtung", "Irrgarten"],
  treasure: ["Kristallgrotte", "Funkelnische", "Vergessene Truhe", "Sternenquelle"],
  trap: ["Nebelbrücke", "Trugboden", "Wirbelsog", "Dornenfalle"],
  empty: ["Stiller Pfad", "Lila Nebel", "Echo-Gang", "Mondlicht"],
};
const MAGIC_ICON: Record<string, string> = { fight: "⚔️", treasure: "💎", trap: "🌀", empty: "🌫️" };

/** 🌀 Zauberpfad würfeln: Eingang links, Pfad-Wächter rechts, dazwischen 2–4 Räume (mind. 1 Kampf), manchmal eine Abzweigung */
export function generateMagicRooms(m: AdvMagicPath, rnd: () => number = Math.random): AdvRooms {
  const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)];
  const lo = Math.max(1, Math.min(m.roomsMin, m.roomsMax));
  const hi = Math.max(lo, Math.max(m.roomsMin, m.roomsMax));
  const n = Math.min(6, lo + Math.floor(rnd() * (hi - lo + 1)));
  const used = new Set<string>();
  const cell = (col: number) => {
    const rows = [0, 1, 2].filter((r) => !used.has(`${col}|${r}`));
    const r = rows.length ? pick(rows) : 1;
    used.add(`${col}|${r}`);
    return { x: col, y: r };
  };
  const list: AdvRoom[] = [];
  const room = (id: string, type: AdvRoomType, x: number, y: number, extra: Partial<AdvRoom> = {}): AdvRoom => ({
    id,
    name: "",
    icon: "",
    x,
    y,
    type,
    text: "",
    enemies: [],
    together: false,
    treasureGold: 0,
    treasureItem: null,
    givesKey: null,
    trapHeart: false,
    trapGold: 0,
    ...extra,
  });
  const e0 = cell(0);
  list.push(room("m0", "entry", e0.x, e0.y, { name: "Pforte des Zaubers", icon: "🌀", text: "Lila Nebel wabert. Hinter dir schließt sich der Weg – nur wer umkehrt, kommt raus." }));
  // Typen: mind. ein Kampf
  const types: AdvRoomType[] = [];
  for (let i = 0; i < n; i++) {
    const r = rnd();
    types.push(r < 0.5 ? "fight" : r < 0.7 ? "treasure" : r < 0.85 ? "trap" : "empty");
  }
  if (!types.includes("fight")) types[Math.floor(rnd() * n)] = "fight";
  // Spalten 1..3 der Reihe nach verteilen
  const cols = types.map((_, i) => 1 + Math.min(2, Math.floor((i * 3) / n)));
  types.forEach((t, i) => {
    const c = cell(cols[i]);
    const id = `m${i + 1}`;
    const base = { name: pick(MAGIC_NAMES[t] ?? MAGIC_NAMES.empty), icon: MAGIC_ICON[t] ?? "🌫️" };
    if (t === "fight") {
      const two = rnd() < 0.25;
      list.push(
        room(id, "fight", c.x, c.y, {
          ...base,
          text: two ? "Zwei Gestalten treten aus dem Nebel." : "Etwas versperrt dir den Weg.",
          enemies: generateEnemies({ count: two ? 2 : 1, eloMin: m.eloMin, eloMax: m.eloMax, kinds: m.kinds }, rnd),
          together: two,
        })
      );
    } else if (t === "treasure") {
      const g = Math.max(5, Math.round((10 + rnd() * Math.max(0, m.treasureGold - 10)) / 5) * 5);
      list.push(room(id, "treasure", c.x, c.y, { ...base, text: "Etwas funkelt im Nebel.", treasureGold: g }));
    } else if (t === "trap") {
      const heart = rnd() < 0.5;
      list.push(room(id, "trap", c.x, c.y, { ...base, text: "Der Boden schwankt!", trapHeart: heart, trapGold: heart ? 0 : 10 + Math.round(rnd() * 20) }));
    } else {
      list.push(room(id, "empty", c.x, c.y, { ...base, text: "Nur Nebel und das Echo deiner Schritte." }));
    }
  });
  const w = cell(4);
  list.push(
    room("mw", "boss", w.x, w.y, {
      name: "Herz des Zaubers",
      icon: "👑",
      text: `${m.guardian.name} bewacht den Zauber. Besiege ihn, und der Pfad bleibt für immer.`,
      enemies: [{ ...m.guardian }],
    })
  );
  // Wege: Kette Eingang → Räume → Wächter, manchmal eine Abzweigung (Nebenraum statt Kette)
  const links: AdvRoomLink[] = [];
  const ids = list.map((r) => r.id);
  for (let i = 0; i < ids.length - 1; i++) links.push({ from: ids[i], to: ids[i + 1], lockedBy: null });
  if (n >= 3 && rnd() < 0.5) {
    // ein Schatz-/leerer Raum wird zur Sackgasse: sein Weg zum Nächsten fällt weg, der Vorgänger führt direkt weiter
    const side = list.findIndex((r, i) => i > 0 && i < list.length - 2 && (r.type === "treasure" || r.type === "empty"));
    if (side > 0) {
      const out = links.findIndex((l) => l.from === ids[side] && l.to === ids[side + 1]);
      if (out >= 0) links.splice(out, 1);
      links.push({ from: ids[side - 1], to: ids[side + 1], lockedBy: null });
    }
  }
  return { list, links };
}

/** 🚪 Ortskarte verlassen – nur vom Eingang aus; ohne Rückzug nur mit 🏃 Fluchttrank */
export function leaveRooms(map: AdvMapData, st: AdvState, flee = false, now = new Date()): AdvResult {
  if (st.fight) return { ok: false, error: "Erst den laufenden Kampf zu Ende spielen." };
  const place = placeById(map, st.world.insideAt);
  if (!place?.rooms) return { ok: false, error: "Du bist in keiner Ortskarte." };
  const prog = st.world.rooms[place.id];
  const room = roomById(place, prog?.room);
  // 🌀 Zauberpfad: Umkehren geht überall – der Pfad löst sich dann auf
  if (!place.magic && room?.type !== "entry" && room?.id !== entryRoom(place)?.id) return { ok: false, error: "Raus geht es nur über den Eingang." };
  const world = cloneWorld(st.world);
  if (place.magic && !world.cleared.includes(place.id)) {
    const mr = { ...(world.magicRooms ?? {}) };
    delete mr[place.id];
    world.magicRooms = mr;
    delete world.rooms[place.id];
    world.insideAt = null;
    world.encounter = null;
    return { ok: true, state: withLog({ ...st, world }, "🌀", `Du kehrst um – der Zauberpfad löst sich im Nebel auf. Beim nächsten Mal sieht er anders aus.`, now) };
  }
  if (place.noRetreat && !world.cleared.includes(place.id)) {
    if (!flee) return { ok: false, error: "🚪 Kein Rückzug – erst den Boss-Raum schaffen oder mit 🏃 Fluchttrank fliehen." };
    const i = world.potions.indexOf("fluchttrank");
    if (i < 0) return { ok: false, error: "Du hast keinen 🏃 Fluchttrank." };
    world.potions.splice(i, 1);
  }
  world.insideAt = null;
  world.encounter = null;
  return { ok: true, state: withLog({ ...st, world }, flee ? "🏃" : "🚪", `${place.name} verlassen.`, now) };
}

/** 🏰 in einen verbundenen Raum gehen: Türen brauchen den Schlüssel; Gegner versperren unbekannte Räume;
 *  Fallen und Schätze wirken beim Betreten */
export function moveRoom(map: AdvMapData, st: AdvState, target: string, now = new Date(), rnd: () => number = Math.random): AdvResult {
  if (st.fight) return { ok: false, error: "Erst den laufenden Kampf zu Ende spielen." };
  const place = placeById(map, st.world.insideAt);
  if (!place?.rooms) return { ok: false, error: "Du bist in keiner Ortskarte." };
  const prog0 = st.world.rooms[place.id];
  if (!prog0) return { ok: false, error: "Ortskarte nicht betreten." };
  const link = roomLinks(place, prog0.room).find((l) => l.from === target || l.to === target);
  if (!link) return { ok: false, error: "Dorthin führt von hier keine Tür." };
  if (link.lockedBy && !prog0.keys.includes(link.lockedBy)) {
    const k = roomKeyDef(link.lockedBy);
    return { ok: false, error: `🔒 Verschlossen – du brauchst den ${k ? `${k.icon} ${k.name}` : "Schlüssel"}.` };
  }
  const here = currentRoom(place, st.world);
  if (here && currentEnemy(place, st.world) && !prog0.visited.includes(target)) {
    return { ok: false, error: `${currentEnemy(place, st.world)?.enemy.name} versperrt den Weg – erst besiegen oder zurückgehen.` };
  }
  const room = roomById(place, target);
  if (!room) return { ok: false, error: "Raum nicht gefunden." };
  const world = cloneWorld(st.world);
  const prog = world.rooms[place.id];
  prog.room = target;
  if (!prog.visited.includes(target)) prog.visited.push(target);
  let next: AdvState = withLog({ ...st, world }, room.icon || "🚪", `${room.name} betreten.`, now);
  if (!prog.done.includes(room.id)) {
    if (room.type === "trap") {
      prog.done.push(room.id);
      if (room.trapHeart) {
        world.hearts = Math.max(1, world.hearts - 1);
        next = withLog(next, "🕳️", `Falle! −1 ❤️ (${world.hearts}/${world.maxHearts}).`, now);
      }
      if (room.trapGold > 0) {
        const g = Math.min(world.gold, room.trapGold);
        world.gold -= g;
        next = withLog(next, "🕳️", `Falle! ${g} Gold verloren.`, now);
      }
    } else if (room.type === "treasure") {
      prog.done.push(room.id);
      const got: string[] = [];
      if (room.treasureGold > 0) {
        world.gold += room.treasureGold;
        got.push(`💰 ${room.treasureGold} Gold`);
      }
      if (room.treasureItem) {
        const story = advItem(room.treasureItem);
        if (story && !gearDef(room.treasureItem)) {
          if (!world.items.includes(room.treasureItem)) world.items.push(room.treasureItem);
          got.push(`${story.icon} ${story.name}`);
        } else got.push(takeFind(world, room.treasureItem).replace(/^🎁 /, ""));
      }
      if (room.givesKey && !prog.keys.includes(room.givesKey)) {
        prog.keys.push(room.givesKey);
        const k = roomKeyDef(room.givesKey);
        got.push(`${k?.icon ?? "🗝️"} ${k?.name ?? "Schlüssel"}`);
      }
      next = withLog(next, "💰", got.length ? `Schatz gefunden: ${got.join(" · ")}` : "Die Truhe ist leer.", now);
    } else if (room.type === "entry" || room.type === "empty" || !room.enemies.length) {
      prog.done.push(room.id);
    }
  }
  // 🔮 Gegner im Raum kündigt vielleicht einen Zauber an
  world.encounter = rollEncounter(place, world, rnd);
  const sp = spellDef(world.encounter?.spell);
  const foe = currentEnemy(place, world)?.enemy;
  if (sp && foe) next = withLog(next, "🔮", `${foe.name} murmelt einen Zauber … ${sp.icon} ${sp.name}! (${sp.hint})`, now);
  return { ok: true, state: next };
}

/** ⚔️ Ergebnis eines Kampfs in einem Raum: Sieg → Raum geschafft (Boss-Raum: ganzer Ort geschafft + Belohnung des Orts) */
function resolveRoomFight(
  map: AdvMapData,
  st: AdvState,
  place: AdvPlace,
  r: { won: boolean; heroScore: number | null; enemyScore: number | null; enemyScores?: (number | null)[] },
  now: Date,
  rnd: () => number
): { ok: true; state: AdvState; xp: number; finishedNow: boolean } | { ok: false; error: string } {
  const f = st.fight as AdvFight;
  const world = cloneWorld(st.world);
  const prog = world.rooms[place.id];
  const room = roomById(place, f.roomId);
  if (!prog || !room) return { ok: false, error: "Raum nicht gefunden." };
  const list = room.enemies;
  const foeNow = list[f.enemyIndex] ?? null;
  const mods = fightMods(world, f.potions ?? [], f.spell ?? null, !!f.spellBlocked, f.spellsCast ?? [], st.heroSkills ?? [], foeNow);
  const notes: string[] = [];
  if (f.spell && f.spellBlocked) notes.push(`🧿 Bannring wehrt ${spellDef(f.spell)?.name ?? "den Zauber"} ab`);
  if (mods.banned) notes.push("🕸️ Bann: deine Tränke wirken nicht");
  const allScores = f.together ? r.enemyScores ?? [] : [];
  const topEnemy = f.together && allScores.length && allScores.every((x) => x != null) ? Math.max(...(allScores as number[])) : r.enemyScore;
  let won = r.won;
  let calc: AdvCalc | null = null;
  if (r.heroScore != null && topEnemy != null) {
    const heroAdj = r.heroScore * (1 + mods.heroPct / 100);
    const enemyAdj = topEnemy * (1 + mods.enemyPct / 100) * (1 + mods.bossPct / 100);
    won = heroAdj > enemyAdj;
    calc = { enemyName: f.enemyName, heroScore: r.heroScore, heroPct: mods.heroPct, heroAdj, heroParts: mods.hero, enemyScore: topEnemy, enemyPct: mods.enemyPct, enemyAdj, enemyParts: mods.enemy, bossPct: mods.bossPct, won, notes };
  }
  let next: AdvState = { ...st, fight: null, resolved: [...st.resolved, f.matchId].slice(-200), lastCalc: calc, lastFightLost: !won };
  const spellHit = f.spell && !f.spellBlocked ? f.spell : null;
  if (spellHit === "curse" && !world.cursed) {
    world.cursed = true;
    notes.push("💀 Der Fluch haftet an dir (−5 %, bis du im Tempel rastest)");
  }
  if (won) {
    const xp = Math.max(0, Math.round(place.rewardXp));
    world.wins += 1;
    prog.defeated[room.id] = f.together ? list.length : (prog.defeated[room.id] ?? 0) + 1;
    const extras: string[] = [];
    const beaten = f.together ? list.slice(f.enemyIndex) : [list[f.enemyIndex]].filter(Boolean);
    for (const foe of beaten) {
      const loot = rollLoot({ elo: foe.elo, boss: room.type === "boss", finalBoss: room.type === "boss" && place.final, chance: foe.lootChance }, rnd);
      if (loot) extras.push(takeFind(world, loot));
    }
    let finishedNow = false;
    const roomDone = prog.defeated[room.id] >= list.length;
    if (roomDone && !prog.done.includes(room.id)) prog.done.push(room.id);
    if (roomDone && room.type === "boss") {
      // 👑 Boss-Raum geschafft → ganzer Ort geschafft: Belohnung des Orts, raus aus der Ortskarte
      if (!world.cleared.includes(place.id)) world.cleared.push(place.id);
      let gold = Math.round(place.rewardGold * difficultyDef(st.difficulty).gold);
      if (gearDef(world.equip.amulet)?.effect === "goldplus" && gold > 0) gold += Math.round(gold * 0.25);
      if ((st.heroSkills ?? []).includes("schatzsucher") && gold > 0) gold += Math.round(gold * 0.1);
      world.gold += gold;
      if (gold) extras.push(`💰 +${gold} Gold`);
      if (place.rewardItem && !world.items.includes(place.rewardItem)) {
        const it = advItem(place.rewardItem);
        if (it) world.items.push(place.rewardItem);
        if (place.rewardItem === "herzkristall") {
          world.maxHearts += 1;
          world.hearts += 1;
          for (const m of world.party) {
            m.maxHearts += 1;
            m.hearts += 1;
          }
        }
        if (it && !gearDef(place.rewardItem)) extras.push(`${it.icon} ${it.name}`);
        if (gearDef(place.rewardItem)) extras.push(takeFind(world, place.rewardItem));
      }
      const rs = heroSpellDef(place.rewardSpell);
      if (rs && world.spells[rs.key] == null && Object.keys(world.spells).length < HERO_SPELL_SLOTS) {
        world.spells[rs.key] = spellMax(rs.key, st.heroSkills);
        extras.push(`📜 Zauber gelernt: ${rs.icon} ${rs.name}`);
      }
      world.insideAt = null;
      world.encounter = null;
      if (place.final) finishedNow = true;
    } else {
      world.encounter = rollEncounter(place, world, rnd);
    }
    next = withLog(
      { ...next, world, xpGained: st.xpGained + xp },
      "🏆",
      `Sieg gegen ${f.enemyName}! +${xp} ⭐${extras.length ? ` · ${extras.join(" · ")}` : ""}` +
        (roomDone && room.type === "boss" ? ` – ${place.name} ist geschafft!` : roomDone ? ` – ${room.name} geschafft.` : ""),
      now
    );
    if (roomDone && room.type === "boss" && place.magic) next = withLog(next, "✨", `Der Zauber ist gebrochen! Der Pfad von ${place.name} bleibt für immer sichtbar.`, now);
    if (finishedNow) next = withLog({ ...next, bossBeaten: true }, "🎉", `${place.name} bezwungen – der Endboss ist besiegt!`, now);
    return { ok: true, state: next, xp, finishedNow };
  }
  // verloren
  const close = calc ? calc.heroAdj >= calc.enemyAdj * 0.95 : false;
  let lose = spellHit === "drain" ? 2 : 1;
  const lossNotes: string[] = [];
  if (gearDef(world.equip.amulet)?.effect === "kickback" && close) {
    lose = 0;
    lossNotes.push("🔁 Kickback-Ring: kein Herz weg");
  } else if (spellHit === "drain") lossNotes.push("🩸 Lebensraub: 2 Herzen");
  if (spellHit === "steal" && world.gold > 0) {
    const stolen = Math.ceil(world.gold * 0.15);
    world.gold -= stolen;
    lossNotes.push(`💰 Diebstahl: −${stolen} Gold`);
  }
  world.hearts -= lose;
  if (world.hearts > 0) {
    world.encounter = rollEncounter(place, world, rnd);
    next = withLog({ ...next, world }, "💔", `Niederlage gegen ${f.enemyName}. Noch ${world.hearts} ❤️.${lossNotes.length ? ` ${lossNotes.join(" · ")}` : ""}`, now);
    return { ok: true, state: next, xp: 0, finishedNow: false };
  }
  // 💀 Game Over: genau zurück zum Stand am letzten Speicherpunkt
  const saved = cloneWorld(st.saved);
  const back: AdvWorld = { ...fullHearts(saved), travel: null, insideAt: null };
  const savePlace = placeById(map, saved.place);
  next = withLog({ ...next, world: back, saved: cloneWorld(back) }, "💀", `Game Over in ${place.name}. Zurück in ${savePlace?.name ?? "?"}.`, now);
  return { ok: true, state: next, xp: 0, finishedNow: false };
}

/** Ortskarte aus der Admin-Eingabe prüfen */
function normalizeMagic(raw: unknown): AdvMagicPath | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Partial<AdvMagicPath> & { guardian?: Partial<AdvEnemy> };
  const g: Partial<AdvEnemy> = m.guardian ?? {};
  const lo = Math.round(num(m.roomsMin, 2, 1, 6));
  return {
    roomsMin: lo,
    roomsMax: Math.max(lo, Math.round(num(m.roomsMax, 4, 1, 6))),
    eloMin: Math.round(num(m.eloMin, 1500, 800, 3000)),
    eloMax: Math.round(num(m.eloMax, 1800, 800, 3000)),
    kinds: (Array.isArray(m.kinds) ? m.kinds : []).filter((k): k is AdvBotKind => ADV_BOT_KINDS.some((x) => x.kind === k)),
    treasureGold: Math.round(num(m.treasureGold, 40, 0, 1000)),
    guardian: {
      name: str(g.name, "Pfad-Wächter").slice(0, 40) || "Pfad-Wächter",
      icon: str(g.icon, "🧙") || "🧙",
      kind: ADV_BOT_KINDS.some((k) => k.kind === g.kind) ? (g.kind as AdvBotKind) : "champion",
      elo: Math.round(num(g.elo, 2000, 800, 3000)),
      spell: spellDef(g.spell ?? null) ? (g.spell as AdvSpellKey) : null,
      spellChance: Math.round(num(g.spellChance, 0, 0, 100)),
      lootChance: g.lootChance == null || (g.lootChance as unknown) === "" ? null : Math.round(num(g.lootChance, 0, 0, 100)),
      element: elementDef(g.element ?? null) ? (g.element as AdvElement) : null,
      bossPct: Math.round(num(g.bossPct, 15, 0, 200)),
    },
  };
}

function normalizeRooms(raw: unknown): AdvRooms | null {
  const r = raw as Partial<AdvRooms> | null;
  if (!r || !Array.isArray(r.list) || !r.list.length) return null;
  const ids = new Set<string>();
  const list: AdvRoom[] = [];
  for (const x0 of r.list.slice(0, 12)) {
    const x = x0 as Partial<AdvRoom>;
    const id = str(x.id).toLowerCase().replace(/[^a-z0-9_-]+/g, "-") || `raum-${list.length + 1}`;
    if (ids.has(id)) continue;
    ids.add(id);
    const type = ROOM_TYPES.some((t) => t.type === x.type) ? (x.type as AdvRoomType) : "empty";
    list.push({
      id,
      name: str(x.name, id).slice(0, 40) || id,
      icon: str(x.icon, "🚪") || "🚪",
      x: Math.round(num(x.x, 0, 0, ROOM_COLS - 1)),
      y: Math.round(num(x.y, 0, 0, ROOM_ROWS - 1)),
      type,
      text: str(x.text).slice(0, 300),
      enemies: (Array.isArray(x.enemies) ? x.enemies : [])
        .map((e) => e as Partial<AdvEnemy>)
        .filter((e) => str(e.name))
        .map((e) => ({
          name: str(e.name).slice(0, 40),
          icon: str(e.icon, "👹") || "👹",
          kind: ADV_BOT_KINDS.some((k) => k.kind === e.kind) ? (e.kind as AdvBotKind) : "fixed",
          elo: Math.round(num(e.elo, 1400, 800, 3000)),
          spell: spellDef(e.spell ?? null) ? (e.spell as AdvSpellKey) : null,
          spellChance: Math.round(num(e.spellChance, 0, 0, 100)),
          element: elementDef(e.element ?? null) ? (e.element as AdvElement) : null,
          bossPct: Math.round(num(e.bossPct, 0, 0, 200)),
        })),
      together: x.together === true,
      treasureGold: Math.round(num(x.treasureGold, 0, 0, 10000)),
      treasureItem: x.treasureItem && (advItem(x.treasureItem) || gearDef(x.treasureItem) || potionDef(x.treasureItem)) ? String(x.treasureItem) : null,
      givesKey: roomKeyDef(x.givesKey ?? null) ? String(x.givesKey) : null,
      trapHeart: x.trapHeart === true,
      trapGold: Math.round(num(x.trapGold, 0, 0, 10000)),
    });
  }
  const links: AdvRoomLink[] = [];
  const seen = new Set<string>();
  for (const l0 of Array.isArray(r.links) ? r.links : []) {
    const l = l0 as Partial<AdvRoomLink>;
    const a = str(l.from);
    const b = str(l.to);
    if (!ids.has(a) || !ids.has(b) || a === b) continue;
    const k = [a, b].sort().join("|");
    if (seen.has(k)) continue;
    seen.add(k);
    links.push({ from: a, to: b, lockedBy: roomKeyDef(l.lockedBy ?? null) ? String(l.lockedBy) : null });
  }
  return { list, links };
}

// ─────────────────────────────────────────────────────────────────────────────
// 🎸 Herausforderungen + 📋 Anschlagbrett (Schritt 12)

/** Herausforderung hier gerade spielbar? */
/** 🎮 Was bei einer Herausforderung gespielt wird (Anzeige im Admin + im Abenteuer) */
export function challengeModeText(place: AdvPlace): string {
  const kind = place.challenge?.kind;
  if (kind === "score") return "🎮 Gespielt wird: 1 normales Spiel (wie Matchplay) – du allein, ohne Zeitlimit, ohne Extraball";
  if (kind === "task") return "🎮 Gespielt wird: Timeplay-Aufgabe am Flipper mit Zeitlimit";
  if (place.style === "rotation") return `🎮 Gespielt wird: Round the Pinball, ${place.playMinutes ?? 10} min, mit Extraball (Spielweise des Orts)`;
  if (place.style === "timeplay") return "🎮 Gespielt wird: Time-Attack-Aufgabe (Spielweise des Orts)";
  return "🎮 Gespielt wird: Matchplay-Duell, ohne Extraball (Spielweise des Orts)";
}

export function challengeOpen(place: AdvPlace, world: AdvWorld): boolean {
  const c = place.challenge;
  if (!c) return false;
  if (c.repeat === "once") return !world.challengesDone.includes(place.id);
  if (c.repeat === "visitOnce" && world.challengesDone.includes(place.id)) return false;
  return (world.challengeVisit[place.id] ?? 0) !== (world.visits[place.id] ?? 0);
}

/** Herausforderung angenommen: Einsatz abziehen, Kampf als Herausforderung markieren (Route legt das Match an) */
export function attachChallenge(
  st: AdvState,
  placeId: string,
  kind: AdvChallenge["kind"],
  target: number | null,
  stake: number,
  origin: { avg: number | null; pct: number | null } | null = null
): AdvState {
  if (!st.fight) return st;
  const world = cloneWorld(st.world);
  const s = Math.min(world.gold, Math.max(0, stake));
  world.gold -= s;
  return { ...st, world, fight: { ...st.fight, challenge: { placeId, kind, target, stake: s, avg: origin?.avg ?? null, pct: origin?.pct ?? null } } };
}

/** 🎯 Erklärung des Score-Ziels (Kampf-Kasten + Rechnung) */
export function targetOriginText(avg: number | null | undefined, pct: number | null | undefined, machineName?: string | null): string {
  const fmt = (n: number) => Math.round(n).toLocaleString("de-DE");
  if (avg) return `dein Ø${machineName ? ` an ${machineName}` : ""} ${fmt(avg)} + ${pct ?? 0} %`;
  return `fester Wert – du hast${machineName ? ` an ${machineName}` : " hier"} noch zu wenige Scores (ab 3 zählt dein Ø)`;
}

function resolveChallenge(
  map: AdvMapData,
  st: AdvState,
  won: boolean,
  calc: AdvCalc | null,
  now: Date,
  rnd: () => number
): { ok: true; state: AdvState; xp: number; finishedNow: boolean } | { ok: false; error: string } {
  const f = st.fight as AdvFight;
  const ch = f.challenge as NonNullable<AdvFight["challenge"]>;
  const place = placeById(map, ch.placeId);
  const c = place?.challenge;
  const world = cloneWorld(st.world);
  if (c?.repeat === "once" || c?.repeat === "visitOnce") {
    if (won && !world.challengesDone.includes(ch.placeId)) world.challengesDone.push(ch.placeId);
  }
  if (c?.repeat !== "once") world.challengeVisit[ch.placeId] = world.visits[ch.placeId] ?? 0;
  let next: AdvState = { ...st, world, fight: null, resolved: [...st.resolved, f.matchId].slice(-200), lastCalc: calc, lastFightLost: false };
  if (!won) {
    next = withLog(next, "🎸", `${c?.npcIcon ?? ""} ${c?.npc ?? "Die Figur"}: „Schade – vielleicht beim nächsten Mal.“${ch.stake ? ` Einsatz ${ch.stake} Gold ist weg.` : ""}`, now);
    return { ok: true, state: next, xp: 0, finishedNow: false };
  }
  const got: string[] = [];
  const gold = Math.round((c?.rewardGold ?? 0) * difficultyDef(st.difficulty).gold) + ch.stake * 2;
  world.gold += gold;
  if (gold) got.push(`💰 +${gold} Gold${ch.stake ? ` (inkl. Einsatz ×2)` : ""}`);
  if (c?.rewardItem) {
    const it = advItem(c.rewardItem);
    if (it && !gearDef(c.rewardItem)) {
      if (!world.items.includes(c.rewardItem)) world.items.push(c.rewardItem);
      got.push(`${it.icon} ${it.name}`);
    } else got.push(takeFind(world, c.rewardItem));
  }
  const rs = heroSpellDef(c?.rewardSpell);
  if (rs && world.spells[rs.key] == null) {
    if (Object.keys(world.spells).length < HERO_SPELL_SLOTS) {
      world.spells[rs.key] = spellMax(rs.key, st.heroSkills);
      got.push(`📜 ${rs.icon} ${rs.name} gelernt`);
    } else got.push(`📜 ${rs.icon} ${rs.name} – kein Platz mehr`);
  }
  if (c?.reveal) {
    const hidden = map.places.filter((pl) => visibility(map, world, pl.id) === "hidden");
    const pick = hidden[Math.floor(rnd() * hidden.length)];
    if (pick) {
      world.revealed.push(pick.id);
      got.push(`🧭 Hinweis: ${pick.name} ist jetzt auf der Karte`);
    }
  }
  const xp = 20;
  next = withLog({ ...next, world, xpGained: st.xpGained + xp }, "🎸", `${c?.npcIcon ?? ""} ${c?.npc ?? "Herausforderung"} geschafft! +${xp} ⭐ · ${got.join(" · ")}`, now);
  return { ok: true, state: next, xp, finishedNow: false };
}

/** 📋 Angebote am Anschlagbrett (heute) – ohne die heute schon genommenen */
export function boardOffers(map: AdvMapData, world: AdvWorld, now = new Date(), locationTags?: string[]): AdvQuest[] {
  const place = placeById(map, world.place);
  if (!place?.board) return [];
  return questOffers(berlinDay(now), place.id, locationTags).filter((q) => !world.questsTaken.includes(q.id));
}

/** 💡 Tipp zum Auftrag: Orte, die sich Flipper mit diesem Tag wünschen (dort kommt er am ehesten) */
export function questTagPlaces(map: AdvMapData, tag: string | null | undefined): AdvPlace[] {
  if (!tag) return [];
  return map.places.filter((p) => (p.wishTags ?? []).includes(tag) && (p.enemies.length > 0 || !!p.random || !!p.rooms || !!p.magic));
}

export function takeQuest(map: AdvMapData, st: AdvState, id: string, now = new Date()): AdvResult {
  if (st.world.quest && !st.world.quest.done) return { ok: false, error: "Du hast schon einen Auftrag." };
  const q = boardOffers(map, st.world, now, st.locationTags).find((x) => x.id === id);
  if (!q) return { ok: false, error: "Diesen Auftrag gibt es hier nicht (mehr)." };
  const world = cloneWorld(st.world);
  world.quest = { ...q };
  world.questsTaken.push(q.id);
  return { ok: true, state: withLog({ ...st, world }, "📋", `Auftrag angenommen: ${q.text}.`, now) };
}

export function claimQuest(map: AdvMapData, st: AdvState, now = new Date(), rnd: () => number = Math.random): AdvResult {
  const q = st.world.quest;
  if (!q || !q.done) return { ok: false, error: "Kein erfüllter Auftrag." };
  if (!placeById(map, st.world.place)?.board) return { ok: false, error: "Belohnung gibt es am Anschlagbrett." };
  const world = cloneWorld(st.world);
  const gold = Math.round(q.rewardGold * difficultyDef(st.difficulty).gold);
  world.gold += gold;
  const got = [`💰 +${gold} Gold`, `⭐ +${q.rewardXp}`];
  if (q.rewardEpic) {
    const loot = rollLoot({ elo: 2400, boss: true, finalBoss: false, chance: 100 }, rnd);
    if (loot) got.push(takeFind(world, loot));
  }
  world.quest = null;
  return { ok: true, state: withLog({ ...st, world, xpGained: st.xpGained + q.rewardXp }, "📋", `Auftrag erledigt: ${q.text} – ${got.join(" · ")}`, now) };
}

export function dropQuest(st: AdvState, now = new Date()): AdvResult {
  if (!st.world.quest) return { ok: false, error: "Kein Auftrag." };
  const world = cloneWorld(st.world);
  const t = world.quest?.text;
  world.quest = null;
  return { ok: true, state: withLog({ ...st, world }, "📋", `Auftrag aufgegeben: ${t}.`, now) };
}

/** 🎯 Ziel ohne Ø an diesem Flipper: Ausnahme je Flipper (Name, Groß/Klein egal), sonst der feste Wert */
export function challengeFallback(c: AdvChallenge, machineName: string | null | undefined): number {
  const k = String(machineName ?? "").trim().toLowerCase();
  const hit = (c.fallbackByMachine ?? []).find((x) => x.machine.trim().toLowerCase() === k);
  return hit ? hit.score : c.fallbackScore;
}

function normalizeChallenge(raw: unknown): AdvChallenge | null {
  const c = raw as Partial<AdvChallenge> | null;
  if (!c || typeof c !== "object" || !str(c.npc)) return null;
  return {
    npc: str(c.npc).slice(0, 40),
    npcIcon: str(c.npcIcon, "🎸") || "🎸",
    offer: str(c.offer).slice(0, 300),
    kind: c.kind === "task" || c.kind === "duel" ? c.kind : "score",
    scorePct: Math.round(num(c.scorePct, 15, -50, 300)),
    fallbackScore: Math.round(num(c.fallbackScore, 20000000, 0, 1e12)),
    fallbackByMachine: (Array.isArray(c.fallbackByMachine) ? c.fallbackByMachine : [])
      .map((x) => ({ machine: str((x as { machine?: unknown })?.machine).slice(0, 60), score: Math.round(num((x as { score?: unknown })?.score, 0, 0, 1e12)) }))
      .filter((x) => x.machine)
      .slice(0, 30),
    stake: Math.round(num(c.stake, 0, 0, 10000)),
    rewardGold: Math.round(num(c.rewardGold, 0, 0, 10000)),
    rewardItem: c.rewardItem && (advItem(c.rewardItem) || gearDef(c.rewardItem) || potionDef(c.rewardItem)) ? String(c.rewardItem) : null,
    rewardSpell: heroSpellDef(c.rewardSpell ?? null) ? String(c.rewardSpell) : null,
    reveal: c.reveal === true,
    repeat: c.repeat === "visit" || c.repeat === "visitOnce" ? c.repeat : "once",
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Kampf-Hilfen

/** Bot-Schlüssel für profiles.arcade_key (gleicher Gegner = gleicher Bot) */
export function enemyBotKey(e: AdvEnemy): string {
  const slug = e.name
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `adv:${e.kind}:${Math.round(e.elo)}:${slug || "gegner"}`;
}

/** Flipper wählen: 1) Wunschflipper 2) Wunsch-Tags 3) zufällig. fallback = kein passender gefunden (nur wenn ein Wunsch bestand) */
export function pickMachine<M extends { id: string; name: string | null; tags: string[] }>(
  machines: readonly M[],
  place: Pick<AdvPlace, "wishMachine" | "wishTags">,
  avoidId: string | null,
  rnd: () => number = Math.random
): { machine: M | null; fallback: boolean } {
  if (!machines.length) return { machine: null, fallback: false };
  const norm = (s: string | null | undefined) => String(s ?? "").trim().toLowerCase();
  const pickOf = (list: readonly M[]) => {
    const pool = list.length > 1 && avoidId ? list.filter((m) => m.id !== avoidId) : list;
    return pool[Math.floor(rnd() * pool.length)] ?? list[0];
  };
  if (place.wishMachine) {
    const hit = machines.find((m) => norm(m.name) === norm(place.wishMachine));
    if (hit) return { machine: hit, fallback: false };
  }
  if (place.wishTags.length) {
    const tagged = machines.filter((m) => m.tags.some((t) => place.wishTags.includes(t)));
    if (tagged.length) return { machine: pickOf(tagged), fallback: false };
  }
  const wished = !!place.wishMachine || place.wishTags.length > 0;
  return { machine: pickOf(machines), fallback: wished };
}

// ─────────────────────────────────────────────────────────────────────────────
// Karte prüfen / normalisieren (Admin speichert beliebiges JSON)

const num = (v: unknown, d: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : d;
};
const str = (v: unknown, d = "") => (typeof v === "string" ? v.trim() : d);

export function normalizeMap(raw: unknown): { ok: true; data: AdvMapData } | { ok: false; error: string } {
  const r = raw as Partial<AdvMapData> | null;
  if (!r || !Array.isArray(r.places)) return { ok: false, error: "Karte ohne Orte" };
  const ids = new Set<string>();
  const places: AdvPlace[] = [];
  for (const p0 of r.places) {
    const p = p0 as Partial<AdvPlace>;
    const id = str(p.id).toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
    if (!id || ids.has(id)) return { ok: false, error: `Ort-ID fehlt oder doppelt: "${String(p.id ?? "")}"` };
    ids.add(id);
    const type = ADV_PLACE_TYPES.some((t) => t.type === p.type) ? (p.type as AdvPlaceType) : "empty";
    const enemies: AdvEnemy[] = (Array.isArray(p.enemies) ? p.enemies : [])
      .map((e) => e as Partial<AdvEnemy>)
      .filter((e) => str(e.name))
      .map((e) => ({
        name: str(e.name).slice(0, 40),
        icon: str(e.icon, "👹") || "👹",
        kind: ADV_BOT_KINDS.some((k) => k.kind === e.kind) ? (e.kind as AdvBotKind) : "fixed",
        elo: Math.round(num(e.elo, 1400, 800, 3000)),
        spell: spellDef(e.spell ?? null) ? (e.spell as AdvSpellKey) : null,
        spellChance: Math.round(num(e.spellChance, 0, 0, 100)),
        lootChance: e.lootChance == null || (e.lootChance as unknown) === "" ? null : Math.round(num(e.lootChance, 0, 0, 100)),
        element: elementDef(e.element ?? null) ? (e.element as AdvElement) : null,
        bossPct: Math.round(num(e.bossPct, 0, 0, 200)),
      }));
    const style: AdvStyle = ADV_STYLES.some((x) => x.style === p.style) ? (p.style as AdvStyle) : "matchplay";
    places.push({
      id,
      name: str(p.name, id).slice(0, 40) || id,
      icon: str(p.icon, "📍") || "📍",
      x: Math.round(num(p.x, MAP_W / 2, 0, MAP_W)),
      y: Math.round(num(p.y, MAP_H / 2, 0, MAP_H)),
      type,
      text: str(p.text).slice(0, 400),
      enemies,
      style,
      playMinutes: style === "rotation" ? Math.round(num(p.playMinutes, 10, 1, 60)) : null,
      rewardGold: Math.round(num(p.rewardGold, 0, 0, 10000)),
      rewardXp: Math.round(num(p.rewardXp, 0, 0, 10000)),
      rewardItem: advItem(p.rewardItem ?? null) || gearDef(p.rewardItem ?? null) ? String(p.rewardItem) : null,
      requiresWins: Math.round(num(p.requiresWins, 0, 0, 1000)),
      requiresItem: advItem(p.requiresItem ?? null) ? String(p.requiresItem) : null,
      save: p.save === true,
      healHearts: Math.round(num(p.healHearts, 0, 0, 99)),
      healCost: Math.round(num(p.healCost, 0, 0, 10000)),
      repeat: p.repeat === "respawn" ? "respawn" : "once",
      final: p.final === true,
      wishMachine: str(p.wishMachine) || null,
      wishTags: Array.isArray(p.wishTags) ? p.wishTags.map(String).slice(0, 10) : [],
      shop: p.shop === "small" || p.shop === "big" || p.shop === "none" ? p.shop : type === "shop" ? "big" : "none",
      teach: Array.isArray(p.teach) ? p.teach.map(String).filter((k) => heroSpellDef(k)) : [],
      rewardSpell: heroSpellDef(p.rewardSpell ?? null) ? String(p.rewardSpell) : null,
      noRetreat: p.noRetreat === true,
      together: p.together === true,
      timeTight: Math.round(num(p.timeTight, type === "boss" ? 80 : 100, 30, 200)),
      rooms: normalizeRooms(p.rooms),
      challenge: normalizeChallenge(p.challenge),
      board: p.board === true,
      magic: normalizeMagic((p as { magic?: unknown }).magic),
      random:
        p.random && typeof p.random === "object"
          ? {
              count: Math.round(num(p.random.count, 1, 1, 4)),
              eloMin: Math.round(num(p.random.eloMin, 1300, 800, 3000)),
              eloMax: Math.round(num(p.random.eloMax, 1600, 800, 3000)),
              kinds: (Array.isArray(p.random.kinds) ? p.random.kinds : []).filter((k): k is AdvBotKind =>
                ADV_BOT_KINDS.some((x) => x.kind === k)
              ),
            }
          : null,
    });
  }
  if (!places.length) return { ok: false, error: "Karte ohne Orte" };
  const paths: AdvPath[] = [];
  const seen = new Set<string>();
  for (const q0 of Array.isArray(r.paths) ? r.paths : []) {
    const q = q0 as Partial<AdvPath>;
    const a = str(q.from);
    const b = str(q.to);
    if (!ids.has(a) || !ids.has(b) || a === b) continue;
    const k = [a, b].sort().join("|");
    if (seen.has(k)) continue;
    seen.add(k);
    paths.push({ from: a, to: b, danger: q.danger === "safe" || q.danger === "danger" ? q.danger : "normal" });
  }
  const start = ids.has(str(r.start)) ? str(r.start) : places[0].id;
  const gp = Number((r as { groupPct?: unknown }).groupPct);
  // 💰 eigene Preise (nur gültige Zahlen 0 – 100.000)
  const rawPrices = (r as { prices?: unknown }).prices;
  const prices: Record<string, number> = {};
  if (rawPrices && typeof rawPrices === "object" && !Array.isArray(rawPrices)) {
    for (const [k, v] of Object.entries(rawPrices as Record<string, unknown>)) {
      const n = Math.round(Number(v));
      if (k && Number.isFinite(n) && n >= 0 && n <= 100000) prices[k.slice(0, 40)] = n;
    }
  }
  return {
    ok: true,
    data: {
      start,
      places,
      paths,
      terrain: normalizeTerrain(r.terrain, MAP_W, MAP_H),
      groupPct: Number.isFinite(gp) ? Math.max(0, Math.min(50, Math.round(gp))) : GROUP_ENEMY_PCT,
      ...(Object.keys(prices).length ? { prices } : {}),
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 🗺️ Startkarte "Das Kugeltal" (Kapitel 1) – Entwurf mit dem Nutzer, im Admin frei änderbar

function P(p: Partial<AdvPlace> & Pick<AdvPlace, "id" | "name" | "icon" | "x" | "y" | "type">): AdvPlace {
  return {
    text: "",
    enemies: [],
    style: "matchplay",
    playMinutes: null,
    rewardGold: 0,
    rewardXp: 0,
    rewardItem: null,
    requiresWins: 0,
    requiresItem: null,
    save: false,
    healHearts: 0,
    healCost: 0,
    repeat: "once",
    final: false,
    wishMachine: null,
    wishTags: [],
    shop: p.type === "shop" ? "big" : "none",
    teach: [],
    rewardSpell: null,
    noRetreat: false,
    together: false,
    random: null,
    timeTight: p.type === "boss" ? 80 : 100,
    rooms: null,
    challenge: null,
    board: false,
    ...p,
  };
}

function R(r: Partial<AdvRoom> & Pick<AdvRoom, "id" | "name" | "icon" | "x" | "y" | "type">): AdvRoom {
  return { text: "", enemies: [], together: false, treasureGold: 0, treasureItem: null, givesKey: null, trapHeart: false, trapGold: 0, ...r };
}

export const KUGELTAL: { name: string; chapter: number; data: AdvMapData } = {
  name: "Das Kugeltal",
  chapter: 1,
  data: {
    start: "kugelheim",
    places: [
      P({ id: "kugelheim", x: 110, y: 575, icon: "🏘️", name: "Kugelheim", type: "town", save: true, healHearts: 1, healCost: 25, shop: "small", board: true,
        text: "Dein Heimatdorf. Im Gasthaus „Zum goldenen Bumper“ kannst du für 25 Gold ein Herz heilen. Ein kleiner Laden hat Tränke." }),
      P({ id: "wald", x: 250, y: 430, icon: "🌲", name: "Flüsterwald", type: "fight", repeat: "respawn", rewardGold: 15, rewardXp: 20,
        enemies: [{ name: "Waldräuber", icon: "🗡️", kind: "fixed", elo: 1300, spell: "steal", spellChance: 20 }], wishTags: ["natur"],
        random: { count: 1, eloMin: 1200, eloMax: 1500, kinds: ["fixed", "gambler", "character"] },
        text: "Dichter Wald – jedes Mal lauert etwas anderes. Gut zum Gold sammeln." }),
      P({ id: "wiese", x: 260, y: 620, icon: "🌾", name: "Wiesenpfad", type: "challenge", wishTags: ["musik"],
        challenge: { npc: "Straßenmusiker Lio", npcIcon: "🎸", offer: "Spiel mir am Musik-Flipper einen richtig guten Score – dann bring ich dir meinen Blitzschlag bei!",
          kind: "score", scorePct: 10, fallbackScore: 50000000, fallbackByMachine: [{ machine: "Royal Flush", score: 50000 }], stake: 20, rewardGold: 30, rewardItem: null, rewardSpell: "blitz", reveal: false, repeat: "once" },
        text: "Ein Straßenmusiker spielt am Wegrand." }),
      P({ id: "bach", x: 405, y: 545, icon: "🔥", name: "Lagerfeuer am Silberbach", type: "save", save: true,
        text: "Rastplatz am Fluss. Kostenlos speichern, aber hier heilt nichts." }),
      P({ id: "mine", style: "rotation", playMinutes: 5, x: 350, y: 300, icon: "⛏️", name: "Zwergenmine", type: "fight",
        rewardGold: 60, rewardXp: 30, rewardItem: "bergschluessel", wishTags: ["horror", "monster"],
        enemies: [
          { name: "Grubenwicht", icon: "👺", kind: "pro", elo: 1600 },
          { name: "Steinbeißer", icon: "🪨", kind: "specialist", elo: 1700 },
          { name: "Minenkönig", icon: "👑", kind: "character", elo: 1800 },
        ],
        text: "Ein Dungeon mit drei Kämpfen hintereinander. Es ist dunkel, die Zeit ist knapp." }),
      P({ id: "bruecke", style: "rotation", playMinutes: 10, x: 480, y: 430, icon: "🌉", name: "Trollbrücke", type: "fight",
        rewardGold: 30, rewardXp: 25, wishTags: ["monster", "wasser"],
        enemies: [{ name: "Brückentroll", icon: "🧌", kind: "gambler", elo: 1500 }],
        text: "Ein launischer Troll bewacht die Brücke nach Osten. Mal harmlos, mal gefährlich." }),
      P({ id: "haendler", x: 615, y: 575, icon: "🛒", name: "Fahrender Händler", type: "shop",
        text: "Ein Händlerwagen. Er packt noch aus – Tränke, Zauber und Rüstungen gibt es in der nächsten Etappe." }),
      P({ id: "tempel", x: 640, y: 420, icon: "⛩️", name: "Kugeltempel", type: "save", save: true, healHearts: 99, healCost: 40,
        requiresWins: 3, wishTags: ["magie"], teach: ["blitz", "ballsperre", "zeitschleife", "licht"],
        challenge: { npc: "Zauberer Orbin", npcIcon: "🧙", offer: "Löse meine Aufgabe am Flipper in der Zeit – ich zeige dir einen verborgenen Pfad.",
          kind: "task", scorePct: 0, fallbackScore: 0, stake: 0, rewardGold: 40, rewardItem: null, rewardSpell: null, reveal: true, repeat: "once" },
        text: "Ein heiliger Ort. Die Mönche heilen für 40 Gold alle Wunden und lehren Zaubersprüche." }),
      P({ id: "see", x: 790, y: 560, icon: "🌊", name: "Nebelsee", type: "fight", rewardGold: 40, rewardXp: 40,
        rewardItem: "schlosssiegel", rewardSpell: "licht", wishTags: ["wasser"],
        enemies: [{ name: "Seehexe", icon: "🧙", kind: "pro", elo: 2000, spell: "weaken", spellChance: 50 }],
        text: "Auf der Insel im Nebel wohnt die Seehexe. Sie hütet das Schlosssiegel." }),
      P({ id: "pass", x: 560, y: 245, icon: "🏔️", name: "Bergpass", type: "fight", rewardGold: 50, rewardXp: 40,
        requiresItem: "bergschluessel", wishTags: ["eis"],
        enemies: [{ name: "Bergriese", icon: "🗿", kind: "fixed", elo: 2000, element: "ice" }],
        text: "Ein eisiger Pass hinauf zum Drachenhorst, versperrt von einem schweren Tor." }),
      P({ id: "schloss", x: 840, y: 345, icon: "🏰", name: "Schloss Schwarzstahl", type: "fight", rewardGold: 60, rewardXp: 60,
        requiresItem: "schlosssiegel", rewardItem: "ritterruestung", wishTags: ["ritter"], noRetreat: true,
        enemies: [{ name: "Schwarzer Ritter", icon: "🛡️", kind: "pro", elo: 2200, spell: "shield", spellChance: 30 }],
        rooms: {
          list: [
            R({ id: "tor", name: "Burgtor", icon: "🚪", x: 0, y: 1, type: "entry", text: "Das schwere Tor fällt hinter dir ins Schloss." }),
            R({ id: "wache", name: "Wachstube", icon: "🗡️", x: 1, y: 1, type: "fight", together: true, text: "Zwei Wachen springen auf.",
              enemies: [
                { name: "Schlosswache", icon: "💂", kind: "pro", elo: 1900 },
                { name: "Torwächter", icon: "🛡️", kind: "fixed", elo: 1900 },
              ] }),
            R({ id: "schatz", name: "Schatzkammer", icon: "💰", x: 1, y: 0, type: "treasure", treasureGold: 40, givesKey: "goldschluessel",
              text: "Truhen voller Münzen – und ein goldener Schlüssel." }),
            R({ id: "falle", name: "Fallgrube", icon: "🕳️", x: 2, y: 1, type: "trap", trapHeart: true, text: "Der Boden gibt nach!" }),
            R({ id: "thron", name: "Thronsaal", icon: "👑", x: 3, y: 1, type: "boss", text: "Der Schwarze Ritter erhebt sich von seinem Thron.",
              enemies: [{ name: "Schwarzer Ritter", icon: "🛡️", kind: "pro", elo: 2200, spell: "shield", spellChance: 30 }] }),
          ],
          links: [
            { from: "tor", to: "wache", lockedBy: null },
            { from: "wache", to: "schatz", lockedBy: null },
            { from: "wache", to: "falle", lockedBy: null },
            { from: "falle", to: "thron", lockedBy: "goldschluessel" },
          ],
        },
        text: "Die Tore öffnen sich nur mit dem Siegel der Seehexe. Drinnen wartet der Schwarze Ritter." }),
      P({ id: "drache", style: "rotation", playMinutes: 10, x: 760, y: 120, icon: "🐉", name: "Drachenhorst", type: "boss",
        rewardGold: 200, rewardXp: 150, final: true, wishTags: ["feuer", "magie"],
        enemies: [{ name: "Glutzahn", icon: "🐉", kind: "champion", elo: 2400, spell: "ban", spellChance: 30, element: "fire", bossPct: 30 }],
        text: "Der Endboss von Kapitel 1. Glutzahn spielt wie die Besten am Flipper." }),
      P({ id: "gruft", style: "rotation", playMinutes: 10, x: 165, y: 180, icon: "💀", name: "Vergessene Gruft", type: "boss",
        rewardGold: 200, rewardXp: 120, rewardItem: "herzkristall", wishTags: ["horror", "klassiker"], noRetreat: true,
        enemies: [{ name: "Lichkönig", icon: "💀", kind: "champion", elo: 2500, spell: "curse", spellChance: 50, element: "undead", bossPct: 50 }],
        text: "Von Anfang an offen, aber übermächtig – und ohne Rückzug. Vorher speichern! Bei Game Over geht es am letzten Speicherpunkt weiter." }),
      // 🌫️ Nebenpfad (optional, wird immer härter, am Ende eine Überraschung) – Nutzer 2026-11-28
      P({ id: "moorrand", x: 430, y: 175, icon: "🌿", name: "Moorrand", type: "fight", rewardGold: 20, rewardXp: 25, wishTags: ["natur", "wasser"],
        together: true,
        enemies: [
          { name: "Sumpfratte", icon: "🐀", kind: "fixed", elo: 1300, element: "nature" },
          { name: "Sumpfratte", icon: "🐀", kind: "gambler", elo: 1300, element: "nature" },
          { name: "Sumpfratte", icon: "🐀", kind: "fixed", elo: 1400, element: "nature" },
        ],
        text: "Hier beginnt der Moorpfad. Niemand muss ihn gehen – und kaum jemand kommt zurück." }),
      P({ id: "irrlicht", x: 545, y: 110, icon: "🌫️", name: "Irrlichtsumpf", type: "fight", style: "rotation", playMinutes: 5, rewardGold: 40, rewardXp: 35, noRetreat: true,
        wishTags: ["horror", "magie"],
        enemies: [
          { name: "Irrlicht", icon: "👻", kind: "specialist", elo: 1800, spell: "ban", spellChance: 40, element: "undead" },
          { name: "Sumpfhexe", icon: "🧙", kind: "character", elo: 1900, spell: "weaken", spellChance: 40, element: "nature" },
        ],
        text: "Lichter tanzen über dem Wasser. Wer ihnen folgt, verliert den Weg – und die Kraft seiner Tränke." }),
      // 🌀 Zauberpfad (Nutzer 2026-12-01): Lager mit Speicherpunkt, dahinter der gewürfelte Pfad; Zwergenmine erst nach 3 Siegen
      P({ id: "zauberlager", x: 295, y: 95, icon: "🔮", name: "Lager am Zauberpfad", type: "save", save: true, healHearts: 1, healCost: 15, requiresWins: 3,
        rewardGold: 120, rewardXp: 80, rewardItem: "glutklinge",
        magic: {
          roomsMin: 2, roomsMax: 4, eloMin: 1600, eloMax: 1900, kinds: ["fixed", "gambler", "character", "pro"], treasureGold: 40,
          guardian: { name: "Nebelhüter", icon: "🧙", kind: "champion", elo: 2100, spell: "weaken", spellChance: 40, lootChance: null, element: null, bossPct: 15 },
        },
        text: "Ein Feuer brennt in lila Flammen. Dahinter wabert der Zauberpfad – jedes Mal ein anderer Weg. Wer den Nebelhüter besiegt, bricht den Zauber." }),
      P({ id: "kapelle", x: 655, y: 62, icon: "🕯️", name: "Versunkene Kapelle", type: "boss", rewardGold: 80, rewardXp: 60, rewardItem: "sternenklinge", noRetreat: true,
        wishTags: ["horror", "klassiker"],
        enemies: [{ name: "Moorwächter", icon: "🧟", kind: "champion", elo: 2300, spell: "drain", spellChance: 50, element: "undead", bossPct: 20 }],
        text: "Halb im Moor versunken. Was hier bewacht wird, erfährt nur, wer den Wächter besiegt." }),
    ],
    paths: [
      { from: "mine", to: "zauberlager", danger: "normal" },
      { from: "mine", to: "moorrand", danger: "danger" },
      { from: "moorrand", to: "irrlicht", danger: "danger" },
      { from: "irrlicht", to: "kapelle", danger: "danger" },
      { from: "kugelheim", to: "wald", danger: "normal" },
      { from: "kugelheim", to: "wiese", danger: "safe" },
      { from: "wiese", to: "bach", danger: "safe" },
      { from: "wald", to: "bach", danger: "normal" },
      { from: "wald", to: "mine", danger: "danger" },
      { from: "wald", to: "gruft", danger: "danger" },
      { from: "bach", to: "bruecke", danger: "normal" },
      { from: "bruecke", to: "haendler", danger: "safe" },
      { from: "bruecke", to: "tempel", danger: "normal" },
      { from: "haendler", to: "see", danger: "normal" },
      { from: "tempel", to: "see", danger: "normal" },
      { from: "mine", to: "pass", danger: "danger" },
      { from: "tempel", to: "pass", danger: "danger" },
      { from: "see", to: "schloss", danger: "danger" },
      { from: "pass", to: "drache", danger: "danger" },
      { from: "schloss", to: "drache", danger: "danger" },
    ],
    terrain: KUGELTAL_TERRAIN,
  },
};
