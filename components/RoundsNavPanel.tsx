"use client";

// 🎰 Runden-Übersicht (Admin, schwebendes Fenster wie 📣 Live-Ticker / 🔧 Reparaturen):
// alle Runden des Turniers mit ihren Flippern. Antippen springt sofort zur Runde (klappt sie auf),
// Antippen eines Flippers springt direkt zu diesem Match.
// Die Runden-Liste (RoundMatchesCard in app/t/page.tsx) hört auf das Ereignis "pb:openRound".
// Neue Runde (und beim Öffnen) → Fenster scrollt nach unten, damit die neueste Runde sichtbar ist.

import { useEffect, useRef } from "react";

export type OpenRoundDetail = { roundId: string; matchId?: string | null };
export const OPEN_ROUND_EVENT = "pb:openRound";

/** Runde aufklappen + hinscrollen (optional direkt zu einem Match) */
export function requestOpenRound(detail: OpenRoundDetail) {
  window.dispatchEvent(new CustomEvent<OpenRoundDetail>(OPEN_ROUND_EVENT, { detail }));
}

type R = { id: string; number?: number | null; status?: string | null };
type M = { id: string; round_id: string; machine_id?: string | null; status?: string | null };
type MP = { match_id: string; position?: number | null; absent?: boolean | null };

function matchDone(m: M, mps: MP[]): boolean {
  if (m.status === "finished" || m.status === "complete") return true;
  // wie set-position: mindestens ein Platz, alle anderen Platz oder "nicht angetreten"
  return mps.length > 0 && mps.some((p) => p.position != null) && mps.every((p) => p.position != null || p.absent === true);
}

export default function RoundsNavPanel({
  rounds,
  matches,
  matchPlayers,
  machinesInfoById,
}: {
  rounds: readonly R[];
  matches: readonly M[];
  matchPlayers: readonly MP[];
  machinesInfoById: Record<string, { name: string; emoji?: string | null }>;
}) {
  const mpsByMatch = new Map<string, MP[]>();
  for (const mp of matchPlayers) {
    const k = String(mp.match_id);
    const arr = mpsByMatch.get(k);
    if (arr) arr.push(mp);
    else mpsByMatch.set(k, [mp]);
  }
  const matchesByRound = new Map<string, M[]>();
  for (const m of matches) {
    const k = String(m.round_id);
    const arr = matchesByRound.get(k);
    if (arr) arr.push(m);
    else matchesByRound.set(k, [m]);
  }
  const list = rounds.slice().sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  const lastId = list.length ? String(list[list.length - 1].id) : "";
  const lastRef = useRef<HTMLDivElement | null>(null);
  // neueste Runde ins Bild holen (nur das Fenster scrollt, "nearest" lässt die Seite in Ruhe)
  useEffect(() => {
    if (lastId) lastRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [lastId]);
  if (!list.length) return <div className="px-1 py-2 text-sm text-neutral-500">Noch keine Runden.</div>;

  return (
    <div className="space-y-1">
      {list.map((r) => {
        const ms = matchesByRound.get(String(r.id)) ?? [];
        const doneCount = ms.filter((m) => matchDone(m, mpsByMatch.get(String(m.id)) ?? [])).length;
        const allDone = ms.length > 0 && doneCount === ms.length;
        return (
          // eine Zeile: Flipper zuerst, dahinter (dezent) die Runde + Stand – Antippen der Zeile springt zur Runde
          <div
            key={r.id}
            ref={String(r.id) === lastId ? lastRef : undefined}
            role="button"
            tabIndex={0}
            onClick={() => requestOpenRound({ roundId: String(r.id) })}
            onKeyDown={(ev) => {
              if (ev.key === "Enter") requestOpenRound({ roundId: String(r.id) });
            }}
            title="Zur Runde springen"
            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 hover:brightness-[0.97] ${
              allDone ? "border-neutral-200 bg-white" : "border-sky-200 bg-sky-50"
            }`}
          >
            <div className="flex min-w-0 flex-1 flex-wrap gap-x-3 gap-y-0.5">
              {ms.length ? (
                ms.map((m) => {
                  const info = m.machine_id ? machinesInfoById[String(m.machine_id)] : undefined;
                  const done = matchDone(m, mpsByMatch.get(String(m.id)) ?? []);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        requestOpenRound({ roundId: String(r.id), matchId: String(m.id) });
                      }}
                      // ohne eigenen Rahmen: Flipper steht direkt in der Rundenzeile
                      className={`inline-flex max-w-full items-center gap-1 rounded text-sm hover:underline ${
                        done ? "text-neutral-500" : "font-semibold text-neutral-800"
                      }`}
                      title="Zu diesem Flipper springen"
                    >
                      <span>{info?.emoji || "🎰"}</span>
                      <span className="truncate">{info?.name ?? "Flipper offen"}</span>
                      {done ? <span className="text-emerald-600">✓</span> : null}
                    </button>
                  );
                })
              ) : (
                <span className="text-xs text-neutral-400">keine Flipper</span>
              )}
            </div>
            <span className="shrink-0 whitespace-nowrap text-xs font-normal text-neutral-500">Runde {r.number ?? "?"}</span>
            <span className={`w-10 shrink-0 text-right text-xs tabular-nums ${allDone ? "text-emerald-600" : "text-sky-700"}`}>
              {allDone ? "✓" : `${doneCount}/${ms.length}`}
            </span>
          </div>
        );
      })}
    </div>
  );
}
