"use client";
// 🏆 Platzierungen eines K.-o.-Feldes – hell, aber genau wie der dunkle TV-Look (TvPodium) aufgebaut:
// Überschrift mittig, Podest (2 · 1 · 3) mit Abstand, weitere Plätze darunter, goldener Schein von unten.
// Zeigt schon während des Finales, was feststeht (z. B. Platz 3/4 vor dem Großen Finale) – offene Plätze mit „?“.

type Placed = { id: string; name: string; qual_rank: number | null; rank: number };

export default function KoPodium({
  size,
  placed,
  from,
  scale = 0.55,
  frameless = false,
}: {
  /** Spieler im Feld */
  size: number;
  /** feststehende Plätze im Feld (1 = bester im Feld) */
  placed: readonly Placed[];
  /** Platz im Turnier für Feldplatz 1 (A-Feld 1, B-Feld z. B. 5) */
  from: number;
  /** Verkleinerung (gleiche Größen wie der dunkle TV-Look: Admin 0.55, Handy 0.62) */
  scale?: number;
  /** ohne feine Umrandung (Admin) */
  frameless?: boolean;
}) {
  const at = (r: number) => placed.find((p) => p.rank === r) ?? null;
  const rest = Array.from({ length: Math.max(0, size - 3) }, (_, i) => i + 4);

  const step = (r: number, h: string, grad: string, glow: string, medal: string) => {
    if (r > size) return <div className="w-36" />;
    const p = at(r);
    return (
      <div className="flex w-36 flex-col items-center justify-end">
        <div className={`mb-1 max-w-full truncate text-center text-2xl font-black ${p ? "text-neutral-900" : "text-neutral-300"}`}>
          {p ? p.name : "?"}
        </div>
        <div className="mb-2 h-5 text-sm text-neutral-400">{p?.qual_rank ? `V#${p.qual_rank}` : ""}</div>
        <div
          className={`relative flex w-full flex-col items-center overflow-hidden rounded-t-2xl pt-3 ${h} ${
            p ? `bg-gradient-to-b ${grad} ${glow}` : "bg-gradient-to-b from-neutral-100 to-neutral-200/70 ring-1 ring-neutral-200"
          }`}
        >
          {p ? <div className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/50 to-transparent" /> : null}
          <div className="relative text-4xl drop-shadow">{medal}</div>
          <div className={`relative text-3xl font-black ${p ? "text-slate-900/80" : "text-neutral-400"}`}>{from + r - 1}.</div>
        </div>
      </div>
    );
  };

  return (
    <div style={{ zoom: scale }}>
    <div
      className={
        "relative mx-auto flex w-full max-w-[640px] flex-col overflow-hidden rounded-3xl bg-[radial-gradient(ellipse_at_bottom,rgba(251,191,36,0.24)_0%,rgba(249,115,22,0.08)_45%,rgba(255,255,255,0)_80%)] px-6 pb-6 pt-5" +
        (frameless ? "" : " ring-1 ring-amber-300/40")
      }
    >
      <div className="text-center text-lg font-bold uppercase tracking-[0.3em] text-amber-700/70">🏆 Platzierungen</div>
      <div className="mt-auto flex items-end justify-center gap-3 pt-4">
        {step(2, "h-36", "from-slate-100 via-slate-300 to-slate-400", "shadow-[0_0_30px_rgba(148,163,184,0.45)]", "🥈")}
        {step(1, "h-52", "from-yellow-100 via-amber-300 to-amber-500", "shadow-[0_0_45px_rgba(251,191,36,0.55)]", "🥇")}
        {step(3, "h-24", "from-orange-100 via-orange-300 to-orange-500", "shadow-[0_0_30px_rgba(251,146,60,0.45)]", "🥉")}
      </div>
      {rest.length ? (
        <div className="mt-4 space-y-1.5">
          {rest.map((r) => {
            const p = at(r);
            return (
              <div key={r} className="flex items-center gap-3 rounded-xl bg-white/70 px-3 py-1.5 ring-1 ring-neutral-200">
                <span className="w-10 text-xl font-black tabular-nums text-neutral-400">{from + r - 1}.</span>
                <span className={`min-w-0 flex-1 truncate text-xl ${p ? "font-bold text-neutral-900" : "text-neutral-300"}`}>{p ? p.name : "?"}</span>
                {p?.qual_rank ? <span className="text-sm text-neutral-400">V#{p.qual_rank}</span> : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
    </div>
  );
}
