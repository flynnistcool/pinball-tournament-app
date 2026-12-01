"use client";

// 🗺️ Abenteuer im Turnier (Admin-iPad): Karte mit Held + Nebel, Infos zum gewählten Ort, Aktionen
// (hinziehen, kämpfen, rasten, Abend beenden), Status (❤️ 💰 ⭐ 🎒) und Tagebuch.
// Ein Kampf = neue Runde mit 1 Match im Turnier seiner Spielweise (⚔️ Matchplay / 🔄 RtP je Spielzeit) – hat der
// Kampf eine andere Spielweise als das offene Turnier, wechselt die App dorthin (onOpenCode); die Karte bleibt.
// Sobald das Ergebnis feststeht, wird es hier automatisch verbucht.
// Logik: lib/adventure.ts · Server: /api/adventure/run + /api/adventure/action

import { useEffect, useRef, useState } from "react";
import AdventureMapView, { HERO_FIGURES } from "@/components/AdventureMapView";
import FloatingWindow from "@/components/FloatingWindow";
import AdventureHeroCard from "@/components/AdventureHeroCard";
import AdventureShop from "@/components/AdventureShop";
import FortuneWheel, { type WheelResult } from "@/components/FortuneWheel";
import { BossBeatenPrompt, ChapterSummaryCard } from "@/components/AdventureChapterEnd";
import AdventureCalc from "@/components/AdventureCalc";
import AdventureEventCard from "@/components/AdventureEventCard";
import AdventureRooms, { RoomMap } from "@/components/AdventureRooms";
import AdventureMagicBroken from "@/components/AdventureMagicBroken";
import { publishAdvFight } from "@/lib/advFightBus";
import { ChallengeCard, QuestBoard } from "@/components/AdventureChallenge";
import { narrate } from "@/lib/adventureNarrator";
import { finishAdventureSwitch, takeAdventureSwitch } from "@/components/AdventureSwitchVeil";
import { difficultyDef } from "@/lib/adventureEvents";
import BotPreviewLine from "@/components/BotPreviewLine";
import { elementDef, gearDef, heroSpellDef, potionDef, skillChoices, skillDef, spellDef } from "@/lib/adventureItems";
import {
  ADV_BOT_KINDS,
  advItem,
  advStyleDef,
  blockedBy,
  canEnter,
  enemiesOf,
  trappedHere,
  hasPortal,
  partyNeedsHearts,
  lowHeartHeroes,
  nearestHealPlace,
  groupPctOf,
  targetOriginText,
  currentEnemy,
  heroTitle,
  levelHearts,
  nextHeartLevel,
  levelForXp,
  MAX_LEVEL,
  neighbors,
  pathBetween,
  placeById,
  visibility,
  xpForLevel,
  type AdvMapData,
  type AdvState,
  effectiveMap
} from "@/lib/adventure";
import { arcadeDuelWon } from "@/lib/arcade";
import { adventureUndoOn } from "@/lib/notifications";
import { useNotificationSettings } from "@/components/useNotificationSettings";

type Hero = { id: string; name: string; xp: number; profile_id: string; skills?: string[] };
type TInfo = { code: string; format: string | null; play_minutes: number | null; status: string | null };
type Run = {
  runId?: string;
  status: string;
  map: { id: string; name: string; chapter: number; data: AdvMapData };
  state: AdvState;
  hero: Hero | null;
  /** 👥 die anderen Helden der Gruppe (gleichwertig) */
  companions?: Hero[];
  tournaments: TInfo[];
};

type DashData = {
  tournament?: { status?: string | null; adventure_updated_at?: string | null } | null;
  players?: readonly { id: string; profile_id?: string | null }[];
  match_players?: readonly { match_id: string; player_id: string; position: number | null; score: number | string | null; time_ms?: number | string | null }[];
};

const DANGER_LABEL = { safe: "🟢 sicherer Weg", normal: "🟡 normaler Weg", danger: "🔴 gefährlicher Weg" } as const;

export default function AdventurePanel({
  code,
  data,
  onReload,
  onJumpToMatches,
  onOpenCode,
  onMapName,
  disabled,
}: {
  code: string;
  data: DashData | null;
  onReload: () => Promise<void> | void;
  onJumpToMatches?: () => void;
  /** anderes Turnier des Abenteuers öffnen (Kampf in anderer Spielweise) */
  onOpenCode?: (code: string) => void;
  /** 🗺️ Kartenname nach oben melden (Überschrift des Live-Tickers) */
  onMapName?: (name: string | null) => void;
  disabled?: boolean;
}) {
  const [run, setRun] = useState<Run | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const undoOn = adventureUndoOn(useNotificationSettings()); // 🧪 Testmodus: ⏪ Zurück zeigen
  const rootRef = useRef<HTMLDivElement | null>(null);
  // 🚶 Held läuft gerade (Animation auf der Karte) → Knöpfe kurz sperren
  const [walking, setWalking] = useState(false);
  // 🦸 Heldenkarte auf-/zuklappen
  const [showHero, setShowHero] = useState(false);
  const stateKey = String(data?.tournament?.adventure_updated_at ?? "");
  const mapNameNow = run?.map?.name ?? null;
  useEffect(() => {
    onMapName?.(mapNameNow);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapNameNow]);
  useEffect(() => () => onMapName?.(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadRun() {
    try {
      const r = await fetch(`/api/adventure/run?code=${encodeURIComponent(code)}&ts=${Date.now()}`, { cache: "no-store" });
      const j = await r.json();
      if (!j?.ok) setErr(j?.error ?? "Abenteuer konnte nicht geladen werden");
      else {
        setErr(null);
        setRun({ runId: j.runId, status: j.status, map: j.map, state: j.state, hero: j.hero, companions: j.companions ?? [], tournaments: j.tournaments ?? [] });
      }
    } catch {
      setErr("Abenteuer konnte nicht geladen werden");
    }
  }
  // 🗺️ Wechsel aus einem anderen Turnier des Abenteuers (Schleier ist unten): nach dem Laden zum Kampf springen, dann aufhellen
  const hasRun = !!run;
  useEffect(() => {
    if (!hasRun && !err) return;
    if (!takeAdventureSwitch()) return;
    const t1 = window.setTimeout(() => onJumpToMatches?.(), 250);
    const t2 = window.setTimeout(() => finishAdventureSwitch(), 900);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      finishAdventureSwitch();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasRun, !!err]);

  useEffect(() => {
    loadRun();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, stateKey]);

  // 🍀 Glücksrad: Stand aus der letzten Aktion (für das Ergebnis) + Rad-Anzeige
  const lastStateRef = useRef<AdvState | null>(null);
  const [wheel, setWheel] = useState<{ result: WheelResult | null; failed: boolean } | null>(null);
  async function spinWheel() {
    setWheel({ result: null, failed: false });
    const ok = await act("event", "spin");
    const log = lastStateRef.current?.log ?? [];
    const e = ok ? [...log].reverse().find((l) => /^Glücksrad: (gewonnen|verloren)/.test(l.text)) : null;
    if (!e) {
      setWheel({ result: null, failed: true });
      return;
    }
    const amount = Number(/(\d+) Gold/.exec(e.text)?.[1] ?? 0);
    setWheel({ result: { win: /gewonnen/.test(e.text), amount }, failed: false });
  }

  async function act(action: string, target?: string, quiet = false, extra?: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    try {
      const r = await fetch("/api/adventure/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, action, target, ...(extra ?? {}) }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.ok) {
        if (!quiet) alert(j?.error ?? "Aktion fehlgeschlagen");
        return false;
      }
      if (j.message) setToast(j.message);
      lastStateRef.current = j.state ?? null;
      setRun((cur) => (cur ? { ...cur, state: j.state } : cur));
      // ⚔️ Kampf in einem anderen Turnier (andere Spielweise) → dorthin wechseln, die Karte bleibt oben
      const startsFight = action === "fight" || action === "challenge" || (action === "event" && target === "fight");
      if (startsFight && j.openCode && String(j.openCode) !== code && onOpenCode) {
        onOpenCode(String(j.openCode));
        return true;
      }
      await onReload();
      await loadRun();
      if (startsFight) setTimeout(() => onJumpToMatches?.(), 300);
      // 🏁 Kampf verbucht → zurück nach oben zu Ergebnis-Meldung und Karte
      if (action === "resolve") setTimeout(() => rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 300);
      return true;
    } finally {
      setBusy(false);
    }
  }

  // 🏁 Kampf-Ergebnis automatisch verbuchen, sobald es feststeht
  const fight = run?.state.fight ?? null;
  const resolvingRef = useRef<string | null>(null);
  useEffect(() => {
    if (!fight || !run?.hero || fight.code !== code) return; // Ergebnis steht im Turnier des Kampfs
    const rows = (data?.match_players ?? []).filter((x) => String(x.match_id) === fight.matchId);
    if (fight.challenge?.kind === "score") {
      // 🎯 Score-Ziel: sobald der Score des Helden eingetragen ist
      if (!rows.some((x) => x.score != null && x.score !== "")) return;
      if (resolvingRef.current === fight.matchId) return;
      resolvingRef.current = fight.matchId;
      act("resolve", undefined, true).then((ok) => {
        if (!ok) resolvingRef.current = null;
      });
      return;
    }
    if (fight.task) {
      // ⏱️ Time-Attack: sobald die Zeit des Helden eingetragen ist
      if (!rows.some((x) => x.time_ms != null && x.time_ms !== "")) return;
      if (resolvingRef.current === fight.matchId) return;
      resolvingRef.current = fight.matchId;
      act("resolve", undefined, true).then((ok) => {
        if (!ok) resolvingRef.current = null;
      });
      return;
    }
    if (rows.length < 2) return;
    const heroPlayerIds = new Set(
      (data?.players ?? []).filter((p) => String(p.profile_id ?? "") === String(run.hero?.profile_id)).map((p) => String(p.id))
    );
    const mine = rows.find((x) => heroPlayerIds.has(String(x.player_id)));
    const bot = rows.find((x) => x !== mine);
    if (!mine || !bot) return;
    const v = (x: (typeof rows)[number]) => ({ position: x.position ?? null, score: x.score != null && x.score !== "" ? Number(x.score) : null });
    if (fight.together) {
      // ⚔️ gleichzeitig: erst wenn alle im Match ein Ergebnis haben
      if (!rows.every((x) => v(x).score != null || v(x).position != null)) return;
    } else if (arcadeDuelWon(v(mine), v(bot)) == null) return;
    if (resolvingRef.current === fight.matchId) return;
    resolvingRef.current = fight.matchId;
    act("resolve", undefined, true).then((ok) => {
      if (!ok) resolvingRef.current = null;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fight?.matchId, data?.match_players, run?.hero?.profile_id]);

  // 🎉 Kapitel geschafft → alle Turniere des Abenteuers abschließen (einmal)
  const finishRef = useRef(false);
  useEffect(() => {
    const open = (run?.tournaments ?? []).filter((t) => t.status !== "finished");
    if (!run?.state.finished || !open.length || finishRef.current) return;
    finishRef.current = true;
    (async () => {
      for (const t of open) {
        const r = await fetch("/api/tournaments/finish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: t.code }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j?.ok === false) {
          finishRef.current = false;
          alert(j?.error ?? "Abenteuer konnte nicht abgeschlossen werden");
          break;
        }
      }
      await onReload();
      await loadRun();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.state.finished, run?.tournaments.length]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 10000);
    return () => window.clearTimeout(id);
  }, [toast]);

  // ⚠️ Held fällt auf 1 Herz → kurze Meldung über allem (auch wenn man gerade weiter unten ist)
  const [lowPop, setLowPop] = useState<string[] | null>(null);
  const lowRef = useRef<string | null>(null);
  const lowNow = run ? lowHeartHeroes(run.state.world, run.hero?.name ?? "Held") : [];
  const lowKey = lowNow.join("|");
  useEffect(() => {
    const prev = lowRef.current;
    lowRef.current = lowKey;
    if (prev === null) return; // erstes Laden: nur merken
    const before = new Set(prev ? prev.split("|") : []);
    const fresh = lowNow.filter((n) => !before.has(n));
    if (fresh.length) setLowPop(fresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lowKey]);
  useEffect(() => {
    if (!lowPop) return;
    const id = window.setTimeout(() => setLowPop(null), 6000);
    return () => window.clearTimeout(id);
  }, [lowPop]);

  // ⏱️ laufenden Kampf an Match-Karte + Stoppuhr melden (Time-Attack-Limit / Score-Ziel je Match)
  const fightKey = run?.state.fight ? JSON.stringify(run.state.fight) : "";
  useEffect(() => {
    const f = run?.state.fight;
    if (!f) {
      publishAdvFight(null);
      return;
    }
    const limits: Record<string, number> = {};
    const targets: Record<string, number> = {};
    if (f.task?.limitSec) limits[f.matchId] = f.task.limitSec;
    if (f.challenge?.kind === "score" && f.challenge.target) targets[f.matchId] = f.challenge.target;
    for (const m of f.mates ?? []) {
      if (m.task?.limitSec) limits[m.matchId] = m.task.limitSec;
      if (m.target) targets[m.matchId] = m.target;
    }
    publishAdvFight({ limits, targets });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fightKey]);
  useEffect(() => () => publishAdvFight(null), []);

  // ✨ Zauberpfad gerade gebrochen (Ort neu "geschafft" und hat einen Zauberpfad) → große Einblendung
  const [brokenPop, setBrokenPop] = useState<string | null>(null);
  const clearedRef = useRef<string | null>(null);
  const clearedKey = run ? run.state.world.cleared.join("|") : "";
  useEffect(() => {
    const prev = clearedRef.current;
    clearedRef.current = clearedKey;
    if (prev === null || !run) return; // erstes Laden: nur merken
    const before = new Set(prev ? prev.split("|") : []);
    const fresh = run.state.world.cleared.filter((id) => !before.has(id));
    const mp = fresh.map((id) => run.map.data.places.find((p) => p.id === id)).find((p) => p?.magic);
    if (mp) setBrokenPop(mp.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearedKey]);

  if (err) return <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">🗺️ {err}</div>;
  if (!run) return <div className="rounded-2xl border bg-white p-3 text-sm text-neutral-500">🗺️ Lade Abenteuer …</div>;

  const st = run.state;
  const map = effectiveMap(run.map.data, st.world); // 🌀 Zauberpfade: gewürfelte Räume
  const w = st.world;
  const here = placeById(map, w.place);
  const selId = selected && visibility(map, w, selected) !== "hidden" ? selected : w.place;
  const sel = placeById(map, selId);
  const selVis = visibility(map, w, selId);
  const isHere = selId === w.place;
  const isNeighbor = neighbors(map, w.place).includes(selId);
  const trapped = trappedHere(map, w);
  const guard = sel && !isHere && !trapped ? blockedBy(map, w, sel.id) : null;
  const gate0 = sel ? canEnter(sel, w) : { ok: false, reason: null };
  const gate = gate0.ok && guard ? { ok: false, reason: `🚧 ${guard.icon} ${guard.name} versperrt den Weg – erst besiegen oder zurückgehen` } : gate0;
  const enemy = sel ? currentEnemy(sel, w) : null;
  // ⚠️ übermächtiger Boss am gewählten Ort (Boss-Zuschlag über dem des Endbosses / ab 40 %) – Nutzer 2026-11-29
  const selBossPct = sel && enemy ? Math.max(0, ...enemiesOf(sel, w).slice(enemy.index).map((e) => Math.round(e.bossPct ?? 0))) : 0;
  const overpowered = selBossPct >= 40;
  const moveTo = (id: string) => {
    if (sel && !isHere && overpowered) {
      const msg =
        `⚠️ ${sel.name}: übermächtiger Gegner (👑 Boss-Zuschlag +${selBossPct} %).` +
        (sel.noRetreat ? "\n\n🚪 Kein Rückzug – wer reingeht, kommt nur mit Sieg (oder 🏃 Fluchttrank) wieder raus. Jede Niederlage kostet ❤️, bei 0 ❤️ ist Game Over." : "") +
        `\n\n💾 Tipp: vorher speichern – bei Game Over geht es am letzten Speicherpunkt weiter (zuletzt: ${placeById(map, st.saved.place)?.name ?? "?"}).` +
        "\n\nWirklich hingehen?";
      if (!confirm(msg)) return;
    }
    act("move", id).then((ok) => ok && setSelected(null));
  };
  // 🦸 alle Helden (gleichwertig): der, der gestartet hat, + Gruppe
  const partyHeroes = [
    ...(run.hero ? [{ id: run.hero.id, name: run.hero.name, xp: run.hero.xp ?? 0, skills: run.hero.skills ?? [], hearts: w.hearts, maxHearts: w.maxHearts }] : []),
    ...w.party.map((m) => {
      const c = (run.companions ?? []).find((x) => String(x.id) === String(m.heroId));
      return { id: m.heroId, name: m.name, xp: c?.xp ?? 0, skills: c?.skills ?? [], hearts: m.hearts, maxHearts: m.maxHearts };
    }),
  ];
  const xp = run.hero?.xp ?? 0;
  const level = levelForXp(xp);
  const lo = xpForLevel(level);
  const hi = level >= MAX_LEVEL ? lo : xpForLevel(level + 1);
  const xpPct = level >= MAX_LEVEL ? 100 : Math.round(((xp - lo) / Math.max(1, hi - lo)) * 100);
  const finished = st.finished || run.status === "finished";
  const styleLabel = (t: TInfo) => {
    const d = advStyleDef(t.format);
    return `${d.icon} ${d.label}${t.format === "rotation" && t.play_minutes ? ` ${t.play_minutes} min` : ""}`;
  };
  const off = busy || disabled || finished || walking;
  const insidePlace = w.insideAt ? placeById(map, w.insideAt) : null;
  const heroSkills = run.hero?.skills ?? [];
  const pendingSkills = Math.max(0, level - 1 - heroSkills.length);
  const kindOf = (k: string) => ADV_BOT_KINDS.find((x) => x.kind === k);

  return (
    <div ref={rootRef} className="space-y-3 rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 via-white to-white p-3 shadow-sm">
      {/* Status */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* 🦸 alle Helden gleichwertig nebeneinander (👥 Gruppe: fällt einer auf 0 ❤️ → Game Over für alle) */}
        {partyHeroes.map((h, hIdx) => {
          const lv = levelForXp(h.xp);
          const a = xpForLevel(lv);
          const b = lv >= MAX_LEVEL ? a : xpForLevel(lv + 1);
          const pct = lv >= MAX_LEVEL ? 100 : Math.round(((h.xp - a) / Math.max(1, b - a)) * 100);
          return (
            <div key={h.id} className={"min-w-0 " + (partyHeroes.length > 1 ? "rounded-xl bg-indigo-50/70 px-2 py-1" : "flex flex-wrap items-center gap-x-4")}>
              <div>
                <div className="text-lg font-bold">
                  {HERO_FIGURES[hIdx] ?? "🦸"} {h.name} <span className="text-sm font-semibold text-indigo-700">· Stufe {lv} {heroTitle(lv)}</span>
                  {/* ❤️ Stufen-Herzen: +1 je 5 Stufen */}
                  <span
                    className="ml-1 text-xs font-semibold text-rose-600"
                    title={`+1 ❤️ je 5 Stufen${nextHeartLevel(lv) ? ` · nächstes Herz ab Stufe ${nextHeartLevel(lv)}` : " · alle Stufen-Herzen erreicht"}`}
                  >
                    {levelHearts(lv) ? `❤️+${levelHearts(lv)}` : ""}
                    {nextHeartLevel(lv) ? <span className="font-normal text-neutral-400"> (❤️ ab St. {nextHeartLevel(lv)})</span> : null}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center gap-2 text-[11px] text-neutral-500">
                  <div className="h-1.5 w-28 rounded-full bg-neutral-200">
                    <div className="h-1.5 rounded-full bg-amber-400" style={{ width: `${pct}%` }} />
                  </div>
                  ⭐ {h.xp}
                  {lv < MAX_LEVEL ? ` / ${b}` : ""}
                </div>
              </div>
              <div className="text-xl tracking-tight" title={`${h.hearts} von ${h.maxHearts} Herzen`}>
                {Array.from({ length: h.maxHearts }, (_, i) => (i < h.hearts ? "❤️" : "🖤")).join("")}
              </div>
            </div>
          );
        })}
        <div className="text-[11px] text-neutral-500">in diesem Abenteuer +{st.xpGained} ⭐{partyHeroes.length > 1 ? " je Held" : ""}</div>
        <div className="text-lg font-bold tabular-nums text-amber-700">💰 {w.gold}</div>
        {w.quest ? (
          <div className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900" title={w.quest.text}>
            📋 {w.quest.have}/{w.quest.need}
            {w.quest.done ? " ✅" : ""}
          </div>
        ) : null}
        {w.cursed ? (
          <div className="rounded-full bg-purple-100 px-2 py-0.5 text-xs font-semibold text-purple-800" title="−5 % Score, bis du im Tempel (volle Heilung) rastest">
            💀 verflucht −5 %
          </div>
        ) : null}
        <div className="text-sm text-neutral-600">🏆 {w.wins} Siege</div>
        {st.difficulty !== "normal" ? (
          <div className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs" title={difficultyDef(st.difficulty).hint}>
            {difficultyDef(st.difficulty).icon} {difficultyDef(st.difficulty).label}
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => setShowHero((v) => !v)}
          className={"rounded-full border px-3 py-1 text-sm font-semibold " + (showHero ? "border-indigo-300 bg-indigo-100 text-indigo-900" : "bg-white")}
          title="Ausrüstung, Tränke und Boni"
        >
          🎒 Held {w.potions.length ? `· 🧪${w.potions.length}` : ""}
        </button>
        {w.items.length ? (
          <div className="flex flex-wrap gap-1">
            {w.items.map((k) => {
              const it = advItem(k);
              return (
                <span key={k} className="rounded-full border bg-white px-2 py-0.5 text-xs" title={it?.hint}>
                  {it?.icon} {it?.name ?? k}
                </span>
              );
            })}
          </div>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-1 text-xs text-neutral-500">
          🗺️ {run.map.name} · Kapitel {run.map.chapter}
          {run.tournaments.length > 1
            ? run.tournaments.map((t) => (
                <button
                  key={t.code}
                  type="button"
                  disabled={t.code === code}
                  onClick={() => onOpenCode?.(t.code)}
                  title="Turnier dieser Spielweise öffnen (die Karte bleibt gleich)"
                  className={"rounded-full border px-2 py-0.5 " + (t.code === code ? "border-indigo-300 bg-indigo-50 font-semibold text-indigo-800" : "bg-white")}
                >
                  {styleLabel(t)}
                </button>
              ))
            : null}
        </div>
      </div>

      {toast ? <div className="rounded-xl bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow">{toast}</div> : null}
      {brokenPop ? (
        <AdventureMagicBroken
          name={placeById(map, brokenPop)?.name ?? "Der Zauberpfad"}
          rooms={w.magicRooms?.[brokenPop] ?? null}
          onClose={() => setBrokenPop(null)}
        />
      ) : null}
      {lowPop ? (
        <div
          className="fixed left-1/2 top-24 z-[110] -translate-x-1/2 cursor-pointer rounded-2xl border-2 border-red-400 bg-red-600 px-6 py-4 text-center text-white shadow-2xl"
          onClick={() => setLowPop(null)}
        >
          <div className="text-2xl font-black">⚠️ Achtung!</div>
          <div className="text-lg font-bold">
            {lowPop.join(" & ")} {lowPop.length > 1 ? "haben" : "hat"} nur noch 1 ❤️
          </div>
          <div className="text-xs opacity-90">Tipps stehen oben im Abenteuer</div>
        </div>
      ) : null}
      {/* ⚠️ Nur noch 1 Herz – Vorsicht + Tipps (Nutzer 2026-11-29) */}
      {(() => {
        const low = lowHeartHeroes(w, run.hero?.name ?? "Held");
        if (!low.length || finished) return null;
        const heal = nearestHealPlace(map, w);
        const potions = w.potions.filter((k) => potionDef(k)?.use === "now").length;
        const save = placeById(map, st.saved.place);
        return (
          <div className="rounded-xl border-2 border-red-400 bg-red-50 px-3 py-2 text-sm text-red-900">
            <div className="text-base font-black">⚠️ {low.join(" & ")} {low.length > 1 ? "haben" : "hat"} nur noch 1 ❤️ – vorsichtig!</div>
            <div className="mt-0.5 font-semibold">💡 Weisheit des Abenteurers:</div>
            <ul className="ml-4 list-disc">
              <li>
                🧪 Heiltrank trinken{potions ? ` – du hast ${potions} in der Tasche (🎒 Held)` : " – gibt es beim Händler"}
              </li>
              {heal ? (
                <li>
                  ❤️ Rasten {heal.steps === 0 ? `hier in ${heal.place.name}` : `in ${heal.place.name} (${heal.steps} ${heal.steps === 1 ? "Weg" : "Wege"} entfernt)`}
                  {heal.place.healCost ? ` für ${heal.place.healCost} Gold` : " – kostenlos"}
                </li>
              ) : null}
              <li>💾 Letzter Speicherpunkt: {save?.name ?? "?"} – bei 0 ❤️ geht es dort weiter (alles seitdem ist weg)</li>
            </ul>
          </div>
        );
      })()}


      {/* ⭐ Stufenaufstieg: eine Fähigkeit aus zwei wählen (gilt auf allen Karten) – 👥 für jeden Helden */}
      {partyHeroes.map((h, hi2) => {
        const lv = levelForXp(h.xp);
        const pend = Math.max(0, lv - 1 - h.skills.length);
        if (!pend || !skillChoices(h.id, h.skills).length) return null; // alle Fähigkeiten gelernt → nichts mehr zu wählen
        return (
        <div key={h.id} className="space-y-2 rounded-xl border-2 border-amber-300 bg-amber-50 p-3">
          <div className="font-bold text-amber-900">
            ⭐ {partyHeroes.length > 1 ? `${h.name}: ` : ""}Stufe {lv} erreicht! Wähle eine Fähigkeit{pend > 1 ? ` (noch ${pend})` : ""}:
          </div>
          <div className="flex flex-wrap gap-2">
            {skillChoices(h.id, h.skills).map((k) => {
              const sk = skillDef(k);
              return sk ? (
                <button
                  key={k}
                  type="button"
                  disabled={busy}
                  onClick={() => act("chooseSkill", k, false, hi2 > 0 ? { forHero: h.id } : undefined)}
                  className="rounded-xl border border-amber-300 bg-white px-3 py-2 text-left text-sm shadow-sm hover:bg-amber-100 disabled:opacity-40"
                >
                  <div className="font-bold">
                    {sk.icon} {sk.name}
                  </div>
                  <div className="text-xs text-neutral-600">{sk.hint}</div>
                </button>
              ) : null;
            })}
          </div>
        </div>
        );
      })}

      {showHero ? (
        <AdventureHeroCard
          world={w}
          skills={heroSkills}
          foe={(() => {
            const pl = placeById(map, w.place);
            return pl ? currentEnemy(pl, w)?.enemy ?? null : null;
          })()}
          finalBoss={!!placeById(map, w.place)?.final && !w.travel}
          disabled={off}
          fightRunning={!!fight}
          leaderName={run.hero?.name ?? "Held"}
          onAction={(a, k, forHero) => act(a === "light" ? "light" : a, k, false, forHero ? { forHero } : undefined)}
        />
      ) : null}

      {/* ⏳ Zeitschleife direkt nach einem verlorenen Kampf */}
      {!fight && st.lastFightLost && (w.spells.zeitschleife ?? 0) > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm">
          <span>⏳ Du kennst die <b>Zeitschleife</b> – den Kampf ungeschehen machen und sofort noch einmal versuchen (1× je Karte)?</span>
          <button
            type="button"
            disabled={off}
            onClick={() => act("timeloop")}
            className="rounded-lg bg-indigo-600 px-3 py-1 text-sm font-bold text-white disabled:opacity-40"
          >
            ⏳ Zeitschleife wirken
          </button>
        </div>
      ) : null}

      {/* 🧮 Rechnung des letzten Kampfs (bis der nächste beginnt) */}
      {st.lastCalc && !fight ? <AdventureCalc calc={st.lastCalc} /> : null}

      {/* 🍀 Glücksrad dreht sich */}
      {wheel ? <FortuneWheel result={wheel.result} failed={wheel.failed} onDone={() => setWheel(null)} /> : null}
      {/* 🏁 Abspann mit Bilanz (nach dem Abschließen) */}
      {finished ? <ChapterSummaryCard map={map} state={st} heroName={run.hero?.name ?? "Held"} mapName={run.map.name} /> : null}
      {/* 🐉 Endboss besiegt, Kapitel noch offen → Glückwunsch + "Kapitel abschließen" */}
      {!finished && st.bossBeaten ? (
        <BossBeatenPrompt
          runId={String(run.runId ?? run.map.id)}
          heroName={run.hero?.name ?? "Held"}
          bossName={(() => {
            const fp = map.places.find((p) => p.final);
            return fp?.enemies?.[fp.enemies.length - 1]?.name ?? fp?.name ?? "Der Endboss";
          })()}
          busy={busy}
          onFinish={() => void act("finishChapter")}
        />
      ) : null}

      {/* laufender Kampf */}
      {fight ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm">
          <span className="font-semibold text-red-800">
            ⚔️ Kampf gegen {fight.enemyName}
            {fight.machineName ? ` an ${fight.machineName}` : ""}
          </span>
          {fight.fallback ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800" title="Kein Flipper mit passenden Tags frei">
              🔄 Ausweich-Flipper – nicht der passende Flipper für diesen Ort
            </span>
          ) : null}
          <span className="rounded-full bg-white px-2 py-0.5 text-xs">
            {advStyleDef(fight.style).icon} {advStyleDef(fight.style).label}
          </span>
          {fight.mates?.length ? (
            // 👥 Gruppenkampf: jeder an seinem Flipper, gleichzeitig
            <div className="w-full rounded-lg bg-white px-2 py-1 text-xs text-indigo-900">
              👥 Parallel: <b>{run.hero?.name ?? "Held"}</b> an {fight.machineName ?? "?"}
              {fight.mates.map((m) => (
                <span key={m.heroId}>
                  {" "}
                  · <b>{m.name}</b> an {m.machineName ?? "?"}
                  {m.task ? (
                    <span>
                      {" "}
                      (📋 {m.task.title} · ⏳ {Math.floor(m.task.limitSec / 60)}:{String(m.task.limitSec % 60).padStart(2, "0")})
                    </span>
                  ) : null}
                  {m.target ? <span className="font-bold text-fuchsia-900"> (🎯 Ziel {Math.round(m.target).toLocaleString("de-DE")})</span> : null}
                </span>
              ))}
              <span className="text-neutral-500">
                {" "}
                – {fight.task ? `Limits −${groupPctOf(map)} %` : `Gegner +${groupPctOf(map)} %`} in der Gruppe ·{" "}
                {(() => {
                  const pl = placeById(map, fight.placeId);
                  const foeNow = pl && !fight.pathEnemy ? enemiesOf(pl, w)[fight.enemyIndex] : null;
                  const isBoss = !fight.pathEnemy && (pl?.type === "boss" || !!pl?.final || (foeNow?.bossPct ?? 0) > 0);
                  return isBoss ? "👑 Boss: Team-Durchschnitt zählt" : fight.task ? "einer schafft es reicht" : "einer gewinnt reicht";
                })()}{" "}
                · wer verliert, verliert 1 eigenes ❤️
              </span>
            </div>
          ) : null}
          {fight.challenge?.kind === "score" && fight.challenge.target ? (
            // 🎯 Score-Ziel groß und gut sichtbar (Nutzer 2026-11-29)
            <div className="w-full rounded-lg border-2 border-fuchsia-300 bg-white px-3 py-2">
              <div className="text-2xl font-black tabular-nums text-fuchsia-900">
                🎯 Dein Ziel: {Math.round(fight.challenge.target).toLocaleString("de-DE")}
              </div>
              <div className="text-xs text-neutral-600">
                {targetOriginText(fight.challenge.avg, fight.challenge.pct, fight.machineName)} · du spielst allein, ohne Gegner – schaffst du das Ziel, hast
                du gewonnen
              </div>
            </div>
          ) : null}
          {fight.challenge?.stake ? <span className="text-xs text-amber-800">💰 Einsatz {fight.challenge.stake}</span> : null}
          {fight.task ? (
            <div className="flex w-full flex-wrap items-center gap-2 rounded-lg bg-white px-2 py-1">
              <span>
                📋 <b>{fight.task.title}</b> <span className="text-xs text-neutral-500">({{ easy: "leicht", medium: "mittel", hard: "schwer" }[fight.task.difficulty] ?? fight.task.difficulty})</span>
              </span>
              <span className="font-bold tabular-nums text-red-700">
                ⏳ Limit {Math.floor(fight.task.limitSec / 60)}:{String(fight.task.limitSec % 60).padStart(2, "0")}
              </span>
              {fight.task.limitSec !== fight.task.baseLimitSec ? (
                <span className="text-xs text-neutral-500">
                  (Basis {Math.floor(fight.task.baseLimitSec / 60)}:{String(fight.task.baseLimitSec % 60).padStart(2, "0")}, mit deinen Boni)
                </span>
              ) : null}
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (confirm("❌ Aufgabe nicht geschafft? Das zählt als Niederlage.")) act("giveup");
                }}
                className="ml-auto rounded-lg bg-neutral-800 px-2 py-1 text-xs font-bold text-white disabled:opacity-40"
              >
                ❌ Nicht geschafft
              </button>
            </div>
          ) : null}
          {fight.code === code ? (
            <span className="text-neutral-600">
              {fight.task ? "Zeit unten im Match eintragen – innerhalb des Limits = Sieg." : "Scores unten im Match eintragen – das Ergebnis wird automatisch verbucht."}
            </span>
          ) : (
            <button type="button" className="rounded-lg bg-red-600 px-2 py-1 text-xs font-bold text-white" onClick={() => onOpenCode?.(fight.code)}>
              ↪ zum Kampf wechseln
            </button>
          )}
          {fight.code === code && onJumpToMatches ? (
            <button type="button" className="ml-auto rounded-lg bg-white px-2 py-1 text-xs font-semibold shadow-sm hover:bg-neutral-50" onClick={onJumpToMatches}>
              ⬇ zum Match
            </button>
          ) : null}
          {/* 🧪 Tränke + 🔮 Zauber in diesem Kampf */}
          {(fight.potions ?? []).length || (fight.spellsCast ?? []).length || fight.spell ? (
            <div className="flex w-full flex-wrap gap-1 text-xs">
              {(fight.spellsCast ?? []).map((k, i) => (
                <span key={"s" + i} className="rounded-full bg-indigo-100 px-2 py-0.5 text-indigo-800">
                  📜 {heroSpellDef(k)?.icon} {heroSpellDef(k)?.name}
                </span>
              ))}
              {(fight.potions ?? []).map((k, i) => (
                <span key={i} className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800">
                  {potionDef(k)?.icon} {potionDef(k)?.name}
                </span>
              ))}
              {fight.spell ? (
                <span className={"rounded-full px-2 py-0.5 " + (fight.spellBlocked ? "bg-neutral-100 text-neutral-500 line-through" : "bg-purple-100 text-purple-800")}>
                  🔮 {spellDef(fight.spell)?.icon} {spellDef(fight.spell)?.name}
                  {fight.spellBlocked ? " (🧿 abgewehrt)" : ""}
                </span>
              ) : null}
              {(fight.potions ?? []).includes("glueckstrank") && !fight.rerolled ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => act("reroll")}
                  className="rounded-full bg-amber-500 px-2 py-0.5 font-bold text-white disabled:opacity-40"
                  title="Nur bevor ein Score eingetragen ist"
                >
                  🎲 Flipper neu auslosen
                </button>
              ) : null}
            </div>
          ) : null}
          {/* 👁️ Seherauge: was würfelt der Gegner an diesem Flipper? */}
          {gearDef(w.equip.amulet)?.effect === "seer" && fight.botPlayerId && fight.code === code ? (
            <div className="w-full">
              <span className="text-xs font-semibold text-purple-800">👁️ Seherauge:</span>{" "}
              <BotPreviewLine code={code} matchId={fight.matchId} playerId={String(fight.botPlayerId)} machineName={fight.machineName} />
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 🏰 in einer Ortskarte: Grundriss statt großer Karte */}
      {insidePlace ? (
        <AdventureRooms
          place={insidePlace}
          world={w}
          disabled={off}
          fightRunning={!!fight}
          onAction={(a, t, extra) => act(a, t, false, extra)}
        />
      ) : null}

      <div className="grid gap-3" style={insidePlace ? { display: "none" } : undefined}>
        <div className="space-y-1">
          <AdventureMapView heroCount={1 + w.party.length} map={map} world={finished ? { ...w, revealed: map.places.map((p) => p.id) } : w} selectedId={selId} onSelect={setSelected} onWalkChange={setWalking} />
          <div className="text-[11px] text-neutral-500">
            👆 Orte mit <span className="font-semibold text-amber-600">gelb gestricheltem Ring</span> erreichst du direkt: antippen, dann rechts ➡️ Hinziehen.
          </div>
        </div>

        {/* gewählter Ort – oder 🛤️ Weg-Ereignis, wenn der Held unterwegs angehalten hat.
            📍 Breiter Bildschirm: als schwebendes Fenster (rechts, verschiebbar) – sonst wie gewohnt unter der Karte. */}
        {(() => {
          const placeInfo = (
            <>
          {w.travel && !fight ? (
            <AdventureEventCard
              map={map}
              world={w}
              skills={heroSkills}
              disabled={off}
              onChoice={(c) => (c === "spin" ? void spinWheel() : act("event", c))}
            />
          ) : sel && selVis === "fog" ? (
            <>
              <div className="text-lg font-bold">❔ Unbekannter Ort</div>
              <div className="text-sm text-neutral-600">🌫️ Im Nebel – erst wer hingeht, sieht, was dort wartet.</div>
              {!gate.ok ? <div className="text-sm font-semibold text-amber-700">{gate.reason}</div> : null}
              {isNeighbor && !fight ? (
                <div className="pt-1">
                  <button
                    type="button"
                    disabled={off || !gate.ok}
                    onClick={() => moveTo(sel.id)}
                    className="rounded-xl bg-indigo-600 px-3 py-2 text-sm font-bold text-white shadow hover:bg-indigo-700 disabled:opacity-40"
                  >
                    ➡️ Hinziehen
                  </button>
                  {(() => {
                    const q = pathBetween(map, w.place, sel.id);
                    return q ? <div className="mt-1 text-[11px] text-neutral-500">{DANGER_LABEL[q.danger]}</div> : null;
                  })()}
                </div>
              ) : null}
            </>
          ) : sel ? (
            <>
              <div className="text-lg font-bold">
                {sel.icon} {sel.name}
                {isHere ? <span className="ml-2 text-xs font-semibold text-indigo-600">🦸 du bist hier</span> : null}
              </div>
              {sel.text ? <div className="text-sm text-neutral-600">{sel.text}</div> : null}
              {!gate.ok ? <div className="text-sm font-semibold text-amber-700">{gate.reason}</div> : null}
              {sel.save ? <div className="text-xs text-blue-700">💾 Speicherpunkt</div> : null}
              {sel.magic ? (
                <div className="rounded-lg border border-violet-300 bg-violet-50 px-2 py-1 text-xs text-violet-900">
                  {w.cleared.includes(sel.id) ? (
                    <>
                      <b>✨ Zauber gebrochen – der Pfad bleibt für immer.</b>
                      {sel.rooms ? (
                        <div className="mt-1">
                          <RoomMap rooms={sel.rooms} progress={null} selectedId={null} theme="broken" />
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <b>🌀 Zauberpfad:</b> {sel.magic.roomsMin}–{sel.magic.roomsMax} Räume, bei jedem Betreten anders. Wer umkehrt oder 💀 Game Over hat,
                      findet ihn beim nächsten Mal neu vor. Am Ende wartet {sel.magic.guardian.icon} <b>{sel.magic.guardian.name}</b>. Im Pfad kann man
                      nicht speichern.
                    </>
                  )}
                </div>
              ) : sel.rooms ? (
                <div className="text-xs font-semibold text-stone-700">
                  🏰 Ortskarte mit {sel.rooms.list.length} Räumen{w.cleared.includes(sel.id) ? " – ✅ geschafft" : ""}
                </div>
              ) : null}
              {overpowered ? (
                <div className="rounded-lg border-2 border-red-400 bg-red-50 px-2 py-1 text-sm font-bold text-red-800">
                  ⚠️ Übermächtig: 👑 Boss-Zuschlag +{selBossPct} %
                  <div className="text-xs font-normal text-red-700">Gedacht für später, wenn dein Held stärker ist – wer zu früh kommt, verliert fast sicher.</div>
                </div>
              ) : null}
              {sel.noRetreat ? (
                <div className="text-xs font-semibold text-red-700">🚪 Kein Rückzug – wer reingeht, muss alle Gegner besiegen (oder 🏃 Fluchttrank).</div>
              ) : null}
              {sel.healHearts > 0 ? (
                <div className="text-xs text-rose-700">
                  ❤️ Rasten: {sel.healHearts >= 99 ? "alle Herzen" : `${sel.healHearts} Herz`} für {sel.healCost ? `${sel.healCost} Gold` : "gratis"}
                </div>
              ) : null}
              {sel.type === "event" ? <div className="text-xs text-neutral-500">✨ Ereignisse kommen später.</div> : null}
              {sel.challenge ? (
                isHere ? (
                  <ChallengeCard place={sel} world={w} disabled={off || !!fight} onAccept={(bet) => act("challenge", "accept", false, { bet })} />
                ) : (
                  <div className="text-xs text-fuchsia-800">
                    {sel.challenge.npcIcon} Hier wartet {sel.challenge.npc}.
                  </div>
                )
              ) : null}
              {sel.board ? (
                isHere ? (
                  <QuestBoard map={map} world={w} disabled={off || !!fight} onQuest={(t) => act("quest", t)} locationTags={st.locationTags} />
                ) : (
                  <div className="text-xs text-amber-800">📋 Hier hängt ein Anschlagbrett.</div>
                )
              ) : null}
              {sel.shop !== "none" && !isHere ? <div className="text-xs text-amber-800">🛒 Hier gibt es einen Händler.</div> : null}
              {isHere ? (
                <AdventureShop
                  map={map}
                  world={w}
                  skills={heroSkills}
                  disabled={off || !!fight}
                  onBuy={(k) => act("buy", k)}
                  onLearn={(k) => act("learn", k)}
                  onRelic={() => act("relic")}
                />
              ) : null}
              {/* 🔮 angekündigter Gegner-Zauber */}
              {isHere && enemy && !fight && w.encounter?.spell
                ? (() => {
                    const sp = spellDef(w.encounter?.spell);
                    const ward = gearDef(w.equip.amulet)?.effect === "ward";
                    return sp ? (
                      <div className="rounded-lg border border-purple-200 bg-purple-50 px-2 py-1.5 text-sm text-purple-900">
                        🔮 <b>{enemy.enemy.name}</b> murmelt einen Zauber … <b>{sp.icon} {sp.name}!</b>{" "}
                        <span className="text-xs">{ward ? "🧿 Dein Bannring wehrt ihn ab." : sp.hint}</span>
                      </div>
                    ) : null;
                  })()
                : null}
              {fight?.pathEnemy && fight.placeId === sel.id ? (
                // 🛤️ laufender Kampf UNTERWEGS (nicht der Gegner dieses Orts) – deutlich trennen
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900">
                  🛤️ <b>Läuft gerade: Kampf unterwegs</b> gegen {fight.pathEnemy.icon} {fight.pathEnemy.name} ({advStyleDef(fight.style).icon}{" "}
                  {advStyleDef(fight.style).label}) – das ist nicht der Gegner dieses Orts. Die Gegner hier kommen erst danach.
                </div>
              ) : null}
              {sel.random && !enemiesOf(sel, w).length ? (
                <div className="text-xs text-neutral-600">🎲 Hier lauern jedes Mal andere Gegner ({sel.random.count}, Elo {sel.random.eloMin}–{sel.random.eloMax}).</div>
              ) : null}
              {enemiesOf(sel, w).length ? (
                <div className="space-y-1">
                  <div className="text-xs text-neutral-600">
                    {fight && fight.placeId === sel.id && !fight.pathEnemy && fight.style !== sel.style ? (
                      // ⚔️ laufender Kampf hat eine andere Spielweise (z. B. ⏱️ Time-Attack) → die echte zeigen
                      <>
                        <b>
                          {advStyleDef(fight.style).icon} {advStyleDef(fight.style).label}
                        </b>{" "}
                        (dieser Kampf){fight.task ? " · Aufgabe gegen die Uhr" : ""}
                      </>
                    ) : (
                      <>
                        {advStyleDef(sel.style).icon} {advStyleDef(sel.style).label}
                        {sel.style === "rotation" && sel.playMinutes ? ` · ⏱️ ${sel.playMinutes} min` : ""}
                        {sel.style === "timeplay" ? " · Aufgabe gegen die Uhr" : ""}
                      </>
                    )}
                  </div>
                  {sel.together && enemiesOf(sel, w).length > 1 ? (
                    <div className="text-xs font-semibold text-red-700">⚔️ Alle gleichzeitig – ein Matchplay-Match, du musst vor allen liegen.</div>
                  ) : null}
                  {sel.random ? <div className="text-[11px] text-neutral-500">🎲 Zufallsort – beim nächsten Besuch warten andere Gegner.</div> : null}
                  {enemiesOf(sel, w).map((e, i) => {
                    const doneCount =
                      sel.repeat === "once" && w.cleared.includes(sel.id) ? enemiesOf(sel, w).length : w.defeated[sel.id] ?? 0;
                    const done = i < doneCount;
                    const k = kindOf(e.kind);
                    return (
                      <div key={i} className={"flex items-center gap-2 text-sm " + (done ? "text-neutral-400 line-through" : "")}>
                        <span className="text-lg">{e.icon}</span>
                        <span className="font-semibold">{e.name}</span>
                        <span className="text-xs text-neutral-500">
                          {k?.icon} {k?.label} · Elo {e.elo}
                          {e.element ? ` · ${elementDef(e.element)?.icon} ${elementDef(e.element)?.name}` : ""}
                          {e.bossPct ? ` · 👑 Boss +${e.bossPct} %` : ""}
                        </span>
                      </div>
                    );
                  })}
                  {sel.repeat === "respawn" ? <div className="text-[11px] text-neutral-500">🐀 kommt bei jedem Besuch wieder</div> : null}
                  {sel.rewardGold || sel.rewardXp || sel.rewardItem ? (
                    <div className="text-xs text-amber-800">
                      Belohnung: {sel.rewardGold ? `💰 ${sel.rewardGold}` : ""}
                      {sel.rewardXp ? ` · ⭐ ${sel.rewardXp} je Sieg` : ""}
                      {sel.rewardItem ? ` · ${advItem(sel.rewardItem)?.icon ?? "🎁"} ${advItem(sel.rewardItem)?.name ?? sel.rewardItem}` : ""}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Aktionen */}
              <div className="flex flex-wrap gap-2 pt-1">
                {isHere && enemy && !fight && !sel.challenge ? (
                  <button
                    type="button"
                    disabled={off}
                    onClick={() => act("fight")}
                    className="rounded-xl bg-red-600 px-3 py-2 text-sm font-bold text-white shadow hover:bg-red-700 disabled:opacity-40"
                  >
                    ⚔️ Kämpfen gegen {enemy.enemy.name}
                  </button>
                ) : null}
                {isHere && enemy && !fight && (w.prep.length || w.castPrep.length) ? (
                  <span className="self-center text-xs text-emerald-700">
                    bereit: {[...w.castPrep.map((k) => `📜 ${heroSpellDef(k)?.name ?? k}`), ...w.prep.map((k) => `🧪 ${potionDef(k)?.name ?? k}`)].join(", ")}
                  </span>
                ) : null}
                {isHere && (sel.rooms || sel.magic) && !w.cleared.includes(sel.id) && !w.insideAt && !fight ? (
                  <button
                    type="button"
                    disabled={off}
                    onClick={() => act("enterRooms")}
                    className={
                      "rounded-xl px-3 py-2 text-sm font-bold text-white shadow disabled:opacity-40 " + (sel.magic ? "bg-violet-700 hover:bg-violet-800" : "bg-stone-700")
                    }
                  >
                    {sel.magic ? (sel.rooms ? "🌀 Weiter auf dem Zauberpfad" : "🌀 Zauberpfad betreten") : "🏰 Ortskarte betreten"}
                  </button>
                ) : null}
                {isHere && !fight && !w.travel && !w.insideAt && hasPortal(map, sel.id) && placeById(map, map.start) ? (
                  <button
                    type="button"
                    disabled={off || trapped}
                    onClick={() => {
                      if (confirm(`🌀 Heimweh-Portal: sofort zurück nach ${placeById(map, map.start)?.name}?`)) act("portal");
                    }}
                    className="rounded-xl bg-violet-600 px-3 py-2 text-sm font-bold text-white shadow hover:bg-violet-700 disabled:opacity-40"
                    title={trapped ? "Kein Rückzug – erst alle Gegner besiegen" : "Gratis zurück ins Heimatdorf"}
                  >
                    🌀 Heim nach {placeById(map, map.start)?.name}
                  </button>
                ) : null}
                {isHere && sel.healHearts > 0 && !fight ? (
                  <button
                    type="button"
                    disabled={off || !partyNeedsHearts(w) || w.gold < sel.healCost}
                    onClick={() => act("heal")}
                    className="rounded-xl bg-rose-100 px-3 py-2 text-sm font-semibold text-rose-800 hover:bg-rose-200 disabled:opacity-40"
                  >
                    ❤️ Rasten{sel.healCost ? ` (${sel.healCost} Gold)` : ""}
                  </button>
                ) : null}
                {!isHere && isNeighbor && !fight && !trapped ? (
                  <button
                    type="button"
                    disabled={off || !gate.ok}
                    onClick={() => moveTo(sel.id)}
                    className="rounded-xl bg-indigo-600 px-3 py-2 text-sm font-bold text-white shadow hover:bg-indigo-700 disabled:opacity-40"
                  >
                    ➡️ Hinziehen
                  </button>
                ) : null}
                {!isHere && isNeighbor && !fight && trapped && w.visited.includes(sel.id) ? (
                  <button
                    type="button"
                    disabled={off || !w.potions.includes("fluchttrank")}
                    onClick={() => {
                      if (confirm("🏃 Mit dem Fluchttrank fliehen? Der Trank ist danach weg."))
                        act("move", sel.id, false, { flee: true }).then((ok) => ok && setSelected(null));
                    }}
                    className="rounded-xl bg-amber-600 px-3 py-2 text-sm font-bold text-white shadow disabled:opacity-40"
                    title={w.potions.includes("fluchttrank") ? "Fluchttrank trinken und fliehen" : "Du hast keinen Fluchttrank"}
                  >
                    🏃 Fliehen {w.potions.includes("fluchttrank") ? "" : "(kein Fluchttrank)"}
                  </button>
                ) : null}
                {!isHere && trapped ? (
                  <div className="w-full text-xs font-semibold text-red-700">🚪 Kein Rückzug – erst alle Gegner hier besiegen.</div>
                ) : null}
                {!isHere && !isNeighbor ? <div className="text-xs text-neutral-500">Von {here?.name ?? "hier"} führt kein direkter Weg dorthin.</div> : null}
              </div>
              {!isHere && isNeighbor ? (() => {
                const q = pathBetween(map, w.place, sel.id);
                return q ? <div className="text-[11px] text-neutral-500">{DANGER_LABEL[q.danger]}</div> : null;
              })() : null}
            </>
          ) : null}
            </>
          );
          const winTitle =
            w.travel && !fight
              ? "🛤️ Unterwegs"
              : sel && selVis === "fog"
                ? "❔ Unbekannter Ort"
                : sel
                  ? `${sel.icon} ${sel.name}`
                  : "📍 Ort";
          return (
            <FloatingWindow
              storageKey="pb_advPlaceWin"
              title={winTitle}
              restoreLabel="📍 Ort"
              hidden={!!insidePlace}
              fallback={<div className="space-y-2 rounded-xl border bg-white p-3">{placeInfo}</div>}
            >
              <div className="space-y-2">{placeInfo}</div>
            </FloatingWindow>
          );
        })()}
      </div>

      {/* Tagebuch */}
      <div className="flex flex-wrap items-start gap-3">
        {/* 📖 Die Geschichte erzählt der Ticker – hier zum Nachlesen in Ruhe (breit), zugeklappt */}
        <details className="min-w-0 flex-1 rounded-xl border border-amber-200 bg-amber-50/60">
          <summary className="cursor-pointer select-none px-3 py-2 text-sm font-semibold text-amber-900">
            📖 Ganze Geschichte nachlesen <span className="font-normal text-amber-700">({st.log.length} Einträge)</span>
          </summary>
          <div className="max-h-[28rem] space-y-2 overflow-y-auto px-3 pb-3">
            {(() => {
              // 🗺️ erster Besuch eines Orts → "Neuer Ort: …" (wie im Ticker)
              const seenPlaces = new Set<string>();
              const firstVisit = new Set<number>();
              st.log.forEach((l, i) => {
                const m = /^(?:Mit dem Fluchttrank entkommen – )?(.+) erreicht\.$/.exec(l.text);
                if (m && !seenPlaces.has(m[1])) {
                  seenPlaces.add(m[1]);
                  firstVisit.add(i);
                }
              });
              return st.log
              .map((l, idx) => ({ l, idx }))
              .reverse()
              .map(({ l, idx }, i) => {
                const n0 = narrate(l, run.hero?.name ?? "");
                const n = firstVisit.has(idx) ? { ...n0, title: `Neuer Ort: ${n0.title}` } : n0;
                return (
                  <div key={`${l.at}-${i}`} className={"flex gap-2 " + (n.big ? "rounded-lg bg-white/80 p-1.5" : "")}>
                    <span className="text-base leading-6">{l.icon}</span>
                    <span className="min-w-0 flex-1">
                      {n.title ? <span className="block text-[13.4px] font-semibold text-neutral-800">{n.title}</span> : null}
                      <span className="block font-serif text-[15px] italic leading-snug text-neutral-800">{n.story}</span>
                    </span>
                  </div>
                );
              });
            })()}
          </div>
        </details>
        {/* 🧪 nur im Testmodus (Admin → Abenteuer): Schrittzähler + ⏪ Zurück */}
        {!finished && undoOn ? (
          <div className="flex items-center gap-1">
            <span
              className="rounded-lg bg-neutral-100 px-2 py-2 text-xs font-semibold tabular-nums text-neutral-600"
              title="Schrittzähler: jedes Ereignis +1, ⏪ Zurück −1"
            >
              Schritt {st.step}
            </span>
            <button
              type="button"
              disabled={busy || walking || (!fight && !st.history.length)}
              onClick={() => {
                const last = st.history[st.history.length - 1];
                const what = fight
                  ? `Den laufenden Kampf gegen ${fight.enemyName} abbrechen?

Die Runde wird gelöscht (auch schon eingetragene Scores).`
                  : last?.kind === "fight"
                    ? `Schritt ${st.step} zurücknehmen (Kampf)?

Die Kampf-Runde mit allen Scores wird gelöscht, Gold/Herzen/Erfahrung wie vorher – als ob es nie passiert wäre.`
                    : `Schritt ${st.step} zurücknehmen?`;
                if (confirm("⏪ " + what)) act("undo");
              }}
              className="rounded-xl bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-200 disabled:opacity-40"
              title="Einen Schritt zurück (zum Testen)"
            >
              ⏪ Zurück
            </button>
          </div>
        ) : null}
        {/* 🌙 "Abend beenden" entfernt (Nutzer 2026-11-29): der Stand bleibt einfach stehen, nur Game Over führt zum Speicherpunkt */}
      </div>
    </div>
  );
}
