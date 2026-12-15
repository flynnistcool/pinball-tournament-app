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
        <div className={`flex w-full flex-col items-center justify-start rounded-t-lg pt-1 ${h} ${p ? color : "bg-neutral-200"}`}>
          <div className="text-xl">{medal}</div>
          <div className="text-xs font-black text-white/90">{from + r - 1}.</div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-wrap items-end justify-center gap-6">
      {/* Podest */}
      <div className="flex items-end gap-1">
        {step(2, "h-16", "bg-slate-400", "🥈")}
        {step(1, "h-24", "bg-amber-400", "🥇")}
        {step(3, "h-12", "bg-orange-400", "🥉")}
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
