"use client";

// 🔮 Tippspiel Stufe 2 – 🏆 Finale am Handy (Teil des Reiters "Tippen", components/PhoneTips.tsx)
//   🥇 Plätze 1–3 im Finale (A-Feld) · ⚔️ jedes Finale-Duell / K.-o.-Match · 👑 Super-Finale-Blöcke B, C …
// Chancen, Tippschluss und Früh-Bonus kommen vom Server (lib/tipsFinaleServer.ts) – das Handy zeigt nur "X Pkt".
// Spiele: tippbar ab Anlegen; ⏱️ Tipp-Uhr ab Flipperwahl (3 Min voll, dann in 10 Min auf 10 %, danach zu),
// 💎 Balken + Countdown wie in der Vorrunde (zählt am Handy jede Sekunde mit, Server rechnet beim Tippen nach).

import { useEffect, useMemo, useState } from "react";
import type { FinalePlaceQuestion, FinaleTipQuestion, FinaleTipState } from "@/lib/tipsFinaleServer";
import {
  FINALE_CLOCK_DROP_SEC,
  FINALE_CLOCK_FULL_SEC,
  TIP_CHANGE_PENALTY,
  finaleClockTurn,
  tipAfterChanges,
  tipBonus,
  tipPoints,
  type TipKind,
  type TipResult,
  type TipRow,
} from "@/lib/tips";

type MyTip = TipRow & { created_at?: string | null };

const PLACE_KINDS: { kind: TipKind; label: string; medal: string }[] = [
  { kind: "final_place1", label: "Platz 1", medal: "🥇" },
  { kind: "final_place2", label: "Platz 2", medal: "🥈" },
  { kind: "final_place3", label: "Platz 3", medal: "🥉" },
];
const NO_CHANCES = { place: {}, round: {} };
/** Ende der Tipp-Uhr in Sekunden ab Flipperwahl (total_turns = sinkende Sekunden: 10 Min, Best of 17 Min) */
const clockEndSec = (q: FinaleTipQuestion) => FINALE_CLOCK_FULL_SEC + (q.totalTurns || FINALE_CLOCK_DROP_SEC);
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.max(0, sec % 60)).padStart(2, "0")}`;

export default function PhoneFinaleTips({
  finale,
  myTips,
  myResults,
  meId,
  busy,
  nameOf,
  machineNameOf,
  onSend,
}: {
  finale: FinaleTipState;
  myTips: readonly MyTip[];
  /** eigene gewertete Tipps (tipStandings) – Punkte inkl. Abzug, ✅/❌ */
  myResults: readonly TipResult[];
  meId: string;
  busy: boolean;
  nameOf: (id: string) => string;
  machineNameOf: (id: string | null) => string | null;
  onSend: (kind: TipKind, target: string, ref?: string) => Promise<void>;
}) {
  const [pick, setPick] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);

  // ⏱️ Tipp-Uhr live: Handy-Uhr an Server-Uhr angleichen (bei jedem Laden), jede Sekunde neu zeichnen –
  //    nur solange bei einem offenen Spiel die Uhr läuft (keine Abfragen, nur Anzeige)
  const skew = useMemo(() => (Number.isFinite(finale.now) ? finale.now - Date.now() : 0), [finale]);
  const [, setTick] = useState(0);
  const nowSrv = Date.now() + skew;
  const ticking = finale.questions.some((q) => q.open && q.clockAt != null && nowSrv - q.clockAt < clockEndSec(q) * 1000 + 1000);
  useEffect(() => {
    if (!ticking) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [ticking]);
  /** Stand der Tipp-Uhr jetzt (offene Spiele live, sonst wie vom Server); open = jetzt tippbar (nach 13 Min sofort zu) */
  const clockOf = (q: FinaleTipQuestion) => {
    const c =
      q.open && q.clockAt != null
        ? finaleClockTurn(q.clockAt, nowSrv, q.totalTurns)
        : { beforeTurn: q.beforeTurn, totalTurns: q.totalTurns, timeUp: q.timeUp };
    return { ...c, open: q.open && !c.timeUp };
  };

  /** 💎 Tipp-Wert-Balken (wie in der Vorrunde) */
  const valueBar = (label: string, v: number, info?: string | null) => (
    <div className="mt-1.5">
      <div className="flex justify-between text-[11px] font-semibold text-neutral-600">
        <span>{label}</span>
        <span className="tabular-nums">{Math.round(v * 100)} %</span>
      </div>
      <div className="mt-0.5 h-2 overflow-hidden rounded-full bg-neutral-100">
        <div className="h-full rounded-full bg-violet-500 transition-all duration-1000" style={{ width: `${Math.round(v * 100)}%` }} />
      </div>
      {info ? <div className="mt-0.5 text-[11px] tabular-nums text-violet-700">{info}</div> : null}
    </div>
  );

  const keyOf = (kind: TipKind, ref?: string | null) => `${kind}|${ref ?? ""}`;
  const rowsFor = (kind: TipKind, ref?: string | null) =>
    myTips.filter((x) => x.kind === kind && (ref == null || String(x.ref ?? "") === String(ref)));
  const mineFor = (kind: TipKind, ref?: string | null) => {
    const l = rowsFor(kind, ref);
    return l.length ? l[l.length - 1] : null;
  };
  const resultFor = (kind: TipKind, ref?: string | null) =>
    myResults.find((x) => x.kind === kind && (ref == null || String(x.ref ?? "") === String(ref)));
  const hitIcon = (hit: boolean | null | undefined) => (hit === true ? "✅" : hit === false ? "❌" : "");

  // Auswahl: alle Kandidaten mit "jetzt X Punkte" (Chance vom Server, Früh-Bonus, Änderungs-Abzug)
  const pickList = (
    kind: TipKind,
    candidates: readonly string[],
    chances: Record<string, number>,
    beforeTurn: number,
    totalTurns: number,
    ref?: string
  ) => {
    const current = mineFor(kind, ref);
    const saved = resultFor(kind, ref);
    const prevChanges = saved?.changes ?? 0;
    const list = candidates
      .map((id) => {
        const same = !!current && String(current.target_player_id) === id;
        const chance = chances[id] ?? 1 / Math.max(1, candidates.length);
        const base = tipPoints(
          { kind, player_id: meId, target_player_id: id, before_turn: beforeTurn, total_turns: totalTurns, chance },
          NO_CHANCES,
          candidates.length
        );
        const change = !!current && !same && Number(current.before_turn) !== beforeTurn;
        const nChanges = prevChanges + (change ? 1 : 0);
        const switching = !!current && !same;
        return {
          id,
          same,
          change,
          // Rechnung sichtbar machen: Grundwert − Abzug, und was der jetzige Tipp wert ist
          base,
          ded: switching ? TIP_CHANGE_PENALTY * nChanges : 0,
          replaces: switching && saved ? saved.points : null,
          pct: Math.round((same && saved ? saved.chance : chance) * 100),
          pts: same && saved ? saved.points : tipAfterChanges(base, nChanges),
        };
      })
      .sort((a, b) => a.pts - b.pts);
    return (
      <div className="mt-2 divide-y divide-neutral-100 overflow-hidden rounded-xl border border-neutral-200">
        {list.map((x) => (
          <button
            key={x.id}
            type="button"
            disabled={busy || x.same}
            onClick={async () => {
              await onSend(kind, x.id, ref);
              setPick(null);
            }}
            className={
              "flex w-full items-center justify-between px-3 py-2.5 text-left text-sm active:bg-violet-50 " +
              (x.same ? "bg-violet-50 font-bold" : "bg-white")
            }
          >
            <span className="truncate">
              {nameOf(x.id)}
              {x.id === meId ? <span className="ml-1 text-xs text-neutral-400">(du)</span> : null}
            </span>
            <span className="shrink-0 text-right font-black tabular-nums text-violet-700">
              {x.pts} Pkt
              <span className="block text-[10px] font-semibold text-neutral-400">{x.pct} % Chance</span>
              {x.same ? <span className="block text-[10px] font-semibold text-neutral-400">dein Tipp</span> : null}
              {x.ded > 0 ? (
                <span className="block text-[10px] font-semibold text-rose-500">
                  {x.base} Pkt − {x.ded} für Änderung
                </span>
              ) : null}
              {x.replaces != null ? (
                <span className="block text-[10px] font-semibold text-amber-600">⚠️ statt deiner {x.replaces} Pkt jetzt</span>
              ) : null}
            </span>
          </button>
        ))}
        <button type="button" onClick={() => setPick(null)} className="w-full bg-neutral-50 py-2 text-xs text-neutral-500">
          Abbrechen
        </button>
      </div>
    );
  };

  const tipButton = (k: string, mine: boolean) => (
    <button
      type="button"
      onClick={() => setPick(pick === k ? null : k)}
      className="shrink-0 rounded-lg bg-violet-100 px-2.5 py-1 text-xs font-bold text-violet-700"
    >
      {mine ? "ändern" : "tippen"}
    </button>
  );

  // 🥇 Plätze: je Platz das Feld, in dem er ausgespielt wird (A-Feld = erste Plätze, B-Feld = die nächsten …)
  const placeStatusOf = (pl: FinalePlaceQuestion) =>
    finale.finished
      ? { text: "ausgewertet", cls: "text-neutral-400" }
      : pl.open
      ? { text: `Tippen möglich · ${pl.done} von ${pl.all || "?"} ${pl.unit} gespielt`, cls: "text-neutral-500" }
      : { text: "🔒 Tipps geschlossen", cls: "font-semibold text-neutral-500" };
  const multiField = new Set(finale.places.map((p) => p.field)).size > 1;
  const headStatus = finale.places[0] ? placeStatusOf(finale.places[0]) : null;

  // Spiele: offene + laufende zuerst, fertige (nur mit eigenem Tipp) auf Wunsch
  const active = finale.questions.filter((q) => !q.closed);
  const done = finale.questions.filter((q) => q.closed);
  const doneMine = done.filter((q) => mineFor(q.kind, q.ref));

  const questionRow = (q: FinaleTipQuestion) => {
    const mine = mineFor(q.kind, q.ref);
    const res = resultFor(q.kind, q.ref);
    const k = keyOf(q.kind, q.ref);
    const machine = machineNameOf(q.machineId);
    const who = q.kind === "final_block" ? q.players.map(nameOf).join(" · ") : `${nameOf(q.players[0])} vs ${nameOf(q.players[1])}`;
    const c = clockOf(q);
    let status: string;
    // ⏱️ Tipp-Uhr: bis zur Flipperwahl + 3 Min voller Bonus, dann in 10 Min auf 10 %
    if (q.closed) status = q.void ? "kampflos – zählt nicht" : q.winner ? `Sieger: ${nameOf(q.winner)}` : "🔒 Tipp geschlossen";
    else if (q.scored) status = "✍️ Erstes Ergebnis eingetragen · 🔒 Tipp geschlossen";
    else if (c.timeUp) status = `🎰 Läuft${machine ? ` an ${machine}` : ""} · 🔒 Tippzeit abgelaufen`;
    else if (!c.open) status = "🔒 Tippen gerade nicht möglich";
    else
      // kein Flipper: vor dem 1. Spiel (Uhr läuft noch nicht) bzw. zwischen zwei Spielen einer Serie
      status = q.machineId
        ? `🎰 Läuft${machine ? ` an ${machine}` : ""}`
        : q.clockAt == null && c.beforeTurn <= 1
        ? "🎰 Noch kein Flipper gewählt"
        : "🎰 Nächster Flipper noch nicht gewählt";
    let clockInfo: string | null = null;
    if (c.open) {
      if (q.clockAt == null) clockInfo = c.beforeTurn <= 1 ? "⏱️ Die Uhr startet, sobald der Flipper gewählt ist" : null;
      else {
        const secs = Math.max(0, Math.floor((nowSrv - q.clockAt) / 1000));
        clockInfo =
          secs < FINALE_CLOCK_FULL_SEC
            ? `⏱️ Volle Punkte noch ${mmss(FINALE_CLOCK_FULL_SEC - secs)}`
            : secs < clockEndSec(q)
            ? `⏱️ Punkte sinken – Tipp schließt in ${mmss(clockEndSec(q) - secs)}`
            : null;
      }
    }
    return (
      <div key={q.ref} className="border-t border-neutral-100 py-2 first:border-t-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 text-sm">
            <div className="truncate font-semibold">{who}</div>
            <div className="text-xs text-neutral-500">
              {finale.questions.some((x) => x.field !== q.field) ? `${q.field}-Feld · ` : ""}
              {q.label} · {status}
            </div>
            {mine ? (
              <div className="text-xs text-neutral-500">
                Dein Tipp: <span className="font-bold text-neutral-700">{nameOf(mine.target_player_id)}</span> ({res?.points ?? 0} Pkt){" "}
                {hitIcon(res?.hit)}
              </div>
            ) : null}
          </div>
          {c.open ? tipButton(k, !!mine) : null}
        </div>
        {c.open ? valueBar("💎 Tipp-Wert jetzt", tipBonus(q.kind, c.beforeTurn, c.totalTurns), clockInfo) : null}
        {pick === k && c.open ? pickList(q.kind, q.players, q.chances, c.beforeTurn, c.totalTurns, q.ref) : null}
      </div>
    );
  };

  return (
    <>
      {/* ⚔️ Finale-Spiele */}
      {finale.questions.length ? (
        <Card>
          <div className="text-sm font-black">
            {finale.stageKind === "race" ? "👑 Super-Finale – wer gewinnt den Block?" : "⚔️ Finale-Spiele – wer gewinnt?"}
          </div>
          {active.length === 0 ? <div className="mt-1 text-sm text-neutral-400">Gerade nichts zu tippen.</div> : null}
          {active.map(questionRow)}
          {doneMine.length ? (
            <>
              <button type="button" onClick={() => setShowDone((v) => !v)} className="mt-1 text-xs font-semibold text-violet-700">
                {showDone ? "▲ fertige ausblenden" : `▼ ${doneMine.length} fertige mit deinem Tipp`}
              </button>
              {showDone ? doneMine.map(questionRow) : null}
            </>
          ) : null}
        </Card>
      ) : null}
      {/* 🥇 Plätze 1–3 im Finale */}
      <Card>
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <div className="text-sm font-black">🏆 Finale – Plätze 1–3</div>
          {headStatus && !multiField ? <div className={"text-right text-[11px] " + headStatus.cls}>{headStatus.text}</div> : null}
        </div>
        {PLACE_KINDS.map((p) => {
          const pl = finale.places.find((x) => x.kind === p.kind);
          if (!pl) return null; // diesen Platz gibt es nicht (z. B. nur 2 Finalisten)
          const ps = placeStatusOf(pl);
          const mine = mineFor(p.kind);
          const res = resultFor(p.kind);
          const k = keyOf(p.kind);
          return (
            <div key={p.kind} className="border-t border-neutral-100 py-2 first:border-t-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm">
                  {p.medal} <span className="font-semibold">{p.label}:</span>{" "}
                  {mine ? (
                    <>
                      <span className="font-bold">{nameOf(mine.target_player_id)}</span>{" "}
                      <span className="text-xs text-neutral-500">({res?.points ?? 0} Pkt)</span> {hitIcon(res?.hit)}
                    </>
                  ) : (
                    <span className="text-neutral-400">noch kein Tipp</span>
                  )}
                </span>
                {pl.open ? tipButton(k, !!mine) : null}
              </div>
              {multiField ? (
                <div className={"text-[11px] " + ps.cls}>
                  {pl.field}-Feld
                  {pl.field !== finale.places[0]?.field ? ` (Sieger dort wird ${p.label})` : ""} · {ps.text}
                </div>
              ) : null}
              {pick === k && pl.open ? pickList(p.kind, pl.candidates, pl.chances, pl.beforeTurn, pl.totalTurns) : null}
            </div>
          );
        })}
        {/* 💎 Tipp-Wert je Feld (sinkt mit den gespielten Spielen dort) */}
        {[...new Map(finale.places.filter((pl) => pl.open).map((pl) => [pl.field, pl])).values()].map((pl) =>
          <div key={pl.field} className="mt-1 border-t border-neutral-100 pt-1">
            {valueBar(
              multiField ? `💎 Tipp-Wert jetzt · ${pl.field}-Feld` : "💎 Tipp-Wert jetzt",
              tipBonus(pl.kind, pl.beforeTurn, pl.totalTurns)
            )}
          </div>
        )}
      </Card>

    </>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl bg-white p-3 shadow-sm">{children}</div>;
}
