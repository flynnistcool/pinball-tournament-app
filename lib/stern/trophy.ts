// 🏅 Trophy Room auswerten (XP, Achievements, Serien, Seltenheit, Bestwerte je Ausführung)
// Reine Funktionen ohne Stern-Zugriff. Stern liefert diese Werte nicht per JSON-Schnittstelle,
// sondern nur auf den Insider-Webseiten (/trophy-room/...). Übernommen aus der Stern-Statistik-App.
// Ändert Stern diese Seiten, kann das Auslesen ausfallen – der Rest der App ist davon nicht betroffen.

import { enclosingObject, readObject } from "./flight";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Obj = Record<string, any>;

const toInt = (v: unknown): number | null => {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n;
};

function decodeEntities(s: string): string {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export type TrophyProfile = {
  xp: number | null;
  achievements: number | null;
  verifiedAchievements: number | null;
  gamesPlayed: number | null;
  daysPlayed: number | null;
  weeksPlayed: number | null;
  dayStreak: number | null;
  bestDayStreak: number | null;
  weekStreak: number | null;
  isPro: boolean;
};
export type TrophyGame = { titleId: string; name: string; logo: string | null; earned: number | null; total: number | null; xp: number | null };
export type GameInfo = {
  name?: string;
  wideLogo?: string | null;
  squareLogo?: string | null;
  background?: string | null;
  gradientStart?: string | null;
  gradientStop?: string | null;
};
export type EditionBest = {
  titleId: string;
  name: string;
  edition: string | null;
  score: number | null;
  rank: string | null;
  date: string | null;
  info: GameInfo;
};
export type TrophyLevel = {
  name: string;
  description: string;
  points: number | null;
  rarity: number;
  earned: boolean;
  verified: boolean;
  date: string | null;
  icon: string | null;
};
export type TrophyGroup = { name: string; image: string | null; progressive: boolean; progress: number | null; levels: TrophyLevel[] };
export type TrophyDetail = { game: GameInfo | null; groups: TrophyGroup[] };

/** Profilwerte von /trophy-room/badges – nur ausgewählte Felder (keine E-Mail, Adresse oder QR-Daten) */
export function parseProfile(text: string): TrophyProfile {
  const marker = text.indexOf('"player_score"');
  const start = marker >= 0 ? text.lastIndexOf('"user":{', marker) : -1;
  if (start < 0) throw new Error("Profilwerte nicht gefunden");
  const u = readObject(text, start + '"user":'.length) as Obj | null;
  if (!u) throw new Error("Profilwerte nicht lesbar");
  return {
    xp: toInt(u.player_score),
    achievements: toInt(u.nonverified_achievements),
    verifiedAchievements: toInt(u.verified_achievements),
    gamesPlayed: toInt(u.games_played),
    daysPlayed: toInt(u.days_played),
    weeksPlayed: toInt(u.weeks_played),
    dayStreak: toInt(u.consecutive_days_played),
    bestDayStreak: toInt(u.max_consecutive_days_played),
    weekStreak: toInt(u.consecutive_weeks_played),
    isPro: Boolean(u.is_pro),
  };
}

/** Achievement-Karten je Spiel von /trophy-room/achievements (HTML) */
export function parseGames(html: string): TrophyGame[] {
  const page = html.replace(/<!-- -->/g, "");
  const games = new Map<string, TrophyGame>();
  for (const m of page.matchAll(/href="\/trophy-room\/achievements\/(\d+)"/g)) {
    const titleId = m[1];
    if (games.has(titleId)) continue;
    const at = m.index ?? 0;
    const after = page.slice(at, at + 1500);
    const count = after.match(/<h5[^>]*>\s*([\d,]+)\s*\/\s*([\d,]+)\s*<\/h5>/);
    const xp = after.match(/<h5[^>]*>\s*XP\s*([\d,]+)\s*<\/h5>/);
    if (!count || !xp) continue;
    const before = page.slice(Math.max(0, at - 4000), at);
    const imgs = [...before.matchAll(/<img\b[^>]*?\balt="([^"]*)"[^>]*?\bsrc="([^"]*)"/g)];
    const last = imgs[imgs.length - 1];
    let logo: string | null = null;
    if (last) {
      const urlParam = decodeEntities(last[2]).match(/[?&]url=([^&]+)/);
      logo = urlParam ? decodeURIComponent(urlParam[1]) : null;
    }
    games.set(titleId, {
      titleId,
      name: last ? decodeEntities(last[1]) : `Spiel ${titleId}`,
      logo,
      earned: toInt(count[1]),
      total: toInt(count[2]),
      xp: toInt(xp[1]),
    });
  }
  if (!games.size) throw new Error("Keine Achievement-Karten gefunden");
  return [...games.values()];
}

const ACHIEVEMENT_RE = /"achievement-(?:[^"\\]|\\.)*",\{/g;

/** Alle Achievements eines Spiels von /trophy-room/achievements/<id> */
export function parseGameDetail(text: string): TrophyDetail {
  const groups: TrophyGroup[] = [];
  let game: GameInfo | null = null;
  for (const m of text.matchAll(ACHIEVEMENT_RE)) {
    const raw = readObject(text, (m.index ?? 0) + m[0].length - 1) as Obj | null;
    if (!raw || !Array.isArray(raw.levels)) continue;
    if (!game && raw.gameInfo) {
      const g = raw.gameInfo as Obj;
      game = {
        name: g.name,
        wideLogo: g.variable_width_logo,
        squareLogo: g.square_logo,
        background: g.primary_background,
        gradientStart: g.gradient_start,
        gradientStop: g.gradient_stop,
      };
    }
    groups.push({
      name: raw.name || "",
      image: raw.image || null,
      progressive: Boolean(raw.isProgressive),
      progress: toInt(raw.progressCount),
      levels: (raw.levels as Obj[]).map((l) => {
        const u: Obj = l.user_data && typeof l.user_data === "object" ? l.user_data : {};
        const earned = u.completed === true;
        return {
          name: l.name || "",
          description: l.description || "",
          points: toInt(l.points),
          rarity: Math.round(Number(l.percentage || 0) * 10000) / 100,
          earned,
          verified: earned && (u.is_verified === true || u.verified === true),
          date: earned ? u.date || u.completion_timestamp || null : null,
          icon: l.icon_url || raw.image || null,
        };
      }),
    });
  }
  if (!groups.length) throw new Error("Keine Achievements gefunden");
  return { game, groups };
}

/** Bestwert je Spiel und Ausführung (Pro / Premium / LE) von /trophy-room/scores */
export function parseEditionBests(text: string): EditionBest[] {
  // Wiederholte Objekte schickt Next.js als Verweis wie "$43:props:...:gameInfo" → Abschnitte merken
  const chunkStarts = [...text.matchAll(/(?:^|\n)([0-9a-f]+):/g)].map((m) => ({ id: m[1], at: (m.index ?? 0) + m[0].length }));
  const chunkText = (id: string) => {
    const idx = chunkStarts.findIndex((c) => c.id === id);
    return idx < 0 ? "" : text.slice(chunkStarts[idx].at, chunkStarts[idx + 1]?.at ?? text.length);
  };
  const resolveGameInfo = (value: unknown): Obj | null => {
    if (value && typeof value === "object") return value as Obj;
    const ref = typeof value === "string" && value.match(/^\$([0-9a-f]+):/);
    if (!ref) return null;
    const chunk = chunkText(ref[1]);
    const at = chunk.indexOf('"gameInfo":{');
    return at < 0 ? null : (readObject(chunk, at + '"gameInfo":'.length) as Obj | null);
  };
  const out: EditionBest[] = [];
  let i = -1;
  while ((i = text.indexOf('"date_played"', i + 1)) >= 0) {
    const row = enclosingObject(text, i) as Obj | null;
    if (!row || row.stats === null || row.stats === undefined) continue;
    const gi = resolveGameInfo(row.gameInfo);
    if (!gi || gi.pk === undefined) continue;
    out.push({
      titleId: String(gi.pk),
      name: gi.name,
      edition: row.title || null,
      score: toInt(row.stats),
      rank: row.percentageStats || null,
      date: row.date_played ? String(row.date_played).replace(" ", "T") : null,
      info: {
        name: gi.name,
        wideLogo: gi.variable_width_logo,
        squareLogo: gi.square_logo,
        gradientStart: gi.gradient_start,
        gradientStop: gi.gradient_stop,
      },
    });
  }
  return out;
}

export type HighlightLevel = TrophyLevel & { group: string; titleId: string; game: string };
export type TrophyHighlights = { rarest: HighlightLevel[]; nextGoals: HighlightLevel[]; recent: HighlightLevel[]; gamesWithDetails: number };

/** Seltenste Erfolge, nächste Ziele, zuletzt freigeschaltet – über alle Spiele */
export function computeHighlights(games: TrophyGame[], details: Record<string, TrophyDetail>): TrophyHighlights {
  const levels: HighlightLevel[] = [];
  for (const g of games) {
    const d = details[g.titleId];
    if (!d) continue;
    for (const group of d.groups) for (const l of group.levels) levels.push({ ...l, group: group.name, titleId: g.titleId, game: g.name });
  }
  const earned = levels.filter((l) => l.earned);
  return {
    rarest: [...earned].sort((a, b) => a.rarity - b.rarity).slice(0, 15),
    nextGoals: levels.filter((l) => !l.earned).sort((a, b) => b.rarity - a.rarity).slice(0, 12),
    recent: earned
      .filter((l) => l.date)
      .sort((a, b) => Date.parse(b.date!) - Date.parse(a.date!))
      .slice(0, 12),
    gamesWithDetails: Object.keys(details).length,
  };
}
