"use client";

// 🏆 Best-Score: Statistik des Abends (iPad, unter dem Spielfeld) – Highlights, Spieler-Tabelle,
// je Spieler aufklappbar: Flipper mit Versuchen, Bestwert, Ø, "Bestwert im x. Versuch" und Verlauf.
// Rechnung: lib/bestScoreStats.ts · Daten: /api/public/best-score (useBestScoreLive).

import { Fragment, useMemo, useState } from "react";
import { useBestScoreLive } from "@/components/BestScoreTvStrip";
import { bestScoreStats, shortScore } from "@/lib/bestScoreStats";

export default function BestScoreStats({
  code,
  machines,
  players,
}: {
  code: string;
  machines: { matchId: string; name: string }[];
  players: { id: string; name: string }[];
}) {
  const state = useBestScoreLive(code, true);
  const [open, setOpen] = useState(true);
  const [sel, setSel] = useState<string | null>(null);
  const mName = useMemo(() => new Map(machines.map((m) => [m.matchId, m.name])), [machines]);
  const pName = useMemo(() => new Map(players.map((p) => [p.id, p.name])), [players]);

  const stats = useMemo(
    () =>
      state
        ? bestScoreStats(
            state.games,
            machines.map((m) => m.matchId),
            players.map((p) => p.id)
          )
        : null,
    [state, machines, players]
  );
  if (!stats || stats.totalGames === 0) return null;
  const rows = stats.players.filter((p) => p.games > 0).sort((a, b) => b.games - a.games);

  return (
    <div className="rounded-2xl border bg-white p-4 shadow-sm">
      <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setOpen((v) => !v)}>
        <span className="text-lg font-semibold">📊 Statistik des Abends</span>
        <span className="text-sm text-neutral-500">
          {stats.totalGames} Spiele {open ? "▲" : "▼"}
        </span>
      </button>
      {open ? (
        <>
          {stats.highlights.length ? (
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {stats.highlights.map((h) => (
                <div key={h.key} className="rounded-xl bg-neutral-50 p-3">
                  <div className="text-xs text-neutral-500">
                    {h.icon} {h.title}
                  </div>
                  <div className="font-semibold">
                    {h.playerId ? pName.get(h.playerId) ?? "?" : null}
                    {h.playerId && h.matchId ? " · " : null}
                    {h.matchId ? mName.get(h.matchId) ?? "Flipper" : null}
                  </div>
                  <div className="text-sm text-neutral-600">{h.value}</div>
                </div>
              ))}
            </div>
          ) : null}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-neutral-500">
                  <th className="py-1 pr-2">Spieler</th>
                  <th className="py-1 pr-2 text-right">Spiele</th>
                  <th className="py-1 pr-2 text-right">Flipper</th>
                  <th className="py-1 pr-2 text-right" title="Ø Versuche, bis der Bestwert kam">Ø bis Bestwert</th>
                  <th className="py-1 pr-2 text-right" title="Bestwert gleich im ersten Versuch">1. Versuch</th>
                  <th className="py-1 text-right">abgebr.</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <Fragment key={p.playerId}>
                    <tr
                      className={"cursor-pointer border-b hover:bg-neutral-50 " + (sel === p.playerId ? "bg-sky-50" : "")}
                      onClick={() => setSel(sel === p.playerId ? null : p.playerId)}
                    >
                      <td className="py-1.5 pr-2 font-medium">
                        {sel === p.playerId ? "▾ " : "▸ "}
                        {pName.get(p.playerId) ?? "?"}
                      </td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{p.games}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">
                        {p.machines}/{machines.length}
                      </td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">
                        {p.avgAttemptToBest != null ? p.avgAttemptToBest.toLocaleString("de-DE", { maximumFractionDigits: 1 }) : "–"}
                      </td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{p.firstTryBests}</td>
                      <td className="py-1.5 text-right tabular-nums text-neutral-500">{p.aborted || ""}</td>
                    </tr>
                    {sel === p.playerId ? (
                      <tr>
                        <td colSpan={6} className="bg-sky-50/50 px-2 pb-3 pt-1">
                          <div className="space-y-1">
                            {p.perMachine
                              .slice()
                              .sort((a, b) => (mName.get(a.matchId) ?? "").localeCompare(mName.get(b.matchId) ?? "", "de"))
                              .map((s) => (
                                <div key={s.matchId} className="rounded-lg bg-white px-2 py-1.5 text-xs">
                                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                                    <span className="font-semibold">{mName.get(s.matchId) ?? "Flipper"}</span>
                                    <span className="text-neutral-600">
                                      {s.attempts} Versuch{s.attempts === 1 ? "" : "e"}
                                      {s.best != null ? ` · Best ${s.best.toLocaleString("de-DE")}` : ""}
                                      {s.bestAttempt != null ? ` (im ${s.bestAttempt}.)` : ""}
                                      {s.avg != null && s.scores.length > 1 ? ` · Ø ${shortScore(s.avg)}` : ""}
                                    </span>
                                  </div>
                                  {s.scores.length > 1 ? (
                                    <div className="mt-0.5 text-neutral-500">
                                      📈 {s.scores.map((x) => (x === s.best ? `⭐${shortScore(x)}` : shortScore(x))).join(" → ")}
                                    </div>
                                  ) : null}
                                </div>
                              ))}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-5 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-neutral-500">
                  <th className="py-1 pr-2">Flipper</th>
                  <th className="py-1 pr-2 text-right">Spiele</th>
                  <th className="py-1 pr-2 text-right">Spieler</th>
                  <th className="py-1 pr-2 text-right">Ø Score</th>
                  <th className="py-1 text-right">Bestwert</th>
                </tr>
              </thead>
              <tbody>
                {stats.machines
                  .slice()
                  .sort((a, b) => b.games - a.games || (mName.get(a.matchId) ?? "").localeCompare(mName.get(b.matchId) ?? "", "de"))
                  .map((m) => (
                    <tr key={m.matchId} className={"border-b last:border-0 " + (m.games ? "" : "text-neutral-400")}>
                      <td className="py-1.5 pr-2 font-medium">{mName.get(m.matchId) ?? "Flipper"}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{m.games || "–"}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{m.players || "–"}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{m.avg != null ? shortScore(m.avg) : "–"}</td>
                      <td className="py-1.5 text-right tabular-nums">
                        {m.best != null ? (
                          <>
                            <span className="font-semibold">{m.best.toLocaleString("de-DE")}</span>
                            {m.bestPlayerId ? <span className="text-neutral-500"> · {pName.get(m.bestPlayerId) ?? "?"}</span> : null}
                          </>
                        ) : (
                          "–"
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}
