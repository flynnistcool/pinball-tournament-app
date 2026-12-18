// 🔮 Tippspiel-Meldungen in den Live-Ticker schreiben (🎯 Volltreffer, 🔮 Orakel des Abends) – nur Server.
// Aufruf: GET /api/public/tips (die Handys der Tipper fragen bei jeder Änderung am Turnier nach).
// Texte + Rechnung: lib/tipsFeed.ts. Gleiche Kennung = gleiche Meldung → wird nur einmal gespeichert.
// Fehler werden geschluckt – der Ticker ist nur Zusatz.

import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanFeedItem, type FeedItemInput } from "@/lib/feed";
import { fetchAllIn } from "@/lib/supabaseChunks";
import { liveLeaderboard, type MmData } from "@/lib/myMatch";
import { NOTIFICATION_SETTINGS_KEY, normalizeNotificationSettings, notifSetting } from "@/lib/notifications";
import type { TipRow } from "@/lib/tips";
import { tipFeedStandings, tipHitItems, tipResultKey, tipsAllDone, tipsOracleItem, type TipFeedState } from "@/lib/tipsFeed";

/** schon geschrieben (je Server-Instanz) – spart Datenbank-Abfragen */
const posted = new Set<string>();
/** dieselbe Server-Instanz rechnet je Turnier höchstens so oft nach */
const MIN_GAP_MS = 8_000;
const lastRun = new Map<string, number>();
/** höchstens so viele Volltreffer auf einmal (z. B. alle Plätze-Tipps am Ende) */
const MAX_HITS_PER_RUN = 6;

/** Vorrunden-Leaderboard wie am Handy (gleiche Reihenfolge → gleiche Wertung der Plätze-Tipps) – auch für die 🔮 Tipp-Rangliste im Admin */
export async function loadLeaderboard(sb: SupabaseClient, tournamentId: string, status: string | null) {
  const [pl, rd] = await Promise.all([
    sb.from("players").select("id, name, profile_id").eq("tournament_id", tournamentId),
    sb.from("rounds").select("id, format, number").eq("tournament_id", tournamentId),
  ]);
  const players = (pl.data ?? []) as { id: string; name: string | null; profile_id: string | null }[];
  const rounds = (rd.data ?? []) as { id: string; format: string | null; number: number | null }[];
  const roundIds = rounds.map((r) => String(r.id));
  const ma = roundIds.length
    ? await fetchAllIn<{ id: string; round_id: string; machine_id: string | null }>(roundIds, (chunk) =>
        sb.from("matches").select("id, round_id, machine_id").in("round_id", chunk)
      )
    : { data: [] as { id: string; round_id: string; machine_id: string | null }[], error: null };
  const matchIds = ma.data.map((m) => String(m.id));
  const mp = matchIds.length
    ? await fetchAllIn<{ match_id: string; player_id: string; position: number | null; score: number | null }>(matchIds, (chunk) =>
        sb.from("match_players").select("match_id, player_id, position, score").in("match_id", chunk)
      )
    : { data: [] as { match_id: string; player_id: string; position: number | null; score: number | null }[], error: null };
  const profIds = Array.from(new Set(players.map((p) => p.profile_id).filter((x): x is string => !!x)));
  const { data: profs } = profIds.length
    ? await sb.from("profiles").select("id, is_bot, exclude_from_stats").in("id", profIds)
    : { data: [] as { id: string; is_bot: boolean | null; exclude_from_stats: boolean | null }[] };
  const machineIds = Array.from(new Set(ma.data.map((m) => m.machine_id).filter((x): x is string => !!x)));
  const { data: machines } = machineIds.length
    ? await sb.from("machines").select("id, name").in("id", machineIds)
    : { data: [] as { id: string; name: string | null }[] };
  const data = {
    tournament: { status },
    players,
    machines: (machines ?? []) as { id: string; name: string | null }[],
    rounds,
    matches: ma.data,
    match_players: mp.data,
    profiles: (profs ?? []) as { id: string; is_bot: boolean | null; exclude_from_stats: boolean | null }[],
  } as unknown as MmData;
  const rows = liveLeaderboard(data).rows;
  const machineName = new Map(((machines ?? []) as { id: string; name: string | null }[]).map((m) => [String(m.id), String(m.name ?? "")]));
  return {
    humanOrder: rows.filter((r) => !r.placeholder && !r.isBot).map((r) => r.id),
    nameOf: (id: string) => String(players.find((p) => String(p.id) === String(id))?.name ?? "?"),
    machineOfMatch: (mid: string) => {
      const m = ma.data.find((x) => String(x.id) === String(mid));
      return (m?.machine_id ? machineName.get(String(m.machine_id)) : null) || null;
    },
  };
}

export async function postTipsFeed(
  sb: SupabaseClient,
  t: { id: string; status?: string | null },
  st: TipFeedState,
  rows: readonly TipRow[],
  now = Date.now()
): Promise<void> {
  try {
    const tid = String(t.id);
    if (!rows.length) return;
    if (now - (lastRun.get(tid) ?? 0) < MIN_GAP_MS) return;
    // erste Rechnung ohne Leaderboard: ist überhaupt etwas Neues entschieden?
    const tFinished = t.status === "finished";
    const allDone = tipsAllDone(st, tFinished);
    const quick = tipFeedStandings(rows, { ...st, finished: false }, []);
    const decidedKeys = quick.flatMap((s) => s.tips.filter((x) => x.hit === true).map((x) => `tipHit|${s.player_id}|${tipResultKey(x)}`));
    const placesDecided = st.finished && rows.some((r) => /^place[123]$/.test(r.kind));
    const open =
      decidedKeys.some((k) => !posted.has(`${tid}|${k}`)) || (placesDecided && !posted.has(`${tid}|places`)) || (allDone && !posted.has(`${tid}|tipsOracle`));
    if (!open) return;
    lastRun.set(tid, now);

    // Schalter (🔔 Meldungen & Sounds): nur schreiben, was irgendwo angezeigt wird
    const { data: setRow } = await sb.from("app_settings").select("value").eq("key", NOTIFICATION_SETTINGS_KEY).maybeSingle();
    const settings = normalizeNotificationSettings((setRow as { value?: unknown } | null)?.value);
    const shown = (kind: string) => notifSetting(settings, kind, "ticker").enabled || notifSetting(settings, kind, "tv").enabled;

    const lb = await loadLeaderboard(sb, tid, t.status ?? null);
    const standings = tipFeedStandings(rows, st, lb.humanOrder);
    const ctx = { nameOf: lb.nameOf, machineOfMatch: lb.machineOfMatch, st };

    const hitItems = shown("tipHit") ? tipHitItems(standings, ctx) : [];
    const items: FeedItemInput[] = hitItems.filter((x) => !posted.has(`${tid}|${x.key}`)).slice(0, MAX_HITS_PER_RUN);
    const oracle = allDone && shown("tipsOracle") ? tipsOracleItem(standings, ctx) : null;
    if (oracle && !posted.has(`${tid}|tipsOracle`)) items.push(oracle);

    if (items.length) {
      const feedRows = items
        .map(cleanFeedItem)
        .filter((x): x is FeedItemInput => !!x)
        .map((it) => ({
          tournament_id: tid,
          event_key: it.key,
          kind: it.kind,
          icon: it.icon,
          title: it.title,
          body: it.body,
          player_ids: it.players ?? [],
          data: it.data ?? null,
        }));
      const { error } = await sb.from("tournament_feed").upsert(feedRows, { onConflict: "tournament_id,event_key", ignoreDuplicates: true });
      if (error) return;
      for (const it of items) posted.add(`${tid}|${it.key}`);
    }
    // alles Entschiedene ist erledigt (auch Treffer, die zu klein für den Ticker waren)
    for (const k of decidedKeys) if (!hitItems.some((x) => x.key === k)) posted.add(`${tid}|${k}`);
    if (placesDecided && items.filter((x) => x.kind === "tipHit").length < MAX_HITS_PER_RUN) posted.add(`${tid}|places`);
    if (allDone && (oracle || !shown("tipsOracle") || !tipsOracleItem(standings, ctx))) posted.add(`${tid}|tipsOracle`);
  } catch {
    /* Ticker ist nur Zusatz */
  }
}
