"use client";

// 📺 Neues Finale am TV (Jeder gegen jeden · Super-Finale in Blöcken · K.-o. · Doppel-K.-o.) – reine Anzeige.
// Drei Ansichten (Reiter in app/s/[code]/tv/page.tsx):
//   live  = 🔴 laufende Spiele (Stand, Flipper, wer wählt / spielt zuerst)
//   table = Format-Ansicht: K.-o.-Baum + Podest · Super-Finale-Punkte · Jeder-gegen-jeden-Tabelle
//   board = 🏅 Finale-Stand über alle Felder
// Daten: /api/public/final-stage (components/useFinalStageData.ts).

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import KoBracketDiagram from "@/components/KoBracketDiagram";
import type { PublicFinalStage } from "@/components/useFinalStageData";

export type FinalTvView = "live" | "table" | "board";

type P = { id: string; name: string; qual_rank: number | null };
type Field = PublicFinalStage["stage"]["fields"][number];

/** Reiter-Name der Format-Ansicht */
export function finalTableLabel(kind: string | null | undefined): string {
  if (kind === "knockout" || kind === "double_knockout") return "🌳 Turnierbaum";
  if (kind === "race") return "👑 Super-Finale";
  return "🔄 Finale-Tabelle";
}

/** gibt es gerade laufende Spiele? (sonst Reiter „live“ weglassen) */
export function finalHasLive(fs: PublicFinalStage | null): boolean {
  if (!fs) return false;
  return fs.stage.fields.some((f) => liveCount(f) > 0);
}

function liveCount(f: Field): number {
  if (f.ko) return f.ko.matches.filter((m) => m.a && m.b && !m.winner && m.series_id && !m.bye).length;
  if (f.race) return f.finished ? 0 : 1;
  return f.duels.filter((d) => !d.winner).length ? 1 : 0;
}

const fieldTitle = (kind: string, field: string, multi: boolean) =>
  multi ? (kind === "race" ? `Block ${field}` : `${field}-Feld`) : null;

export default function FinalStageTv({
  data,
  view,
  avatar,
}: {
  data: PublicFinalStage;
  view: FinalTvView;
  /** optional: Avatar je Spieler (players.id) */
  avatar?: (playerId: string) => ReactNode;
}) {
  const { stage } = data;
  const multi = stage.fields.length > 1;
  const nameOf = new Map<string, string>();
  for (const f of stage.fields) for (const p of fieldPlayers(f)) nameOf.set(p.id, p.name);
  const nm = (id: string | null | undefined) => (id ? nameOf.get(id) ?? "?" : "?");
  const eloOf = (id: string) => {
    const e = data.elo[id];
    return e ? Math.round(e.now) : null;
  };

  return (
    <div className="w-[1500px] text-white">
      <Header stage={stage} view={view} />
      {view === "live" ? (
        <LiveView data={data} multi={multi} nm={nm} eloOf={eloOf} avatar={avatar} />
      ) : view === "table" && multi && stage.fields.every((f) => f.ko) ? (
        // 🌳 A- und B-Feld nebeneinander, Platzierungen jeweils darunter (Baum passt sich der Breite an)
        <div className="grid grid-cols-2 items-start gap-6">
          {stage.fields.map((f) => (
            <div key={f.field}>
              {fieldTitle(stage.kind, f.field, multi) ? (
                <div className="mb-2 text-2xl font-bold text-white/70">{fieldTitle(stage.kind, f.field, multi)}</div>
              ) : null}
              <KoTable f={f} from={fieldFrom(stage.fields, f.field)} eloOf={eloOf} avatar={avatar} stacked />
            </div>
          ))}
        </div>
      ) : view === "table" ? (
        <div className="space-y-6">
          {stage.fields.map((f) => (
            <div key={f.field}>
              {fieldTitle(stage.kind, f.field, multi) ? (
                <div className="mb-2 text-2xl font-bold text-white/70">{fieldTitle(stage.kind, f.field, multi)}</div>
              ) : null}
              {f.ko ? (
                <KoTable f={f} from={fieldFrom(stage.fields, f.field)} eloOf={eloOf} avatar={avatar} />
              ) : f.race ? (
                <RaceTable f={f} target={stage.target_points ?? 4} eloOf={eloOf} avatar={avatar} />
              ) : (
                <RrTable f={f} eloOf={eloOf} avatar={avatar} />
              )}
            </div>
          ))}
        </div>
      ) : (
        <BoardView data={data} eloOf={eloOf} avatar={avatar} />
      )}
    </div>
  );
}

/** erster Platz eines Feldes im Turnier (A-Feld 1, B-Feld z. B. 5) */
function fieldFrom(fields: readonly Field[], name: string): number {
  let from = 1;
  for (const f of fields) {
    if (f.field === name) return from;
    from += f.size;
  }
  return from;
}

function fieldPlayers(f: Field): P[] {
  const out = new Map<string, P>();
  if (f.ko) {
    for (const m of f.ko.matches) for (const p of [m.a, m.b]) if (p) out.set(p.id, p);
    for (const p of f.ko.placed) out.set(p.id, p);
  }
  for (const s of f.standings as P[]) out.set(s.id, { id: s.id, name: s.name, qual_rank: s.qual_rank });
  for (const d of f.duels) for (const p of [d.a, d.b]) out.set(p.id, p);
  return Array.from(out.values());
}

function formatName(kind: string, stage: PublicFinalStage["stage"]): string {
  switch (kind) {
    case "round_robin":
      return stage.round_trip ? "Jeder gegen jeden · Hin + Rück" : "Jeder gegen jeden";
    case "race":
      return `Super-Finale · Ziel ${stage.target_points ?? 4}`;
    case "knockout":
      return `K.-o. · Best of ${stage.best_of ?? 3}`;
    case "double_knockout":
      return `Doppel-K.-o. · Best of ${stage.best_of ?? 3}`;
    default:
      return "Finale";
  }
}

function Header({ stage, view }: { stage: PublicFinalStage["stage"]; view: FinalTvView }) {
  const title = view === "live" ? "🔴 Finale live" : view === "table" ? finalTableLabel(stage.kind) : "🏅 Finale-Stand";
  return (
    <div className="mb-5 flex items-end justify-between">
      <div className="bg-gradient-to-r from-amber-200 via-amber-400 to-orange-500 bg-clip-text text-5xl font-black tracking-tight text-transparent">
        {title}
      </div>
      <div className="rounded-full bg-amber-400/15 px-4 py-1.5 text-lg font-semibold text-amber-200 ring-1 ring-amber-300/30">
        🏆 {formatName(stage.kind, stage)}
        {stage.status === "finished" ? " · entschieden" : ""}
      </div>
    </div>
  );
}

// ───────────────────────── 🔴 laufende Spiele ─────────────────────────

function LiveView({
  data,
  multi,
  nm,
  eloOf,
  avatar,
}: {
  data: PublicFinalStage;
  multi: boolean;
  nm: (id: string | null | undefined) => string;
  eloOf: (id: string) => number | null;
  avatar?: (id: string) => ReactNode;
}) {
  const { stage } = data;
  const cards: ReactNode[] = [];
  for (const f of stage.fields) {
    const ft = fieldTitle(stage.kind, f.field, multi);
    if (f.ko) {
      for (const m of f.ko.matches) {
        if (!m.a || !m.b || m.winner || !m.series_id || m.bye) continue;
        cards.push(
          <DuelCard
            key={m.key}
            label={[ft, m.round_name].filter(Boolean).join(" · ")}
            sub={`Best of ${m.best_of} · Spiel ${m.open_game?.game_no ?? m.games.length + 1}`}
            a={m.a}
            b={m.b}
            winsA={m.wins_a}
            winsB={m.wins_b}
            need={m.need}
            machine={m.open_game?.machine_name ?? null}
            chooser={m.chooser ? nm(m.chooser) : null}
            first={m.first_player ? nm(m.first_player) : null}
            firstId={m.first_player ?? null}
            played={m.games.map((g) => ({ no: g.game_no, machine: g.machine_name, winner: g.winner_name }))}
            highlight={!!(m.is_grand || m.is_final)}
            eloOf={eloOf}
            avatar={avatar}
          />
        );
      }
    } else if (f.race) {
      if (f.finished) continue;
      cards.push(
        <RaceLiveCard key={f.field} f={f} label={ft} target={stage.target_points ?? 4} nm={nm} eloOf={eloOf} avatar={avatar} />
      );
    } else {
      const open = f.duels.filter((d) => !d.winner);
      if (!open.length) continue;
      // aktuelle Runde = kleinste offene (Hinrunde vor Rückrunde)
      const cur = open.slice().sort((x, y) => x.leg - y.leg || x.round_no - y.round_no)[0];
      const list = open.filter((d) => d.leg === cur.leg && d.round_no === cur.round_no);
      const bye = f.byes.find((b) => b.round_no === cur.round_no)?.name ?? null;
      for (const d of list) {
        cards.push(
          <DuelCard
            key={d.id}
            label={[ft, `${cur.leg === 2 ? "Rückrunde" : "Runde"} ${cur.round_no}`].filter(Boolean).join(" · ")}
            sub={bye ? `${bye} setzt aus` : null}
            a={d.a}
            b={d.b}
            winsA={null}
            winsB={null}
            need={null}
            machine={d.machine_name ?? null}
            chooser={d.chooser ? nm(d.chooser) : null}
            first={d.first ? nm(d.first) : null}
            firstId={d.first ?? null}
            played={[]}
            highlight={false}
            eloOf={eloOf}
            avatar={avatar}
          />
        );
      }
    }
  }

  if (!cards.length) {
    return (
      <div className="rounded-3xl bg-white/5 py-24 text-center text-3xl font-semibold text-white/50 ring-1 ring-white/10">
        {stage.status === "finished" ? "🏆 Das Finale ist entschieden" : "Gleich geht's weiter …"}
      </div>
    );
  }
  return <div className={`grid gap-5 ${cards.length === 1 ? "grid-cols-1" : "grid-cols-2"}`}>{cards}</div>;
}

function Dots({ n, of }: { n: number; of: number }) {
  return (
    <span className="flex gap-1.5">
      {Array.from({ length: of }, (_, i) => (
        <span
          key={i}
          className={`h-4 w-4 rounded-full ${i < n ? "bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.8)]" : "bg-white/10"}`}
        />
      ))}
    </span>
  );
}

function DuelCard({
  label,
  sub,
  a,
  b,
  winsA,
  winsB,
  need,
  machine,
  chooser,
  first,
  firstId,
  played,
  highlight,
  eloOf,
  avatar,
}: {
  label: string;
  sub: string | null;
  a: P;
  b: P;
  winsA: number | null;
  winsB: number | null;
  need: number | null;
  machine: string | null;
  chooser: string | null;
  first: string | null;
  firstId: string | null;
  played: { no: number; machine: string | null; winner: string | null }[];
  highlight: boolean;
  eloOf: (id: string) => number | null;
  avatar?: (id: string) => ReactNode;
}) {
  // ▶ wer zuerst spielt, steht oben
  const swap = !!firstId && firstId === b.id;
  const row = (p: P, wins: number | null) => (
    <div className="flex items-center gap-4">
      {avatar ? <span className="shrink-0">{avatar(p.id)}</span> : null}
      <div className="min-w-0 flex-1">
        <div className="truncate text-4xl font-bold">{p.name}</div>
        <div className="text-base text-white/45">
          {p.qual_rank ? `V#${p.qual_rank}` : ""}
          {eloOf(p.id) != null ? `${p.qual_rank ? " · " : ""}Elo ${eloOf(p.id)}` : ""}
        </div>
      </div>
      {wins != null && need != null ? (
        <div className="flex items-center gap-4">
          <Dots n={wins} of={need} />
          <span className="w-12 text-right text-5xl font-black tabular-nums">{wins}</span>
        </div>
      ) : null}
    </div>
  );
  return (
    <div
      className={`relative overflow-hidden rounded-3xl p-6 shadow-2xl ring-1 ${
        highlight
          ? "bg-gradient-to-br from-amber-500/25 via-orange-500/10 to-transparent ring-amber-300/40"
          : "bg-gradient-to-br from-indigo-500/20 via-slate-800/40 to-transparent ring-white/15"
      }`}
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <span className="text-xl font-bold uppercase tracking-wider text-amber-200/90">{label}</span>
        {sub ? <span className="text-base font-semibold text-white/50">{sub}</span> : null}
      </div>
      <div className="space-y-3">
        {swap ? row(b, winsB) : row(a, winsA)}
        <div className="h-px bg-white/10" />
        {swap ? row(a, winsA) : row(b, winsB)}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-lg">
        <span className={`rounded-full px-3 py-1 font-semibold ${machine ? "bg-sky-400/15 text-sky-200" : "bg-white/10 text-white/50"}`}>
          🎰 {machine ?? (chooser ? `${chooser} wählt den Flipper` : "Flipper wird gewählt")}
        </span>
        {first ? <span className="rounded-full bg-white/10 px-3 py-1 text-white/70">▶ {first} spielt zuerst</span> : null}
      </div>
      {played.length ? (
        <div className="mt-3 text-base text-white/45">
          {played.map((g) => `Spiel ${g.no}: ${g.winner ?? "?"}${g.machine ? ` (${g.machine})` : ""}`).join(" · ")}
        </div>
      ) : null}
    </div>
  );
}

function RaceLiveCard({
  f,
  label,
  target,
  nm,
  eloOf,
  avatar,
}: {
  f: Field;
  label: string | null;
  target: number;
  nm: (id: string | null | undefined) => string;
  eloOf: (id: string) => number | null;
  avatar?: (id: string) => ReactNode;
}) {
  const race = f.race!;
  return (
    <div className="col-span-2 overflow-hidden rounded-3xl bg-gradient-to-br from-amber-500/20 via-orange-500/10 to-transparent p-6 shadow-2xl ring-1 ring-amber-300/30">
      <div className="mb-4 flex items-center justify-between">
        <span className="text-xl font-bold uppercase tracking-wider text-amber-200/90">
          {[label, `Finalspiel ${race.open_game?.game_no ?? race.next_game_no}`].filter(Boolean).join(" · ")}
        </span>
        <span className="text-lg font-semibold text-white/60">
          🎰 {race.open_game?.machine_name ?? (race.chooser ? `${nm(race.chooser)} wählt den Flipper` : "Flipper wird gewählt")}
        </span>
      </div>
      <RaceRows f={f} target={target} eloOf={eloOf} avatar={avatar} />
      {race.order.length ? (
        <div className="mt-3 text-lg text-white/50">Reihenfolge: {race.order.map((o) => o.name).join(" → ")}</div>
      ) : null}
    </div>
  );
}

function RaceRows({
  f,
  target,
  eloOf,
  avatar,
}: {
  f: Field;
  target: number;
  eloOf: (id: string) => number | null;
  avatar?: (id: string) => ReactNode;
}) {
  const rows = f.standings as { id: string; name: string; qual_rank: number | null; points: number; start: number; rank: number }[];
  const best = Math.max(0, ...rows.map((r) => r.points));
  return (
    <div className="space-y-2">
      {rows.map((r) => {
        const lead = r.points === best && r.points > 0;
        return (
          <div
            key={r.id}
            className={`flex items-center gap-4 rounded-2xl px-4 py-3 ${lead ? "bg-amber-400/15 ring-1 ring-amber-300/30" : "bg-white/[0.04]"}`}
          >
            <span className="w-10 text-3xl font-black text-white/40">{r.rank}.</span>
            {avatar ? <span className="shrink-0">{avatar(r.id)}</span> : null}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-3xl font-bold">{r.name}</span>
              <span className="text-sm text-white/45">
                {r.qual_rank ? `V#${r.qual_rank}` : ""}
                {eloOf(r.id) != null ? ` · Elo ${eloOf(r.id)}` : ""}
                {r.start ? ` · Vorsprung ${r.start}` : ""}
              </span>
            </span>
            <span className="flex gap-1.5">
              {Array.from({ length: target }, (_, i) => (
                <span
                  key={i}
                  className={`h-5 w-5 rounded-full ${
                    i < r.points
                      ? i < r.start
                        ? "bg-amber-200/60"
                        : "bg-orange-400 shadow-[0_0_10px_rgba(251,146,60,0.8)]"
                      : "bg-white/10"
                  }`}
                />
              ))}
            </span>
            <span className="w-28 text-right text-4xl font-black tabular-nums">
              {r.points}
              <span className="text-xl font-semibold text-white/40"> / {target}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ───────────────────────── Format-Ansicht ─────────────────────────

/** verkleinert den Inhalt, bis er in die Breite passt (kein Scrollbalken am TV) */
function FitWidth({ children }: { children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ s: number; h: number | null }>({ s: 1, h: null });
  useLayoutEffect(() => {
    const o = outer.current;
    const i = inner.current;
    if (!o || !i) return;
    const calc = () => {
      const natural = i.offsetWidth; // transform zählt hier nicht mit → echte Breite
      const avail = o.clientWidth;
      const s = natural > 0 && avail > 0 ? Math.min(1, avail / natural) : 1;
      setFit((old) => (Math.abs(old.s - s) < 0.005 && old.h === i.offsetHeight * s ? old : { s, h: i.offsetHeight * s }));
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(o);
    ro.observe(i);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={outer} className="w-full overflow-hidden" style={{ height: fit.h ?? undefined }}>
      <div ref={inner} className="w-max origin-top-left" style={{ transform: `scale(${fit.s})` }}>
        {children}
      </div>
    </div>
  );
}

function KoTable({
  f,
  from,
  eloOf,
  avatar,
  stacked = false,
}: {
  f: Field;
  from: number;
  eloOf: (id: string) => number | null;
  avatar?: (id: string) => ReactNode;
  /** Platzierungen unter dem Baum (A/B-Feld nebeneinander) */
  stacked?: boolean;
}) {
  const ko = f.ko!;
  const placed = (ko.placed.length ? ko.placed : ko.ranks) as (P & { rank: number })[];
  return (
    <div className={stacked ? "flex flex-col gap-6" : "grid grid-cols-[minmax(0,1fr)_520px] items-stretch gap-6"}>
      {/* 🌳 Baum: dunkel, leuchtend (gleiche Logik wie Admin, theme="tv") */}
      <div className="relative overflow-hidden rounded-3xl bg-[radial-gradient(ellipse_at_top_left,rgba(99,102,241,0.25)_0%,rgba(15,23,42,0.6)_55%,rgba(0,0,0,0)_100%)] p-8 ring-1 ring-white/10">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-amber-400/10 blur-3xl" />
        <div className="relative flex min-h-full items-center">
          <FitWidth>
            <KoBracketDiagram rounds={ko.rounds} double={ko.double} matches={ko.matches} theme="tv" />
          </FitWidth>
        </div>
      </div>
      {/* 🏆 Podest */}
      <TvPodium size={f.size} placed={placed} from={from} eloOf={eloOf} avatar={avatar} flat={stacked} />
    </div>
  );
}

/** 🏆 dunkles TV-Podest (2 · 1 · 3) mit leuchtenden Stufen, darunter weitere Plätze */
export function TvPodium({
  size,
  placed,
  from,
  eloOf,
  avatar,
  frameless = false,
  flat = false,
}: {
  /** flache Variante (A/B-Feld nebeneinander am TV): niedrige Stufen, weitere Plätze rechts daneben */
  flat?: boolean;
  size: number;
  placed: (P & { rank: number })[];
  from: number;
  eloOf: (id: string) => number | null;
  avatar?: (id: string) => ReactNode;
  /** ohne Umrandung (Admin-Vorschau unter dem Baum) */
  frameless?: boolean;
}) {
  const at = (r: number) => placed.find((p) => p.rank === r) ?? null;
  const step = (r: number, h: string, grad: string, glow: string, medal: string) => {
    if (r > size) return <div className="w-36" />;
    const p = at(r);
    return (
      <div className="flex w-36 flex-col items-center justify-end">
        {p && avatar ? <div className="mb-2">{avatar(p.id)}</div> : null}
        <div className={`mb-1 max-w-full truncate text-center text-2xl font-black ${p ? "text-white" : "text-white/25"}`}>{p ? p.name : "?"}</div>
        <div className="mb-2 h-5 text-sm text-white/45">
          {p?.qual_rank ? `V#${p.qual_rank}` : ""}
          {p && eloOf(p.id) != null ? ` · Elo ${eloOf(p.id)}` : ""}
        </div>
        <div
          className={`relative flex w-full flex-col items-center overflow-hidden rounded-t-2xl pt-3 ${h} ${
            p ? `bg-gradient-to-b ${grad} ${glow}` : "bg-white/5 ring-1 ring-white/10"
          }`}
        >
          {p ? <div className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/50 to-transparent" /> : null}
          <div className="relative text-4xl drop-shadow">{medal}</div>
          <div className={`relative text-3xl font-black ${p ? "text-slate-900/80" : "text-white/25"}`}>{from + r - 1}.</div>
        </div>
      </div>
    );
  };
  const rest = Array.from({ length: Math.max(0, size - 3) }, (_, i) => i + 4);
  if (flat) {
    // 🪜 flach: Name + Elo über niedriger Stufe, Medaille und Platz nebeneinander in der Stufe
    const flatStep = (r: number, h: string, grad: string, glow: string, medal: string) => {
      if (r > size) return <div className="w-36" />;
      const p = at(r);
      return (
        <div className="flex w-36 flex-col items-center justify-end">
          <div className={`max-w-full truncate text-center text-2xl font-black ${p ? "text-white" : "text-white/25"}`}>{p ? p.name : "?"}</div>
          <div className="mb-1 h-5 text-sm text-white/45">
            {p?.qual_rank ? `V#${p.qual_rank}` : ""}
            {p && eloOf(p.id) != null ? ` · Elo ${eloOf(p.id)}` : ""}
          </div>
          <div
            className={`relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-t-2xl ${h} ${
              p ? `bg-gradient-to-b ${grad} ${glow}` : "bg-white/5 ring-1 ring-white/10"
            }`}
          >
            {p ? <div className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/50 to-transparent" /> : null}
            <span className="relative text-3xl drop-shadow">{medal}</span>
            <span className={`relative text-3xl font-black ${p ? "text-slate-900/80" : "text-white/25"}`}>{from + r - 1}.</span>
          </div>
        </div>
      );
    };
    return (
      <div className={"relative overflow-hidden rounded-3xl bg-[radial-gradient(ellipse_at_bottom_left,rgba(251,191,36,0.24)_0%,rgba(249,115,22,0.08)_45%,rgba(0,0,0,0)_80%)] px-6 pb-5 pt-4" + (frameless ? "" : " ring-1 ring-amber-300/25")}>
        <div className="text-base font-bold uppercase tracking-[0.3em] text-amber-200/70">🏆 Platzierungen</div>
        <div className="mt-2 flex items-end gap-6">
          <div className="flex shrink-0 items-end gap-2">
            {flatStep(2, "h-16", "from-slate-100 via-slate-300 to-slate-400", "shadow-[0_0_24px_rgba(203,213,225,0.35)]", "🥈")}
            {flatStep(1, "h-24", "from-yellow-100 via-amber-300 to-amber-500", "shadow-[0_0_36px_rgba(251,191,36,0.6)]", "🥇")}
            {flatStep(3, "h-12", "from-orange-100 via-orange-300 to-orange-500", "shadow-[0_0_24px_rgba(251,146,60,0.4)]", "🥉")}
          </div>
          {rest.length ? (
            <div className="min-w-0 flex-1 space-y-1.5">
              {rest.map((r) => {
                const p = at(r);
                return (
                  <div key={r} className="flex items-center gap-3 rounded-xl bg-white/[0.05] px-3 py-1.5 ring-1 ring-white/10">
                    <span className="w-10 text-xl font-black tabular-nums text-white/50">{from + r - 1}.</span>
                    <span className={`min-w-0 flex-1 truncate text-xl ${p ? "font-bold text-white" : "text-white/25"}`}>{p ? p.name : "?"}</span>
                    {p?.qual_rank ? <span className="text-sm text-white/40">V#{p.qual_rank}</span> : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    );
  }
  return (
    <div className={"relative flex flex-col overflow-hidden rounded-3xl bg-[radial-gradient(ellipse_at_bottom,rgba(251,191,36,0.28)_0%,rgba(249,115,22,0.10)_45%,rgba(0,0,0,0)_80%)] px-6 pb-6 pt-5" + (frameless ? "" : " ring-1 ring-amber-300/25")}>
      <div className="text-center text-lg font-bold uppercase tracking-[0.3em] text-amber-200/70">🏆 Platzierungen</div>
      <div className="mt-auto flex items-end justify-center gap-3 pt-4">
        {step(2, "h-36", "from-slate-100 via-slate-300 to-slate-400", "shadow-[0_0_30px_rgba(203,213,225,0.35)]", "🥈")}
        {step(1, "h-52", "from-yellow-100 via-amber-300 to-amber-500", "shadow-[0_0_45px_rgba(251,191,36,0.6)]", "🥇")}
        {step(3, "h-24", "from-orange-100 via-orange-300 to-orange-500", "shadow-[0_0_30px_rgba(251,146,60,0.4)]", "🥉")}
      </div>
      {rest.length ? (
        <div className="mt-4 space-y-1.5">
          {rest.map((r) => {
            const p = at(r);
            return (
              <div key={r} className="flex items-center gap-3 rounded-xl bg-white/[0.05] px-3 py-1.5 ring-1 ring-white/10">
                <span className="w-10 text-xl font-black tabular-nums text-white/50">{from + r - 1}.</span>
                <span className={`min-w-0 flex-1 truncate text-xl ${p ? "font-bold text-white" : "text-white/25"}`}>{p ? p.name : "?"}</span>
                {p?.qual_rank ? <span className="text-sm text-white/40">V#{p.qual_rank}</span> : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function RaceTable({
  f,
  target,
  eloOf,
  avatar,
}: {
  f: Field;
  target: number;
  eloOf: (id: string) => number | null;
  avatar?: (id: string) => ReactNode;
}) {
  const race = f.race!;
  return (
    <div className="rounded-3xl bg-gradient-to-br from-amber-500/15 via-orange-500/5 to-transparent p-6 ring-1 ring-amber-300/25">
      <RaceRows f={f} target={target} eloOf={eloOf} avatar={avatar} />
      {race.games.length ? (
        <div className="mt-4 flex flex-wrap gap-2 text-base">
          {race.games.map((g) => (
            <span key={g.id} className="rounded-full bg-white/10 px-3 py-1 text-white/70">
              Spiel {g.game_no}: <b className="text-white">{g.winner_name ?? "?"}</b>
              {g.machine_name ? ` · ${g.machine_name}` : ""}
            </span>
          ))}
        </div>
      ) : null}
      <div className="mt-3 text-center text-lg text-white/40">
        {race.champion ? "👑 Entschieden" : `Wer zuerst ${target} Punkte hat, gewinnt`}
      </div>
    </div>
  );
}

function RrTable({
  f,
  eloOf,
  avatar,
}: {
  f: Field;
  eloOf: (id: string) => number | null;
  avatar?: (id: string) => ReactNode;
}) {
  const rows = f.standings as {
    id: string;
    name: string;
    qual_rank: number | null;
    wins: number;
    bonus: number;
    score: number;
    played: number;
    open: number;
    rank: number;
  }[];
  const hasBonus = rows.some((r) => r.bonus);
  const num = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });
  return (
    <div className="overflow-hidden rounded-3xl bg-white/[0.04] ring-1 ring-white/10">
      <div className="grid grid-cols-[70px_minmax(0,1fr)_140px_140px_160px] gap-4 px-6 pb-2 pt-4 text-sm font-semibold uppercase tracking-widest text-white/40">
        <span>Platz</span>
        <span>Spieler</span>
        <span className="text-right">Siege</span>
        <span className="text-right">{hasBonus ? "Bonus" : "Gespielt"}</span>
        <span className="text-right">Punkte</span>
      </div>
      {rows.map((r, i) => (
        <div
          key={r.id}
          className={`grid grid-cols-[70px_minmax(0,1fr)_140px_140px_160px] items-center gap-4 border-t border-white/[0.07] px-6 py-3 ${
            i === 0 && r.score > 0 ? "bg-gradient-to-r from-amber-400/15 to-transparent" : ""
          }`}
        >
          <span className="text-3xl font-black text-white/40">{r.rank}.</span>
          <span className="flex min-w-0 items-center gap-3">
            {avatar ? <span className="shrink-0">{avatar(r.id)}</span> : null}
            <span className="min-w-0">
              <span className="block truncate text-3xl font-bold">{r.name}</span>
              <span className="text-sm text-white/45">
                {r.qual_rank ? `V#${r.qual_rank}` : ""}
                {eloOf(r.id) != null ? ` · Elo ${eloOf(r.id)}` : ""}
              </span>
            </span>
          </span>
          <span className="text-right text-3xl tabular-nums">{r.wins}</span>
          <span className="text-right text-2xl tabular-nums text-white/60">{hasBonus ? `+${num(r.bonus)}` : `${r.played}/${r.played + r.open}`}</span>
          <span className="text-right text-4xl font-black tabular-nums">{num(r.score)}</span>
        </div>
      ))}
    </div>
  );
}

// ───────────────────────── 🏅 Finale-Stand ─────────────────────────

function BoardView({
  data,
  eloOf,
  avatar,
}: {
  data: PublicFinalStage;
  eloOf: (id: string) => number | null;
  avatar?: (id: string) => ReactNode;
}) {
  const medal = (n: number) => (n === 1 ? "🥇" : n === 2 ? "🥈" : n === 3 ? "🥉" : null);
  const list = data.overall;
  const two = list.length > 8; // viele Plätze → zweispaltig
  return (
    <div className={`grid gap-3 ${two ? "grid-cols-2" : "grid-cols-1"}`}>
      {list.map((e) => {
        const place = e.place_from === e.place_to ? `${e.place_from}.` : `${e.place_from}.–${e.place_to}.`;
        const m = e.final && e.place_from === e.place_to ? medal(e.place_from) : null;
        return (
          <div
            key={`${e.place_from}|${e.field}|${e.players.map((p) => p.id).join(",")}`}
            className={`flex items-center gap-4 rounded-2xl px-5 py-3 ring-1 ${
              m ? "bg-gradient-to-r from-amber-400/20 to-transparent ring-amber-300/30" : "bg-white/[0.04] ring-white/10"
            }`}
          >
            <span className="w-24 shrink-0 text-3xl font-black tabular-nums text-white/60">{m ?? place}</span>
            <span className="min-w-0 flex-1">
              {e.players.map((p) => {
                const move = p.qual_rank && e.place_from === e.place_to && e.final ? p.qual_rank - e.place_from : 0;
                return (
                  <span key={p.id} className="flex items-center gap-3">
                    {avatar && e.players.length === 1 ? <span className="shrink-0">{avatar(p.id)}</span> : null}
                    <span className="truncate text-3xl font-bold">{p.name}</span>
                    <span className="text-base text-white/45">
                      {p.qual_rank ? `V#${p.qual_rank}` : ""}
                      {eloOf(p.id) != null ? ` · Elo ${eloOf(p.id)}` : ""}
                    </span>
                    {move > 0 ? <span className="text-lg font-bold text-emerald-300">▲{move}</span> : null}
                    {move < 0 ? <span className="text-lg font-bold text-rose-300">▼{-move}</span> : null}
                  </span>
                );
              })}
              {!e.final ? <span className="text-base text-white/40">spielt noch</span> : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}
