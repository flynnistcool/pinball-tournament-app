// 🏠 Stern-Heimgeräte mit Highscores und Technik-Meldungen (nur Server!)
//
// Aufteilung (für den späteren Umzug in einen Server-Job + Supabase):
// - fetchHomeMachinesRaw(): holt die Rohdaten bei Stern (1 + 2 Anfragen je Gerät, mit Pause)
// - parseHomeMachines():    macht daraus eine schlanke Liste (reine Funktion, ohne Stern)
// - getHomeMachines():      Zwischenspeicher (10 Min.), damit Neuladen der Seite Stern nicht belastet

import { STERN_CMS, STERN_PAUSE_MS, sleep, sternGet } from "./client";

export type SternHighScore = { rank: number; score: number; name: string; initials: string };
export type SternAlert = { message: string; date: string | null };
/** Aussehen eines Titels (breites Logo + Farbverlauf), wie in „Meine Statistiken“ */
export type TitleLook = { wideLogo: string | null; gradientStart: string | null; gradientStop: string | null };
export type SternMachine = {
  id: number;
  title: string;
  titleCode: string;
  model: string;
  online: boolean;
  lastPlayed: string | null;
  image: string | null;
  highScores: SternHighScore[];
  alerts: SternAlert[];
  look?: TitleLook;
};
export type SternHomeOverview = { machines: SternMachine[]; fetchedAt: string };

type RawTitle = {
  name?: string;
  code?: string;
  square_logo?: string;
  primary_background?: string;
  variable_width_logo?: string;
  gradient_start?: string;
  gradient_stop?: string;
};
type RawMachine = {
  id: number;
  archived?: boolean;
  online?: boolean;
  last_played?: string | null;
  model?: { type_name?: string; custom_display_name?: string; title?: RawTitle };
  game_model?: { model_type_name?: string; title?: RawTitle };
};
type RawDetail = {
  last_seven_day_tech_alerts?: { message?: string; date_of_event?: string; date_received?: string }[];
};
type RawHighScores = { high_score?: { score?: string | number; user?: { username?: string; initials?: string } }[] };
export type SternHomeRaw = { machines: RawMachine[]; details: Record<number, RawDetail>; highScores: Record<number, RawHighScores> };

export async function fetchHomeMachinesRaw(): Promise<SternHomeRaw> {
  const list = await sternGet<{ user?: { machines?: RawMachine[] } }>(
    `${STERN_CMS}/v1/portal/user_registered_machines/?group_type=home`
  );
  const machines = (list.user?.machines || []).filter((m) => !m.archived);
  const details: Record<number, RawDetail> = {};
  const highScores: Record<number, RawHighScores> = {};
  for (const m of machines) {
    await sleep(STERN_PAUSE_MS);
    try {
      highScores[m.id] = await sternGet<RawHighScores>(`${STERN_CMS}/v1/portal/game_machine_high_scores/?machine_id=${m.id}`);
    } catch {
      // ein Gerät ohne Highscores soll die Liste nicht verhindern
    }
    await sleep(STERN_PAUSE_MS);
    try {
      details[m.id] = await sternGet<RawDetail>(`${STERN_CMS}/v1/portal/game_machines/${m.id}`);
    } catch {
      // Meldungen fehlen dann für dieses Gerät
    }
  }
  return { machines, details, highScores };
}

export function parseHomeMachines(raw: SternHomeRaw): SternMachine[] {
  return raw.machines
    .map((m): SternMachine => {
      const title = m.model?.title || m.game_model?.title || {};
      const hs = raw.highScores[m.id]?.high_score || [];
      const alerts = raw.details[m.id]?.last_seven_day_tech_alerts || [];
      return {
        id: m.id,
        title: title.name || "Unbekannt",
        titleCode: title.code || "",
        model: m.model?.custom_display_name || m.model?.type_name || m.game_model?.model_type_name || "",
        online: Boolean(m.online),
        lastPlayed: m.last_played || null,
        image: title.square_logo || null,
        look: {
          wideLogo: title.variable_width_logo || null,
          gradientStart: title.gradient_start || null,
          gradientStop: title.gradient_stop || null,
        },
        highScores: hs.map((h, i) => ({
          rank: i + 1,
          score: Number(h.score) || 0,
          name: h.user?.username || "",
          initials: h.user?.initials || "",
        })),
        alerts: alerts
          .filter((a) => a.message && !/^no alerts/i.test(a.message))
          .map((a) => ({ message: String(a.message), date: a.date_of_event || a.date_received || null })),
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title, "de"));
}

const MAX_AGE_MS = 10 * 60 * 1000;
const MIN_REFRESH_MS = 2 * 60 * 1000;
type Cache = { data: SternHomeOverview | null; pending: Promise<SternHomeOverview> | null };
const g = globalThis as typeof globalThis & { __sternHomeCache?: Cache };
const cache: Cache = (g.__sternHomeCache ??= { data: null, pending: null });

/** Liefert die Heimgeräte; fragt Stern höchstens alle 10 Min. (mit "refresh" frühestens nach 2 Min.). */
export async function getHomeMachines(refresh = false): Promise<SternHomeOverview & { fromCache: boolean }> {
  const age = cache.data ? Date.now() - Date.parse(cache.data.fetchedAt) : Infinity;
  if (cache.data && age < (refresh ? MIN_REFRESH_MS : MAX_AGE_MS)) return { ...cache.data, fromCache: true };
  if (!cache.pending) {
    cache.pending = fetchHomeMachinesRaw()
      .then((raw) => ({ machines: parseHomeMachines(raw), fetchedAt: new Date().toISOString() }))
      .finally(() => {
        cache.pending = null;
      });
  }
  try {
    cache.data = await cache.pending;
    return { ...cache.data, fromCache: false };
  } catch (err) {
    // Stern nicht erreichbar → letzten Stand zeigen, wenn vorhanden
    if (cache.data) return { ...cache.data, fromCache: true };
    throw err;
  }
}
