// 🗺️ Abenteuer-Modus – reine Spiellogik (keine Datenbank). Abgestimmt mit dem Nutzer am 2026-11-28.
// Ein Abenteuer = ein Spielstand (adventure_runs) + bis zu einem Turnier je Spielweise (⚔️ Matchplay, 🔄 RtP je
// Spielzeit, ⏱️ Time-Attack), damit Statistik und Bots sauber bleiben (ein Turnier = eine Spielweise).
// Jeder Kampf = 1 Runde mit 1 Match im Turnier seiner Spielweise: Held gegen einen Bot. Die Karte (Orte + Wege)
// liegt als JSON in adventure_maps.data und wird im Admin bearbeitet. Eigene Welt – keine Namen/Figuren anderer Spiele.
//
// Etappe 1 (Bauplan Schritte 2–6): Karte, Nebel, Bewegung, Kämpfe (auch mehrere Gegner hintereinander),
// ❤️ Herzen, 💰 Gold, ⭐ Erfahrung/Stufe/Titel, 🗝️ Schlüssel-Gegenstände, 💾 Speicherpunkte, 💀 Game Over.
// Später: Händler, Ausrüstung/Zauber, Weg-Ereignisse, Gruppe, TV-Karte …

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

export type AdvEnemy = { name: string; icon: string; kind: AdvBotKind; elo: number };

/** Spielweise eines Kampfs (Nutzer 2026-11-28: je Ort einstellbar; Zufallskämpfe später 40/40/20) */
export type AdvStyle = "matchplay" | "rotation" | "timeplay";

export const ADV_STYLES: { style: AdvStyle; icon: string; label: string; hint: string }[] = [
  { style: "matchplay", icon: "⚔️", label: "Matchplay", hint: "Duell, ohne Extraball" },
  { style: "rotation", icon: "🔄", label: "Round the Pinball", hint: "mit Extraball, feste Spielzeit" },
  { style: "timeplay", icon: "⏱️", label: "Time-Attack", hint: "Aufgabe gegen die Uhr (kommt im nächsten Schritt)" },
];

export function advStyleDef(s: string | null | undefined) {
  return ADV_STYLES.find((x) => x.style === s) ?? ADV_STYLES[0];
}

export type AdvPlaceType = "town" | "fight" | "boss" | "save" | "shop" | "event" | "empty";

export const ADV_PLACE_TYPES: { type: AdvPlaceType; icon: string; label: string }[] = [
  { type: "town", icon: "🏘️", label: "Ort / Dorf" },
  { type: "fight", icon: "⚔️", label: "Kampf" },
  { type: "boss", icon: "💀", label: "Boss" },
  { type: "save", icon: "💾", label: "Speicherpunkt" },
  { type: "shop", icon: "🛒", label: "Händler (kommt später)" },
  { type: "event", icon: "✨", label: "Ereignis (kommt später)" },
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
};

export type AdvDanger = "safe" | "normal" | "danger";
export type AdvPath = { from: string; to: string; danger: AdvDanger };

export type AdvMapData = {
  start: string;
  places: AdvPlace[];
  paths: AdvPath[];
};

export const MAP_W = 1000;
export const MAP_H = 700;

// ─────────────────────────────────────────────────────────────────────────────
// Gegenstände (Etappe 1: nur Story-Gegenstände – Schlüssel, Siegel, Herz-Kristall)

export type AdvItemDef = { key: string; icon: string; name: string; hint: string };

export const ADV_ITEMS: AdvItemDef[] = [
  { key: "bergschluessel", icon: "🗝️", name: "Bergschlüssel", hint: "öffnet das Tor am Bergpass" },
  { key: "schlosssiegel", icon: "🔮", name: "Schlosssiegel", hint: "öffnet die Tore von Schloss Schwarzstahl" },
  { key: "ritterruestung", icon: "🛡️", name: "Ritterrüstung", hint: "wirkt ab der Ausrüstungs-Stufe (Gegner −15 %)" },
  { key: "herzkristall", icon: "💎", name: "Herz-Kristall", hint: "+1 ❤️ für immer (auf dieser Karte)" },
];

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
};

export type AdvLogEntry = { at: string; icon: string; text: string };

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
  log: AdvLogEntry[];
  /** ⏪ Schrittzähler (Nutzer 2026-11-28): startet bei 0, jedes Ereignis +1, "Zurück" −1 */
  step: number;
  /** ⏪ Stände VOR den bisherigen Schritten (neuester zuletzt) – zum Zurückgehen */
  history: AdvHistoryEntry[];
  /** ⏪ Stand vor dem laufenden Kampf (Zurück bricht ihn ab; nach dem Verbuchen wird daraus der Schritt) */
  fightBase: AdvSnapshot | null;
};

/** Spielstand ohne Verlauf (für den Verlauf selbst) */
export type AdvSnapshot = Omit<AdvState, "history" | "fightBase">;
export type AdvHistoryEntry = {
  /** Zählerstand VOR diesem Schritt */
  step: number;
  kind: "move" | "heal" | "endEvening" | "fight";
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
const CLEAR_WIN_GOLD = 15;

function cloneWorld(w: AdvWorld): AdvWorld {
  return {
    ...w,
    visited: [...w.visited],
    defeated: { ...w.defeated },
    cleared: [...w.cleared],
    items: [...w.items],
  };
}

function withLog(st: AdvState, icon: string, text: string, now: Date): AdvState {
  return { ...st, log: [...st.log, { at: now.toISOString(), icon, text }].slice(-LOG_MAX) };
}

export function placeById(map: AdvMapData, id: string | null | undefined): AdvPlace | null {
  return map.places.find((p) => p.id === id) ?? null;
}

export function initialState(map: AdvMapData, now = new Date()): AdvState {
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
    log: Array.isArray(s.log) ? s.log.slice(-LOG_MAX) : [],
    step: Number(s.step ?? 0),
    history: Array.isArray(s.history) ? (s.history as AdvHistoryEntry[]).slice(-HISTORY_MAX) : [],
    fightBase: (s.fightBase as AdvSnapshot | null | undefined) ?? null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// ⏪ Schritte zählen + zurückgehen (zum Testen; "als ob es nie passiert wäre" – Nutzer 2026-11-28)

export function snapshotOf(st: AdvState): AdvSnapshot {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { history, fightBase, ...rest } = st;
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
      state: { ...base, history: st.history, fightBase: null },
      deleteMatch: { code: st.fight.code, matchId: st.fight.matchId },
      xp: 0,
      text: `Kampf gegen ${st.fight.enemyName} abgebrochen`,
    };
  }
  const last = st.history[st.history.length - 1];
  if (!last) return { ok: false, error: "Weiter zurück geht es nicht (Schritt 0)." };
  const label = { move: "Weg", heal: "Rasten", endEvening: "Abend beenden", fight: "Kampf" }[last.kind];
  return {
    ok: true,
    state: { ...last.snap, step: last.step, history: st.history.slice(0, -1), fightBase: null },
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
  if (world.visited.includes(id)) return "seen";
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

/** Gegner, der an diesem Ort gerade wartet (null = keiner / alle besiegt) */
export function currentEnemy(place: AdvPlace, world: AdvWorld): { enemy: AdvEnemy; index: number } | null {
  if (!place.enemies.length) return null;
  if (place.repeat === "once" && world.cleared.includes(place.id)) return null;
  const idx = world.defeated[place.id] ?? 0;
  if (idx >= place.enemies.length) return null;
  return { enemy: place.enemies[idx], index: idx };
}

/** 🚧 Ein einmaliger Gegner hier versperrt den Weg zu NEUEN Orten (zurück geht immer; Wiederkehrer sind freiwillig) */
export function blockedBy(map: AdvMapData, world: AdvWorld, target: string): AdvEnemy | null {
  const here = placeById(map, world.place);
  if (!here || here.repeat !== "once" || world.visited.includes(target)) return null;
  return currentEnemy(here, world)?.enemy ?? null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Aktionen (alle geben einen neuen Stand zurück oder einen Fehler)

export type AdvResult = { ok: true; state: AdvState; message?: string } | { ok: false; error: string };

function saveHere(st: AdvState, now: Date): AdvState {
  return { ...st, saved: cloneWorld(st.world), savedAt: now.toISOString() };
}

/** ➡️ zu einem benachbarten Ort ziehen */
export function moveTo(map: AdvMapData, st: AdvState, target: string, now = new Date()): AdvResult {
  if (st.finished) return { ok: false, error: "Das Abenteuer ist geschafft." };
  if (st.fight) return { ok: false, error: "Erst den laufenden Kampf zu Ende spielen." };
  const here = st.world.place;
  if (!neighbors(map, here).includes(target)) return { ok: false, error: "Dorthin führt von hier kein Weg." };
  const place = placeById(map, target);
  if (!place) return { ok: false, error: "Ort nicht gefunden." };
  const gate = canEnter(place, st.world);
  if (!gate.ok) return { ok: false, error: gate.reason ?? "Gesperrt." };
  const guard = blockedBy(map, st.world, target);
  if (guard) return { ok: false, error: `${guard.icon} ${guard.name} versperrt den Weg – erst besiegen oder zurückgehen.` };

  const world = cloneWorld(st.world);
  world.place = target;
  if (!world.visited.includes(target)) world.visited.push(target);
  // 🐀 Wiederkehrer: beim Betreten sind die Gegner wieder da
  if (place.repeat === "respawn") world.defeated[target] = 0;
  let next: AdvState = withLog({ ...st, world }, place.icon || "📍", `${place.name} erreicht.`, now);
  if (place.save) {
    next = withLog(saveHere(next, now), "💾", `Gespeichert in ${place.name}.`, now);
  }
  return { ok: true, state: next };
}

/** 🍺 rasten / heilen (an Orten mit Heilung) */
export function heal(map: AdvMapData, st: AdvState, now = new Date()): AdvResult {
  if (st.fight) return { ok: false, error: "Erst den laufenden Kampf zu Ende spielen." };
  const place = placeById(map, st.world.place);
  if (!place || place.healHearts <= 0) return { ok: false, error: "Hier kann man nicht heilen." };
  if (st.world.hearts >= st.world.maxHearts) return { ok: false, error: "Du hast schon alle Herzen." };
  if (st.world.gold < place.healCost) return { ok: false, error: `Zu wenig Gold (${place.healCost} nötig).` };
  const world = cloneWorld(st.world);
  world.gold -= place.healCost;
  world.hearts = Math.min(world.maxHearts, world.hearts + place.healHearts);
  let next = withLog(
    { ...st, world },
    "❤️",
    `In ${place.name} gerastet${place.healCost ? ` (−${place.healCost} Gold)` : ""}: ${world.hearts}/${world.maxHearts} Herzen.`,
    now
  );
  if (place.save) next = saveHere(next, now);
  return { ok: true, state: next };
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
  const next: AdvState = {
    ...st,
    fight: { ...fight, placeId: place.id, enemyIndex: cur.index, enemyName: cur.enemy.name },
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
  r: { won: boolean; heroScore: number | null; enemyScore: number | null },
  now = new Date()
): { ok: true; state: AdvState; xp: number; finishedNow: boolean } | { ok: false; error: string } {
  const f = st.fight;
  if (!f) return { ok: false, error: "Kein laufender Kampf." };
  if (st.resolved.includes(f.matchId)) return { ok: false, error: "Schon verbucht." };
  const place = placeById(map, f.placeId);
  if (!place) return { ok: false, error: "Ort nicht gefunden." };
  let world = cloneWorld(st.world);
  let next: AdvState = { ...st, fight: null, resolved: [...st.resolved, f.matchId].slice(-200) };
  let xp = 0;
  let finishedNow = false;

  if (r.won) {
    xp = Math.max(0, Math.round(place.rewardXp));
    world.wins += 1;
    world.defeated[place.id] = (world.defeated[place.id] ?? 0) + 1;
    const allDown = world.defeated[place.id] >= place.enemies.length;
    let gold = 0;
    const extras: string[] = [];
    if (place.repeat === "respawn") gold += place.rewardGold; // Wiederkehrer: Gold je Sieg
    if (
      r.heroScore != null &&
      r.enemyScore != null &&
      r.enemyScore > 0 &&
      r.heroScore >= r.enemyScore * CLEAR_WIN_FACTOR
    ) {
      gold += CLEAR_WIN_GOLD;
      extras.push(`deutlicher Sieg +${CLEAR_WIN_GOLD}`);
    }
    if (allDown) {
      if (place.repeat === "once") {
        if (!world.cleared.includes(place.id)) world.cleared.push(place.id);
        gold += place.rewardGold;
      }
      if (place.rewardItem && !world.items.includes(place.rewardItem)) {
        world.items.push(place.rewardItem);
        const it = advItem(place.rewardItem);
        if (place.rewardItem === "herzkristall") {
          world.maxHearts += 1;
          world.hearts += 1;
        }
        extras.push(`${it?.icon ?? "🎁"} ${it?.name ?? place.rewardItem}`);
      }
      if (place.final) finishedNow = true;
    }
    world.gold += gold;
    next = withLog(
      { ...next, world, xpGained: st.xpGained + xp },
      "🏆",
      `Sieg gegen ${f.enemyName}! +${gold} Gold, +${xp} ⭐${extras.length ? ` · ${extras.join(" · ")}` : ""}` +
        (!allDown ? ` – noch ${place.enemies.length - world.defeated[place.id]} Gegner hier.` : ""),
      now
    );
    if (finishedNow) {
      next = withLog({ ...next, finished: true }, "🎉", `${place.name} bezwungen – das Kapitel ist geschafft!`, now);
    }
    return { ok: true, state: next, xp, finishedNow };
  }

  // verloren: ein Herz weniger – bei 0 Game Over
  world.hearts -= 1;
  if (world.hearts > 0) {
    next = withLog({ ...next, world }, "💔", `Niederlage gegen ${f.enemyName}. Noch ${world.hearts} ❤️.`, now);
    return { ok: true, state: next, xp: 0, finishedNow: false };
  }
  // 💀 Game Over: zurück zum Speicherpunkt, die Hälfte des seitdem gesammelten Golds ist weg
  const saved = cloneWorld(st.saved);
  const earned = Math.max(0, world.gold - saved.gold);
  const kept = Math.floor(earned / 2);
  world = { ...saved, gold: saved.gold + kept, hearts: saved.maxHearts };
  const savePlace = placeById(map, saved.place);
  next = withLog(
    { ...next, world, saved: cloneWorld(world) },
    "💀",
    `Game Over gegen ${f.enemyName}. Zurück in ${savePlace?.name ?? "?"}${earned ? ` – ${earned - kept} Gold verloren` : ""}.`,
    now
  );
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
      rewardItem: advItem(p.rewardItem ?? null) ? String(p.rewardItem) : null,
      requiresWins: Math.round(num(p.requiresWins, 0, 0, 1000)),
      requiresItem: advItem(p.requiresItem ?? null) ? String(p.requiresItem) : null,
      save: p.save === true,
      healHearts: Math.round(num(p.healHearts, 0, 0, 99)),
      healCost: Math.round(num(p.healCost, 0, 0, 10000)),
      repeat: p.repeat === "respawn" ? "respawn" : "once",
      final: p.final === true,
      wishMachine: str(p.wishMachine) || null,
      wishTags: Array.isArray(p.wishTags) ? p.wishTags.map(String).slice(0, 10) : [],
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
  return { ok: true, data: { start, places, paths } };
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
    ...p,
  };
}

export const KUGELTAL: { name: string; chapter: number; data: AdvMapData } = {
  name: "Das Kugeltal",
  chapter: 1,
  data: {
    start: "kugelheim",
    places: [
      P({ id: "kugelheim", x: 110, y: 575, icon: "🏘️", name: "Kugelheim", type: "town", save: true, healHearts: 1, healCost: 15,
        text: "Dein Heimatdorf. Im Gasthaus „Zum goldenen Bumper“ kannst du für 15 Gold ein Herz heilen." }),
      P({ id: "wald", x: 250, y: 430, icon: "🌲", name: "Flüsterwald", type: "fight", repeat: "respawn", rewardGold: 15, rewardXp: 20,
        enemies: [{ name: "Waldräuber", icon: "🗡️", kind: "fixed", elo: 1300 }], wishTags: ["natur"],
        text: "Dichter Wald voller Räuber. Sie kommen bei jedem Besuch wieder – gut zum Gold sammeln." }),
      P({ id: "wiese", x: 260, y: 620, icon: "🌾", name: "Wiesenpfad", type: "event",
        text: "Ein ruhiger Weg. Später passiert hier jedes Mal etwas Zufälliges." }),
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
        requiresWins: 3, wishTags: ["magie"],
        text: "Ein heiliger Ort. Die Mönche heilen für 40 Gold alle Wunden." }),
      P({ id: "see", x: 790, y: 560, icon: "🌊", name: "Nebelsee", type: "fight", rewardGold: 40, rewardXp: 40,
        rewardItem: "schlosssiegel", wishTags: ["wasser"],
        enemies: [{ name: "Seehexe", icon: "🧙", kind: "pro", elo: 2000 }],
        text: "Auf der Insel im Nebel wohnt die Seehexe. Sie hütet das Schlosssiegel." }),
      P({ id: "pass", x: 560, y: 245, icon: "🏔️", name: "Bergpass", type: "fight", rewardGold: 50, rewardXp: 40,
        requiresItem: "bergschluessel", wishTags: ["eis"],
        enemies: [{ name: "Bergriese", icon: "🗿", kind: "fixed", elo: 2000 }],
        text: "Ein eisiger Pass hinauf zum Drachenhorst, versperrt von einem schweren Tor." }),
      P({ id: "schloss", x: 840, y: 345, icon: "🏰", name: "Schloss Schwarzstahl", type: "fight", rewardGold: 60, rewardXp: 60,
        requiresItem: "schlosssiegel", rewardItem: "ritterruestung", wishTags: ["ritter"],
        enemies: [{ name: "Schwarzer Ritter", icon: "🛡️", kind: "pro", elo: 2200 }],
        text: "Die Tore öffnen sich nur mit dem Siegel der Seehexe. Drinnen wartet der Schwarze Ritter." }),
      P({ id: "drache", style: "rotation", playMinutes: 10, x: 760, y: 120, icon: "🐉", name: "Drachenhorst", type: "boss",
        rewardGold: 200, rewardXp: 150, final: true, wishTags: ["feuer", "magie"],
        enemies: [{ name: "Glutzahn", icon: "🐉", kind: "champion", elo: 2400 }],
        text: "Der Endboss von Kapitel 1. Glutzahn spielt wie die Besten am Flipper." }),
      P({ id: "gruft", style: "rotation", playMinutes: 10, x: 165, y: 180, icon: "💀", name: "Vergessene Gruft", type: "boss",
        rewardGold: 200, rewardXp: 120, rewardItem: "herzkristall", wishTags: ["horror", "klassiker"],
        enemies: [{ name: "Lichkönig", icon: "💀", kind: "champion", elo: 2500 }],
        text: "Von Anfang an offen, aber übermächtig. Wer zu früh hineingeht, verliert fast sicher ein Herz." }),
    ],
    paths: [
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
  },
};
