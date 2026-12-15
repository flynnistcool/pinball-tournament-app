"use client";
// 🏆 Leaderboard Finale (Admin, rechte Spalte unter „Leaderboard (live)“)
// Gesamtstand des neuen Finales über alle Felder: feste Plätze mit Namen, offene Bereiche („5.–8. · B-Feld läuft …“),
// ▲▼ gegenüber dem Vorrunden-Platz. Wer nicht im Finale ist, folgt in der Reihenfolge des Live-Leaderboards.
// Daten: /api/final-stage/state (overall). Aktualisiert sich, wenn die Finale-Karte neu lädt (Ereignis), sonst alle 30 s.

import { useCallback, useEffect, useState } from "react";
import { Card } from "@/components/ui";

export const FINAL_STAGE_EVENT = "pb:finalStage";

type OP = { id: string; name: string; qual_rank: number | null };
type Entry = { place_from: number; place_to: number; field: string; final: boolean; players: OP[] };

export default function FinalLeaderboard({
  code,
  restRows = [],
}: {
  code: string;
  /** Live-Leaderboard (Vorrunde) in Reihenfolge – für Spieler, die nicht im Finale sind */
  restRows?: readonly { id?: string | number; name?: string }[];
}) {
  const [overall, setOverall] = useState<Entry[] | null>(null);
  const [status, setStatus] = useState<"open" | "finished" | null>(null);

  const apply = useCallback((j: any) => {
    if (!j?.ok) return;
    if (!j.exists) {
      setOverall(null);
      setStatus(null);
      return;
    }
    setOverall(Array.isArray(j.overall) ? j.overall : []);
    setStatus(j.stage?.status ?? null);
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/final-stage/state?code=${encodeURIComponent(code)}`, { cache: "no-store" });
      apply(await r.json().catch(() => null));
    } catch {
      /* still */
    }
  }, [code, apply]);

  useEffect(() => {
    void load();
  }, [load]);

  // Finale-Karte hat neu geladen → gleich mitnehmen (spart eigene Abfragen)
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d?.code === code) apply(d.json);
    };
    window.addEventListener(FINAL_STAGE_EVENT, on);
    return () => window.removeEventListener(FINAL_STAGE_EVENT, on);
  }, [code, apply]);

  // laufendes Finale: alle 30 s (nur sichtbarer Tab)
  useEffect(() => {
    if (status !== "open") return;
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 30000);
    return () => window.clearInterval(t);
  }, [status, load]);

  if (!overall) return null;

  const inFinal = new Set(overall.flatMap((e) => e.players.map((p) => p.id)));
  let next = overall.reduce((mx, e) => Math.max(mx, e.place_to), 0) + 1;
  const rest = restRows
    .filter((r) => r.id != null && !inFinal.has(String(r.id)))
    .map((r) => ({ place: next++, id: String(r.id), name: String(r.name ?? "?") }));

  const medal = (p: number) => (p === 1 ? "🥇" : p === 2 ? "🥈" : p === 3 ? "🥉" : null);
  const move = (place: number, q: number | null) => {
    if (q == null || q === place) return null;
    const up = q > place;
    return (
      <span className={"text-[11px] font-bold " + (up ? "text-emerald-600" : "text-red-600")}>
        {up ? "▲" : "▼"}
        {Math.abs(q - place)}
      </span>
    );
  };

  return (
    <div className="mt-2">
      <Card>
        <div className="px-2.5 pt-4 pb-2.5 border-b">
          <div className="flex items-center justify-between gap-1.5">
            <div className="text-sm font-semibold whitespace-nowrap">🏆 Leaderboard Finale</div>
            <span
              className={
                "rounded-full px-2 py-0.5 text-[11px] font-semibold " +
                (status === "finished" ? "bg-emerald-100 text-emerald-800" : "bg-sky-100 text-sky-800")
              }
            >
              {status === "finished" ? "✅ Endstand" : "läuft …"}
            </span>
          </div>
        </div>
        <div className="divide-y">
          {overall.map((e) =>
            e.place_from === e.place_to ? (
              <div key={`${e.place_from}-${e.players[0]?.id}`} className="flex items-center gap-2 px-2.5 py-1.5 text-sm">
                <div className={"w-7 text-right tabular-nums " + (e.final ? "font-bold" : "text-neutral-400")}>{e.place_from}.</div>
                <div className="w-5 text-center">{e.final ? medal(e.place_from) : null}</div>
                <div className={"min-w-0 flex-1 truncate " + (e.final ? "font-semibold" : "text-neutral-600")}>
                  {e.players[0]?.name}
                </div>
                {e.final ? move(e.place_from, e.players[0]?.qual_rank ?? null) : null}
                <div className="text-[10px] text-neutral-400 whitespace-nowrap">
                  V#{e.players[0]?.qual_rank ?? "?"} · {e.field}
                  {e.final ? "" : " · vorl."}
                </div>
              </div>
            ) : (
              <div key={`${e.place_from}-${e.place_to}`} className="flex items-start gap-2 bg-neutral-50 px-2.5 py-1.5 text-sm">
                <div className="w-12 shrink-0 tabular-nums text-neutral-400">
                  {e.place_from}.–{e.place_to}.
                </div>
                <div className="min-w-0 flex-1 text-neutral-600">
                  {e.players.map((p) => p.name).join(", ")}
                  <div className="text-[10px] text-sky-700">{e.field}-Feld spielt noch …</div>
                </div>
              </div>
            )
          )}
          {rest.length ? (
            <>
              <div className="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                nicht im Finale (Vorrunde)
              </div>
              {rest.map((r) => (
                <div key={r.id} className="flex items-center gap-2 px-2.5 py-1 text-sm text-neutral-500">
                  <div className="w-7 text-right tabular-nums">{r.place}.</div>
                  <div className="w-5" />
                  <div className="min-w-0 flex-1 truncate">{r.name}</div>
                </div>
              ))}
            </>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
