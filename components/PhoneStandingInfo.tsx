"use client";

// 📍 Handy, Reiter "Mein Match": "Wo stehe ich?" (lib/standingInfo.ts)
// - feste Zeile oben: "Dein Stand vor Durchgang/Runde X" = Stand am Ende des letzten fertigen Durchgangs / der letzten fertigen Runde
// - (Einblendung entfernt, Nutzer 2026-12-13: die Zeile steht ja dauerhaft da)

import { useMemo } from "react";
import type { MmData } from "@/lib/myMatch";
import { joinNames, standingInfo, type StandingInfo } from "@/lib/standingInfo";

function Lines({ s, big = false }: { s: StandingInfo; big?: boolean }) {
  const small = big ? "text-base" : "text-sm";
  return (
    <>
      <div className={small + " text-neutral-700"}>
        {s.place === 1 && !s.tied.length ? (
          s.behind ? (
            <>
              Du führst · <b>{s.behind.gap}</b> {s.behind.gap === 1 ? "Punkt" : "Punkte"} vor {joinNames(s.behind.names)}
            </>
          ) : (
            <>Du führst</>
          )
        ) : (
          <>
            {s.tied.length ? <>gleichauf mit {joinNames(s.tied)}</> : null}
            {s.tied.length && s.ahead ? " · " : null}
            {s.ahead ? (
              <>
                <b>{s.ahead.gap}</b> {s.ahead.gap === 1 ? "Punkt" : "Punkte"} hinter {joinNames(s.ahead.names)}
              </>
            ) : null}
            {s.behind && !s.tied.length ? (
              <>
                {" · "}
                <b>{s.behind.gap}</b> vor {joinNames(s.behind.names)}
              </>
            ) : null}
          </>
        )}
      </div>
      {s.remaining != null && s.remaining > 0 ? (
        <div className={(big ? "text-sm" : "text-xs") + " mt-0.5 text-neutral-500"}>
          Noch {s.remaining} {s.remaining === 1 ? "Flipper" : "Flipper"} · max. {s.maxPossible} Punkte möglich
        </div>
      ) : null}
    </>
  );
}

export default function PhoneStandingInfo({ data, meId }: { code?: string; data: MmData; meId: string }) {
  const info = useMemo(() => standingInfo(data, meId), [data, meId]);
  if (!info) return null;
  const label = info.rotation ? "Durchgang" : "Runde";
  const next = info.done + 1;

  return (
    <>
      <div className="mb-3 rounded-2xl bg-white px-4 py-3 shadow-sm">
        <div className="flex items-baseline justify-between gap-2">
          <div className="text-xs font-bold uppercase tracking-wide text-neutral-400">
            📍{" "}
            {info.total != null && info.done >= info.total ? "Dein Stand nach allen Durchgängen" : `Dein Stand vor ${label} ${next}`}
          </div>
          <div className="text-xs text-neutral-400 tabular-nums">{info.points} Pkt</div>
        </div>
        <div className="mt-0.5 flex items-center gap-3">
          <div className="shrink-0 text-3xl font-black tabular-nums">{info.place}.</div>
          <div className="min-w-0">
            <Lines s={info} />
          </div>
        </div>
      </div>

    </>
  );
}
