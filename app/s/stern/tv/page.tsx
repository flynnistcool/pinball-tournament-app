"use client";
/* eslint-disable @next/next/no-img-element -- Logos kommen von Stern (fremde Adressen) */

// 📺 /s/stern/tv – Wand-Fernseher im Flipperraum (ohne Login): Highscores deiner Flipper + neue Highscores.
// Daten: /api/public/stern-tv (nur aus der DB). Frisch gehalten über /api/public/stern-tv/refresh (gebremst).

import { useEffect, useMemo, useState } from "react";
import { TvStage, useTvData, num, ago, chunk, type Slide } from "@/components/stern/tv/TvStage";
import type { SternTvData, TvMachine } from "@/lib/stern/tv";

const SLIDE_MS = 15 * 1000;

function MachineCard({ m }: { m: TvMachine }) {
  const from = m.look?.gradientStart || "#334155";
  const to = m.look?.gradientStop || "#0f172a";
  return (
    <div
      className="flex h-full min-h-0 overflow-hidden rounded-[32px] bg-slate-900 bg-cover bg-center ring-1 ring-white/10"
      style={
        m.background
          ? { backgroundImage: `linear-gradient(90deg, rgba(2,6,23,.15) 0%, rgba(2,6,23,.55) 22%, rgba(2,6,23,.88) 42%, rgba(2,6,23,.93) 100%), url("${m.background}")` }
          : undefined
      }
    >
      {/* links: Logo (über dem Spiel-Artwork, sonst in den Spielfarben) */}
      <div
        className="flex w-[300px] shrink-0 flex-col items-center justify-center gap-4 px-6"
        style={m.background ? undefined : { background: `linear-gradient(160deg, ${from}, ${to})` }}
      >
        {m.look?.wideLogo ? (
          <img src={m.look.wideLogo} alt={m.title} className="max-h-40 max-w-full object-contain drop-shadow-[0_0_6px_rgba(0,0,0,.95)] drop-shadow-[0_3px_10px_rgba(0,0,0,.8)]" />
        ) : (
          <span className="text-center text-4xl font-black drop-shadow">{m.title}</span>
        )}
        <span className="flex items-center gap-2 rounded-full bg-black/35 px-3 py-1 text-xl text-white/85">
          <span className={"h-3 w-3 rounded-full " + (m.online ? "bg-emerald-400" : "bg-slate-400")} />
          {ago(m.lastPlayed)}
        </span>
      </div>
      {/* rechts: Grand Champion + Plätze 1–4 */}
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 px-6 py-4">
        {m.scores.length ? (
          m.scores.map((s, i) =>
            i === 0 ? (
              <div key={i} className="mb-1 rounded-2xl bg-amber-400/15 px-5 py-2 ring-2 ring-amber-400/60">
                <div className="text-2xl font-bold text-amber-300">👑 {s.label}</div>
                <div className="flex items-baseline gap-4">
                  <span className="min-w-0 flex-1 truncate text-5xl font-black">{s.name}</span>
                  <span className="text-5xl font-bold tabular-nums text-amber-200">{num(s.score)}</span>
                </div>
              </div>
            ) : (
              <div key={i} className="flex items-baseline gap-4 px-5 py-0.5">
                <span className="w-12 shrink-0 text-3xl font-bold text-slate-500">{s.label}</span>
                <span className="min-w-0 flex-1 truncate text-4xl font-bold">{s.name}</span>
                <span className="text-4xl font-semibold tabular-nums text-slate-200">{num(s.score)}</span>
              </div>
            )
          )
        ) : (
          <div className="text-center text-3xl text-slate-500">Keine Highscores</div>
        )}
      </div>
    </div>
  );
}

/** 2 Flipper je Ansicht (groß) bzw. 6 (small): oben Artwork mit Logo, unten die Punkte */
function BigMachineCard({ m, small = false }: { m: TvMachine; small?: boolean }) {
  const z = small
    ? { head: "h-[135px]", logo: "max-h-24", gcLabel: "text-2xl", gc: "text-4xl", rankW: "w-10 text-3xl", row: "text-3xl", pad: "px-6", foot: "text-xl" }
    : { head: "h-[250px]", logo: "max-h-44", gcLabel: "text-3xl", gc: "text-6xl", rankW: "w-14 text-4xl", row: "text-5xl", pad: "px-10", foot: "text-2xl" };
  const from = m.look?.gradientStart || "#334155";
  const to = m.look?.gradientStop || "#0f172a";
  return (
    <div
      className="flex h-full min-h-0 flex-col overflow-hidden rounded-[36px] bg-slate-900 bg-cover bg-center ring-1 ring-white/10"
      style={
        m.background
          ? { backgroundImage: `linear-gradient(180deg, rgba(2,6,23,.1) 0%, rgba(2,6,23,.35) 22%, rgba(2,6,23,.9) 40%, rgba(2,6,23,.95) 100%), url("${m.background}")` }
          : { background: `linear-gradient(180deg, ${from} 0%, ${to} 30%, #0f172a 40%)` }
      }
    >
      <div className={`flex ${z.head} shrink-0 items-center justify-center ${z.pad}`}>
        {m.look?.wideLogo ? (
          <img src={m.look.wideLogo} alt={m.title} className={`${z.logo} max-w-[85%]`} style={{ filter: "drop-shadow(0 0 6px rgba(0,0,0,.95)) drop-shadow(0 3px 10px rgba(0,0,0,.8))", objectFit: "contain" }} />
        ) : (
          <span className={`${z.gc} font-black drop-shadow`}>{m.title}</span>
        )}
      </div>
      <div className={`flex flex-1 flex-col justify-center gap-1 ${z.pad} pb-3`}>
        {m.scores.map((s, i) =>
          i === 0 ? (
            <div key={i} className="mb-2 rounded-2xl bg-amber-400/15 px-5 py-2 ring-2 ring-amber-400/60">
              <div className={`${z.gcLabel} font-bold text-amber-300`}>👑 {s.label}</div>
              <div className="flex items-baseline gap-4">
                <span className={`min-w-0 flex-1 truncate ${z.gc} font-black`}>{s.name}</span>
                <span className={`${z.gc} font-bold tabular-nums text-amber-200`}>{num(s.score)}</span>
              </div>
            </div>
          ) : (
            <div key={i} className="flex items-baseline gap-4 px-5 py-0.5">
              <span className={`${z.rankW} shrink-0 font-bold text-slate-500`}>{s.label}</span>
              <span className={`min-w-0 flex-1 truncate ${z.row} font-bold`}>{s.name}</span>
              <span className={`${z.row} font-semibold tabular-nums text-slate-200`}>{num(s.score)}</span>
            </div>
          )
        )}
      </div>
      <div className={`${small ? "hidden" : "flex"} items-center gap-3 ${z.pad} pb-4 ${z.foot} text-slate-400`}>
        <span className={"h-4 w-4 rounded-full " + (m.online ? "bg-emerald-400" : "bg-slate-600")} />
        {m.online ? "online" : "offline"}
        <span className="ml-auto">zuletzt gespielt {ago(m.lastPlayed)}</span>
      </div>
    </div>
  );
}

export default function SternTvPage() {
  const { data, error } = useTvData<SternTvData>("/api/public/stern-tv", "tv");
  // Kacheln je Bild: Einstellung aus dem Stern-Reiter (📺 TV); ?n=2|4|6 in der Adresse geht vor (zum Ausprobieren)
  const [urlN, setUrlN] = useState<number | null>(null);
  useEffect(() => {
    const n = Number(new URLSearchParams(window.location.search).get("n"));
    if ([2, 4, 6].includes(n)) setUrlN(n);
  }, []);
  const perSlide = urlN ?? data?.settings?.perSlide ?? 4;

  const slides = useMemo<Slide[]>(() => {
    if (!data) return [];
    const out: Slide[] = [];
    const machines = data.machines.filter((m) => m.scores.length);
    chunk(machines, perSlide).forEach((pair, i) =>
      out.push({
        key: `hs-${i}`,
        title: "Highscores",
        render: () => (
          <div
            className={
              "grid h-full " + (perSlide === 2 ? "grid-cols-2 grid-rows-1 gap-8" : perSlide === 6 ? "grid-cols-3 grid-rows-2 gap-6" : "grid-cols-2 grid-rows-2 gap-8")
            }
          >
            {pair.map((m) =>
              perSlide === 2 ? <BigMachineCard key={m.title} m={m} /> : perSlide === 6 ? <BigMachineCard key={m.title} m={m} small /> : <MachineCard key={m.title} m={m} />
            )}
          </div>
        ),
      })
    );
    if (data.news.length) {
      out.push({
        key: "news",
        title: "Neu diese Woche",
        render: () => (
          <div className="flex h-full flex-col gap-5">
            <h2 className="text-6xl font-black">🎉 Neue Highscores</h2>
            <div className="grid flex-1 grid-cols-2 content-start gap-6">
              {data.news.map((n, i) => (
                <div key={i} className="flex items-center gap-6 rounded-3xl bg-slate-900/80 px-8 py-6 ring-1 ring-white/10">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-3xl text-slate-400">
                      {n.title}
                      {n.rank === 1 ? " · 👑 Grand Champion" : n.rank ? ` · Platz ${n.rank}` : ""}
                    </div>
                    <div className="truncate text-5xl font-black">{n.name}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-5xl font-bold tabular-nums text-amber-200">{num(n.score)}</div>
                    <div className="text-2xl text-slate-500">{ago(n.at)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ),
      });
    }
    return out;
  }, [data, perSlide]);

  return (
    <TvStage
      heading="Stern"
      slides={slides}
      slideMs={perSlide === 2 ? 12000 : perSlide === 6 ? 18000 : SLIDE_MS}
      footer={error ? <span className="text-red-400">{error}</span> : data?.fetchedAt ? `Highscores von Stern · ${ago(data.fetchedAt)}` : null}
    />
  );
}
