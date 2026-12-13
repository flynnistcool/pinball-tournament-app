// ▲▼ Platz-Änderung seit der letzten fertigen Runde / dem letzten fertigen Durchgang (lib/rankChange.ts)
export default function RankChangeBadge({
  delta,
  variant = "light",
  className = "",
}: {
  delta?: number | null;
  /** light = Admin/Handy (heller Hintergrund), tv = dunkler TV-Hintergrund */
  variant?: "light" | "tv";
  className?: string;
}) {
  if (!delta) return null;
  const up = delta > 0;
  const tv = variant === "tv";
  return (
    <span
      className={
        "shrink-0 font-bold tabular-nums leading-none " +
        (tv ? "text-base " : "text-[11px] ") +
        (up ? (tv ? "text-emerald-300" : "text-emerald-600") : tv ? "text-rose-300" : "text-red-600") +
        (className ? " " + className : "")
      }
      title={up ? `${delta} Platz/Plätze nach oben` : `${-delta} Platz/Plätze nach unten`}
    >
      {up ? "▲" : "▼"}
      {Math.abs(delta)}
    </span>
  );
}
