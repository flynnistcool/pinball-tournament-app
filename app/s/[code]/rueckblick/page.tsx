"use client";

// 🎬 Turnier-Rückblick (öffentlich, ohne Login): /s/<CODE>/rueckblick
// Lädt einmal /api/public/tournament und zeigt die Highlights (lib/tournamentRecap.ts). Teilen-Knopf für WhatsApp & Co.

import { useEffect, useMemo, useState } from "react";
import { tournamentRecap, type RecapFinal, type RecapPerson } from "@/lib/tournamentRecap";
import type { MmData } from "@/lib/myMatch";
import RecapRaceChart from "@/components/RecapRaceChart";
import BalanceTable from "@/components/BalanceTable";
import { formatLabel } from "@/lib/formatLabel";

const fmt = new Intl.NumberFormat("de-DE");

function Face({ p, size = "h-10 w-10 text-xl" }: { p: RecapPerson; size?: string }) {
  const initials =
    p.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase())
      .join("") || "?";
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full border border-white/60 bg-neutral-100 font-bold text-neutral-600 ${size}`}
      style={p.color ? { background: p.color } : undefined}
    >
      {p.icon || initials}
    </span>
  );
}

function Tile({ emoji, title, children }: { emoji: string; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <div className="mb-2 text-xs font-bold uppercase tracking-wide text-neutral-400">
        <span className="mr-1">{emoji}</span>
        {title}
      </div>
      {children}
    </div>
  );
}

export default function RecapPage({ params }: { params: { code: string } }) {
  const code = String(params?.code ?? "").toUpperCase();
  const [data, setData] = useState<(MmData & { final?: RecapFinal }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shared, setShared] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/public/tournament?code=${encodeURIComponent(code)}`, { cache: "no-store" })
      .then(async (res) => {
        const j = await res.json();
        if (cancelled) return;
        if (!res.ok || j?.error) setError(String(j?.error ?? "Turnier konnte nicht geladen werden"));
        else setData(j);
      })
      .catch(() => !cancelled && setError("Turnier konnte nicht geladen werden"));
    return () => {
      cancelled = true;
    };
  }, [code]);

  const recap = useMemo(() => (data ? tournamentRecap(data, data.final ?? null) : null), [data]);

  // 🔮 Orakel des Abends + ⭐ Meiste XP (Platz 1 der Admin-Tabellen; eine Abfrage beim Öffnen)
  const [extras, setExtras] = useState<{
    tips: { playerId: string; name: string; points: number; hits: number; tips: number }[] | null;
    xp: { playerId: string; name: string; total: number; top: { icon: string; label: string; xp: number }[] }[] | null;
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/public/recap-extras?code=${encodeURIComponent(code)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!cancelled && j?.ok) setExtras({ tips: j.tips ?? null, xp: j.xp ?? null });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [code]);
  const personOf = (playerId: string, name: string) => {
    const r = recap?.standings.find((x) => x.id === playerId);
    return r ? { id: r.id, name: r.name, icon: r.icon, color: r.color } : { id: playerId, name, icon: null, color: null };
  };

  async function share() {
    const url = window.location.href;
    const title = `Rückblick: ${recap?.name ?? "Flipper-Turnier"}`;
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShared("Link kopiert ✔");
    } catch {
      /* abgebrochen */
    }
  }

  if (error) {
    return <div className="mx-auto max-w-md p-6 text-center text-neutral-600">{error}</div>;
  }
  if (!recap) {
    return <div className="mx-auto max-w-md p-6 text-center text-neutral-500">Lade Rückblick …</div>;
  }

  const medal = ["", "🥇", "🥈", "🥉"];
  const podiumOrder = [2, 1, 3]; // Podest-Optik: 2 – 1 – 3
  const heights: Record<number, string> = { 1: "h-24", 2: "h-16", 3: "h-12" };

  return (
    <div className="min-h-screen bg-gradient-to-b from-indigo-950 via-indigo-900 to-neutral-100 pb-10">
      <div className="mx-auto max-w-md px-4 pt-8">
        {/* Kopf */}
        <div className="text-center text-white">
          <div className="text-xs font-bold uppercase tracking-[0.3em] text-indigo-300">Turnier-Rückblick</div>
          <h1 className="mt-1 text-3xl font-black leading-tight">{recap.name}</h1>
          <div className="mt-2 text-sm font-semibold text-indigo-100">
            {formatLabel(recap.format)}
            {recap.playMinutes ? <span className="text-indigo-200"> · ⏱️ {recap.playMinutes} Min. je Durchgang</span> : null}
          </div>
          {recap.date || recap.location ? (
            <div className="mt-0.5 text-xs text-indigo-300">
              {[
                recap.date ? new Date(recap.date).toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" }) : null,
                recap.location ? `📍 ${recap.location}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
          ) : null}
          {!recap.finished ? (
            <div className="mx-auto mt-3 inline-block rounded-full bg-amber-400/20 px-3 py-1 text-xs font-semibold text-amber-200">
              Turnier läuft noch – vorläufiger Stand
            </div>
          ) : null}
        </div>

        {/* Podest */}
        {recap.podium.length ? (
          <div className="mt-6 flex items-end justify-center gap-3">
            {podiumOrder.map((place) => {
              const list = recap.podium.filter((p) => p.place === place);
              if (!list.length) return <div key={place} className="w-24" />;
              return (
                <div key={place} className="flex w-24 flex-col items-center text-center text-white">
                  <div className="flex -space-x-2">
                    {list.map((p) => (
                      <Face key={p.id} p={p} size={place === 1 ? "h-14 w-14 text-3xl" : "h-11 w-11 text-2xl"} />
                    ))}
                  </div>
                  <div className="mt-1 w-full truncate text-sm font-bold">{list.map((p) => p.name).join(" & ")}</div>
                  <div className="text-xs text-indigo-200">{list[0].points} Pkt</div>
                  <div
                    className={`mt-1 flex w-full items-start justify-center rounded-t-lg bg-white/15 pt-1 text-2xl ${heights[place]}`}
                  >
                    {medal[place]}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        <div className="mt-4 space-y-3">
          {recap.finalWinner ? (
            <Tile emoji="🏆" title="Super-Finale">
              <div className="flex items-center gap-3">
                <Face p={recap.finalWinner} />
                <div>
                  <div className="text-lg font-black">{recap.finalWinner.name}</div>
                  <div className="text-sm text-neutral-500">gewinnt das Super-Finale</div>
                </div>
              </div>
            </Tile>
          ) : null}

          {recap.topScore ? (
            <Tile emoji="💥" title="Höchster Score des Abends">
              <div className="flex items-center gap-3">
                <Face p={recap.topScore} />
                <div className="min-w-0">
                  <div className="text-2xl font-black tabular-nums">{fmt.format(recap.topScore.score)}</div>
                  <div className="truncate text-sm text-neutral-500">
                    {recap.topScore.name} an {recap.topScore.machineIcon ? `${recap.topScore.machineIcon} ` : ""}
                    {recap.topScore.machine}
                  </div>
                </div>
              </div>
            </Tile>
          ) : null}

          {recap.climber ? (
            <Tile emoji="🚀" title="Größte Aufholjagd">
              <div className="flex items-center gap-3">
                <Face p={recap.climber} />
                <div>
                  <div className="text-lg font-black">{recap.climber.name}</div>
                  <div className="text-sm text-neutral-500">
                    von Platz {recap.climber.from} auf Platz {recap.climber.to}{" "}
                    <span className="font-bold text-emerald-600">▲{recap.climber.from - recap.climber.to}</span>
                  </div>
                </div>
              </div>
            </Tile>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            {recap.mostWins ? (
              <Tile emoji="🔥" title="Meiste Siege">
                <div className="text-lg font-black leading-tight">{recap.mostWins.names.join(" & ")}</div>
                <div className="text-sm text-neutral-500">
                  {recap.mostWins.wins}× Platz 1 {recap.rotation ? "an einem Flipper" : "im Match"}
                </div>
              </Tile>
            ) : null}
            {recap.steps >= 2 ? (
              <Tile emoji="👑" title="Führungswechsel">
                <div className="text-3xl font-black tabular-nums">{recap.leadChanges}</div>
                <div className="text-sm text-neutral-500">
                  in {recap.steps} {recap.rotation ? "Durchgängen" : "Runden"}
                </div>
              </Tile>
            ) : null}
          </div>

          {recap.duel ? (
            <Tile emoji="⚔️" title={(recap.duelsTied?.length ?? 0) > 1 ? "Duelle des Abends" : "Duell des Abends"}>
              <div className="space-y-2">
                {(recap.duelsTied?.length ? recap.duelsTied : [recap.duel]).slice(0, 3).map((d, i) => (
                  <div key={`${d.a}|${d.b}|${i}`} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 flex-1 truncate text-right text-lg font-black">{d.a}</span>
                    <span className="shrink-0 rounded-lg bg-neutral-900 px-3 py-1 text-lg font-black tabular-nums text-white">
                      {d.winsA} : {d.winsB}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-lg font-black">{d.b}</span>
                  </div>
                ))}
              </div>
              <div className="mt-1 text-center text-xs text-neutral-500">
                {recap.duel.games} direkte Begegnungen
                {(recap.duelsTied?.length ?? 0) > 1 ? " · gleiche Bilanz" : ""}
                {(recap.duelsTied?.length ?? 0) > 3 ? ` · + ${recap.duelsTied.length - 3} weitere` : ""}
              </div>
            </Tile>
          ) : null}

          {data && recap.standings.length >= 2 && recap.steps >= 1 ? (
            <Tile emoji="📈" title="Verlauf · Punkte nach jeder Runde">
              <RecapRaceChart
                data={data}
                players={recap.standings.map((r) => ({ id: r.id, name: r.name, icon: r.icon, color: r.color }))}
              />
            </Tile>
          ) : null}

          {recap.winStreak || recap.steady || recap.constant?.players.length ? (
            <div className="grid grid-cols-2 gap-3">
              {recap.winStreak ? (
                <Tile emoji="🔥" title="Siegesserie">
                  <div className="text-lg font-black leading-tight">{recap.winStreak.names.join(" & ")}</div>
                  <div className="text-sm text-neutral-500">
                    <span className="font-bold text-emerald-600">{recap.winStreak.length}× Platz 1</span> in Folge
                    {recap.winStreak.names.length === 1
                      ? ` (${recap.rotation ? "Durchgang" : "Runde"} ${recap.winStreak.from}–${recap.winStreak.to})`
                      : ""}
                  </div>
                </Tile>
              ) : null}
              {recap.constant?.players.length ? (
                // 🧊 nach jedem Durchgang/jeder Runde derselbe Platz im Leaderboard
                <Tile emoji="🧊" title="Mister Konstant">
                  <div className="space-y-1">
                    {recap.constant.players.map((p) => (
                      <div key={p.id} className="leading-tight">
                        <div className="text-lg font-black">{p.name}</div>
                        <div className="text-sm text-neutral-500">
                          durchgehend Platz {p.place}
                          {p.place === 1 ? " · 🏁 Start-Ziel-Sieg" : ""}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-1 text-xs text-neutral-400">
                    nach jedem {recap.rotation ? "Durchgang" : "Runde"} von {recap.constant.fromStep} bis {recap.constant.toStep}
                  </div>
                </Tile>
              ) : recap.steady ? (
                <Tile emoji="🧊" title="Mister Konstant">
                  <div className="text-lg font-black leading-tight">
                    {(recap.steadyTied?.length ? recap.steadyTied : [recap.steady]).map((p) => p.name).join(" · ")}
                  </div>
                  <div className="text-sm text-neutral-500">
                    {recap.steady.lasts === 0 ? "nie Letzter" : `nur ${recap.steady.lasts}× Letzter`} in {recap.steady.games} Spielen
                  </div>
                </Tile>
              ) : null}
            </div>
          ) : null}

          {recap.paused.length ? (
            <Tile emoji="⏭️" title="Ausgesetzt">
              <div className="divide-y divide-neutral-100">
                {recap.paused.map((p) => (
                  <div key={p.name} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                    <span className="min-w-0 truncate font-semibold">{p.name}</span>
                    <span className="shrink-0 text-neutral-500">
                      <span className="font-black tabular-nums text-neutral-800">{p.count}</span>{" "}
                      {p.count === 1 ? "Durchgang" : "Durchgänge"}
                    </span>
                  </div>
                ))}
              </div>
            </Tile>
          ) : null}

          {recap.eloWinner ? (
            <Tile emoji="📈" title="Elo-Gewinner">
              <div className="flex items-center gap-3">
                <Face p={recap.eloWinner} />
                <div>
                  <div className="text-lg font-black">{recap.eloWinner.name}</div>
                  <div className="text-sm text-neutral-500">
                    <span className="font-bold text-emerald-600">+{recap.eloWinner.delta}</span> → Elo {recap.eloWinner.now}
                  </div>
                </div>
              </div>
            </Tile>
          ) : null}

          {extras?.tips?.length ? (
            <Tile emoji="🔮" title="Orakel des Abends">
              <div className="space-y-2">
                {extras.tips.map((w) => (
                  <div key={w.playerId} className="flex items-center gap-3">
                    <Face p={personOf(w.playerId, w.name)} />
                    <div>
                      <div className="text-lg font-black">{w.name}</div>
                      <div className="text-sm text-neutral-500">
                        <span className="font-bold text-violet-600">{w.points.toLocaleString("de-DE")} Tipp-Punkte</span> · {w.hits} von {w.tips} richtig
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Tile>
          ) : null}

          {extras?.xp?.length ? (
            <Tile emoji="⭐" title="Meiste XP">
              <div className="space-y-2">
                {extras.xp.map((w) => (
                  <div key={w.playerId} className="flex items-center gap-3">
                    <Face p={personOf(w.playerId, w.name)} />
                    <div className="min-w-0">
                      <div className="text-lg font-black">{w.name}</div>
                      <div className="text-sm text-neutral-500">
                        <span className="font-bold text-amber-600">{w.total.toLocaleString("de-DE")} XP</span>
                        {w.top.length ? (
                          <span>
                            {" "}
                            ·{" "}
                            {w.top.map((k) => (
                              <span key={k.label} className="mr-1.5 whitespace-nowrap" title={k.label}>
                                {k.icon} {k.xp}
                              </span>
                            ))}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Tile>
          ) : null}

          {recap.machineTops.length ? (
            <Tile emoji="🎰" title="Highscore je Flipper">
              <div className="divide-y divide-neutral-100">
                {recap.machineTops.map((m) => (
                  <div key={m.machine} className="flex items-center gap-2 py-1.5 text-sm">
                    <span className="min-w-0 flex-1 truncate font-semibold">
                      {m.machineIcon ? <span className="mr-1">{m.machineIcon}</span> : null}
                      {m.machine}
                    </span>
                    <span className="shrink-0 text-neutral-500">{m.name}</span>
                    <span className="w-24 shrink-0 text-right font-bold tabular-nums">{fmt.format(m.score)}</span>
                  </div>
                ))}
              </div>
            </Tile>
          ) : null}

          {recap.closest.length ? (
            <Tile emoji="⚡" title="Knappste Ergebnisse">
              <div className="divide-y divide-neutral-100">
                {recap.closest.map((c, i) => (
                  <div key={i} className="py-2 text-sm">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate font-bold">
                        {c.a} <span className="font-normal text-neutral-400">vor</span> {c.b}
                      </span>
                      <span className="shrink-0 font-black tabular-nums text-emerald-600">
                        {c.gap === 0 ? "Gleichstand" : `${c.pct.toLocaleString("de-DE")} %`}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2 text-xs text-neutral-500">
                      <span className="min-w-0 truncate">
                        {c.machineIcon ? <span className="mr-1">{c.machineIcon}</span> : null}
                        {c.machine} · um Platz {c.place}
                      </span>
                      <span className="shrink-0 tabular-nums">{fmt.format(c.gap)} Pkt</span>
                    </div>
                  </div>
                ))}
              </div>
            </Tile>
          ) : null}

          <Tile emoji="🔢" title="In Zahlen">
            <div className="grid grid-cols-2 gap-2 text-center">
              <div>
                <div className="text-2xl font-black tabular-nums">{recap.facts.players}</div>
                <div className="text-xs text-neutral-500">Spieler</div>
              </div>
              <div>
                <div className="text-2xl font-black tabular-nums">{recap.facts.machines}</div>
                <div className="text-xs text-neutral-500">Flipper</div>
              </div>
              <div>
                <div className="text-2xl font-black tabular-nums">{recap.facts.games}</div>
                <div className="text-xs text-neutral-500">Spiele</div>
              </div>
              <div>
                <div className="text-xl font-black tabular-nums">{fmt.format(recap.facts.scoreSum)}</div>
                <div className="text-xs text-neutral-500">Punkte auf den Flippern</div>
              </div>
            </div>
          </Tile>

          {recap.standings.length ? (
            <Tile emoji="📋" title={recap.finished ? "Endstand" : "Aktueller Stand"}>
              <div className="divide-y divide-neutral-100">
                {recap.standings.map((r) => (
                  <div key={r.id} className="flex items-center gap-2 py-1.5 text-sm">
                    <span className="w-7 shrink-0 text-center font-black tabular-nums">
                      {r.place >= 1 && r.place <= 3 ? medal[r.place] : r.place}
                    </span>
                    <Face p={r} size="h-7 w-7 text-sm" />
                    <span className="min-w-0 flex-1 truncate font-semibold">
                      {r.name}
                      {r.isBot ? <span className="ml-1 text-xs">🤖</span> : null}
                      {r.pauses > 0 ? (
                        <span
                          className="ml-1.5 text-[11px] font-normal text-neutral-400"
                          title={`${r.pauses}× ausgesetzt`}
                        >
                          ⏭️{r.pauses}
                        </span>
                      ) : null}
                    </span>
                    <span className="shrink-0 text-xs text-neutral-400" title="Siege">
                      {r.wins}× 🥇
                    </span>
                    {r.eloEnd != null ? (
                      <span className="flex w-12 shrink-0 flex-col items-end leading-tight" title="Elo am Turnierende / Änderung">
                        <span className="text-xs font-semibold tabular-nums text-neutral-700">{r.eloEnd}</span>
                        {r.eloDelta != null ? (
                          <span
                            className={`text-[10px] font-semibold tabular-nums ${
                              r.eloDelta > 0 ? "text-emerald-600" : r.eloDelta < 0 ? "text-rose-600" : "text-neutral-400"
                            }`}
                          >
                            {r.eloDelta > 0 ? "+" : ""}
                            {r.eloDelta}
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                    {/* Block-Punkte direkt vor der Endsumme (mit Abstand zur Elo) */}
                    <span className="ml-2 flex shrink-0 items-baseline justify-end gap-1.5">
                      {r.blockPoints ? (
                        <span className="min-w-[3.25rem] text-right text-xs tabular-nums text-neutral-400">
                          {r.blockPoints.map((b, bi) => (
                            <span key={bi}>
                              {bi > 0 ? <span className="px-0.5 text-neutral-300">|</span> : null}
                              {b}
                            </span>
                          ))}
                        </span>
                      ) : null}
                      <span className="min-w-[1.75rem] text-right font-black tabular-nums">{r.points}</span>
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-1 flex justify-end gap-3 text-[10px] text-neutral-400">
                {recap.standings.some((r) => r.pauses > 0) ? <span>⏭️ = ausgesetzt</span> : null}
                {recap.standings.some((r) => r.eloEnd != null) ? <span>Elo (±)</span> : null}
                {recap.standings[0]?.blockPoints ? (
                  <span>{recap.standings[0].blockPoints.map((_, i) => `Block ${i + 1}`).join(" | ")}</span>
                ) : null}
                <span>Punkte</span>
              </div>
            </Tile>
          ) : null}

          {recap.standings.filter((r) => r.avgPos != null).length >= 2 ? (
            <Tile emoji="📊" title="Ø Platzierung je Spiel">
              <div className="divide-y divide-neutral-100">
                {(() => {
                  const list = recap.standings
                    .filter((r) => r.avgPos != null)
                    .slice()
                    .sort((a, b) => (a.avgPos as number) - (b.avgPos as number) || b.games - a.games || a.name.localeCompare(b.name));
                  return list.map((r) => {
                    const rank = 1 + list.filter((o) => (o.avgPos as number) < (r.avgPos as number)).length;
                    return (
                      <div key={r.id} className="flex items-center gap-2 py-1.5 text-sm">
                        <span className="w-7 shrink-0 text-center font-black tabular-nums">{rank}</span>
                        <Face p={r} size="h-7 w-7 text-sm" />
                        <span className="min-w-0 flex-1 truncate font-semibold">
                          {r.name}
                          {r.isBot ? <span className="ml-1 text-xs">🤖</span> : null}
                        </span>
                        <span className="shrink-0 text-xs text-neutral-400">{r.games} Spiele</span>
                        <span className="w-12 shrink-0 text-right font-black tabular-nums">
                          {(r.avgPos as number).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    );
                  });
                })()}
              </div>
              <div className="mt-1 text-right text-[10px] text-neutral-400">Ø Platz (kleiner = besser)</div>
            </Tile>
          ) : null}

          {/* 📈 Bilanz: Scores im Vergleich zum eigenen Ø (nur mit Vergleichswerten) */}
          <BalanceTable code={code} data={data} frame={(t) => <Tile emoji="📈" title="Bilanz zum eigenen Ø">{t}</Tile>} />

          <button
            type="button"
            onClick={share}
            className="w-full rounded-2xl bg-emerald-600 py-3 text-base font-bold text-white shadow-sm active:scale-[0.99]"
          >
            📤 Rückblick teilen
          </button>
          {shared ? <div className="text-center text-sm text-neutral-600">{shared}</div> : null}
        </div>
      </div>
    </div>
  );
}
