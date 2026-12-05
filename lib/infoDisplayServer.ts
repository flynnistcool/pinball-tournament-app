// 📟 Info-Display: Daten laden (Anzeige-Logik in lib/infoDisplay.ts).
// Welches Turnier: wie bei den Flipper-Displays das neueste am Admin-iPad geöffnete (app_settings
// "display_tournament:<location>") – nur ohne Flipper-Filter. Beendet vor ≤ 10 Min. → Siegerliste (Podest am Gerät).
// Wurde nie eines gemerkt: das neueste nicht beendete Turnier der Location.

import type { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllIn } from "@/lib/supabaseChunks";
import { machineKey } from "@/lib/machineStats";
import { rotationBlocksFrom, rotationProgress, type TurnPlayer } from "@/lib/rotationTurn";
import { BEST_SCORE_FORMAT } from "@/lib/bestScore";
import { finalRankingFromResults } from "@/lib/displayMatchServer";
import {
  displayPinList,
  displayText,
  displayTimerInfo,
  displayTournamentKey,
  tournamentRanking,
  type DisplayOutput,
  type DisplayTimer,
  type DisplayTimerInfo,
  type RankingEntry,
} from "@/lib/flipperDisplay";
import { infoIdleDisplay, infoTimerLine, infoTournamentDisplay, type InfoMachineBest, type InfoMatch } from "@/lib/infoDisplay";
import { effectiveMinutes } from "@/lib/playMinutes";

type Sb = ReturnType<typeof supabaseAdmin>;
type AllTimeRecords = Record<string, { score: number; holder: string | null }>;

const FINAL_SHOW_MS = 10 * 60_000;
/** Ticker-Meldungen nur, wenn sie frisch sind */
const NEWS_MAX_AGE_MS = 30 * 60_000;

export type TRow = {
  id: string;
  code: string;
  name: string | null;
  format: string | null;
  location_id: string | null;
  rotation_timer: DisplayTimer;
  status?: string | null;
};

export type InfoResult = {
  out: DisplayOutput;
  tournament: string | null;
  ranking: RankingEntry[];
  tournamentName: string | null;
  poll: number;
  /** ⏱️ RtP-Timer für Zeile 3 (Restzeit + Balken), nur wenn out.timerLine */
  timer?: DisplayTimerInfo;
};

function toScore(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Turnier fürs Info-Display wählen (gemerkte Liste, sonst neuestes offenes) */
export async function pickTournament(sb: Sb, locationId: string | null): Promise<{ t: TRow | null; final: TRow | null }> {
  const { data: pinRow } = await sb.from("app_settings").select("value").eq("key", displayTournamentKey(locationId)).maybeSingle();
  const pins = displayPinList((pinRow as { value?: unknown } | null)?.value);
  if (pinRow) {
    if (!pins.length) return { t: null, final: null };
    const { data: pts, error } = await sb
      .from("tournaments")
      .select("id, code, name, format, location_id, rotation_timer, status")
      .in(
        "code",
        pins.map((p) => p.code)
      );
    if (error) throw new Error(`Turnier laden fehlgeschlagen: ${error.message}`);
    const byCode = new Map(((pts ?? []) as TRow[]).map((p) => [String(p.code).toUpperCase(), p]));
    for (const pin of pins) {
      const p = byCode.get(pin.code);
      if (!p) continue;
      if (locationId && String(p.location_id ?? "") !== locationId) continue;
      if (p.status !== "finished") return { t: p, final: null };
      const { data: fa, error: faErr } = await sb.from("tournaments").select("finished_at").eq("id", p.id).maybeSingle();
      const raw = !faErr ? (fa as { finished_at?: string | null } | null)?.finished_at : null;
      const fin = raw ? Date.parse(String(raw)) : NaN;
      if (Number.isFinite(fin) && Date.now() - fin < FINAL_SHOW_MS) return { t: null, final: p };
    }
    return { t: null, final: null };
  }
  let q = sb
    .from("tournaments")
    .select("id, code, name, format, location_id, rotation_timer, status, created_at")
    .neq("status", "finished")
    .order("created_at", { ascending: false })
    .limit(1);
  if (locationId) q = q.eq("location_id", locationId);
  const { data, error } = await q;
  if (error) throw new Error(`Turnier laden fehlgeschlagen: ${error.message}`);
  return { t: ((data ?? [])[0] as TRow | undefined) ?? null, final: null };
}

async function loadParts(sb: Sb, tournamentId: string) {
  const { data: rounds, error: rErr } = await sb
    .from("rounds")
    .select("id, number, format, status, created_at")
    .eq("tournament_id", tournamentId);
  if (rErr) throw new Error(`Runden laden fehlgeschlagen: ${rErr.message}`);
  const rs = (rounds ?? []) as { id: string; number: number | null; format: string | null; status: string | null; created_at: string | null }[];
  const mRes = await fetchAllIn<{ id: string; round_id: string; machine_id: string | null }>(
    rs.map((r) => String(r.id)),
    (chunk) => sb.from("matches").select("id, round_id, machine_id").in("round_id", chunk).order("id")
  );
  if (mRes.error) throw new Error(`Matches laden fehlgeschlagen: ${mRes.error.message}`);
  const mpRes = await fetchAllIn<{
    match_id: string;
    player_id: string;
    score: number | string | null;
    position: number | null;
    start_position: number | null;
    absent: boolean | null;
  }>(
    mRes.data.map((m) => String(m.id)),
    (chunk) =>
      sb
        .from("match_players")
        .select("match_id, player_id, score, position, start_position, absent")
        .in("match_id", chunk)
        .order("match_id")
        .order("player_id")
  );
  if (mpRes.error) throw new Error(`Scores laden fehlgeschlagen: ${mpRes.error.message}`);
  const [{ data: players, error: pErr }, { data: machines, error: maErr }] = await Promise.all([
    sb.from("players").select("id, name").eq("tournament_id", tournamentId),
    sb.from("machines").select("id, name").eq("tournament_id", tournamentId),
  ]);
  if (pErr) throw new Error(`Spieler laden fehlgeschlagen: ${pErr.message}`);
  if (maErr) throw new Error(`Flipper laden fehlgeschlagen: ${maErr.message}`);
  return {
    rounds: rs,
    matches: mRes.data,
    mps: mpRes.data,
    players: (players ?? []) as { id: string; name: string | null }[],
    machines: (machines ?? []) as { id: string; name: string | null }[],
  };
}

async function loadNews(sb: Sb, tournamentId: string): Promise<{ title: string; body: string }[]> {
  const { data, error } = await sb
    .from("tournament_feed")
    .select("title, body, created_at, data")
    .eq("tournament_id", tournamentId)
    .order("created_at", { ascending: false })
    .limit(8);
  if (error) return []; // Tabelle fehlt / alte Spalten → ohne Ticker
  const now = Date.now();
  return ((data ?? []) as { title: string | null; body: string | null; created_at: string | null; data: unknown }[])
    .filter((r) => !(r.data && typeof r.data === "object" && (r.data as { hidden?: unknown }).hidden === true))
    .filter((r) => r.created_at && now - Date.parse(String(r.created_at)) < NEWS_MAX_AGE_MS)
    .map((r) => ({ title: String(r.title ?? ""), body: String(r.body ?? "") }));
}

export async function loadInfoDisplay(
  sb: Sb,
  opts: {
    locationId: string | null;
    locationName: string | null;
    /** Allzeit-Rekorde der Location (Zwischenspeicher der Display-Route) */
    allTime: (locationId: string) => Promise<AllTimeRecords>;
    /** 📟 volle Turnier-Ansicht (Gerät mit viel Speicher, S3: &gross=1), sonst schlank (M4) */
    full?: boolean;
  }
): Promise<InfoResult> {
  const { t, final } = await pickTournament(sb, opts.locationId);

  // 🏁 gerade beendet → Siegerliste (Gerät spielt das Podest ab)
  if (!t && final) {
    let ranking = await finalRankingFromResults(sb, String(final.id));
    if (!ranking || !ranking.length) {
      const p = await loadParts(sb, String(final.id));
      ranking = tournamentRanking(
        p.players,
        p.rounds.map((r) => ({ id: String(r.id), format: r.format })),
        p.matches,
        p.mps
      );
    }
    if (ranking.length) {
      const w = ranking[0];
      return {
        out: { mode: "final", top: `TURNIER BEENDET - SIEGER ${w.name}`, bottom: String(w.points), topColor: 0xffcc00, bottomColor: 0xffcc00 },
        tournament: String(final.code),
        ranking,
        tournamentName: displayText(final.name),
        poll: 15,
      };
    }
  }

  // 💤 kein Turnier → letzter Sieger + Allzeit-Highscores
  if (!t) {
    let lastWinner: { tournament: string | null; name: string } | null = null;
    const allTime: { machine: string; holder: string | null; score: number }[] = [];
    if (opts.locationId) {
      const { data: lt } = await sb
        .from("tournaments")
        .select("id, name, created_at")
        .eq("location_id", opts.locationId)
        .eq("status", "finished")
        .order("created_at", { ascending: false })
        .limit(1);
      const last = ((lt ?? []) as { id: string; name: string | null }[])[0];
      if (last) {
        const r = await finalRankingFromResults(sb, String(last.id)).catch(() => null);
        if (r && r.length) lastWinner = { tournament: last.name, name: r[0].name };
      }
      const records = await opts.allTime(opts.locationId);
      const { data: lm } = await sb.from("location_machines").select("name").eq("location_id", opts.locationId);
      const seen = new Set<string>();
      for (const m of (lm ?? []) as { name: string | null }[]) {
        const k = machineKey(m.name);
        const rec = records[k];
        if (!rec || seen.has(k)) continue;
        seen.add(k);
        allTime.push({ machine: String(m.name), holder: rec.holder ?? null, score: Number(rec.score) });
      }
      allTime.sort((a, b) => a.machine.localeCompare(b.machine));
    }
    return {
      out: infoIdleDisplay({ locationName: opts.locationName, lastWinner, allTime }),
      tournament: null,
      ranking: [],
      tournamentName: null,
      poll: 30,
    };
  }

  // 🎮 Turnier läuft
  const p = await loadParts(sb, String(t.id));
  const nameOf = new Map(p.players.map((x) => [String(x.id), displayText(x.name) || "?"]));
  const machineName = new Map(p.machines.map((m) => [String(m.id), String(m.name ?? "")]));
  const hasRounds = p.rounds.length > 0;
  const standings = tournamentRanking(
    p.players,
    p.rounds.map((r) => ({ id: String(r.id), format: r.format })),
    p.matches,
    p.mps
  );

  // 🏆 bester Score je Flipper (Turnier) + Allzeit-Rekord davor
  const machineOfMatch = new Map(p.matches.map((m) => [String(m.id), m.machine_id ? String(m.machine_id) : null]));
  const bestByMachine = new Map<string, { score: number; pid: string; name: string }>();
  for (const mp of p.mps) {
    const s = toScore(mp.score);
    const mid = machineOfMatch.get(String(mp.match_id));
    if (s == null || !mid) continue;
    const nm = machineName.get(mid) ?? "";
    const k = machineKey(nm);
    if (!k) continue;
    const cur = bestByMachine.get(k);
    if (!cur || s > cur.score) bestByMachine.set(k, { score: s, pid: String(mp.player_id), name: nm });
  }
  const recLoc = t.location_id ? String(t.location_id) : opts.locationId;
  const records = recLoc ? await opts.allTime(recLoc).catch(() => ({} as AllTimeRecords)) : {};
  const machineBests: InfoMachineBest[] = Array.from(bestByMachine.entries())
    .map(([k, v]) => ({
      machine: v.name,
      name: nameOf.get(v.pid) ?? "?",
      score: v.score,
      allTimeBefore: records[k] ? Number(records[k].score) : null,
    }))
    .sort((a, b) => a.machine.localeCompare(b.machine));

  const fmt = String(t.format ?? "");
  let round: { no: number; matches: InfoMatch[] } | null = null;
  let rtp: { current: number; total: number; done: boolean; timer: { state?: string | null; endAt?: number | null } | null } | null = null;
  let bestScore: { endAt: number | null } | null = null;

  if (hasRounds && fmt === "rotation") {
    const blocks = rotationBlocksFrom(p.rounds, p.matches);
    const prog = rotationProgress(
      p.matches.map((m) => String(m.id)),
      p.mps as TurnPlayer[],
      undefined,
      blocks
    );
    rtp = { current: prog.current, total: prog.total, done: prog.done, timer: t.rotation_timer ?? null };
  } else if (fmt === BEST_SCORE_FORMAT) {
    const { data: bs } = await sb.from("tournaments").select("bs_end_at").eq("id", t.id).maybeSingle();
    const raw = (bs as { bs_end_at?: string | null } | null)?.bs_end_at;
    const end = raw ? Date.parse(String(raw)) : NaN;
    bestScore = { endAt: Number.isFinite(end) ? end : null };
  } else if (hasRounds) {
    const no = Math.max(...p.rounds.map((r) => Number(r.number ?? 0)));
    const current = new Set(p.rounds.filter((r) => Number(r.number ?? 0) === no).map((r) => String(r.id)));
    const byMatch = new Map<string, typeof p.mps>();
    for (const mp of p.mps) {
      const list = byMatch.get(String(mp.match_id)) ?? [];
      list.push(mp);
      byMatch.set(String(mp.match_id), list);
    }
    const matches: InfoMatch[] = p.matches
      .filter((m) => current.has(String(m.round_id)))
      .map((m) => {
        const list = (byMatch.get(String(m.id)) ?? [])
          .slice()
          .sort((a, b) => Number(a.start_position ?? 9999) - Number(b.start_position ?? 9999));
        const finished = list.length > 0 && list.every((x) => x.position != null);
        const winners = list.filter((x) => x.position === 1).map((x) => nameOf.get(String(x.player_id)) ?? "?");
        return {
          machine: m.machine_id ? machineName.get(String(m.machine_id)) ?? "" : "",
          players: list.map((x) => nameOf.get(String(x.player_id)) ?? "?"),
          finished,
          winner: winners.length ? winners.join(" & ") : null,
        };
      })
      .filter((m) => m.players.length > 0)
      .sort((a, b) => a.machine.localeCompare(b.machine));
    round = { no, matches };
  }

  const news = await loadNews(sb, String(t.id));
  const now = Date.now();
  // ⏱️ Timer für den Balken in Zeile 3 (wie an den Flipper-Displays: Restzeit + ganze Spielzeit)
  let timer: DisplayTimerInfo | undefined;
  if (infoTimerLine({ rtp, now })) {
    timer = displayTimerInfo(t.rotation_timer ?? null, now);
    const { data: pmRow } = await sb.from("tournaments").select("play_minutes").eq("id", t.id).maybeSingle();
    timer.total = effectiveMinutes(t.format ?? null, (pmRow as { play_minutes?: number | null } | null)?.play_minutes ?? null) * 60;
  }
  const out = infoTournamentDisplay({
    tournamentName: t.name,
    format: t.format,
    hasRounds,
    playerCount: p.players.length,
    standings,
    round,
    rtp,
    bestScore,
    machineBests,
    news,
    now,
    full: !!opts.full,
  });
  return { out, tournament: String(t.code), ranking: [], tournamentName: null, poll: 15, timer };
}
