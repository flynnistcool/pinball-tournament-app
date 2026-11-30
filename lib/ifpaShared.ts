// 🌍 IFPA – reine Hilfen für Server UND Browser (keine Abrufe, kein Schlüssel).

type IfpaLike = {
  photo?: string | null;
  wpprRank?: number | null;
  highestRank?: number | null;
  countryRank?: number | null;
  countryCode?: string | null;
  ratingValue?: number | null;
  events?: number | null;
} | null | undefined;

const asIfpa = (v: unknown): IfpaLike => (v && typeof v === "object" ? (v as IfpaLike) : null);

/** 📸 IFPA-Profilfoto (nur echte Bild-Adressen) */
export function ifpaPhotoOf(data: unknown): string | null {
  const p = asIfpa(data)?.photo;
  if (typeof p !== "string") return null;
  const u = p.trim();
  return /^https?:\/\//i.test(u) ? u : null;
}

/** 📸 eigenes Bild hat Vorrang, sonst IFPA-Foto */
export function avatarOrIfpa(avatarUrl: string | null | undefined, ifpaData: unknown): string | null {
  const own = typeof avatarUrl === "string" && avatarUrl.trim() ? avatarUrl : null;
  return own ?? ifpaPhotoOf(ifpaData);
}

/** Profile-Zeilen (mit avatar_url + ifpa_data) in-place auffüllen und ifpa_data entfernen, wenn gewünscht */
export function fillIfpaAvatars<T extends { avatar_url?: string | null; ifpa_data?: unknown }>(rows: T[] | null | undefined, keepIfpa = false): T[] {
  for (const r of rows ?? []) {
    r.avatar_url = avatarOrIfpa(r.avatar_url, r.ifpa_data);
    if (!keepIfpa) delete r.ifpa_data;
  }
  return rows ?? [];
}

// ─────────────────────────────────────────────────────────────────────────────
// 🏅 IFPA-Erfolge (aus den zwischengespeicherten Werten)

export type IfpaAchievement = { icon: string; title: string; detail: string; tier: "gold" | "silver" | "bronze" };

const WORLD = [10, 50, 100, 250, 500, 1000, 2500, 5000];
const COUNTRY = [1, 3, 10, 25, 50, 100];
const EVENTS = [500, 250, 100, 50, 25, 10];
const RATING = [1900, 1800, 1700, 1600];

const tierOf = (i: number, n: number): IfpaAchievement["tier"] => (i < n / 3 ? "gold" : i < (2 * n) / 3 ? "silver" : "bronze");

export function ifpaAchievements(data: unknown, countryName = "im Land"): IfpaAchievement[] {
  const d = asIfpa(data);
  if (!d) return [];
  const out: IfpaAchievement[] = [];
  const best = d.highestRank ?? d.wpprRank ?? null;
  if (best) {
    const i = WORLD.findIndex((x) => best <= x);
    if (i >= 0)
      out.push({
        icon: "🌍",
        title: `Top ${WORLD[i].toLocaleString("de-DE")} der Welt`,
        detail: `bester WPPR-Rang #${best.toLocaleString("de-DE")}`,
        tier: tierOf(i, WORLD.length),
      });
  }
  if (d.countryRank) {
    const c = d.countryRank;
    const i = COUNTRY.findIndex((x) => c <= x);
    if (i >= 0)
      out.push({
        icon: "🏳️",
        title: COUNTRY[i] === 1 ? `Nr. 1 ${countryName}` : `Top ${COUNTRY[i]} ${countryName}`,
        detail: `aktuell #${c.toLocaleString("de-DE")}`,
        tier: tierOf(i, COUNTRY.length),
      });
  }
  if (d.events) {
    const ev = d.events;
    const i = EVENTS.findIndex((x) => ev >= x);
    if (i >= 0)
      out.push({ icon: "🎟️", title: `${EVENTS[i]} IFPA-Turniere`, detail: `${ev.toLocaleString("de-DE")} gespielt`, tier: tierOf(i, EVENTS.length) });
  }
  if (d.ratingValue) {
    const r = d.ratingValue;
    const i = RATING.findIndex((x) => r >= x);
    if (i >= 0)
      out.push({ icon: "📈", title: `Rating ${RATING[i]}+`, detail: `IFPA-Rating ${Math.round(r).toLocaleString("de-DE")}`, tier: tierOf(i, RATING.length) });
  }
  return out;
}
