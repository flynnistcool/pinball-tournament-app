"use client";

// 📊 Zusatz-Tabellen unter dem Turnier (Admin, neben Turnierpunkte/Highscores):
//   📈 Elo heute · 🎰 Flipper heute · 🧮 Score-Summen · 🔥 Serien heute · 🚀 Aufholjagd · 🔮 Tipp-Rangliste  (👥 Gleiche Turnierrunde → AdminTournamentPoints)
// Flipper/Serien/Aufholjagd werden aus den Turnierdaten gerechnet (kein Abruf).
// Elo + Tipp-Rangliste kommen von /api/tournaments/extra-tables – KEIN Zeit-Takt, nur bei ihrem Anlass:
//   📈 Elo: Signal „pb:eloChanged“ (nach Elo-Rechnung im Admin), fertige Runden, Finale-Spiel entschieden, Turnierstatus
//   🔮 Tipps: neues Ergebnis (Score/Platz), fertige Runden, Finale-Spiel entschieden, Turnierstatus (nur wenn Tippspiel an)

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui";
import { finaleScoreSums, finaleSeriesGames, machinesToday, scoreSums, streaksToday } from "@/lib/adminExtraTables";
import { finaleBalanceExtras } from "@/lib/finaleBalance";
import { useFinalStageData } from "@/components/useFinalStageData";
import type { EloToday, TipsBoard } from "@/lib/adminExtraTablesServer";
import type { MmData } from "@/lib/myMatch";
import { climbGains } from "@/lib/tournamentRecap";
import { XP_CLIMB_MIN } from "@/lib/xpRules";

const DELAY_MS = 4000; // nach einem neuen Ergebnis kurz warten (Elo-Rechnung / Speichern aller Plätze)

type Part = "elo" | "tips";

function medal(place: number) {
  return place === 1 ? "🥇" : place === 2 ? "🥈" : place === 3 ? "🥉" : null;
}
function rowBg(place: number) {
  return place === 1 ? "bg-yellow-50" : place === 2 ? "bg-neutral-100" : place === 3 ? "bg-orange-50" : "";
}
function PlaceCell({ place, plain = false }: { place: number; plain?: boolean }) {
  const m = plain ? null : medal(place);
  return <td className="py-1 pr-2 text-neutral-500 tabular-nums">{m ?? `${place}.`}</td>;
}
const fmt = (n: number) => Number(n ?? 0).toLocaleString("de-DE");

export default function AdminExtraTables({ code, data }: { code: string; data: any }) {
  const [elo, setElo] = useState<EloToday | null>(null);
  const [tips, setTips] = useState<TipsBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const status = String(data?.tournament?.status ?? "");
  const finished = status === "finished";
  const tipsOn = data?.tournament?.tips_enabled === true; // null = Spalte fehlt, false = aus
  const mps: any[] = data?.match_players ?? [];
  const finishedRounds = (data?.rounds ?? []).filter((r: any) => r?.status === "finished").length;
  const resultCount = mps.filter((x) => x?.position != null || (x?.score != null && x?.score !== "")).length;

  // ---- Abrufe bündeln (mehrere Anlässe kurz hintereinander → eine Anfrage) ----
  const pending = useRef<Set<Part>>(new Set());
  const timer = useRef<number | undefined>(undefined);
  const firstElo = useRef(true);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = undefined; // sonst plant schedule() nach erneutem Einhängen nie wieder einen Abruf
    };
  }, []);

  function schedule(part: Part, delay: number) {
    pending.current.add(part);
    if (timer.current) return;
    timer.current = window.setTimeout(run, delay);
  }

  async function run() {
    timer.current = undefined;
    const parts = Array.from(pending.current);
    pending.current.clear();
    if (!parts.length || !code) return;
    try {
      const res = await fetch(
        `/api/tournaments/extra-tables?code=${encodeURIComponent(code)}&parts=${parts.join(",")}&_ts=${Date.now()}`,
        { cache: "no-store" }
      );
      const j = await res.json().catch(() => null);
      if (!alive.current) return;
      if (!j?.ok) {
        setError(String(j?.error ?? `Fehler ${res.status}`));
        return;
      }
      setError(null);
      if (j.elo) setElo(j.elo as EloToday);
      if (j.tips) setTips(j.tips as TipsBoard);
    } catch {
      if (alive.current) setError("Netzwerkfehler");
    } finally {
      if (alive.current) setLoading(false);
    }
  }

  // 🏆 neues Finale: Spiele nur laden, wenn es eins gibt (läuft: jede Minute, entschieden: einmal)
  const fin = useFinalStageData(code, data?.final_stage ?? null, 60_000);
  const finaleGames = useMemo(() => finaleSeriesGames(fin?.stage), [fin]);

  const finaleKey = `${finaleGames.length}|${fin?.stage?.status ?? ""}`;

  // 📈 Elo: beim Öffnen, wenn Runden fertig werden, ein Finale-Spiel entschieden ist oder der Status wechselt
  const eloKey = `${status}|${finishedRounds}|${finaleKey}`;
  useEffect(() => {
    if (!code) return;
    schedule("elo", firstElo.current ? 0 : DELAY_MS);
    firstElo.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, eloKey]);

  // 📈 … und sofort, wenn der Admin die Elo neu gerechnet hat (page.tsx recalcElo)
  useEffect(() => {
    const on = () => schedule("elo", 0);
    window.addEventListener("pb:eloChanged", on);
    return () => window.removeEventListener("pb:eloChanged", on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // 🔮 Tipp-Rangliste: bei neuen Ergebnissen (Vorrunde oder Finale)
  const tipsKey = `${status}|${resultCount}|${finishedRounds}|${finaleKey}`;
  const firstTips = useRef(true);
  useEffect(() => {
    if (!code || !tipsOn) return;
    schedule("tips", firstTips.current ? 0 : DELAY_MS);
    firstTips.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, tipsKey, tipsOn]);

  // ---- aus den Turnierdaten (+ Finale) gerechnet ----
  const machines = useMemo(() => {
    if (!data) return [];
    const extra = finaleBalanceExtras(fin?.stage, data.machines ?? []); // Finale-Scores wie in der 📈 Bilanz
    return machinesToday({
      ...data,
      rounds: [...(data.rounds ?? []), ...extra.rounds],
      matches: [...(data.matches ?? []), ...extra.matches],
      match_players: [...(data.match_players ?? []), ...extra.match_players.map((x) => ({ ...x, position: null }))],
    } as MmData);
  }, [data, fin]);
  const streaks = useMemo(() => (data ? streaksToday(data as MmData, finaleGames) : []), [data, finaleGames]);
  // 🧮 Score-Summen (Vorrunde | Finale) – Spaltenkopf antippen = danach sortieren
  const [sumSort, setSumSort] = useState<"prelim" | "finale">("prelim");
  const sums = useMemo(() => (data ? scoreSums(data as MmData, finaleScoreSums(fin?.stage)) : []), [data, fin]);
  const hasFinaleSums = sums.some((r) => r.finaleGames > 0);
  const sumKey = hasFinaleSums ? sumSort : "prelim";
  const sumsSorted = useMemo(
    () => sums.slice().sort((a, b) => b[sumKey] - a[sumKey] || b.prelim - a.prelim || a.name.localeCompare(b.name)),
    [sums, sumKey]
  );
  const fmtName = String(data?.tournament?.format ?? "").toLowerCase();
  // 🚀 Aufholjagd: schlechtester Zwischenplatz → jetzt (gleiche Rechnung wie Rückblick + XP)
  const climbs = useMemo(() => {
    if (!data) return [];
    try {
      return climbGains(data as MmData).sort((a, b) => b.gain - a.gain || a.to - b.to || a.name.localeCompare(b.name));
    } catch {
      return [];
    }
  }, [data]);
  const climbBest = climbs.reduce((mx, c) => Math.max(mx, c.gain), 0);
  const showMachines = fmtName !== "timeplay" && fmtName !== "dyp_round_robin";

  const eloRows = elo?.rows ?? [];
  const eloMoved = eloRows.some((r) => r.delta !== 0);
  const streakPlaces = streaks.map((r) => 1 + streaks.filter((o) => o.longest > r.longest).length);

  return (
    <Fragment>
      {/* 📈 Elo heute */}
      {elo && !elo.on ? null : (
        <Card>
          <CardHeader>
            <div className="font-semibold">📈 Elo-Gewinner</div>
            <div className="mt-0.5 text-xs text-neutral-500">
              {finished ? "Turnierstart → Turnierende" : "Turnierstart → jetzt"}
            </div>
          </CardHeader>
          <CardBody>
            {!elo && error ? (
              <div className="text-sm text-red-600">Konnte nicht laden: {error}</div>
            ) : loading && !elo ? (
              <div className="text-sm text-neutral-500">Lade…</div>
            ) : !eloRows.length || !eloMoved ? (
              <div className="text-sm text-neutral-500">Noch keine Elo-Änderung.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-neutral-500 border-b">
                      <th className="py-1 pr-2">#</th>
                      <th className="py-1 pr-2">Spieler</th>
                      <th className="py-1 pr-2 text-right">Elo</th>
                      <th className="py-1 pr-2 text-right">±</th>
                    </tr>
                  </thead>
                  <tbody>
                    {eloRows.map((r) => {
                      const place = 1 + eloRows.filter((o) => o.delta > r.delta).length;
                      const shown = r.delta > 0 ? place : 0;
                      return (
                        <tr key={r.profileId} className={`border-b last:border-0 hover:bg-neutral-50 ${rowBg(shown)}`}>
                          <PlaceCell place={place} plain={r.delta <= 0} />
                          <td className="py-1 pr-2">{r.name}</td>
                          <td className="py-1 pr-2 text-right tabular-nums text-xs text-neutral-500 whitespace-nowrap">
                            {r.start} → <span className="font-semibold text-neutral-800">{r.now}</span>
                          </td>
                          <td
                            className={
                              "py-1 pr-2 text-right tabular-nums font-semibold " +
                              (r.delta > 0 ? "text-emerald-600" : r.delta < 0 ? "text-red-600" : "text-neutral-400")
                            }
                          >
                            {r.delta > 0 ? `+${r.delta}` : r.delta}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>
      )}

      {/* 🎰 Flipper heute */}
      {showMachines ? (
        <Card>
          <CardHeader>
            <div className="font-semibold">🎰 Flipper heute</div>
            <div className="mt-0.5 text-xs text-neutral-500">Ø-Score und bester Score des Abends{fin?.stage ? " (mit Finale)" : ""}</div>
          </CardHeader>
          <CardBody>
            {!machines.length ? (
              <div className="text-sm text-neutral-500">Noch keine Scores.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-neutral-500 border-b">
                      <th className="py-1 pr-2">Flipper</th>
                      <th className="py-1 pr-2 text-right">Ø Score</th>
                      <th className="py-1 pr-0 text-right">Bester</th>
                    </tr>
                  </thead>
                  <tbody>
                    {machines.map((m) => (
                      <tr key={m.machineId} className="border-b last:border-0 hover:bg-neutral-50">
                        <td className="py-1.5 pr-2 align-top">
                          <div className="text-[12px] font-semibold leading-5">
                            {m.icon ? `${m.icon} ` : ""}
                            {m.name}
                          </div>
                          <div className="text-[11px] text-neutral-500">{m.games}× gespielt</div>
                        </td>
                        <td className="py-1.5 pr-2 text-right align-top tabular-nums text-[12px]">{fmt(m.avg)}</td>
                        <td className="py-1.5 pr-0 text-right align-top">
                          <div className="tabular-nums text-[12px] font-bold">{fmt(m.best)}</div>
                          <div className="text-[11px] text-neutral-500">{m.bestNames.join(", ")}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>
      ) : null}

      {/* 🧮 Score-Summen */}
      <Card>
        <CardHeader>
          <div className="font-semibold">🧮 Score-Summen</div>
          <div className="mt-0.5 text-xs text-neutral-500">
            Alle Scores je Spieler zusammengezählt{hasFinaleSums ? " – Vorrunde und Finale getrennt (Spaltenkopf antippen = sortieren)" : " (Vorrunde)"}
          </div>
        </CardHeader>
        <CardBody>
          {!sumsSorted.length ? (
            <div className="text-sm text-neutral-500">Noch keine Scores.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-neutral-500 border-b">
                    <th className="py-1 pr-2">#</th>
                    <th className="py-1 pr-2">Spieler</th>
                    <th
                      className={`py-1 pr-2 text-right ${hasFinaleSums ? "cursor-pointer select-none" : ""} ${sumKey === "prelim" ? "text-neutral-800" : ""}`}
                      onClick={() => setSumSort("prelim")}
                      title="Summe aller Scores in der Vorrunde"
                    >
                      Vorrunde{hasFinaleSums && sumKey === "prelim" ? " ▼" : ""}
                    </th>
                    {hasFinaleSums ? (
                      <th
                        className={`py-1 pr-2 text-right cursor-pointer select-none ${sumKey === "finale" ? "text-neutral-800" : ""}`}
                        onClick={() => setSumSort("finale")}
                        title="Summe aller Scores im Finale"
                      >
                        🏆 Finale{sumKey === "finale" ? " ▼" : ""}
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {sumsSorted.map((r) => {
                    const v = r[sumKey];
                    const place = v > 0 ? 1 + sumsSorted.filter((o) => o[sumKey] > v).length : 0;
                    return (
                      <tr key={r.playerId} className={`border-b last:border-0 hover:bg-neutral-50 ${rowBg(place)}`}>
                        {place ? <PlaceCell place={place} /> : <td className="py-1 pr-2 text-neutral-300">–</td>}
                        <td className="py-1 pr-2">{r.name}</td>
                        <td className="py-1 pr-2 text-right tabular-nums whitespace-nowrap">
                          <span className={sumKey === "prelim" ? "font-semibold" : "text-neutral-600"}>{r.prelimGames ? fmt(r.prelim) : "—"}</span>
                          {r.prelimGames ? <span className="ml-1 text-[11px] text-neutral-400">({r.prelimGames})</span> : null}
                        </td>
                        {hasFinaleSums ? (
                          <td className="py-1 pr-2 text-right tabular-nums whitespace-nowrap">
                            <span className={sumKey === "finale" ? "font-semibold" : "text-neutral-600"}>{r.finaleGames ? fmt(r.finale) : "—"}</span>
                            {r.finaleGames ? <span className="ml-1 text-[11px] text-neutral-400">({r.finaleGames})</span> : null}
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="mt-1 text-[11px] text-neutral-400">In Klammern: Anzahl der Spiele mit Score.</div>
            </div>
          )}
        </CardBody>
      </Card>

      {/* 🔥 Serien heute */}
      <Card>
        <CardHeader>
          <div className="font-semibold">🔥 Serien heute</div>
          <div className="mt-0.5 text-xs text-neutral-500">
            Längste Siegesserie ({fmtName === "rotation" ? "Platz 1 in Durchgängen" : "Siege in Runden"} hintereinander
            {fin?.stage ? ", weiter im Finale" : ""})
          </div>
        </CardHeader>
        <CardBody>
          {!streaks.length ? (
            <div className="text-sm text-neutral-500">Noch keine Ergebnisse.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-neutral-500 border-b">
                    <th className="py-1 pr-2">#</th>
                    <th className="py-1 pr-2">Spieler</th>
                    <th className="py-1 pr-2 text-right">Serie</th>
                    <th className="py-1 pr-2 text-right">Siege</th>
                    <th className="py-1 pr-2 text-right" title="Ø Platz in der Vorrunde">Ø Platz</th>
                  </tr>
                </thead>
                <tbody>
                  {streaks.map((r, i) => {
                    const place = streakPlaces[i];
                    const shown = r.longest > 0 ? place : 0;
                    return (
                      <tr key={r.playerId} className={`border-b last:border-0 hover:bg-neutral-50 ${rowBg(shown)}`}>
                        <PlaceCell place={place} plain={r.longest <= 0} />
                        <td className="py-1 pr-2">{r.name}</td>
                        <td className="py-1 pr-2 text-right tabular-nums font-semibold whitespace-nowrap">
                          {r.longest}
                          {r.current >= 2 ? (
                            <span className="ml-1 rounded-full bg-orange-100 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700" title="Serie läuft noch">
                              🔥 läuft
                            </span>
                          ) : null}
                        </td>
                        <td className="py-1 pr-2 text-right tabular-nums text-neutral-600">
                          {r.wins}/{r.games}
                        </td>
                        <td className="py-1 pr-2 text-right tabular-nums text-neutral-600">
                          {r.avgPos != null ? r.avgPos.toLocaleString("de-DE", { maximumFractionDigits: 2 }) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      {/* 🚀 Aufholjagd */}
      <Card>
        <CardHeader>
          <div className="font-semibold">🚀 Aufholjagd</div>
          <div className="mt-0.5 text-xs text-neutral-500">
            Schlechtester Platz ab {fmtName === "rotation" ? "Durchgang 3" : "Runde 2"} → Platz jetzt · gewinnt, wer am meisten gutmacht (mind. ▲
            {XP_CLIMB_MIN})
          </div>
        </CardHeader>
        <CardBody>
          {!climbs.length ? (
            <div className="text-sm text-neutral-500">
              Erst nach {fmtName === "rotation" ? "dem vierten Durchgang" : "der dritten Runde"} (davor sind die Plätze noch Zufall).
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-neutral-500 border-b">
                    <th className="py-1 pr-2">#</th>
                    <th className="py-1 pr-2">Spieler</th>
                    <th className="py-1 pr-2 text-right" title="schlechtester Zwischenplatz">tiefster Platz</th>
                    <th className="py-1 pr-2 text-right">jetzt</th>
                    <th className="py-1 pr-2 text-right">gutgemacht</th>
                  </tr>
                </thead>
                <tbody>
                  {climbs.map((c) => {
                    const place = 1 + climbs.filter((o) => o.gain > c.gain).length;
                    const leads = c.gain >= XP_CLIMB_MIN && c.gain === climbBest;
                    return (
                      <tr key={c.id} className={`border-b last:border-0 hover:bg-neutral-50 ${leads ? "bg-emerald-50" : ""}`}>
                        <PlaceCell place={place} plain />
                        <td className="py-1 pr-2">
                          {c.name}
                          {leads ? (
                            <span className="ml-1 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">🚀 vorn</span>
                          ) : null}
                        </td>
                        <td className="py-1 pr-2 text-right tabular-nums text-neutral-600">{c.from}.</td>
                        <td className="py-1 pr-2 text-right tabular-nums text-neutral-600">{c.to}.</td>
                        <td className={`py-1 pr-2 text-right tabular-nums font-semibold ${c.gain > 0 ? "text-emerald-600" : "text-neutral-400"}`}>
                          {c.gain > 0 ? `▲${c.gain}` : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      {/* 🔮 Tipp-Rangliste (Orakel-Wertung) */}
      {tipsOn && !(tips && !tips.on) ? (
        <Card>
          <CardHeader>
            <div className="font-semibold">🔮 Tipp-Rangliste</div>
            <div className="mt-0.5 text-xs text-neutral-500">
              {tips?.done ? "Endstand – Orakel des Abends" : "Zwischenstand – Plätze-Tipps zählen erst am Ende"}
            </div>
          </CardHeader>
          <CardBody>
            {tips?.error || (!tips && error) ? (
              <div className="text-sm text-red-600">Konnte nicht laden: {tips?.error ?? error}</div>
            ) : !tips ? (
              <div className="text-sm text-neutral-500">Lade…</div>
            ) : !tips.rows.length ? (
              <div className="text-sm text-neutral-500">Noch keine Tipps abgegeben.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-neutral-500 border-b">
                      <th className="py-1 pr-2">#</th>
                      <th className="py-1 pr-2">Spieler</th>
                      <th className="py-1 pr-2 text-right">Punkte</th>
                      <th className="py-1 pr-2 text-right" title="richtige / schon entschiedene Tipps (abgegeben insgesamt)">Treffer</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tips.rows.map((r) => {
                      const shown = r.points > 0 ? r.place : 0;
                      return (
                        <tr key={r.playerId} className={`border-b last:border-0 hover:bg-neutral-50 ${rowBg(shown)}`}>
                          <PlaceCell place={r.place} plain={r.points <= 0} />
                          <td className="py-1 pr-2">
                            {r.name}
                            {r.underdogHits > 0 ? (
                              <span className="ml-1 text-[11px] text-neutral-500" title="Treffer auf Außenseiter">
                                🎲{r.underdogHits > 1 ? `×${r.underdogHits}` : ""}
                              </span>
                            ) : null}
                          </td>
                          <td className="py-1 pr-2 text-right tabular-nums font-semibold">{fmt(r.points)}</td>
                          <td
                            className="py-1 pr-2 text-right tabular-nums text-neutral-600 whitespace-nowrap"
                            title={`${r.tips} Tipps abgegeben, ${r.tips - r.decided} noch offen`}
                          >
                            {r.hits}/{r.decided}
                            {r.tips > r.decided ? <span className="ml-1 text-[11px] text-neutral-400">(+{r.tips - r.decided})</span> : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>
      ) : null}
    </Fragment>
  );
}
