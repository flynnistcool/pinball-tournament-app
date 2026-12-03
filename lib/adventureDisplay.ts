// 📟 Abenteuer auf dem LED-Display am Flipper (Nutzer 2026-11-29, Variante 3: eigene Abenteuer-Anzeige).
// Reine Logik – die Route /api/public/display schickt das Ergebnis als Wechselanzeige (cycle, je Block 3 Zeilen).
// Das Gerät kann nur ASCII (keine Emojis/Umlaute) → displayText. Gerätecode bleibt unverändert (M4 + später S3).
//
// Ablauf (Nutzer 2026-11-30 "cool einbinden"):
// - 🏆 frische Meldung (≤ NEWS_SEC): SIEG! / NIEDERLAGE / STUFE / GAME OVER / KAPITEL – groß mit Lauflicht-Rahmen,
//   bei Boss-Sieg + Kapitel zusätzlich das Maskottchen
// - ⚔️ Kampf an DIESEM Flipper: Ansage ("DER TROLL / FORDERT / FLO"), Boss mit Rahmen + Zuschlag, Ziel/Limit
// - ❤️ nur noch 1 Herz: "ACHTUNG / NAME / NUR 1 HERZ" (rot)
// - sonst Überblick im Wechsel: Abenteuer + Ort + Gold, je Held Herzen + Stufe, nächster Gegner am Ort

import {
  currentEnemy,
  heroTitle,
  levelForXp,
  levelHearts,
  placeById,
  type AdvDisplayNews,
  type AdvEnemy,
  type AdvMapData,
  type AdvState,
} from "@/lib/adventure";
import { displayText, type DisplayCycleBlock } from "@/lib/flipperDisplay";
import { machineKey } from "@/lib/machineStats";

const ORANGE = 0xff6600;
const GOLD = 0xffaa00;
const BLUE = 0x3399ff;
const RED = 0xff2020;
const GREEN = 0x33cc33;
const WHITE = 0xffffff;
const PURPLE = 0xaa55ff;
const GRAYISH = 0x888888;
const SEC = 5;
/** so lange nach einem Kampf steht das Ergebnis vorne */
const NEWS_SEC = 75;

const num = (n: number) => Math.round(n).toLocaleString("de-DE");
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
/** große Zahlen kurz: 45.000.000 → "45 MIO" */
const short = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1).replace(".", ",")} MRD` : n >= 1e6 ? `${Math.round(n / 1e6)} MIO` : num(n));

export type AdventureDisplayHero = { name: string; xp: number; hearts: number; maxHearts: number };

export function adventureDisplay(input: {
  flipper: string;
  map: AdvMapData;
  mapName: string;
  state: AdvState;
  /** alle Helden der Gruppe (der erste = der, der gestartet hat) */
  heroes: AdventureDisplayHero[];
  now?: number;
}): { mode: "adventure"; top: string; bottom: string; topColor: number; bottomColor: number; cycle: DisplayCycleBlock[] } {
  const { flipper, map, state, heroes } = input;
  const now = input.now ?? Date.now();
  const w = state.world;
  const f = state.fight;
  const key = machineKey(flipper);
  const blocks: DisplayCycleBlock[] = [];

  // 🏆 frische Meldungen (Sieg/Niederlage an diesem Flipper, Stufe/Game Over/Kapitel überall)
  for (const n of (state.displayNews ?? []).slice().reverse()) {
    const age = (now - new Date(n.at).getTime()) / 1000;
    if (!(age >= 0 && age <= NEWS_SEC)) continue;
    if (n.machines.length && !n.machines.some((m) => machineKey(m) === key)) continue;
    blocks.push(...newsBlocks(n));
  }

  // ❤️ Warnung: nur noch 1 Herz
  const low = heroes.filter((h) => h.hearts === 1);
  const warn: DisplayCycleBlock[] = state.finished
    ? []
    : low.map((h) => ({ lines: ["ACHTUNG", displayText(h.name), "NUR 1 HERZ"], lineColors: [RED, GOLD, RED], sec: 4, waitScroll: true, frame: true }));

  // ⚔️ Kampf an diesem Flipper?
  if (f) {
    const here: { hero: string; target?: number | null; limitSec?: number | null }[] = [];
    if (machineKey(f.machineName) === key) {
      here.push({ hero: heroes[0]?.name ?? "HELD", target: f.challenge?.kind === "score" ? f.challenge.target : null, limitSec: f.task?.limitSec ?? null });
    }
    for (const m of f.mates ?? []) {
      if (machineKey(m.machineName) === key) here.push({ hero: m.name, target: m.target ?? null, limitSec: m.task?.limitSec ?? null });
    }
    if (here.length) {
      const enemy = fightEnemy(map, state);
      const boss = !!enemy?.bossPct;
      const foe = displayText(f.enemyName);
      for (const h of here) {
        const hero = displayText(h.hero);
        if (f.challenge?.kind === "score" && h.target) {
          // 🎯 Herausforderung mit Score-Ziel
          blocks.push({ lines: ["HERAUSFORDERUNG", hero, `ZIEL ${short(h.target)}`], lineColors: [PURPLE, GOLD, WHITE], sec: SEC, waitScroll: true, frame: true });
          blocks.push({ lines: ["SCHAFFST DU", num(h.target), "PUNKTE?"], lineColors: [WHITE, GOLD, WHITE], sec: SEC, waitScroll: true });
        } else if (h.limitSec) {
          // ⏱️ Time-Attack
          blocks.push({ lines: ["TIME ATTACK", hero, `LIMIT ${mmss(h.limitSec)}`], lineColors: [GREEN, GOLD, WHITE], sec: SEC, waitScroll: true, frame: true });
          blocks.push({ lines: ["GEGEN", foe, "SCHNELL SEIN!"], lineColors: [RED, WHITE, GREEN], sec: SEC, waitScroll: true });
        } else if (boss) {
          // 👑 Boss: groß, mit Rahmen und Zuschlag
          blocks.push({ lines: ["ENDBOSS", foe, `+${Math.round(enemy?.bossPct ?? 0)} % STAERKER`], lineColors: [RED, PURPLE, RED], sec: SEC, waitScroll: true, frame: true });
          blocks.push({ lines: [foe, "ERWARTET", hero], lineColors: [PURPLE, WHITE, GOLD], sec: SEC, waitScroll: true });
        } else {
          // ⚔️ normaler Kampf
          blocks.push({ lines: [foe, "FORDERT", hero], lineColors: [RED, WHITE, GOLD], sec: SEC, waitScroll: true, frame: true });
          blocks.push({ lines: ["KAMPF", hero, `VS ${foe}`], lineColors: [RED, GOLD, WHITE], sec: SEC, waitScroll: true });
        }
      }
      blocks.push(...warn);
      // Herzen der Gruppe auch während des Kampfs
      for (const h of heroes) blocks.push(heroBlock(h));
      return out(blocks);
    }
  }

  // 🗺️ Überblick
  blocks.push(...warn);
  const place = placeById(map, w.place);
  blocks.push({
    lines: ["ABENTEUER", displayText(place?.name ?? input.mapName), `GOLD ${num(w.gold)}`],
    lineColors: [ORANGE, BLUE, GOLD],
    sec: SEC,
    waitScroll: true,
  });
  for (const h of heroes) blocks.push(heroBlock(h));
  const foe = place && !w.travel ? currentEnemy(place, w)?.enemy ?? null : null;
  if (foe) {
    blocks.push({
      lines: [foe.bossPct ? "ENDBOSS" : "GEGNER", displayText(foe.name), foe.bossPct ? `BOSS +${Math.round(foe.bossPct)} %` : `ELO ${Math.round(foe.elo)}`],
      lineColors: [RED, WHITE, foe.bossPct ? PURPLE : GRAYISH],
      sec: SEC,
      waitScroll: true,
      ...(foe.bossPct ? { frame: true } : {}),
    });
  }
  if (state.finished) blocks.unshift({ lines: ["KAPITEL", "GESCHAFFT", displayText(input.mapName)], lineColors: [GOLD, GREEN, BLUE], sec: SEC, frame: true });
  else if (state.bossBeaten) blocks.unshift({ lines: ["ENDBOSS", "BESIEGT", displayText(input.mapName)], lineColors: [GOLD, GREEN, BLUE], sec: SEC, frame: true });
  return out(blocks);
}

/** Gegner des laufenden Kampfs (Weg-Gegner oder aktueller Gegner am Ort) – für Boss-Erkennung */
export function fightEnemy(map: AdvMapData, st: AdvState): AdvEnemy | null {
  const f = st.fight;
  if (!f) return null;
  if (f.pathEnemy) return f.pathEnemy;
  const pl = placeById(map, f.placeId);
  return pl ? currentEnemy(pl, st.world)?.enemy ?? null : null;
}

/** 🏆 Meldung → Blöcke (Boss-Sieg + Kapitel mit Maskottchen) */
function newsBlocks(n: AdvDisplayNews): DisplayCycleBlock[] {
  const lines = n.lines.map((l) => displayText(l)) as string[];
  const colors: Record<AdvDisplayNews["kind"], number[]> = {
    win: [GREEN, WHITE, GOLD],
    loss: [RED, WHITE, RED],
    levelup: [GOLD, BLUE, RED],
    gameover: [RED, WHITE, BLUE],
    chapter: [GOLD, GREEN, BLUE],
  };
  const main: DisplayCycleBlock = { lines, lineColors: colors[n.kind], sec: 6, waitScroll: true, frame: true };
  if ((n.kind === "win" && n.boss) || n.kind === "chapter") return [{ mascot: true }, main];
  return [main];
}

function heroBlock(h: AdventureDisplayHero): DisplayCycleBlock {
  const lv = levelForXp(h.xp);
  return {
    lines: [displayText(h.name), `HERZEN ${Math.max(0, h.hearts)}/${h.maxHearts}`, `STUFE ${lv} ${displayText(heroTitle(lv))}`],
    lineColors: [GOLD, h.hearts <= 1 ? RED : GREEN, BLUE],
    sec: SEC,
    waitScroll: true,
  };
}

function out(cycle: DisplayCycleBlock[]) {
  const first = cycle.find((b) => "lines" in b) as { lines: string[] } | undefined;
  const l = first?.lines ?? ["ABENTEUER", "", ""];
  return { mode: "adventure" as const, top: l[0] ?? "", bottom: l[1] ?? "", topColor: ORANGE, bottomColor: GOLD, cycle };
}

// ─────────────────────────────────────────────────────────────────────────────
// 📰 Meldungen erzeugen (Server, nach jeder Aktion): Vorher/Nachher vergleichen

export function withDisplayNews(
  before: AdvState,
  after: AdvState,
  opts: { mapName: string; savedPlaceName: string | null; xpBefore: number; xpAfter: number; leaderName: string; now?: Date }
): AdvState {
  const at = (opts.now ?? new Date()).toISOString();
  const news: AdvDisplayNews[] = [];
  const f = before.fight;
  const calc = after.lastCalc;
  // neue Tagebuch-Einträge dieser Aktion (Game Over steht als "💀 Game Over …" im Tagebuch)
  const fresh = after.log.filter((e) => !before.log.some((b) => b.at === e.at && b.text === e.text));
  const gameOver = fresh.some((e) => /game over/i.test(e.text));

  // ⚔️ Kampf verbucht
  if (f && !after.fight && calc) {
    const machines = [f.machineName, ...(f.mates ?? []).map((m) => m.machineName)].filter((m): m is string => !!m);
    const gold = after.world.gold - before.world.gold;
    const foe = calc.enemyName || f.enemyName;
    if (gameOver) {
      news.push({ at, kind: "gameover", machines: [], lines: ["GAME OVER", "ZURUECK ZUM", opts.savedPlaceName ?? "SPEICHERPUNKT"] });
    } else if (calc.won) {
      const boss = !!calc.bossPct;
      const third = gold > 0 ? `+${gold} GOLD` : "BESIEGT";
      if (f.challenge) news.push({ at, kind: "win", machines, lines: ["GESCHAFFT!", foe, third] });
      else news.push({ at, kind: "win", machines, boss, lines: [boss ? "BOSS BESIEGT" : "SIEG!", foe, third] });
    } else {
      const heartsAfter = after.world.hearts;
      const lost = heartsAfter < before.world.hearts;
      if (f.challenge) news.push({ at, kind: "loss", machines, lines: ["NICHT GESCHAFFT", foe, gold < 0 ? `${gold} GOLD` : "NAECHSTES MAL"] });
      else news.push({ at, kind: "loss", machines, lines: ["NIEDERLAGE", foe, lost ? `NOCH ${heartsAfter} HERZ${heartsAfter === 1 ? "" : "EN"}` : "KEIN HERZ WEG"] });
    }
  } else if (gameOver) {
    news.push({ at, kind: "gameover", machines: [], lines: ["GAME OVER", "ZURUECK ZUM", opts.savedPlaceName ?? "SPEICHERPUNKT"] });
  }

  // ⭐ Stufenaufstieg (Held, der gestartet hat)
  const lvB = levelForXp(opts.xpBefore);
  const lvA = levelForXp(opts.xpAfter);
  if (lvA > lvB) {
    const heart = levelHearts(lvA) > levelHearts(lvB);
    news.push({ at, kind: "levelup", machines: [], lines: [`STUFE ${lvA}`, `${opts.leaderName} ${heroTitle(lvA)}`.toUpperCase(), heart ? "+1 HERZ" : "AUFGESTIEGEN"] });
  }

  // 🏁 Kapitel geschafft
  if (after.finished && !before.finished) news.push({ at, kind: "chapter", machines: [], lines: ["KAPITEL", "GESCHAFFT", opts.mapName] });

  if (!news.length) return after;
  return { ...after, displayNews: [...(after.displayNews ?? before.displayNews ?? []), ...news].slice(-4) };
}
