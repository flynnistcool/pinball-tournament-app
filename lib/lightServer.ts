// 💡 LED-Licht: Lage einer Location sammeln (Server) → lib/lightScene.ts entscheidet das Preset.
// Genutzt von /api/public/light (Brücke im WLAN) und /api/light (Admin-Fenster).

import type { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllIn } from "@/lib/supabaseChunks";
import { machineKey } from "@/lib/machineStats";
import { effectiveMinutes } from "@/lib/playMinutes";
import { FX_KEY, ORDER_KEY, type DisplayFxState } from "@/lib/displayFx";
import { pickTournament } from "@/lib/infoDisplayServer";
import { loadRunByCode } from "@/lib/adventureServer";
import { fightEnemy } from "@/lib/adventureDisplay";
import {
  LIGHT_KEY,
  LIGHT_STATE_KEY,
  LIGHT_TIMER_KEY,
  decideLight,
  newTournamentBest,
  normalizeLightSettings,
  type LightDecision,
  type LightFacts,
  type LightSettings,
} from "@/lib/lightScene";

type Sb = ReturnType<typeof supabaseAdmin>;
type BestState = { code: string | null; bests: Record<string, number>; tbAt: number | null };

/** Rekord-Meldungen im Ticker so lange berücksichtigen */
const FEED_WINDOW_MS = 60_000;

export async function findLocation(sb: Sb, name: string): Promise<{ id: string; name: string } | null> {
  if (!name.trim()) return null;
  const { data } = await sb.from("locations").select("id, name");
  const loc = ((data ?? []) as { id: string; name: string | null }[]).find((l) => machineKey(l.name) === machineKey(name));
  return loc ? { id: String(loc.id), name: String(loc.name ?? "") } : null;
}

async function getSetting(sb: Sb, key: string): Promise<unknown> {
  const { data } = await sb.from("app_settings").select("value").eq("key", key).maybeSingle();
  return (data as { value?: unknown } | null)?.value ?? null;
}

export async function setSetting(sb: Sb, key: string, value: unknown): Promise<string | null> {
  const { error } = await sb.from("app_settings").upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: "key" });
  return error ? error.message : null;
}

export async function loadLightSettings(sb: Sb, locationName: string): Promise<LightSettings> {
  return normalizeLightSettings(await getSetting(sb, LIGHT_KEY(machineKey(locationName))));
}

/** Bestwert je Flipper im Turnier (machineKey → Score) */
async function machineBests(sb: Sb, tournamentId: string): Promise<Record<string, number>> {
  const [{ data: rounds }, { data: machines }] = await Promise.all([
    sb.from("rounds").select("id").eq("tournament_id", tournamentId),
    sb.from("machines").select("id, name").eq("tournament_id", tournamentId),
  ]);
  const roundIds = ((rounds ?? []) as { id: string }[]).map((r) => String(r.id));
  if (!roundIds.length) return {};
  const nameOf = new Map(((machines ?? []) as { id: string; name: string | null }[]).map((m) => [String(m.id), machineKey(m.name)]));
  const ms = await fetchAllIn<{ id: string; machine_id: string | null }>(roundIds, (chunk) =>
    sb.from("matches").select("id, machine_id").in("round_id", chunk).order("id")
  );
  if (ms.error) return {};
  const keyOfMatch = new Map(ms.data.map((m) => [String(m.id), m.machine_id ? nameOf.get(String(m.machine_id)) ?? "" : ""]));
  const mps = await fetchAllIn<{ match_id: string; score: number | string | null }>(
    ms.data.map((m) => String(m.id)),
    (chunk) => sb.from("match_players").select("match_id, player_id, score").in("match_id", chunk).order("match_id").order("player_id")
  );
  if (mps.error) return {};
  const out: Record<string, number> = {};
  for (const mp of mps.data) {
    const s = Number(mp.score);
    const k = keyOfMatch.get(String(mp.match_id));
    if (!k || mp.score == null || mp.score === "" || !Number.isFinite(s) || s <= 0) continue;
    if (out[k] == null || s > out[k]) out[k] = s;
  }
  return out;
}

/** La-Ola-Zeitfenster aus dem gespeicherten Effekt (lib/displayFx.ts) */
function waveWindow(fx: DisplayFxState | null, order: unknown): { from: number; to: number } | null {
  if (!fx || !Number.isFinite(Number(fx.startAt))) return null;
  const n = Array.isArray(order) ? Math.max(1, order.length) : 1;
  const steps = fx.kind === "flash" ? 0 : fx.kind === "olaBack" ? 2 * (n - 1) : n - 1;
  return { from: fx.startAt, to: fx.startAt + steps * fx.stepMs + fx.durMs };
}

/** "Timer abgelaufen": Ende des laufenden Timers merken – die App löscht den Timer ~1,5 s nach Ablauf ("off"),
 *  danach gilt das gemerkte Ende noch für die Einblendung. Wurde der Timer vorzeitig gestoppt → vergessen. */
async function timerEnd(sb: Sb, locName: string, code: string, timer: LightFacts["timer"], now: number): Promise<number | null> {
  const key = LIGHT_TIMER_KEY(machineKey(locName));
  const memoRaw = (await getSetting(sb, key)) as { code?: string; endAt?: number } | null;
  const memo = memoRaw && memoRaw.code === code && Number.isFinite(Number(memoRaw.endAt)) ? Number(memoRaw.endAt) : null;
  if (timer?.state === "running" && timer.endAt != null) {
    if (memo !== timer.endAt) await setSetting(sb, key, { code, endAt: timer.endAt });
    return timer.endAt;
  }
  if (timer) return null; // pausiert / Countdown vor dem Start
  if (memo == null) return null;
  if (memo > now) {
    await setSetting(sb, key, null); // vorzeitig gestoppt
    return null;
  }
  return memo;
}

export async function loadLightFacts(sb: Sb, loc: { id: string; name: string }): Promise<LightFacts> {
  const now = Date.now();
  const facts: LightFacts = {
    tournament: false,
    finishedRecently: false,
    timer: null,
    timerEndAt: null,
    boss: false,
    events: [],
    wave: null,
  };

  const [fxRaw, orderRaw] = await Promise.all([getSetting(sb, FX_KEY(loc.name)), getSetting(sb, ORDER_KEY(loc.name))]);
  facts.wave = waveWindow(fxRaw as DisplayFxState | null, orderRaw);

  const { t, final } = await pickTournament(sb, loc.id);
  facts.finishedRecently = !!final;
  const cur = t ?? final;
  if (!cur) return facts;
  facts.tournament = !!t;

  // 🏆 Allzeit-Rekord: frische Ticker-Meldung "record"
  const { data: feed } = await sb
    .from("tournament_feed")
    .select("kind, created_at")
    .eq("tournament_id", cur.id)
    .gte("created_at", new Date(now - FEED_WINDOW_MS).toISOString())
    .limit(20);
  for (const f of (feed ?? []) as { kind: string | null; created_at: string | null }[]) {
    const at = f.created_at ? Date.parse(String(f.created_at)) : NaN;
    if (f.kind === "record" && Number.isFinite(at)) facts.events.push({ situation: "allTimeRecord", at });
  }

  if (!t) return facts;

  // ⏱️ Round the Pinball: Timer + Spielzeit
  if (t.format === "rotation" && t.rotation_timer) {
    const tm = t.rotation_timer as { state?: string | null; endAt?: number | null; remainingMs?: number | null };
    const { data: pm } = await sb.from("tournaments").select("play_minutes").eq("id", t.id).maybeSingle();
    const total = effectiveMinutes(t.format, (pm as { play_minutes?: number | null } | null)?.play_minutes ?? null) * 60_000;
    facts.timer = {
      state: tm.state ?? null,
      endAt: tm.endAt != null && Number.isFinite(Number(tm.endAt)) ? Number(tm.endAt) : null,
      remainingMs: tm.remainingMs != null && Number.isFinite(Number(tm.remainingMs)) ? Number(tm.remainingMs) : null,
      totalMs: total,
    };
  }
  if (t.format === "rotation") facts.timerEndAt = await timerEnd(sb, loc.name, String(t.code), facts.timer, now);

  // 🗺️ Abenteuer: Boss-Kampf, frische Sieg-/Game-Over-Meldungen
  const { data: adv } = await sb.from("tournaments").select("adventure_run_id").eq("id", t.id).maybeSingle();
  if ((adv as { adventure_run_id?: string | null } | null)?.adventure_run_id) {
    const ar = await loadRunByCode(sb, String(t.code)).catch(() => null);
    const run = ar?.run;
    if (run) {
      facts.boss = !!fightEnemy(run.map.data, run.state)?.bossPct;
      for (const n of run.state.displayNews ?? []) {
        const at = Date.parse(String(n.at));
        if (!Number.isFinite(at)) continue;
        if (n.kind === "win") facts.events.push({ situation: "advWin", at });
        if (n.kind === "gameover") facts.events.push({ situation: "gameOver", at });
      }
    }
    return facts;
  }

  // ⭐ Turnier-Highscore: Bestwerte je Flipper mit dem Merkzettel vergleichen
  const bests = await machineBests(sb, String(t.id));
  const stateKey = LIGHT_STATE_KEY(machineKey(loc.name));
  const prevRaw = (await getSetting(sb, stateKey)) as Partial<BestState> | null;
  const prev: BestState | null = prevRaw && typeof prevRaw === "object"
    ? { code: prevRaw.code ?? null, bests: (prevRaw.bests ?? {}) as Record<string, number>, tbAt: prevRaw.tbAt ?? null }
    : null;
  const code = String(t.code);
  let tbAt = prev && prev.code === code ? prev.tbAt : null;
  if (newTournamentBest(prev, code, bests)) tbAt = now;
  const changed = !prev || prev.code !== code || JSON.stringify(prev.bests) !== JSON.stringify(bests) || prev.tbAt !== tbAt;
  if (changed) await setSetting(sb, stateKey, { code, bests, tbAt });
  if (tbAt) facts.events.push({ situation: "tournamentHighscore", at: tbAt });
  return facts;
}

export async function currentLight(sb: Sb, loc: { id: string; name: string }): Promise<{ settings: LightSettings; decision: LightDecision }> {
  const [settings, facts] = await Promise.all([loadLightSettings(sb, loc.name), loadLightFacts(sb, loc)]);
  return { settings, decision: decideLight(settings, facts, Date.now()) };
}
