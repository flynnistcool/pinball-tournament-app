"use client";

// 🗺️ Abenteuer zum Anschauen (Schritt 14 + 13d, Nutzer 2026-11-29): TV-Infobildschirm und Handy – nur lesen.
// Karte (Landschaft, Nebel, laufender Held), Helden der Gruppe mit Herzen/Stufe, Gold/Siege, laufender Kampf
// (wer an welchem Flipper, Ziel/Limit) und die Rechnung des letzten Kampfs. Gesteuert wird alles am iPad.

import { useEffect, useState } from "react";
import AdventureMapView, { HERO_FIGURES } from "@/components/AdventureMapView";
import AdventureCalc from "@/components/AdventureCalc";
import AdventureHeroCard from "@/components/AdventureHeroCard";
import { heroTitle, levelForXp, lowHeartHeroes, MAX_LEVEL, nearestHealPlace, xpForLevel, type AdvCalc, type AdvFight, type AdvMapData, type AdvWorld, effectiveMap } from "@/lib/adventure";

/** ⚠️ nur noch 1 Herz – Hinweis (TV/Handy) */
function LowHeart({ d, dark }: { d: PubData; dark?: boolean }) {
  const low = lowHeartHeroes(d.state.world, d.hero.name);
  if (!low.length || d.state.finished) return null;
  const heal = nearestHealPlace(effectiveMap(d.map.data, d.state.world), d.state.world);
  return (
    <div className={"rounded-2xl px-4 py-2 " + (dark ? "bg-red-500/20 text-red-50 ring-1 ring-red-300/40 text-xl" : "border-2 border-red-400 bg-red-50 text-sm text-red-900")}>
      <b>⚠️ {low.join(" & ")}: nur noch 1 ❤️ – vorsichtig!</b> 🧪 Heiltrank
      {heal ? ` · ❤️ Rasten in ${heal.place.name}` : ""} · 💾 vorher speichern
    </div>
  );
}

type PubHero = { id: string; name: string; xp: number; profileId: string };
type PubData = {
  map: { name: string; chapter: number; data: AdvMapData };
  state: {
    world: AdvWorld;
    fight: AdvFight | null;
    lastCalc: AdvCalc | null;
    finished: boolean;
    bossBeaten: boolean;
    log: { at: string; icon: string; text: string }[];
    heroSkills?: string[];
  };
  hero: PubHero;
  companions: PubHero[];
};

type HeroRow = { id: string; name: string; xp: number; profileId: string; hearts: number; maxHearts: number };

const fmt = (n: number) => Math.round(n).toLocaleString("de-DE");
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
const hearts = (h: number, max: number) => Array.from({ length: max }, (_, i) => (i < h ? "❤️" : "🖤")).join("");

export function useAdventurePublic(code: string, pollMs = 8000): PubData | null {
  const [d, setD] = useState<PubData | null>(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      try {
        const r = await fetch(`/api/public/adventure?code=${encodeURIComponent(code)}&ts=${Date.now()}`, { cache: "no-store" });
        const j = await r.json();
        if (alive && j?.ok) setD(j as PubData);
      } catch {
        /* nächster Versuch */
      }
    };
    load();
    const id = window.setInterval(load, pollMs);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [code, pollMs]);
  return d;
}

function heroRows(d: PubData): HeroRow[] {
  const w = d.state.world;
  return [
    { ...d.hero, hearts: w.hearts, maxHearts: w.maxHearts },
    ...(w.party ?? []).map((m) => {
      const c = d.companions.find((x) => String(x.id) === String(m.heroId));
      return { id: m.heroId, name: m.name, xp: c?.xp ?? 0, profileId: c?.profileId ?? "", hearts: m.hearts, maxHearts: m.maxHearts };
    }),
  ];
}

/** ⚔️ Kurzbeschreibung des laufenden Kampfs (wer an welchem Flipper, Ziel/Limit) */
function FightLine({ d, dark }: { d: PubData; dark?: boolean }) {
  const f = d.state.fight;
  if (!f) return null;
  const who = [
    { name: d.hero.name, machine: f.machineName, task: f.task ?? null },
    ...(f.mates ?? []).map((m) => ({ name: m.name, machine: m.machineName, task: m.task ?? null })),
  ];
  return (
    <div className={"rounded-2xl px-4 py-3 " + (dark ? "bg-red-500/15 text-red-50 ring-1 ring-red-300/30" : "border border-red-200 bg-red-50 text-red-900")}>
      <div className={dark ? "text-2xl font-black" : "text-base font-bold"}>
        ⚔️ Kampf gegen {f.enemyName}
      </div>
      <div className={dark ? "mt-1 text-lg" : "text-sm"}>
        {who.map((x, i) => (
          <span key={i}>
            {i ? " · " : ""}
            <b>{x.name}</b> an {x.machine ?? "?"}
            {x.task ? ` (📋 ${x.task.title} · ⏳ ${mmss(x.task.limitSec)})` : ""}
          </span>
        ))}
      </div>
      {f.challenge?.kind === "score" && f.challenge.target ? (
        <div className={dark ? "mt-1 text-2xl font-black text-fuchsia-200" : "mt-1 text-lg font-black text-fuchsia-800"}>
          🎯 Ziel: {fmt(f.challenge.target)}
        </div>
      ) : null}
    </div>
  );
}

function HeroCardSmall({ h, dark, big, figure = "🦸" }: { h: HeroRow; dark?: boolean; big?: boolean; figure?: string }) {
  const level = levelForXp(h.xp);
  const lo = xpForLevel(level);
  const hi = level >= MAX_LEVEL ? lo : xpForLevel(level + 1);
  const pct = hi > lo ? Math.min(100, Math.round(((h.xp - lo) / (hi - lo)) * 100)) : 100;
  return (
    <div className={"rounded-2xl px-4 py-3 " + (dark ? "bg-white/[0.06] ring-1 ring-white/10" : "border border-indigo-100 bg-white")}>
      <div className={big ? "text-3xl font-black" : "text-lg font-bold"}>
        {figure} {h.name}
      </div>
      <div className={(dark ? "text-indigo-200" : "text-indigo-700") + (big ? " text-lg" : " text-sm") + " font-semibold"}>
        Stufe {level} {heroTitle(level)}
      </div>
      <div className={"mt-1 h-1.5 rounded-full " + (dark ? "bg-white/10" : "bg-neutral-200")}>
        <div className="h-1.5 rounded-full bg-amber-400" style={{ width: `${pct}%` }} />
      </div>
      <div className={(big ? "mt-2 text-4xl" : "mt-1 text-2xl") + " tracking-tight"} title={`${h.hearts} von ${h.maxHearts} Herzen`}>
        {hearts(h.hearts, h.maxHearts)}
      </div>
    </div>
  );
}

/** 📺 TV: Karte groß links, Helden + Gold rechts, Kampf + Rechnung darunter */
export function AdventureTv({ code }: { code: string }) {
  const d = useAdventurePublic(code, 6000);
  if (!d) return <div className="py-24 text-center text-2xl text-white/50">🗺️ Lade Abenteuer …</div>;
  const w = d.state.world;
  const rows = heroRows(d);
  return (
    <div className="grid w-[1500px] grid-cols-[minmax(0,1fr)_340px] gap-5">
      <div className="space-y-4">
        <div className="text-3xl font-black text-white">
          🗺️ {d.map.name} <span className="text-xl font-semibold text-white/50">· Kapitel {d.map.chapter}</span>
          {d.state.finished ? <span className="ml-3 text-2xl text-amber-300">🏁 geschafft</span> : d.state.bossBeaten ? <span className="ml-3 text-2xl text-amber-300">🐉 Endboss besiegt</span> : null}
        </div>
        <LowHeart d={d} dark />
        <AdventureMapView map={effectiveMap(d.map.data, d.state.world)} world={w} selectedId={null} heroCount={rows.length} />
        <FightLine d={d} dark />
      </div>
      <div className="space-y-3">
        {rows.map((h, i) => (
          <HeroCardSmall key={h.id} h={h} dark big={rows.length === 1} figure={HERO_FIGURES[i] ?? "🦸"} />
        ))}
        <div className="flex items-center gap-6 rounded-2xl bg-white/[0.06] px-4 py-3 text-white ring-1 ring-white/10">
          <span className="text-3xl font-black tabular-nums text-amber-300">💰 {w.gold}</span>
          <span className="text-xl text-white/80">🏆 {w.wins} Siege</span>
        </div>
        {d.state.lastCalc ? (
          <div className="text-neutral-900">
            <AdventureCalc calc={d.state.lastCalc} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** 📱 Handy: mein Held (bzw. Auswahl in der Gruppe), Karte, Tasche, Kampf – nur anschauen */
export function AdventurePhone({ code, meProfileId }: { code: string; meProfileId?: string | null }) {
  const d = useAdventurePublic(code, 8000);
  const [pick, setPick] = useState<string | null>(null);
  if (!d) return <div className="py-6 text-center text-sm text-neutral-500">🗺️ Lade Abenteuer …</div>;
  const w = d.state.world;
  const rows = heroRows(d);
  const mine = rows.find((h) => pick ? h.id === pick : meProfileId && String(h.profileId) === String(meProfileId)) ?? rows[0];
  return (
    <div className="mb-4 space-y-3">
      <div className="text-sm font-semibold text-neutral-500">
        🗺️ {d.map.name} · Kapitel {d.map.chapter}
      </div>
      {rows.length > 1 ? (
        <div className="flex gap-2">
          {rows.map((h) => (
            <button
              key={h.id}
              type="button"
              onClick={() => setPick(h.id)}
              className={"rounded-full px-3 py-1 text-sm font-semibold " + (h.id === mine.id ? "bg-indigo-600 text-white" : "bg-white text-indigo-800 ring-1 ring-indigo-200")}
            >
              🦸 {h.name}
            </button>
          ))}
        </div>
      ) : null}
      <HeroCardSmall h={mine} big figure={HERO_FIGURES[Math.max(0, rows.indexOf(mine))] ?? "🦸"} />
      <div className="flex items-center gap-4 rounded-2xl border bg-white px-4 py-2">
        <span className="text-xl font-black tabular-nums text-amber-700">💰 {w.gold}</span>
        <span className="text-sm text-neutral-600">🏆 {w.wins} Siege</span>
        {rows.length > 1 ? <span className="text-xs text-neutral-500">👥 Gold + Tasche gehören allen</span> : null}
      </div>
      <LowHeart d={d} />
      <FightLine d={d} />
      {d.state.lastCalc && !d.state.fight ? <AdventureCalc calc={d.state.lastCalc} /> : null}
      <AdventureMapView map={effectiveMap(d.map.data, d.state.world)} world={w} selectedId={null} heroCount={rows.length} />
      <details className="rounded-2xl border bg-white">
        <summary className="cursor-pointer px-4 py-2 text-sm font-semibold">🎒 Tasche, Ausrüstung, Zauber</summary>
        <div className="p-2">
          <AdventureHeroCard world={w} skills={d.state.heroSkills ?? []} disabled onAction={() => {}} />
        </div>
      </details>
      <div className="text-center text-[11px] text-neutral-400">Gesteuert wird am iPad – hier nur zum Anschauen.</div>
    </div>
  );
}
