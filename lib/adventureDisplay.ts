// 📟 Abenteuer auf dem LED-Display am Flipper (Nutzer 2026-11-29, Variante 3: eigene Abenteuer-Anzeige).
// Reine Logik – die Route /api/public/display schickt das Ergebnis als Wechselanzeige (cycle, je Block 3 Zeilen).
// Das Gerät kann nur ASCII (keine Emojis/Umlaute) → displayText.
// - Läuft gerade ein Kampf an DIESEM Flipper: "KAMPF" / Held / "VS Gegner" (+ Ziel bzw. Zeitlimit)
// - sonst Überblick im Wechsel: Abenteuer + Ort + Gold, je Held Herzen + Stufe, nächster Gegner am Ort

import { currentEnemy, heroTitle, levelForXp, placeById, type AdvMapData, type AdvState } from "@/lib/adventure";
import { displayText, type DisplayCycleBlock } from "@/lib/flipperDisplay";
import { machineKey } from "@/lib/machineStats";

const ORANGE = 0xff6600;
const GOLD = 0xffaa00;
const BLUE = 0x3399ff;
const RED = 0xff2020;
const GREEN = 0x33cc33;
const WHITE = 0xffffff;
const PURPLE = 0xaa55ff;
const SEC = 5;

const num = (n: number) => Math.round(n).toLocaleString("de-DE");
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;

export type AdventureDisplayHero = { name: string; xp: number; hearts: number; maxHearts: number };

export function adventureDisplay(input: {
  flipper: string;
  map: AdvMapData;
  mapName: string;
  state: AdvState;
  /** alle Helden der Gruppe (der erste = der, der gestartet hat) */
  heroes: AdventureDisplayHero[];
}): { mode: "adventure"; top: string; bottom: string; topColor: number; bottomColor: number; cycle: DisplayCycleBlock[] } {
  const { flipper, map, state, heroes } = input;
  const w = state.world;
  const f = state.fight;
  const key = machineKey(flipper);
  const blocks: DisplayCycleBlock[] = [];

  // ⚔️ Kampf an diesem Flipper?
  if (f) {
    const here: { hero: string; target?: number | null; limitSec?: number | null }[] = [];
    if (machineKey(f.machineName) === key) {
      here.push({ hero: heroes[0]?.name ?? "HELD", target: f.challenge?.kind === "score" ? f.challenge.target : null, limitSec: f.task?.limitSec ?? null });
    }
    for (const m of f.mates ?? []) {
      if (machineKey(m.machineName) === key) here.push({ hero: m.name, target: m.target ?? null, limitSec: m.task?.limitSec ?? null });
    }
    for (const h of here) {
      const third = h.target ? `ZIEL ${num(h.target)}` : h.limitSec ? `LIMIT ${mmss(h.limitSec)}` : `VS ${displayText(f.enemyName)}`;
      blocks.push({
        lines: ["KAMPF", displayText(h.hero), h.target || h.limitSec ? third : `VS ${displayText(f.enemyName)}`],
        lineColors: [RED, GOLD, h.target ? PURPLE : h.limitSec ? GREEN : WHITE],
        sec: SEC,
        waitScroll: true,
        frame: true,
      });
      if (h.target || h.limitSec) {
        blocks.push({ lines: ["GEGEN", displayText(f.enemyName), displayText(h.hero)], lineColors: [RED, WHITE, GOLD], sec: SEC, waitScroll: true });
      }
    }
    if (blocks.length) {
      // Herzen der Gruppe auch während des Kampfs
      for (const h of heroes) blocks.push(heroBlock(h));
      return out(blocks);
    }
  }

  // 🗺️ Überblick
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
      lines: ["GEGNER", displayText(foe.name), foe.bossPct ? `BOSS +${Math.round(foe.bossPct)} %` : `ELO ${Math.round(foe.elo)}`],
      lineColors: [RED, WHITE, foe.bossPct ? PURPLE : GRAYISH],
      sec: SEC,
      waitScroll: true,
    });
  }
  if (state.finished) blocks.unshift({ lines: ["KAPITEL", "GESCHAFFT", displayText(input.mapName)], lineColors: [GOLD, GREEN, BLUE], sec: SEC, frame: true });
  else if (state.bossBeaten) blocks.unshift({ lines: ["ENDBOSS", "BESIEGT", displayText(input.mapName)], lineColors: [GOLD, GREEN, BLUE], sec: SEC, frame: true });
  return out(blocks);
}

const GRAYISH = 0x888888;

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
  const first = cycle[0] && "lines" in cycle[0] ? cycle[0].lines : ["ABENTEUER", "", ""];
  return { mode: "adventure" as const, top: first[0] ?? "", bottom: first[1] ?? "", topColor: ORANGE, bottomColor: GOLD, cycle };
}
