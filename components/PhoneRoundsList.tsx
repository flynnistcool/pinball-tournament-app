"use client";

// 📱 Handy, Reiter "📊 Turnier": alle Runden mit ihren Flippern und den Plätzen je Match.
// - Platz eingetragen → endgültiger Platz
// - sonst Platz nach den bisherigen Scores ("vorl."), wer noch keinen Score hat, steht unten mit "–"
// Neueste Runde oben; alle Runden offen – nur bei Round the Pinball sind Runden aus einem früheren Block
// (vor "Runden nachlegen") zugeklappt (Nutzer 2026-12-12). Jede Runde per Antippen auf-/zuklappbar. Reine Anzeige aus den Daten, die das Handy ohnehin lädt.

import { useMemo, useState } from "react";
import { toScore, type MmData, type MmMatchPlayer } from "@/lib/myMatch";
import { rotationActiveMap, rotationBlocksFrom, rotationProgress, rotationWaveMap } from "@/lib/rotationTurn";

const fmt = new Intl.NumberFormat("de-DE");

type Line = {
  playerId: string;
  name: string;
  place: number | null;
  provisional: boolean;
  score: number | null;
  absent: boolean;
  /** 🔵 Round the Pinball: spielt gerade (blau) / hat an diesem Flipper zuletzt einen Score eingetragen (blau umrandet) */
  turn: "playing" | "last" | null;
};
type MatchView = { id: string; machine: string; icon: string | null; done: boolean; lines: Line[] };
type RoundView = { id: string; number: number; done: boolean; oldBlock: boolean; matches: MatchView[] };

function matchLines(
  list: MmMatchPlayer[],
  nameOf: (id: string) => string,
  playingId: string | null = null,
  lastId: string | null = null
): { done: boolean; lines: Line[] } {
  const present = list.filter((mp) => !mp.absent);
  const done = present.length > 0 && present.every((mp) => mp.position != null);
  // vorläufiger Platz nach Score (nur Spieler mit Score; Gleichstand = gleicher Platz)
  const scored = present
    .map((mp) => ({ pid: String(mp.player_id), s: toScore(mp.score) }))
    .filter((x): x is { pid: string; s: number } => x.s != null)
    .sort((a, b) => b.s - a.s);
  const provPlace = new Map<string, number>();
  scored.forEach((x, i) => provPlace.set(x.pid, i > 0 && scored[i - 1].s === x.s ? provPlace.get(scored[i - 1].pid)! : i + 1));

  const lines: Line[] = list.map((mp) => {
    const pid = String(mp.player_id);
    const score = toScore(mp.score);
    const absent = !!mp.absent;
    const real = mp.position != null ? Number(mp.position) : null;
    const prov = absent ? null : provPlace.get(pid) ?? null;
    return {
      playerId: pid,
      name: nameOf(pid),
      place: real ?? prov,
      provisional: real == null && prov != null,
      score,
      absent,
      turn: playingId === pid ? "playing" : lastId === pid ? "last" : null,
    };
  });
  const rank = (l: Line) => (l.absent ? 2_000_000 : l.place == null ? 1_000_000 : l.place);
  lines.sort((a, b) => rank(a) - rank(b) || (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name));
  return { done, lines };
}

export default function PhoneRoundsList({ data, meId }: { data: MmData; meId: string }) {
  const rounds = useMemo<RoundView[]>(() => {
    const names = new Map(data.players.map((p) => [String(p.id), String(p.name ?? "?")]));
    const nameOf = (id: string) => names.get(id) ?? "?";
    const machines = new Map(data.machines.map((m) => [String(m.id), m]));
    const byMatch = new Map<string, MmMatchPlayer[]>();
    for (const mp of data.match_players) {
      const k = String(mp.match_id);
      const l = byMatch.get(k);
      if (l) l.push(mp);
      else byMatch.set(k, [mp]);
    }
    // 🧱 Round the Pinball: Runden mit gleichem created_at = ein Block. "Aktuell" ist der erste Block, der noch nicht
    //    fertig ist (bei gleich angelegten 2 Blöcken läuft erst Block 1); alles fertig → der neueste Block.
    const isRotation = String(data.tournament?.format ?? "").toLowerCase() === "rotation";
    // 🔵 wer spielt gerade je Flipper (gleiche Logik wie Admin/Handy-Karte)
    const rotIds = data.matches.map((m) => String(m.id));
    const rotBlocks = isRotation ? rotationBlocksFrom(data.rounds, data.matches) : undefined;
    const activeOf = isRotation ? rotationActiveMap(rotIds, data.match_players, undefined, rotBlocks) : {};
    // 🔲 Rahmen: wer im LAUFENDEN Durchgang schon seinen Score eingetragen hat (neuer Durchgang → Rahmen weg)
    const rotProg = isRotation ? rotationProgress(rotIds, data.match_players, undefined, rotBlocks) : null;
    const waveOf = isRotation ? rotationWaveMap(rotIds, data.match_players, undefined, rotBlocks) : null;
    // Hat im laufenden Durchgang noch niemand eingetragen → die aus dem Durchgang davor bleiben umrandet
    let curWave = rotProg && !rotProg.done ? rotProg.current : null;
    if (curWave != null && waveOf) {
      const w = curWave;
      const anyNow = data.match_players.some(
        (mp) => !mp.absent && toScore(mp.score) != null && waveOf.get(String(mp.match_id) + "|" + String(mp.player_id)) === w
      );
      if (!anyNow && w > 1) curWave = w - 1;
    }
    const created = data.rounds.map((r) => String(r.created_at ?? "")).filter(Boolean);
    const latestBlock = isRotation && new Set(created).size > 1 ? created.sort()[created.length - 1] : null;
    const out: RoundView[] = [];
    const blockOf = new Map<string, string>();
    for (const r of data.rounds) {
      const matches: MatchView[] = [];
      for (const m of data.matches.filter((x) => String(x.round_id) === String(r.id))) {
        const list = byMatch.get(String(m.id)) ?? [];
        if (!list.length) continue;
        const mach = m.machine_id ? machines.get(String(m.machine_id)) : undefined;
        // Rahmen = an diesem Flipper im laufenden (bzw. eben beendeten) Durchgang eingetragen (je Flipper höchstens einer)
        const playingId = isRotation ? activeOf[String(m.id)] ?? null : null;
        let lastId: string | null = null;
        if (isRotation && waveOf && curWave != null) {
          const hit = list.find(
            (mp) =>
              !mp.absent &&
              toScore(mp.score) != null &&
              waveOf.get(String(mp.match_id) + "|" + String(mp.player_id)) === curWave
          );
          lastId = hit ? String(hit.player_id) : null;
        }
        const res = matchLines(list, nameOf, playingId, lastId);
        const done = res.done;
        const lines = res.done ? res.lines.map((l) => ({ ...l, turn: null })) : res.lines;
        const st = String(m.status ?? "");
        matches.push({
          id: String(m.id),
          machine: String(mach?.name ?? "Flipper offen"),
          icon: (mach?.icon_emoji ?? "").trim() || null,
          done: done || st === "finished" || st === "complete",
          lines,
        });
      }
      if (!matches.length) continue;
      matches.sort((a, b) => a.machine.localeCompare(b.machine));
      out.push({
        id: String(r.id),
        number: Number(r.number) || 0,
        done: matches.every((m) => m.done),
        oldBlock: false,
        matches,
      });
      blockOf.set(String(r.id), String(r.created_at ?? ""));
    }
    if (latestBlock != null) {
      const openKeys = out.filter((r) => !r.done).map((r) => blockOf.get(r.id) ?? "").sort();
      const current = openKeys.length ? openKeys[0] : latestBlock;
      for (const r of out) r.oldBlock = (blockOf.get(r.id) ?? "") < current;
    }
    out.sort((a, b) => b.number - a.number);
    return out;
  }, [data, meId]);

  // offen, außer Runden aus einem früheren Block; jede per Antippen auf-/zuklappbar
  const [open, setOpen] = useState<Record<string, boolean>>({});

  if (!rounds.length) {
    return <div className="rounded-2xl bg-white px-4 py-6 text-center text-neutral-500 shadow-sm">Noch keine Runde gestartet.</div>;
  }

  return (
    <div className="space-y-2">
      {rounds.map((r) => {
        const isOpen = open[r.id] ?? !r.oldBlock;
        // nur ein Flipper in der Runde → Flipper oben in die Runden-Zeile (statt eigener Kopfzeile im Kasten)
        const single = r.matches.length === 1 ? r.matches[0] : null;
        return (
          <div key={r.id} className="overflow-hidden rounded-2xl bg-white shadow-sm">
            <button
              type="button"
              onClick={() => setOpen((o) => ({ ...o, [r.id]: !isOpen }))}
              className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left"
            >
              <span className="min-w-0 truncate font-black">
                <span className="mr-1.5 text-neutral-400">{isOpen ? "▾" : "▸"}</span>
                {single ? (
                  <>
                    {/* erst der Flipper (fett), dann die Runde (normal) */}
                    <span className="font-bold text-neutral-800">
                      {single.icon ? <span className="mr-1">{single.icon}</span> : null}
                      {single.machine}
                    </span>
                    <span className="ml-2 font-normal text-neutral-500">Runde {r.number || "?"}</span>
                  </>
                ) : (
                  <>Runde {r.number || "?"}</>
                )}
              </span>
              {r.done ? (
                <span className="text-[11px] font-semibold text-neutral-400">fertig</span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                  läuft
                </span>
              )}
            </button>
            {isOpen ? (
              <div className="space-y-2 px-3 pb-3">
                {r.matches.map((m) => (
                  <div key={m.id} className="rounded-xl bg-neutral-50 ring-1 ring-neutral-100">
                    {single ? null : (
                    <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-2">
                      <span className="truncate text-sm font-bold">
                        {m.icon ? <span className="mr-1">{m.icon}</span> : null}
                        {m.machine}
                      </span>
                      <span className={"shrink-0 text-[10px] font-semibold " + (m.done ? "text-neutral-400" : "text-emerald-600")}>
                        {m.done ? "fertig" : "läuft"}
                      </span>
                    </div>
                    )}
                    {m.lines.map((l) => {
                      const isMe = l.playerId === String(meId);
                      return (
                        <div
                          key={l.playerId}
                          className={
                            "flex items-center gap-2 border-t border-neutral-100 px-3 py-1.5 " +
                            // eigene Zeile ohne Hinterlegung – das "du"-Abzeichen reicht (Nutzer 2026-12-13)
                            (l.turn === "playing" ? "bg-sky-100" : l.turn === "last" ? "rounded-md ring-2 ring-inset ring-sky-400" : "")
                          }
                          title={l.turn === "playing" ? "spielt gerade" : l.turn === "last" ? "hat zuletzt eingetragen" : undefined}
                        >
                          <span
                            className={
                              "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold tabular-nums " +
                              (l.place === 1 && !l.provisional
                                ? "bg-amber-400 text-amber-950"
                                : l.place != null
                                  ? "bg-neutral-200 text-neutral-700"
                                  : "bg-neutral-100 text-neutral-400")
                            }
                          >
                            {l.place ?? "–"}
                          </span>
                          <span className={"min-w-0 flex-1 truncate text-sm " + (isMe ? "font-black" : "font-semibold")}>
                            {l.name}
                            {isMe ? (
                              <span className="ml-1.5 rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">du</span>
                            ) : null}
                          </span>
                          <span className="shrink-0 text-right text-sm tabular-nums">
                            {l.absent ? (
                              <span className="text-xs text-neutral-400">nicht da</span>
                            ) : l.score != null ? (
                              <span className="font-bold">{fmt.format(l.score)}</span>
                            ) : l.turn === "playing" ? (
                              <span className="text-xs font-bold text-sky-700">spielt</span>
                            ) : l.place != null ? null : ( // z. B. Platz ohne Score eingetragen
                              <span className="text-xs text-neutral-400">noch offen</span>
                            )}
                            {l.provisional && !m.done ? (
                              <span className="block text-[9px] leading-none text-neutral-400">vorl.</span>
                            ) : null}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
