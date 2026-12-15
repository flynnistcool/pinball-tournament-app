"use client";
// 🏆 Platzierungen eines K.-o.-Feldes: Podest (2 · 1 · 3) in der Mitte, weitere Plätze rechts daneben.
// Zeigt schon während des Finales, was feststeht (z. B. Platz 3/4 vor dem Großen Finale) – offene Plätze mit „?“.

type Placed = { id: string; name: string; qual_rank: number | null; rank: number };

export default function KoPodium({
  size,
  placed,
  from,
}: {
  /** Spieler im Feld */
  size: number;
  /** feststehende Plätze im Feld (1 = bester im Feld) */
  placed: readonly Placed[];
  /** Platz im Turnier für Feldplatz 1 (A-Feld 1, B-Feld z. B. 5) */
  from: number;
}) {
  const at = (r: number) => placed.find((p) => p.rank === r) ?? null;
  const rest = Array.from({ length: Math.max(0, size - 3) }, (_, i) => i + 4);

  const step = (r: number, h: string, color: string, medal: string) => {
    if (r > size) return <div className="w-28" />;
    const p = at(r);
    return (
      <div className="flex w-28 flex-col items-center justify-end">
        <div className={"mb-1 max-w-full truncate text-center text-sm " + (p ? "font-bold text-neutral-800" : "text-neutral-300")}>
          {p ? p.name : "?"}
        </div>
        {p?.qual_rank ? <div className="mb-1 text-[10px] text-neutral-400">V#{p.qual_rank}</div> : null}
        <div
          className={`relative flex w-full flex-col items-center justify-start overflow-hidden rounded-t-xl pt-1.5 ${h} ${
            p ? `bg-gradient-to-b ${color} shadow-lg ring-1 ring-inset ring-white/40` : "bg-gradient-to-b from-neutral-100 to-neutral-200"
          }`}
        >
          {/* Glanz oben */}
          {p ? <div className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/45 to-transparent" /> : null}
          {p ? <div className="pointer-events-none absolute -left-6 top-0 h-full w-5 rotate-12 bg-white/25 blur-[2px]" /> : null}
          <div className="relative text-xl drop-shadow">{medal}</div>
          <div className={"relative text-sm font-black " + (p ? "text-neutral-700" : "text-neutral-400")}>{from + r - 1}.</div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-wrap items-end justify-center gap-6">
      {/* Podest */}
      <div className="flex items-end gap-1">
        {step(2, "h-16", "from-slate-100 via-slate-200 to-slate-300 shadow-slate-400/40", "🥈")}
        {step(1, "h-24", "from-yellow-100 via-amber-200 to-amber-400 shadow-amber-400/50", "🥇")}
        {step(3, "h-12", "from-orange-100 via-orange-200 to-orange-400 shadow-orange-400/40", "🥉")}
      </div>

      {/* weitere Plätze */}
      {rest.length ? (
        <div className="min-w-[10rem] space-y-1 pb-1">
          {rest.map((r) => {
            const p = at(r);
            return (
              <div key={r} className="flex items-center gap-2 rounded-lg border bg-white px-2 py-1 text-sm">
                <div className="w-7 tabular-nums text-neutral-500">{from + r - 1}.</div>
                <div className={"min-w-0 flex-1 truncate " + (p ? "font-semibold" : "text-neutral-300")}>{p ? p.name : "?"}</div>
                {p?.qual_rank ? <div className="text-[10px] text-neutral-400">V#{p.qual_rank}</div> : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
