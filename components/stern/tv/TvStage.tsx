"use client";

// 📺 Grundgerüst der Stern-TV-Seiten: feste 1920×1080-Bühne, die aufs Fenster skaliert wird (jeder Fernseher sieht
// gleich aus), Kopfzeile mit Uhr, automatisch wechselnde Ansichten mit Fortschrittsbalken.
// Punkte unten antippen (Maus, Touch, Fernbedienung mit OK): springt zu der Ansicht und hält an;
// den leuchtenden Punkt nochmal antippen = läuft weiter. Tastatur zusätzlich: ← → blättern, Leertaste = anhalten.

import { useEffect, useState, type ReactNode } from "react";

export const W = 1920;
export const H = 1080;

export type Slide = { key: string; title: string; render: () => ReactNode };

export function useStageScale(): number {
  const [s, setS] = useState(1);
  useEffect(() => {
    const fit = () => setS(Math.min(window.innerWidth / W, window.innerHeight / H));
    fit();
    window.addEventListener("resize", fit);
    window.visualViewport?.addEventListener("resize", fit);
    const id = setInterval(fit, 2000); // falls sich die Größe ohne Ereignis ändert
    return () => {
      window.removeEventListener("resize", fit);
      window.visualViewport?.removeEventListener("resize", fit);
      clearInterval(id);
    };
  }, []);
  return s;
}

function Clock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 10 * 1000);
    return () => clearInterval(id);
  }, []);
  return <span className="tabular-nums">{now ? now.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) : ""}</span>;
}

export function TvStage({ heading, slides, slideMs, footer }: { heading: string; slides: Slide[]; slideMs: number; footer?: ReactNode }) {
  const scale = useStageScale();
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const count = slides.length;
  const cur = count ? slides[idx % count] : null;

  useEffect(() => {
    if (paused || count < 2) return;
    const id = setTimeout(() => {
      setIdx((i) => (i + 1) % count);
      setStartedAt(Date.now());
    }, slideMs);
    return () => clearTimeout(id);
  }, [idx, paused, count, slideMs]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") setIdx((i) => (i + 1) % Math.max(1, count));
      else if (e.key === "ArrowLeft") setIdx((i) => (i - 1 + Math.max(1, count)) % Math.max(1, count));
      else if (e.key === " ") setPaused((p) => !p);
      else return;
      setStartedAt(Date.now());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [count]);

  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <div
        className="absolute left-1/2 top-1/2 flex flex-col bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 text-white"
        style={{ width: W, height: H, transform: `translate(-50%, -50%) scale(${scale})` }}
      >
        <header className="flex items-center gap-6 px-14 pt-9">
          <span className="text-5xl">⭐</span>
          <h1 className="text-5xl font-black tracking-tight">{heading}</h1>
          <span className="text-3xl font-semibold text-slate-400">{cur?.title}</span>
          <span className="ml-auto text-5xl font-bold text-slate-200">
            <Clock />
          </span>
        </header>
        <main className="relative min-h-0 flex-1 px-14 py-7">
          {cur ? (
            <div key={cur.key} className="h-full animate-[sternTvIn_600ms_ease-out]">
              {cur.render()}
            </div>
          ) : (
            <div className="flex h-full items-center justify-center text-4xl text-slate-400">Noch keine Daten – bitte im Stern-Reiter einmal „Aktualisieren“.</div>
          )}
        </main>
        <footer className="flex items-center gap-6 px-14 pb-7 text-2xl text-slate-500">
          <div className="flex items-center gap-1">
            {slides.map((s, i) => {
              const active = i === idx % Math.max(1, count);
              return (
                <button
                  key={s.key}
                  type="button"
                  aria-label={`${s.title} (${i + 1} von ${count})`}
                  onClick={() => {
                    if (active) setPaused((p) => !p);
                    else {
                      setIdx(i);
                      setPaused(true);
                    }
                    setStartedAt(Date.now());
                  }}
                  className="flex h-14 items-center justify-center px-1.5 outline-none focus-visible:ring-4 focus-visible:ring-sky-400 rounded-full"
                >
                  <span
                    className={
                      "block h-6 rounded-full transition-all " +
                      (active ? (paused ? "w-16 bg-amber-400 ring-4 ring-amber-200/60" : "w-16 bg-amber-400") : "w-6 bg-slate-600 hover:bg-slate-400")
                    }
                  />
                </button>
              );
            })}
          </div>
          {paused ? <span className="text-amber-400">⏸ angehalten – leuchtenden Punkt antippen zum Weiterlaufen</span> : null}
          <span className="ml-auto">{footer}</span>
        </footer>
        {!paused && count > 1 ? (
          <div key={`${idx}-${startedAt}`} className="absolute bottom-0 left-0 h-1.5 bg-amber-400/80" style={{ animation: `sternTvBar ${slideMs}ms linear forwards` }} />
        ) : null}
      </div>
      <style>{`
        @keyframes sternTvIn { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: none; } }
        @keyframes sternTvBar { from { width: 0; } to { width: 100%; } }
      `}</style>
    </div>
  );
}

/** Daten laden (alle 60 s) + Stern-Abgleich anstoßen (alle 5 Min., der Server bremst zusätzlich) */
export function useTvData<T>(url: string, refreshWhat: "tv" | "stats"): { data: T | null; error: string | null } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const j = (await (await fetch(`${url}?ts=${Date.now()}`, { cache: "no-store" })).json()) as { ok?: boolean; error?: string } & T;
        if (!alive) return;
        if (j?.ok) {
          setData(j);
          setError(null);
        } else setError(j?.error || "Fehler");
      } catch {
        if (alive) setError("Server nicht erreichbar");
      }
    };
    const refresh = async () => {
      try {
        await fetch(`/api/public/stern-tv/refresh?what=${refreshWhat}&ts=${Date.now()}`, { cache: "no-store" });
        await load();
      } catch {
        /* nächstes Mal */
      }
    };
    void load();
    const t1 = setInterval(() => void load(), 60 * 1000);
    const t2 = setInterval(() => void refresh(), 5 * 60 * 1000);
    const t0 = setTimeout(() => void refresh(), 20 * 1000);
    return () => {
      alive = false;
      clearInterval(t1);
      clearInterval(t2);
      clearTimeout(t0);
    };
  }, [url, refreshWhat]);
  return { data, error };
}

const nf = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
export const num = (v: number | null | undefined) => (v === null || v === undefined || Number.isNaN(Number(v)) ? "–" : nf.format(Math.round(Number(v))));
export const ago = (iso: string | null | undefined) => {
  if (!iso) return "–";
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 2) return "gerade eben";
  if (min < 60) return `vor ${min} Min.`;
  if (min < 48 * 60) return `vor ${Math.round(min / 60)} Std.`;
  return `vor ${Math.round(min / 1440)} Tagen`;
};

export function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
