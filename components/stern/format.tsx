// Gemeinsame Anzeige-Helfer für den Stern-Reiter

const numberFormat = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
const percentFormat = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" });

export const fmtNum = (v: number | null | undefined) => (v === null || v === undefined || Number.isNaN(Number(v)) ? "–" : numberFormat.format(Math.round(Number(v))));
export const fmtDate = (v: string | null | undefined) => (v ? dateFormat.format(new Date(v)) : "–");
export const fmtTime = (v: string | null | undefined) => (v ? timeFormat.format(new Date(v)) : "–");
export const fmtDateTime = (v: string | null | undefined) => (v ? `${fmtDate(v)}, ${fmtTime(v)} Uhr` : "–");
export const fmtPercent = (v: number | null | undefined) => `${percentFormat.format(Number(v) || 0)} %`;

/** Seltenheit wie in Videospielen: Anteil aller Spieler, die es geschafft haben */
export function rarityTier(percent: number): { label: string; className: string } {
  if (percent < 1) return { label: "Legendär", className: "bg-amber-100 text-amber-800" };
  if (percent < 5) return { label: "Episch", className: "bg-purple-100 text-purple-800" };
  if (percent < 15) return { label: "Selten", className: "bg-sky-100 text-sky-800" };
  return { label: "Häufig", className: "bg-neutral-100 text-neutral-600" };
}

export function RarityTag({ percent }: { percent: number }) {
  const t = rarityTier(percent);
  return <span className={"rounded px-1.5 py-0.5 text-[11px] font-semibold " + t.className}>{t.label}</span>;
}

/** Umschalter wie „Mit mir / Alle“ */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-full border p-0.5 text-sm">
      {options.map(([key, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          className={"whitespace-nowrap rounded-full px-3 py-1 " + (value === key ? "bg-black text-white" : "text-neutral-600")}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
