// ⭐ XP-Ränge: 10 Namen × Stufe I–V = 50 Ränge. Reine Rechnung, keine DB.
// Grenzen BESTÄTIGT (Nutzer 2026-12-18, nach /xp-Vorschau): Schwelle(n) = 8·n² + 22·n (n = 0…49), gerundet
// → am Anfang schnell, später langsamer. ⚠️ Untere Grenzen nie mehr verschieben (sonst steigen Spieler ab);
// reicht es oben nicht mehr, neue Stufen ANHÄNGEN.
// 🎭 Rang-Themen: andere Namen – gleiche Grenzen, nur andere Wörter. GLOBAL (Nutzer 2026-12-18): im Admin einstellen,
// gilt dann überall (Admin, Handy, Profil) – gespeichert in app_settings (Schlüssel XP_RANK_THEME_KEY).

export const XP_RANK_NAMES = [
  "Neuling",
  "Lehrling",
  "Stammgast",
  "Kugelschubser",
  "Tilt-Bändiger",
  "Silberkugel",
  "Goldkugel",
  "Multiball-Profi",
  "Flipper-Meister",
  "Legende",
] as const;

export type XpRankTheme = { id: string; label: string; icon: string; names: readonly string[] };

/** je Thema genau 10 Namen, von unten nach oben */
export const XP_RANK_THEMES: readonly XpRankTheme[] = [
  { id: "standard", label: "Standard", icon: "⭐", names: XP_RANK_NAMES },
  {
    id: "starwars",
    label: "Star Wars",
    icon: "🌌",
    names: ["Feuchtfarmer", "Jüngling", "Padawan", "Jedi-Ritter", "Jedi-Wächter", "Jedi-Hüter", "Jedi-Meister", "Ratsmitglied", "Großmeister", "Macht-Legende"],
  },
  {
    id: "startrek",
    label: "Star Trek",
    icon: "🖖",
    names: ["Kadett", "Fähnrich", "Lieutenant j.g.", "Lieutenant", "Lt. Commander", "Commander", "Captain", "Commodore", "Admiral", "Flottenadmiral"],
  },
  {
    id: "xmen",
    label: "X-Men",
    icon: "🧬",
    names: ["Mensch", "Mutant erwacht", "Xavier-Schüler", "Danger-Room-Kadett", "X-Men-Rekrut", "X-Men-Mitglied", "Feldleiter", "Elite-Mutant", "Omega-Level", "Phönix"],
  },
  {
    id: "zauberer",
    label: "Zauberschule",
    icon: "🪄",
    names: ["Muggel", "Erstklässler", "Hauspunkte-Sammler", "Vertrauensschüler", "Schulsprecher", "Quidditch-Kapitän", "Auror", "Ordensmitglied", "Schulleiter", "Zauber-Legende"],
  },
  {
    id: "mittelerde",
    label: "Mittelerde",
    icon: "💍",
    names: ["Hobbit", "Wanderer", "Waldläufer", "Gefährte", "Reiter von Rohan", "Hauptmann von Gondor", "Elbenfürst", "König", "Zauberer", "Ringträger"],
  },
  {
    id: "piraten",
    label: "Piraten",
    icon: "🏴‍☠️",
    names: ["Schiffsjunge", "Deckschrubber", "Matrose", "Kanonier", "Bootsmann", "Steuermann", "Quartiermeister", "Kapitän", "Kommodore", "Piratenkönig"],
  },
  {
    id: "western",
    label: "Wilder Westen",
    icon: "🤠",
    names: ["Greenhorn", "Stallbursche", "Cowboy", "Viehtreiber", "Revolverheld", "Kopfgeldjäger", "Hilfssheriff", "Sheriff", "Marshal", "Legende des Westens"],
  },
  {
    id: "ritter",
    label: "Ritter",
    icon: "🛡️",
    names: ["Bauer", "Stallknecht", "Knappe", "Waffenträger", "Ritter", "Burgherr", "Baron", "Graf", "Herzog", "König"],
  },
  {
    id: "weihnachten",
    label: "Weihnachten",
    icon: "🎄",
    names: ["Schneeflocke", "Plätzchenbäcker", "Wichtel", "Geschenke-Elf", "Oberelf", "Rentier", "Schlittenlenker", "Weihnachtsengel", "Christkind", "Weihnachtsmann"],
  },
  {
    id: "fantasy",
    label: "Fantasy",
    icon: "🧙",
    names: ["Dorftrottel", "Stallbursche", "Abenteurer", "Schwertkämpfer", "Held", "Paladin", "Magier", "Erzmagier", "Drachenreiter", "Drachentöter"],
  },
  {
    id: "halloween",
    label: "Halloween",
    icon: "🎃",
    names: ["Kürbis", "Verkleidetes Kind", "Süßes-Sammler", "Gespenst", "Skelett", "Werwolf", "Hexe", "Vampir", "Kürbiskönig", "Herr der Gruft"],
  },
  {
    id: "silvester",
    label: "Silvester",
    icon: "🎆",
    names: ["Wunderkerze", "Knallerbse", "Tischfeuerwerk", "Böller", "Rakete", "Batterie", "Sektkorken", "Bleigießer", "Mitternachtsheld", "Feuerwerksmeister"],
  },
  {
    id: "metal",
    label: "Heavy Metal",
    icon: "🤘",
    names: ["Zuhörer", "Headbanger", "Roadie", "Garagenband", "Vorband", "Hauptact", "Festival-Headliner", "Gitarrengott", "Rockstar", "Metal-Legende"],
  },
];

/** app_settings-Schlüssel des globalen Rang-Themas (value: { theme }) */
export const XP_RANK_THEME_KEY = "xp_rank_theme";

/** gespeicherten Wert prüfen → Kennung oder null (= Standard) */
export function normalizeXpRankTheme(v: unknown): string | null {
  const id = typeof v === "string" ? v.trim() : "";
  return id && id !== "standard" && XP_RANK_THEMES.some((t) => t.id === id) ? id : null;
}

/** Thema nach Kennung (unbekannt/leer → Standard) */
export function xpRankTheme(id: string | null | undefined): XpRankTheme {
  return XP_RANK_THEMES.find((t) => t.id === id) ?? XP_RANK_THEMES[0];
}

const ROMAN = ["I", "II", "III", "IV", "V"] as const;

function roundNice(x: number): number {
  if (x < 100) return Math.round(x / 10) * 10;
  if (x < 1000) return Math.round(x / 50) * 50;
  return Math.round(x / 100) * 100;
}

/** XP-Schwellen je Rang (Index 0 = Neuling I = 0 XP) */
export const XP_RANK_THRESHOLDS: readonly number[] = Array.from({ length: XP_RANK_NAMES.length * 5 }, (_, n) =>
  n === 0 ? 0 : roundNice(8 * n * n + 22 * n)
);

export type XpRank = {
  /** 0…49 */
  index: number;
  name: string;
  /** „I“…„V“ */
  step: string;
  /** z. B. „Stammgast III“ */
  label: string;
  /** XP, ab denen dieser Rang gilt */
  from: number;
  /** XP für den nächsten Rang (null = höchster Rang) */
  next: number | null;
  /** 0…1 Fortschritt bis zum nächsten Rang (1 beim höchsten) */
  progress: number;
};

export function xpRank(xp: number, themeId?: string | null): XpRank {
  const v = Math.max(0, Number(xp) || 0);
  let i = 0;
  while (i + 1 < XP_RANK_THRESHOLDS.length && v >= XP_RANK_THRESHOLDS[i + 1]) i++;
  const from = XP_RANK_THRESHOLDS[i];
  const next = i + 1 < XP_RANK_THRESHOLDS.length ? XP_RANK_THRESHOLDS[i + 1] : null;
  const name = xpRankTheme(themeId).names[Math.floor(i / 5)] ?? XP_RANK_NAMES[Math.floor(i / 5)];
  const step = ROMAN[i % 5];
  return {
    index: i,
    name,
    step,
    label: `${name} ${step}`,
    from,
    next,
    progress: next == null ? 1 : Math.min(1, (v - from) / (next - from)),
  };
}

// ── 🎖️ Rang-Ring ums Spieler-Symbol (Nutzer 2026-12-18: am Namen ist kein Platz → Ring + Antippen) ──────────
/** Farbe je Rang-Name (10 Stufen); Neuling = kein Ring */
export const XP_RANK_TIER_COLORS: readonly (string | null)[] = [
  null, // Neuling
  "#a16207", // Lehrling – bronze
  "#0ea5e9", // Stammgast – blau
  "#22c55e", // Kugelschubser – grün
  "#a855f7", // Tilt-Bändiger – lila
  "#94a3b8", // Silberkugel – silber
  "#f59e0b", // Goldkugel – gold
  "#f97316", // Multiball-Profi – orange
  "#ef4444", // Flipper-Meister – rot
  "#facc15", // Legende – gold mit dunklem Außenring
];

/** 🔢 Eckplättchen mit der Rang-Nummer (1–50): Hintergrund in der Farbe des Rangs + gut lesbare Schrift */
export function xpRankBadgeColors(index: number): { bg: string; fg: string } {
  const tier = Math.max(0, Math.min(XP_RANK_TIER_COLORS.length - 1, Math.floor(index / 5)));
  const bg = XP_RANK_TIER_COLORS[tier] ?? "#9ca3af";
  const light = ["#94a3b8", "#f59e0b", "#facc15", "#22c55e", "#9ca3af"].includes(bg);
  return tier === XP_RANK_TIER_COLORS.length - 1 ? { bg: "#111827", fg: "#facc15" } : { bg, fg: light ? "#111827" : "#ffffff" };
}

/** CSS box-shadow für den Ring (null = kein Ring) – braucht keinen Platz; gap = Abstand (px) für Symbole mit eigenem Rand */
export function xpRankRingShadow(index: number | null | undefined, gap = 0): string | null {
  if (index == null || index < 0) return null;
  const tier = Math.min(XP_RANK_TIER_COLORS.length - 1, Math.floor(index / 5));
  const c = XP_RANK_TIER_COLORS[tier];
  if (!c) return null;
  return tier === XP_RANK_TIER_COLORS.length - 1 ? `0 0 0 ${2 + gap}px ${c}, 0 0 0 ${4 + gap}px #111827` : `0 0 0 ${2 + gap}px ${c}`;
}
