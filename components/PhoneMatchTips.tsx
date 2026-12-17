"use client";

// 🔮 Tippspiel Stufe 2b – ⚔️ Match-Tipps am Handy (Matchplay, Swiss, Jeder gegen jeden, Elimination, Timeplay, DYP).
// Teil des Reiters "Tippen" (components/PhoneTips.tsx). Je laufendem Match: wer gewinnt (DYP: welches Team)?
//   ⏱️ Tipp-Uhr ab Anlegen der Runde: 3 Min volle Punkte, dann in 10 Min auf 10 %, danach zu;
//   zu auch, sobald im Match ein Score/Platz eingetragen ist (Server: lib/tipsMatchServer.ts).
//   💎 Balken + Countdown wie im Finale; Chance = Siegchance wie bei „Mein Match“ (rechnet PhoneTips).

import { useEffect, useMemo, useState } from "react";
import type { MatchTipQuestion, MatchTipState } from "@/lib/tipsMatchServer";
import {
  FINALE_CLOCK_DROP_SEC,
  FINALE_CLOCK_FULL_SEC,
  TIP_CHANGE_PENALTY,
  finaleClockTurn,
  tipAfterChanges,
  tipBonus,
  tipPoints,
  type TipResult,
  type TipRow,
} from "@/lib/tips";

type MyTip = TipRow & { created_at?: string | null };

const CLOCK_END_SEC = FINALE_CLOCK_FULL_SEC + FINALE_CLOCK_DROP_SEC;
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.max(0, sec % 60)).padStart(2, "0")}`;

export default function PhoneMatchTips({
  mt,
  chances,
  myTips,
  myResults,
  meId,
  busy,
  ready,
  skew,
  nameOf,
  machineNameOf,
  onSend,
}: {
  mt: MatchTipState;
  /** matchId → playerId → Chance (DYP: beide Team-Spieler mit dem Team-Anteil) */
  chances: Record<string, Record<string, number>>;
  myTips: readonly MyTip[];
  myResults: readonly TipResult[];
  meId: string;
  busy: boolean;
  /** Chancen fertig geladen (Bilanz, Duelle) – vorher kein Tippen */
  ready: boolean;
  /** Server-Uhr − Handy-Uhr (ms) */
  skew: number;
  nameOf: (id: string) => string;
  machineNameOf: (id: string | null) => string | null;
  onSend: (target: string, matchId: string) => Promise<void>;
}) {
  const [pick, setPick] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);

  // ⏱️ Tipp-Uhr live (jede Sekunde neu zeichnen, solange bei einem offenen Match die Uhr läuft – keine Abfragen)
  const [, setTick] = useState(0);
  const nowSrv = Date.now() + skew;
  const ticking = mt.questions.some((q) => q.open && q.clockAt != null && nowSrv - q.clockAt < CLOCK_END_SEC * 1000 + 1000);
  useEffect(() => {
    if (!ticking) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [ticking]);
  const clockOf = (q: MatchTipQuestion) => {
    const c =
      q.open && q.clockAt != null
        ? finaleClockTurn(q.clockAt, nowSrv)
        : { beforeTurn: q.beforeTurn, totalTurns: q.totalTurns, timeUp: q.timeUp };
    return { ...c, open: q.open && !c.timeUp };
  };

  const mineFor = (mid: string) => {
    const l = myTips.filter((x) => x.kind === "match_winner" && String(x.match_id) === mid);
    return l.length ? l[l.length - 1] : null;
  };
  const resultFor = (mid: string) => myResults.find((x) => x.kind === "match_winner" && String(x.match_id) === mid);
  const hitIcon = (hit: boolean | null | undefined) => (hit === true ? "✅" : hit === false ? "❌" : "");
  const sideName = (side: readonly string[]) => side.map(nameOf).join(" & ");
  const sideOf = (q: MatchTipQuestion, id: string) => q.sides.find((s) => s.includes(id)) ?? [id];

  // laufende Matches (noch nicht fertig) – fertige nur mit eigenem Tipp, auf Wunsch
  const active = useMemo(() => mt.questions.filter((q) => !q.closed), [mt.questions]);
  const doneMine = mt.questions.filter((q) => q.closed && mineFor(q.match_id));

  /** 💎 Tipp-Wert-Balken (wie in der Vorrunde/im Finale) */
  const valueBar = (v: number, info?: string | null) => (
    <div className="mt-1.5">
      <div className="flex justify-between text-[11px] font-semibold text-neutral-600">
        <span>💎 Tipp-Wert jetzt</span>
        <span className="tabular-nums">{Math.round(v * 100)} %</span>
      </div>
      <div className="mt-0.5 h-2 overflow-hidden rounded-full bg-neutral-100">
        <div className="h-full rounded-full bg-violet-500 transition-all duration-1000" style={{ width: `${Math.round(v * 100)}%` }} />
      </div>
      {info ? <div className="mt-0.5 text-[11px] tabular-nums text-violet-700">{info}</div> : null}
    </div>
  );

  // Auswahl: je Partei (Spieler bzw. Team) "jetzt X Punkte"
  const pickList = (q: MatchTipQuestion, beforeTurn: number, totalTurns: number) => {
    const current = mineFor(q.match_id);
    const saved = resultFor(q.match_id);
    const prevChanges = saved?.changes ?? 0;
    const ch = chances[q.match_id] ?? {};
    const parties = q.sides.map((side, i) => ({ side, id: q.pick[i] })).filter((x): x is { side: string[]; id: string } => !!x.id);
    const list = parties
      .map(({ side, id }) => {
        const same = !!current && side.includes(String(current.target_player_id));
        const chance = ch[id] ?? 1 / Math.max(1, parties.length);
        const base = tipPoints(
          { kind: "match_winner", player_id: meId, target_player_id: id, match_id: q.match_id, before_turn: beforeTurn, total_turns: totalTurns, chance },
          { place: {}, round: {} },
          parties.length
        );
        const change = !!current && !same && Number(current.before_turn) !== beforeTurn;
        const nChanges = prevChanges + (change ? 1 : 0);
        const switching = !!current && !same;
        return {
          id,
          side,
          same,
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
              await onSend(x.id, q.match_id);
              setPick(null);
            }}
            className={
              "flex w-full items-center justify-between px-3 py-2.5 text-left text-sm active:bg-violet-50 " +
              (x.same ? "bg-violet-50 font-bold" : "bg-white")
            }
          >
            <span className="truncate">
              {sideName(x.side)}
              {x.side.includes(meId) ? <span className="ml-1 text-xs text-neutral-400">(du)</span> : null}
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

  const row = (q: MatchTipQuestion) => {
    const mine = mineFor(q.match_id);
    const res = resultFor(q.match_id);
    const c = clockOf(q);
    const machine = machineNameOf(q.machineId);
    const who = q.sides.map(sideName).join(" vs ");
    let status: string;
    if (q.closed) status = q.winners?.length ? `Sieger: ${sideName(sideOf(q, q.winners[0]))}` : "fertig";
    else if (q.scored) status = "✍️ Ergebnis wird eingetragen · 🔒 Tipp geschlossen";
    else if (c.timeUp) status = `🎰 Läuft${machine ? ` an ${machine}` : ""} · 🔒 Tippzeit abgelaufen`;
    else status = machine ? `🎰 ${machine}` : "🎰 Flipper noch offen";
    let clockInfo: string | null = null;
    if (c.open && q.clockAt != null) {
      const secs = Math.max(0, Math.floor((nowSrv - q.clockAt) / 1000));
      clockInfo =
        secs < FINALE_CLOCK_FULL_SEC
          ? `⏱️ Volle Punkte noch ${mmss(FINALE_CLOCK_FULL_SEC - secs)}`
          : secs < CLOCK_END_SEC
          ? `⏱️ Punkte sinken – Tipp schließt in ${mmss(CLOCK_END_SEC - secs)}`
          : null;
    }
    return (
      <div key={q.match_id} className="border-t border-neutral-100 py-2 first:border-t-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 text-sm">
            <div className="font-semibold">{who}</div>
            <div className="text-xs text-neutral-500">{status}</div>
            {mine ? (
              <div className="text-xs text-neutral-500">
                Dein Tipp: <span className="font-bold text-neutral-700">{sideName(sideOf(q, String(mine.target_player_id)))}</span> (
                {res?.points ?? 0} Pkt) {hitIcon(res?.hit)}
              </div>
            ) : null}
          </div>
          {c.open ? (
            <button
              type="button"
              disabled={!ready}
              onClick={() => setPick(pick === q.match_id ? null : q.match_id)}
              className={"shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold " + (ready ? "bg-violet-100 text-violet-700" : "bg-neutral-100 text-neutral-400")}
            >
              {!ready ? "Lade …" : mine ? "ändern" : "tippen"}
            </button>
          ) : null}
        </div>
        {c.open ? valueBar(tipBonus("match_winner", c.beforeTurn, c.totalTurns), clockInfo) : null}
        {pick === q.match_id && c.open && ready ? pickList(q, c.beforeTurn, c.totalTurns) : null}
      </div>
    );
  };

  // nach Runden gruppiert (neueste zuerst)
  const roundsActive = Array.from(new Set(active.map((q) => q.roundNo))).sort((a, b) => b - a);

  return (
    <Card>
      <div className="text-sm font-black">⚔️ Matches – wer gewinnt?</div>
      {active.length === 0 ? <div className="mt-1 text-sm text-neutral-400">Gerade läuft kein Match.</div> : null}
      {roundsActive.map((no) => (
        <div key={no}>
          {roundsActive.length > 1 || no > 0 ? (
            <div className="mt-2 text-[11px] font-black uppercase tracking-wide text-neutral-400">Runde {no}</div>
          ) : null}
          {active.filter((q) => q.roundNo === no).map(row)}
        </div>
      ))}
      {doneMine.length ? (
        <>
          <button type="button" onClick={() => setShowDone((v) => !v)} className="mt-1 text-xs font-semibold text-violet-700">
            {showDone ? "▲ fertige ausblenden" : `▼ ${doneMine.length} fertige mit deinem Tipp`}
          </button>
          {showDone ? [...doneMine].reverse().map(row) : null}
        </>
      ) : null}
    </Card>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl bg-white p-3 shadow-sm">{children}</div>;
}
