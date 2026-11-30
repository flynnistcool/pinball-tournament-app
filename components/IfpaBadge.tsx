"use client";
// 🌍 Kleines IFPA-Abzeichen "WPPR #17" + Hilfen (Landesname auf Deutsch, Flagge).

type IfpaLike = { wpprRank?: number | null; countryRank?: number | null; countryCode?: string | null } | null | undefined;

/** WPPR-Rang aus profiles.ifpa_data (oder null) */
export function ifpaRankOf(data: unknown): number | null {
  const r = (data as IfpaLike)?.wpprRank;
  return typeof r === "number" && r > 0 ? r : null;
}

/** 🇩🇪 Flagge aus dem 2-Buchstaben-Code */
export function flagOf(code: string | null | undefined): string {
  const c = String(code ?? "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) return "🌍";
  return String.fromCodePoint(...[...c].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}

/** 🏳️ Flagge als kleines Bild (Windows zeigt Flaggen-Emojis nur als Buchstaben) */
export function Flag({ code, className = "" }: { code: string | null | undefined; className?: string }) {
  const c = String(code ?? "").toLowerCase();
  if (!/^[a-z]{2}$/.test(c)) return <span className={className}>🌍</span>;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`https://flagcdn.com/w40/${c}.png`}
      alt={c.toUpperCase()}
      title={countryDe(c, c.toUpperCase())}
      className={"inline-block h-[0.85em] w-auto rounded-[2px] align-[-0.05em] shadow-sm " + className}
      loading="lazy"
    />
  );
}

/** Land auf Deutsch ("DE" → "Deutschland"); sonst der englische Name der IFPA */
export function countryDe(code: string | null | undefined, fallback: string | null | undefined): string {
  const c = String(code ?? "").toUpperCase();
  if (/^[A-Z]{2}$/.test(c)) {
    try {
      const n = new Intl.DisplayNames(["de"], { type: "region" }).of(c);
      if (n && n !== c) return n;
    } catch {
      /* ältere Browser */
    }
  }
  return fallback ?? "";
}

export default function IfpaBadge({ data, variant = "light", className = "" }: { data: unknown; variant?: "light" | "tv"; className?: string }) {
  const rank = ifpaRankOf(data);
  if (!rank) return null;
  const cls =
    variant === "tv"
      ? "rounded-full bg-sky-400/15 px-2 py-0.5 font-semibold text-sky-200 ring-1 ring-sky-300/30"
      : "rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold text-sky-700";
  return (
    <span className={"inline-flex shrink-0 items-center gap-1 tabular-nums " + cls + " " + className} title="IFPA-Weltrangliste (WPPR)">
      🌍 WPPR #{rank.toLocaleString("de-DE")}
    </span>
  );
}
