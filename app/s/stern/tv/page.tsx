"use client";
/* eslint-disable @next/next/no-img-element -- Logos kommen von Stern (fremde Adressen) */

// 📺 /s/stern/tv – Wand-Fernseher im Flipperraum (ohne Login): Highscores je Flipper, laufende Stern-Ranglisten, Neues.
// Daten: /api/public/stern-tv (nur aus der DB). Frisch gehalten über /api/public/stern-tv/refresh (gebremst).

import { useMemo } from "react";
import { TvStage, useTvData, num, ago, chunk, type Slide } from "@/components/stern/tv/TvStage";
import type { SternTvData, TvMachine, TvBoard } from "@/lib/stern/tv";

const SLIDE_MS = 12 * 1000;

function MachineCard({ m }: { m: TvMachine }) {
  const from = m.look?.gradientStart || "#334155";
  const to = m.look?.gradientStop || "#0f172a";
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[36px] bg-slate-900/80 ring-1 ring-white/10">
      <div className="flex h-44 items-center justify-center px-10" style={{ background: `linear-gradient(120deg, ${from}, ${to})` }}>
        {m.look?.wideLogo ? (
          <img src={m.look.wideLogo} alt={m.title} className="max-h-32 max-w-[90%] object-contain drop-shadow-[0_4px_12px_rgba(0,0,0,.5)]" />
        ) : (
          <span className="text-6xl font-black drop-shadow">{m.title}</span>
        )}
      </div>
      <div className="flex flex-1 flex-col justify-center gap-3 px-10 py-6">
        {m.scores.length ? (
          m.scores.map((s, i) =>
            i === 0 ? (
              <div key={i} className="rounded-2xl bg-amber-400/15 px-6 py-4 ring-2 ring-amber-400/60">
                <div className="text-3xl font-bold text-amber-300">👑 {s.label}</div>
                <div className="flex items-baseline gap-5">
                  <span className="min-w-0 flex-1 truncate text-6xl font-black">{s.name}</span>
                  <span className="text-6xl font-bold tabular-nums text-amber-200">{num(s.score)}</span>
                </div>
              </div>
            ) : (
              <div key={i} className="flex items-baseline gap-5 px-6 py-2">
                <span className="w-16 shrink-0 text-4xl font-bold text-slate-500">{s.label}</span>
                <span className="min-w-0 flex-1 truncate text-5xl font-black">{s.name}</span>
                <span className="text-5xl font-bold tabular-nums text-slate-200">{num(s.score)}</span>
              </div>
            )
          )
        ) : (
          <div className="text-center text-3xl text-slate-500">Keine Highscores</div>
        )}
      </div>
      <div className="flex items-center gap-3 px-10 pb-5 text-2xl text-slate-500">
        <span className={"h-4 w-4 rounded-full " + (m.online ? "bg-emerald-400" : "bg-slate-600")} />
        {m.online ? "online" : "offline"}
        <span className="ml-auto">zuletzt gespielt {ago(m.lastPlayed)}</span>
      </div>
    </div>
  );
}

function BoardGames({ board, games }: { board: TvBoard; games: TvBoard["games"] }) {
  return (
    <div className="flex h-full flex-col gap-5">
      <div className="flex items-baseline gap-5">
        <h2 className="truncate text-5xl font-black">{board.name}</h2>
        <span className="shrink-0 text-3xl text-slate-400">
          {board.city ? `${board.city} · ` : ""}
          {board.stop ? `bis ${new Date(board.stop).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}` : "läuft"}
        </span>
      </div>
      <div className={"grid min-h-0 flex-1 gap-6 " + (games.length > 3 ? "grid-cols-3 grid-rows-2" : games.length === 3 ? "grid-cols-3" : games.length === 2 ? "grid-cols-2" : "grid-cols-1")}>
        {games.map((g) => (
          <div key={g.name} className="flex flex-col rounded-3xl bg-slate-900/80 p-6 ring-1 ring-white/10">
            <div className="mb-3 truncate text-3xl font-bold text-amber-300">{g.name}</div>
            <div className="flex flex-1 flex-col justify-around">
              {g.entries.map((e) => (
                <div key={e.rank} className={"flex items-baseline gap-4 text-3xl " + (e.me ? "text-sky-300" : "")}>
                  <span className="w-10 font-bold text-slate-500">{e.rank}.</span>
                  <span className="min-w-0 flex-1 truncate font-bold">{e.name}</span>
                  <span className="tabular-nums">{num(e.score)}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function SternTvPage() {
  const { data, error } = useTvData<SternTvData>("/api/public/stern-tv", "tv");

  const slides = useMemo<Slide[]>(() => {
    if (!data) return [];
    const out: Slide[] = [];
    const machines = data.machines.filter((m) => m.scores.length);
    chunk(machines, 2).forEach((pair, i) =>
      out.push({
        key: `hs-${i}`,
        title: "Highscores",
        render: () => (
          <div className="grid h-full grid-cols-2 gap-10">
            {pair.map((m) => (
              <MachineCard key={m.title} m={m} />
            ))}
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
    for (const b of data.boards) {
      chunk(b.games, 6).forEach((games, i) =>
        out.push({ key: `lb-${b.name}-${i}`, title: "Stern-Ranglisten", render: () => <BoardGames board={b} games={games} /> })
      );
    }
    return out;
  }, [data]);

  return (
    <TvStage
      heading="Stern"
      slides={slides}
      slideMs={SLIDE_MS}
      footer={error ? <span className="text-red-400">{error}</span> : data?.fetchedAt ? `Highscores von Stern · ${ago(data.fetchedAt)}` : null}
    />
  );
}
