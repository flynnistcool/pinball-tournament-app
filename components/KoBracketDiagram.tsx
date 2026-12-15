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

const ROW_H = 64; // Höhe je Match in Runde 1
const LINE = "border-neutral-400";

export default function KoBracketDiagram({
  rounds,
  matches,
  double = false,
}: {
  rounds: number;
  matches: readonly DMatch[];
  double?: boolean;
}) {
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
      <div className="min-w-max">
        {/* Rundennamen */}
        <div className="flex">
          {roundNos.map((r) => (
            <div key={r} className="w-48 shrink-0 pl-3 text-[11px] font-semibold text-neutral-500">
              {byRound(r)[0]?.round_name ?? `Runde ${r}`}
            </div>
          ))}
          {double ? <div className="w-48 shrink-0 pl-3 text-[11px] font-semibold text-amber-700">👑 Großes Finale</div> : null}
          <div className="w-36 shrink-0 pl-3 text-[11px] font-semibold text-neutral-500">Sieger</div>
        </div>

        {/* Baum */}
        <div className="flex" style={{ height: firstCount * ROW_H }}>
          {roundNos.map((r) => {
            const list = byRound(r);
            const stub = r > 1;
            if (r === rounds) {
              return (
                <div key={r} className="flex w-48 shrink-0 flex-col">
                  {list.map((m) => (
                    <Slot key={m.slot} m={m} stub={stub} out />
                  ))}
                </div>
              );
            }
            const pairs: [DMatch, DMatch | undefined][] = [];
            for (let i = 0; i < list.length; i += 2) pairs.push([list[i], list[i + 1]]);
            return (
              <div key={r} className="flex w-48 shrink-0 flex-col">
                {pairs.map(([x, y]) => (
                  <div key={x.slot} className="relative flex flex-1 flex-col">
                    <Slot m={x} stub={stub} />
                    {y ? <Slot m={y} stub={stub} /> : null}
                    {/* Klammer zum nächsten Match */}
                    <div className={`pointer-events-none absolute bottom-1/4 right-0 top-1/4 w-3 rounded-r border-y border-r ${LINE}`} />
                  </div>
                ))}
              </div>
            );
          })}
          {/* Großes Finale (Gegner kommt aus der Verliererrunde) */}
          {double ? (
            <div className="flex w-48 shrink-0 flex-col">
              {grand ? (
                <Slot m={grand} stub out />
              ) : (
                <div className="flex flex-1 items-center px-3 text-xs text-neutral-400">wartet …</div>
              )}
            </div>
          ) : null}
          {/* Sieger */}
          <div className="relative flex w-36 shrink-0 items-center pl-3">
            <div className={`absolute left-0 top-1/2 w-3 border-t ${LINE}`} />
            <div
              className={
                "w-full rounded-md border px-2 py-1.5 text-sm " +
                (champ ? "border-amber-400 bg-amber-50 font-black text-amber-900" : "border-dashed text-neutral-400")
              }
            >
              🏆 {champ ? champ.name : "?"}
            </div>
          </div>
        </div>

        {double && lb.length ? (
          <div className="mt-3 border-t border-dashed pt-2">
            <div className="mb-1 text-[11px] font-semibold text-rose-700">⬇ Verliererrunde – wer hier verliert, ist raus</div>
            <div className="flex gap-0">
              {lbRounds.map((r) => {
                const list = lb.filter((m) => m.round === r).sort((x, y) => x.slot - y.slot);
                return (
                  <div key={r} className="w-48 shrink-0 space-y-2 pr-3">
                    <div className="text-[11px] font-semibold text-neutral-500">{list[0]?.round_name ?? `Runde ${r}`}</div>
                    {list.map((m) => (
                      <Box key={m.slot} m={m} />
                    ))}
                  </div>
                );
              })}
              <div className="flex w-36 shrink-0 items-center text-[11px] text-neutral-400">→ ins Große Finale</div>
            </div>
          </div>
        ) : null}

        {third && (third.a || third.b) ? (
          <div className="mt-2 flex items-center gap-2">
            <div className="text-[11px] font-semibold text-neutral-500">🥉 Spiel um Platz 3</div>
            <div className="w-44">
              <Box m={third} />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Ein Match im Baum: links ein Strich vom vorigen Match, rechts Platz für die Klammer. */
function Slot({ m, stub, out }: { m: DMatch; stub: boolean; out?: boolean }) {
  return (
    <div className="relative flex flex-1 items-center pl-3 pr-3">
      {stub ? <div className={`absolute left-0 top-1/2 w-3 border-t ${LINE}`} /> : null}
      {out ? <div className={`absolute right-0 top-1/2 w-3 border-t ${LINE}`} /> : null}
      <Box m={m} />
    </div>
  );
}

function Box({ m }: { m: DMatch }) {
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
    else if (m.bye && other) label = <span className="italic text-neutral-400">Freilos</span>;
    else label = <span className="text-neutral-300">wartet …</span>;
    return (
      <div className={"flex items-center gap-1 px-2 " + (won ? "font-black" : lost ? "text-neutral-400" : "font-semibold")}>
        <div className="min-w-0 flex-1 truncate">
          {won ? "🏆 " : ""}
          {label}
          {p?.qual_rank ? <span className="ml-1 text-[10px] font-normal text-neutral-400">#{p.qual_rank}</span> : null}
        </div>
        {m.series_id ? <div className="tabular-nums">{wins}</div> : null}
      </div>
    );
  };
  return (
    <div
      className={
        "w-full overflow-hidden rounded-md border bg-white py-0.5 text-xs " +
        (live ? "border-sky-400 ring-1 ring-sky-200" : m.winner ? "border-neutral-300" : "border-neutral-200")
      }
    >
      {line(top, top === m.a ? m.wins_a : m.wins_b, top === m.a ? m.b : m.a)}
      <div className="mx-2 border-t border-neutral-100" />
      {line(bottom, bottom === m.a ? m.wins_a : m.wins_b, bottom === m.a ? m.b : m.a)}
    </div>
  );
}
