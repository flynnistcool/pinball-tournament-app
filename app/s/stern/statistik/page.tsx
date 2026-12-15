"use client";
/* eslint-disable @next/next/no-img-element -- Logos/Abzeichen kommen von Stern (fremde Adressen) */

// 📺 /s/stern/statistik – deine Stern-Statistik für den Fernseher im Flipperraum (ohne Login):
// Profil + Abzeichen, Bestwerte je Spiel, Erfolge je Spiel, seltenste/neueste Erfolge und nächste Ziele.
// Daten: /api/public/stern-tv/stats (nur aus der DB, nur Anzeige-Felder).

import { useMemo } from "react";
import { TvStage, useTvData, num, ago, chunk, type Slide } from "@/components/stern/tv/TvStage";
import type { SternTvStats } from "@/lib/stern/tv";

const SLIDE_MS = 15 * 1000;
const pct = (v: number) => `${new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 }).format(v)} %`;

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-3xl bg-slate-900/80 px-8 py-6 ring-1 ring-white/10">
      <div className="text-3xl text-slate-400">{label}</div>
      <div className="text-7xl font-black tabular-nums">{value}</div>
      {sub ? <div className="text-2xl text-slate-500">{sub}</div> : null}
    </div>
  );
}

function ProfileSlide({ d }: { d: SternTvStats }) {
  const p = d.profile;
  return (
    <div className="flex h-full gap-10">
      <div className="flex w-[520px] shrink-0 flex-col items-center justify-center gap-6 rounded-[36px] bg-slate-900/80 ring-1 ring-white/10">
        <div className="flex h-64 w-64 items-center justify-center overflow-hidden rounded-full ring-8 ring-white/10" style={{ background: d.user?.color || "#1e293b" }}>
          {d.user?.avatarUrl ? <img src={d.user.avatarUrl} alt="" className="h-full w-full object-cover" /> : <span className="text-8xl font-black">{d.user?.initials}</span>}
        </div>
        <div className="text-7xl font-black">{d.user?.username || "–"}</div>
        {d.user?.initials ? <div className="text-4xl font-bold tracking-[.3em] text-amber-300">{d.user.initials}</div> : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-8">
        <div className="grid grid-cols-3 gap-6">
          <Stat label="XP" value={num(p?.xp)} />
          <Stat label="Erfolge" value={num(p?.achievements)} />
          <Stat label="Spiele" value={num(p?.gamesPlayed)} />
          <Stat label="Spieltage" value={num(p?.daysPlayed)} />
          <Stat label="Tage am Stück" value={num(p?.dayStreak)} sub={p?.bestDayStreak ? `Rekord ${num(p.bestDayStreak)}` : undefined} />
          <Stat label="Wochen am Stück" value={num(p?.weekStreak)} />
        </div>
        {d.badges.length ? (
          <div className="flex min-h-0 flex-1 flex-wrap content-start gap-5 rounded-3xl bg-slate-900/60 p-6 ring-1 ring-white/10">
            {d.badges.slice(0, 16).map((b) => (
              <div key={b.name} className="relative" title={b.name}>
                <img src={b.url} alt={b.name} className="h-24 w-24 object-contain" />
                {b.count > 1 ? <span className="absolute -right-2 -top-2 rounded-full bg-amber-400 px-2 text-xl font-bold text-black">{b.count}×</span> : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function TitlesSlide({ rows }: { rows: SternTvStats["titles"] }) {
  return (
    <div className="flex h-full flex-col gap-4">
      <div className="grid grid-cols-[440px_1fr_1fr_1fr_220px] gap-6 px-6 text-3xl text-slate-400">
        <span>Spiel</span>
        <span className="text-right">Bestwert</span>
        <span className="text-right">Ø</span>
        <span className="text-right">Zuletzt</span>
        <span className="text-right">Rang</span>
      </div>
      {rows.map((t) => (
        <div key={t.name} className="grid flex-1 grid-cols-[440px_1fr_1fr_1fr_220px] items-center gap-6 rounded-3xl bg-slate-900/80 px-6 ring-1 ring-white/10">
          <div
            className="flex h-full max-h-28 items-center justify-center rounded-2xl bg-cover bg-center px-4 py-2"
            style={
              t.background
                ? { backgroundImage: `linear-gradient(rgba(2,6,23,.35), rgba(2,6,23,.35)), url("${t.background}")` }
                : { background: `linear-gradient(120deg, ${t.from || "#334155"}, ${t.to || "#0f172a"})` }
            }
          >
            {t.logo ? <img src={t.logo} alt={t.name} className="max-h-20 max-w-full object-contain drop-shadow-[0_0_6px_rgba(0,0,0,.95)] drop-shadow-[0_3px_10px_rgba(0,0,0,.8)]" /> : <span className="truncate text-3xl font-black">{t.name}</span>}
          </div>
          <span className="text-right text-5xl font-black tabular-nums text-amber-200">{num(t.best)}</span>
          <span className="text-right text-4xl tabular-nums text-slate-300">{num(t.avg)}</span>
          <span className="text-right text-4xl tabular-nums text-slate-300">
            {num(t.last)}
            <span className="block text-2xl text-slate-500">{ago(t.lastDate)}</span>
          </span>
          <span className="text-right text-3xl text-sky-300">{t.percentile !== null ? `Top ${pct(Math.max(0.1, 100 - t.percentile))}` : "–"}</span>
        </div>
      ))}
    </div>
  );
}

function TrophiesSlide({ rows }: { rows: SternTvStats["trophies"] }) {
  return (
    <div className="grid h-full grid-cols-2 content-start gap-x-10 gap-y-5">
      {rows.map((g) => {
        const share = g.total ? Math.min(1, (g.earned || 0) / g.total) : 0;
        return (
          <div key={g.name} className="flex items-center gap-6 rounded-3xl bg-slate-900/80 px-6 py-4 ring-1 ring-white/10">
            <div
              className="flex h-20 w-44 shrink-0 items-center justify-center rounded-2xl bg-white/10 bg-cover bg-center px-2"
              style={g.background ? { backgroundImage: `linear-gradient(rgba(2,6,23,.35), rgba(2,6,23,.35)), url("${g.background}")` } : undefined}
            >
              {g.logo ? <img src={g.logo} alt={g.name} className="max-h-16 max-w-full object-contain drop-shadow-[0_0_6px_rgba(0,0,0,.95)] drop-shadow-[0_3px_10px_rgba(0,0,0,.8)]" /> : <span className="text-4xl">🏆</span>}
            </div>
            <div className="min-w-0 flex-1">
              <div className="mb-2 truncate text-3xl font-bold">{g.name}</div>
              <div className="h-5 overflow-hidden rounded-full bg-slate-700">
                <div className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-300" style={{ width: `${share * 100}%` }} />
              </div>
            </div>
            <span className="w-48 text-right text-4xl font-bold tabular-nums">
              {num(g.earned)}
              <span className="text-2xl text-slate-500"> / {num(g.total)}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function HighlightsSlide({ d }: { d: SternTvStats }) {
  return (
    <div className="grid h-full grid-cols-3 gap-8">
      <div className="flex flex-col gap-4 rounded-[32px] bg-slate-900/80 p-8 ring-1 ring-white/10">
        <h2 className="text-4xl font-black text-fuchsia-300">💎 Seltenste Erfolge</h2>
        {d.rarest.map((l, i) => (
          <div key={i} className="flex items-center gap-4">
            {l.icon ? <img src={l.icon} alt="" className="h-16 w-16 object-contain" /> : null}
            <div className="min-w-0 flex-1">
              <div className="truncate text-3xl font-bold">{l.name}</div>
              <div className="truncate text-2xl text-slate-400">{l.game}</div>
            </div>
            <span className="text-3xl font-bold text-fuchsia-300">{pct(l.rarity)}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-4 rounded-[32px] bg-slate-900/80 p-8 ring-1 ring-white/10">
        <h2 className="text-4xl font-black text-emerald-300">🆕 Zuletzt geschafft</h2>
        {d.recent.map((l, i) => (
          <div key={i} className="flex items-center gap-4">
            {l.icon ? <img src={l.icon} alt="" className="h-16 w-16 object-contain" /> : null}
            <div className="min-w-0 flex-1">
              <div className="truncate text-3xl font-bold">{l.name}</div>
              <div className="truncate text-2xl text-slate-400">
                {l.game} · {ago(l.date)}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-4 rounded-[32px] bg-slate-900/80 p-8 ring-1 ring-white/10">
        <h2 className="text-4xl font-black text-sky-300">🎯 Nächste Ziele</h2>
        {d.nextGoals.map((l, i) => (
          <div key={i} className="min-w-0">
            <div className="truncate text-3xl font-bold">{l.name}</div>
            <div className="truncate text-2xl text-slate-400">
              {l.game} · {pct(l.rarity)} haben es
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function SternStatsTvPage() {
  const { data, error } = useTvData<SternTvStats>("/api/public/stern-tv/stats", "stats");

  const slides = useMemo<Slide[]>(() => {
    if (!data || !data.user) return [];
    const out: Slide[] = [{ key: "profil", title: "Profil", render: () => <ProfileSlide d={data} /> }];
    chunk(data.titles, 6).forEach((rows, i) => out.push({ key: `titel-${i}`, title: "Bestwerte je Spiel", render: () => <TitlesSlide rows={rows} /> }));
    chunk(data.trophies, 12).forEach((rows, i) => out.push({ key: `erfolge-${i}`, title: "Erfolge je Spiel", render: () => <TrophiesSlide rows={rows} /> }));
    if (data.rarest.length || data.recent.length || data.nextGoals.length) out.push({ key: "highlights", title: "Erfolge", render: () => <HighlightsSlide d={data} /> });
    return out;
  }, [data]);

  return (
    <TvStage
      heading={data?.user?.username ? `Stern · ${data.user.username}` : "Stern"}
      slides={slides}
      slideMs={SLIDE_MS}
      footer={error ? <span className="text-red-400">{error}</span> : data?.fetchedAt ? `Statistik von Stern · ${ago(data.fetchedAt)}` : null}
    />
  );
}
