"use client";
// ⚔️ K.-o.-Turnierbaum als Diagramm (Runden von links nach rechts, Linien zum nächsten Match, rechts der Sieger).
// Reine Anzeige – Daten kommen aus stageView (ko.matches). Spiel um Platz 3 steht darunter.
// Doppel-K.-o.: oben Gewinner-Seite → Großes Finale → Sieger, darunter die Verliererrunde (Spalten je Runde).

import type { ReactNode } from "react";

type DP = { id: string; name: string; qual_rank: number | null };
type DMatch = {
  leg?: number;
  is_grand?: boolean;
  head_start?: string | null;
  first_player?: string | null;
  round: number;
  slot: number;
  is_third: boolean;
  round_name: string;
  a: DP | null;
  b: DP | null;
  bye: boolean;
  series_id: string | null;
  wins_a: number;
  wins_b: number;
  winner: string | null;
};

// 🎨 Aussehen: "light" = Admin/Handy (wie bisher), "tv" = dunkel, groß, leuchtend (Infobildschirm)
type Theme = {
  rowH: number;
  col: string;
  colWin: string;
  head: string;
  headGrand: string;
  line: string;
  wait: string;
  champ: string;
  champEmpty: string;
  lbHead: string;
  lbNote: string;
  lbTo: string;
  thirdHead: string;
  thirdBox: string;
  box: string;
  boxLive: string;
  boxDone: string;
  boxOpen: string;
  row: string;
  won: string;
  lost: string;
  open: string;
  seed: string;
  sep: string;
  muted: string;
  waitTxt: string;
  wins: string;
};
const THEMES: Record<"light" | "tv", Theme> = {
  // hell, aber gleiche Größen/Anordnung wie "tv" (wird – wie der dunkle Look – per zoom verkleinert)
  light: {
    rowH: 132,
    col: "w-[22rem]",
    colWin: "w-72",
    head: "text-lg font-bold uppercase tracking-widest text-neutral-500",
    headGrand: "text-lg font-bold uppercase tracking-widest text-amber-600",
    line: "border-neutral-300",
    wait: "text-xl text-neutral-400",
    champ:
      "w-full rounded-2xl bg-gradient-to-br from-yellow-100 via-amber-300 to-orange-400 px-4 py-4 text-3xl font-black text-slate-900 shadow-[0_0_30px_rgba(251,191,36,0.45)] ring-2 ring-amber-200",
    champEmpty: "w-full rounded-2xl border-2 border-dashed border-neutral-300 px-4 py-4 text-3xl font-bold text-neutral-400",
    lbHead: "mt-8 border-t border-dashed border-neutral-300 pt-4",
    lbNote: "mb-3 text-lg font-bold uppercase tracking-widest text-rose-600/80",
    lbTo: "text-xl text-neutral-400",
    thirdHead: "text-lg font-bold uppercase tracking-widest text-orange-700/70",
    thirdBox: "w-[22rem]",
    box: "w-full overflow-hidden rounded-2xl py-1.5 text-2xl text-neutral-900 ",
    boxLive: "bg-sky-50 ring-2 ring-sky-400 shadow-[0_0_24px_rgba(56,189,248,0.35)]",
    boxDone: "bg-white ring-1 ring-neutral-300",
    boxOpen: "bg-white/60 ring-1 ring-neutral-200",
    row: "flex items-center gap-2 px-4 py-1 ",
    won: "font-black text-amber-700",
    lost: "text-neutral-400",
    open: "font-semibold",
    seed: "ml-2 text-base font-normal text-neutral-400",
    sep: "mx-4 border-t border-neutral-200",
    muted: "italic text-neutral-400",
    waitTxt: "text-neutral-300",
    wins: "text-3xl font-black tabular-nums",
  },
  tv: {
    rowH: 132,
    col: "w-[22rem]",
    colWin: "w-72",
    head: "text-lg font-bold uppercase tracking-widest text-amber-200/70",
    headGrand: "text-lg font-bold uppercase tracking-widest text-amber-300",
    line: "border-amber-300/40",
    wait: "text-xl text-white/30",
    champ:
      "w-full rounded-2xl bg-gradient-to-br from-yellow-200 via-amber-400 to-orange-500 px-4 py-4 text-3xl font-black text-slate-900 shadow-[0_0_40px_rgba(251,191,36,0.55)] ring-2 ring-amber-200",
    champEmpty: "w-full rounded-2xl border-2 border-dashed border-white/20 px-4 py-4 text-3xl font-bold text-white/30",
    lbHead: "mt-8 border-t border-dashed border-white/15 pt-4",
    lbNote: "mb-3 text-lg font-bold uppercase tracking-widest text-rose-300/80",
    lbTo: "text-xl text-white/30",
    thirdHead: "text-lg font-bold uppercase tracking-widest text-orange-200/70",
    thirdBox: "w-[22rem]",
    box: "w-full overflow-hidden rounded-2xl py-1.5 text-2xl text-white backdrop-blur ",
    boxLive: "bg-sky-500/15 ring-2 ring-sky-400 shadow-[0_0_28px_rgba(56,189,248,0.45)]",
    boxDone: "bg-white/[0.07] ring-1 ring-white/15",
    boxOpen: "bg-white/[0.03] ring-1 ring-white/10",
    row: "flex items-center gap-2 px-4 py-1 ",
    won: "font-black text-amber-300",
    lost: "text-white/35",
    open: "font-semibold",
    seed: "ml-2 text-base font-normal text-white/40",
    sep: "mx-4 border-t border-white/10",
    muted: "italic text-white/40",
    waitTxt: "text-white/25",
    wins: "text-3xl font-black tabular-nums",
  },
};

export default function KoBracketDiagram({
  rounds,
  matches,
  double = false,
  theme = "light",
}: {
  rounds: number;
  matches: readonly DMatch[];
  double?: boolean;
  /** "tv" = dunkle, große Variante für den Infobildschirm */
  theme?: "light" | "tv";
}) {
  const T = THEMES[theme];
  const main = matches.filter((m) => !m.is_third && (m.leg ?? 1) === 1);
  const grand = double ? matches.find((m) => m.is_grand) ?? null : null;
  const lb = matches.filter((m) => m.leg === 2);
  const lbRounds = Array.from(new Set(lb.map((m) => m.round))).sort((x, y) => x - y);
  const third = matches.find((m) => m.is_third) ?? null;
  const byRound = (r: number) => main.filter((m) => m.round === r).sort((x, y) => x.slot - y.slot);
  const firstCount = byRound(1).length;
  if (!firstCount) return null;
  const final = double ? grand : byRound(rounds)[0] ?? null;
  const champ = final?.winner ? (final.winner === final.a?.id ? final.a : final.b) : null;
  const roundNos = Array.from({ length: rounds }, (_, i) => i + 1);

  return (
    <div className="overflow-x-auto pb-1">
      <div className="min-w-max p-4">{/* Luft rundherum: sonst schneidet der Scroll-Rahmen den leuchtenden Rand (laufendes Spiel) ab */}
        {/* Rundennamen */}
        <div className="flex">
          {roundNos.map((r) => (
            <div key={r} className={`${T.col} shrink-0 pl-3 ${T.head}`}>
              {byRound(r)[0]?.round_name ?? `Runde ${r}`}
            </div>
          ))}
          {double ? <div className={`${T.col} shrink-0 pl-3 ${T.headGrand}`}>👑 Großes Finale</div> : null}
          <div className={`${T.colWin} shrink-0 pl-3 ${T.head}`}>Sieger</div>
        </div>

        {/* Baum */}
        <div className="flex" style={{ height: firstCount * T.rowH }}>
          {roundNos.map((r) => {
            const list = byRound(r);
            const stub = r > 1;
            if (r === rounds) {
              return (
                <div key={r} className={`flex ${T.col} shrink-0 flex-col`}>
                  {list.map((m) => (
                    <Slot key={m.slot} m={m} stub={stub} out T={T} />
                  ))}
                </div>
              );
            }
            const pairs: [DMatch, DMatch | undefined][] = [];
            for (let i = 0; i < list.length; i += 2) pairs.push([list[i], list[i + 1]]);
            return (
              <div key={r} className={`flex ${T.col} shrink-0 flex-col`}>
                {pairs.map(([x, y]) => (
                  <div key={x.slot} className="relative flex flex-1 flex-col">
                    <Slot m={x} stub={stub} T={T} />
                    {y ? <Slot m={y} stub={stub} T={T} /> : null}
                    {/* Klammer zum nächsten Match */}
                    <div className={`pointer-events-none absolute bottom-1/4 right-0 top-1/4 w-3 rounded-r border-y border-r ${T.line}`} />
                  </div>
                ))}
              </div>
            );
          })}
          {/* Großes Finale (Gegner kommt aus der Verliererrunde) */}
          {double ? (
            <div className={`flex ${T.col} shrink-0 flex-col`}>
              {grand ? (
                <Slot m={grand} stub out T={T} />
              ) : (
                <div className={`flex flex-1 items-center px-3 ${T.wait}`}>wartet …</div>
              )}
            </div>
          ) : null}
          {/* Sieger */}
          <div className={`relative flex ${T.colWin} shrink-0 items-center pl-3`}>
            <div className={`absolute left-0 top-1/2 w-3 border-t ${T.line}`} />
            <div className={champ ? T.champ : T.champEmpty}>
              🏆 {champ ? champ.name : "?"}
            </div>
          </div>
        </div>

        {double && lb.length ? (
          <div className={T.lbHead}>
            <div className={T.lbNote}>⬇ Verliererrunde – wer hier verliert, ist raus</div>
            <div className="flex gap-0">
              {lbRounds.map((r) => {
                const list = lb.filter((m) => m.round === r).sort((x, y) => x.slot - y.slot);
                return (
                  <div key={r} className={`${T.col} shrink-0 space-y-2 pr-3`}>
                    <div className={T.head}>{list[0]?.round_name ?? `Runde ${r}`}</div>
                    {list.map((m) => (
                      <Box key={m.slot} m={m} T={T} />
                    ))}
                  </div>
                );
              })}
              <div className={`flex ${T.colWin} shrink-0 items-center ${T.lbTo}`}>→ ins Große Finale</div>
            </div>
          </div>
        ) : null}

        {third && (third.a || third.b) ? (
          <div className="mt-2 flex items-center gap-2">
            <div className={T.thirdHead}>🥉 Spiel um Platz 3</div>
            <div className={T.thirdBox}>
              <Box m={third} T={T} />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Ein Match im Baum: links ein Strich vom vorigen Match, rechts Platz für die Klammer. */
function Slot({ m, stub, out, T }: { m: DMatch; stub: boolean; out?: boolean; T: Theme }) {
  return (
    <div className="relative flex flex-1 items-center pl-3 pr-3">
      {stub ? <div className={`absolute left-0 top-1/2 w-3 border-t ${T.line}`} /> : null}
      {out ? <div className={`absolute right-0 top-1/2 w-3 border-t ${T.line}`} /> : null}
      <Box m={m} T={T} />
    </div>
  );
}

function Box({ m, T }: { m: DMatch; T: Theme }) {
  const live = !!m.series_id && !m.winner;
  // Vorrunden-Besserer spielt als Zweiter → unten (bei Freilos/„wartet“ bleibt der feste Spieler oben)
  // Großes Finale: Sieger der Gewinner-Seite (Vorsprung) unten
  const swap =
    !!m.a &&
    !!m.b &&
    (m.first_player
      ? m.first_player === m.b.id
      : m.head_start
      ? m.head_start === m.a.id
      : (m.a.qual_rank ?? 0) < (m.b.qual_rank ?? 0));
  const top = swap ? m.b : m.a;
  const bottom = swap ? m.a : m.b;
  const line = (p: DP | null, wins: number, other: DP | null) => {
    const won = !!p && m.winner === p.id;
    const lost = !!p && !!m.winner && !won;
    let label: ReactNode;
    if (p) label = p.name;
    else if (m.bye && other) label = <span className={T.muted}>Freilos</span>;
    else label = <span className={T.waitTxt}>wartet …</span>;
    return (
      <div className={T.row + (won ? T.won : lost ? T.lost : T.open)}>
        <div className="min-w-0 flex-1 truncate">
          {won ? "🏆 " : ""}
          {label}
          {p?.qual_rank ? <span className={T.seed}>#{p.qual_rank}</span> : null}
        </div>
        {m.series_id ? <div className={T.wins}>{wins}</div> : null}
      </div>
    );
  };
  return (
    <div
      className={T.box + (live ? T.boxLive : m.winner ? T.boxDone : T.boxOpen)}
    >
      {line(top, top === m.a ? m.wins_a : m.wins_b, top === m.a ? m.b : m.a)}
      <div className={T.sep} />
      {line(bottom, bottom === m.a ? m.wins_a : m.wins_b, bottom === m.a ? m.b : m.a)}
    </div>
  );
}
