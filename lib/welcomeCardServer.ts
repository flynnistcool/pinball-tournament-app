// 📱 Begrüßungskarte (nur Server, NUR LESEN): sammelt die Bausteine für EINEN Spieler im laufenden Turnier.
// Rechnung der einzelnen Teile: lib/welcomeCard.ts. Turniere dieser Location: lib/locationHistoryServer.ts.
// Wird je Handy höchstens einmal pro Turnier abgefragt (danach merkt sich das Gerät „gesehen“).

import type { supabaseAdmin } from "@/lib/supabaseServer";
import { fetchAllIn } from "@/lib/supabaseChunks";
import { isExcludedProfile, loadStatsExclusions } from "@/lib/statsExclusions";
import { loadLocationTournaments, asXpLocationList, type LocTournament } from "@/lib/locationHistoryServer";
import { machineKey } from "@/lib/machineStats";
import { welcomeBackEvents } from "@/lib/xpRules";
import { loadXpTotals } from "@/lib/xpBookingServer";
import { loadXpRankTheme } from "@/lib/xpThemeServer";
import { loadTipsBoard } from "@/lib/adminExtraTablesServer";
import { sternConfigured } from "@/lib/stern/client";
import { loadMachineRecords, type MachineRecordsResult } from "@/lib/feedContextServer";
import { personalKey } from "@/lib/recordWatch";
import {
  WELCOME_HIGHLIGHT_ORDER,
  eloFieldRank,
  favoriteMachine,
  isJubilee,
  recordHunt,
  lastTimeBoard,
  participationStreak,
  pickHighlight,
  type WelcomeCard,
} from "@/lib/welcomeCard";

type Sb = ReturnType<typeof supabaseAdmin>;

type TRow = {
  id: string;
  name: string | null;
  status: string | null;
  format: string | null;
  location_id: string | null;
  created_at: string | null;
  adventure_run_id?: string | null;
  arcade_mode?: boolean | null;
};

async function loadT(sb: Sb, code: string): Promise<TRow | null> {
  for (const cols of [
    "id, name, status, format, location_id, created_at, adventure_run_id, arcade_mode",
    "id, name, status, format, location_id, created_at, adventure_run_id",
    "id, name, status, format, location_id, created_at",
  ]) {
    const r = await sb.from("tournaments").select(cols).eq("code", code).maybeSingle();
    if (!r.error) return (r.data as unknown as TRow | null) ?? null;
  }
  throw new Error("Turnier laden fehlgeschlagen");
}

/** null = keine Karte (Turnier beendet, Abenteuer/Arcade, Bot/Platzhalter, kein Profil) */
export async function loadWelcomeCard(sb: Sb, code: string, playerId: string): Promise<WelcomeCard | null> {
  const t = await loadT(sb, code);
  if (!t || t.status === "finished" || t.adventure_run_id || t.arcade_mode) return null;
  const tid = String(t.id);

  const ex = await loadStatsExclusions(sb);
  const { data: todayRows, error: pErr } = await sb.from("players").select("id, name, profile_id").eq("tournament_id", tid);
  if (pErr) throw new Error(pErr.message);
  const today = (todayRows ?? []) as { id: string; name: string | null; profile_id: string | null }[];
  const meRow = today.find((p) => String(p.id) === String(playerId));
  const prof = meRow?.profile_id ? String(meRow.profile_id) : null;
  if (!meRow || !prof || isExcludedProfile(ex, prof)) return null;

  // heute Anwesende (Menschen): Profil → heutiger Name
  const presentToday = new Map<string, string>();
  for (const p of today) if (p.profile_id && !isExcludedProfile(ex, String(p.profile_id))) presentToday.set(String(p.profile_id), String(p.name ?? "?"));

  // Turniere dieser Location; das aktuelle immer mit den heutigen Menschen am Ende
  const loc = t.location_id ? await loadLocationTournaments(sb, { id: tid, location_id: String(t.location_id), created_at: t.created_at }, ex) : [];
  const before: LocTournament[] = loc.filter((x) => !x.current);
  const withCurrent = [
    ...before,
    { id: tid, code, name: t.name, format: t.format, at: t.created_at, current: true, players: [], profiles: Array.from(presentToday.keys()) } as LocTournament,
  ];

  // 👋 Rückkehrer (gleiche Regel wie die XP)
  const wb = welcomeBackEvents(asXpLocationList(withCurrent)).find((e) => e.tournamentId === tid && e.profileId === prof);
  const returner = wb ? { days: wb.meta?.days ?? 0, missed: wb.meta?.missed ?? 0, xp: wb.xp } : null;

  // 🔥 Serie + letztes Turnier
  const st = participationStreak(withCurrent, prof);
  const lastT = st.lastIndex != null ? before[st.lastIndex] : null;
  const myPlayerIds = new Map<string, string>(); // Turnier → eigene players.id (frühere Turniere hier)
  for (const x of before) {
    const p = x.players.find((y) => y.profileId === prof);
    if (p) myPlayerIds.set(x.id, p.id);
  }

  let last: WelcomeCard["last"] = null;
  let lastBoard: WelcomeCard["lastBoard"] = null;
  if (lastT) {
    const myOld = myPlayerIds.get(lastT.id) as string;
    const profOf = new Map(lastT.players.map((p) => [p.id, p.profileId]));
    const { data: res } = await sb.from("tournament_results").select("player_id, final_rank").eq("tournament_id", lastT.id);
    const results = ((res ?? []) as { player_id: string; final_rank: number | null }[])
      .map((r) => ({ profileId: profOf.get(String(r.player_id)) ?? "", place: Number(r.final_rank ?? 0) }))
      .filter((r) => r.profileId && r.place > 0);
    const myPlace = results.find((r) => r.profileId === prof)?.place ?? null;
    let highlight: string | null = myPlace === 1 ? "🏆 Turniersieg" : null;
    if (!highlight) {
      const { data: feed } = await sb
        .from("tournament_feed")
        .select("kind, icon, title, player_ids, data")
        .eq("tournament_id", lastT.id)
        .in("kind", [...WELCOME_HIGHLIGHT_ORDER]);
      const mine = ((feed ?? []) as { kind: string; icon: string | null; title: string | null; player_ids: string[] | null; data: Record<string, unknown> | null }[]).filter(
        (f) => (f.kind === "nemesisBeaten" ? String(f.data?.winner ?? "") === myOld : (f.player_ids ?? []).map(String)[0] === myOld)
      );
      highlight = pickHighlight(mine);
    }
    last = { name: lastT.name ?? lastT.code ?? "Turnier", code: lastT.code, at: lastT.at, place: myPlace, of: lastT.profiles.length, highlight };
    lastBoard = lastTimeBoard(results, presentToday, prof);
  }

  // 🌟 neue Flipper + ❤️ Lieblingsflipper (eigene Spiele an dieser Location)
  const { data: mRows } = await sb.from("machines").select("id, name").eq("tournament_id", tid);
  const todayMachines = ((mRows ?? []) as { id: string; name: string | null }[]).filter((m) => m.name);
  const todayKeys = new Set(todayMachines.map((m) => machineKey(m.name)).filter(Boolean) as string[]);
  let newMachines: string[] = [];
  let favorite: WelcomeCard["favorite"] = null;
  const oldIds = Array.from(myPlayerIds.values());
  if (oldIds.length && todayKeys.size) {
    const mine = await fetchAllIn<{ match_id: string; position: number | null; absent?: boolean | null; score: unknown }>(oldIds, (chunk) =>
      sb.from("match_players").select("match_id, position, absent, score").in("player_id", chunk).order("match_id") as never
    );
    const played = mine.data.filter((x) => !x.absent && (x.position != null || (x.score != null && x.score !== "")));
    const matchIds = Array.from(new Set(played.map((x) => String(x.match_id))));
    const [ma, all] = await Promise.all([
      fetchAllIn<{ id: string; machine_id: string | null }>(matchIds, (chunk) => sb.from("matches").select("id, machine_id").in("id", chunk).order("id") as never),
      fetchAllIn<{ match_id: string; absent?: boolean | null }>(matchIds, (chunk) =>
        sb.from("match_players").select("match_id, player_id, absent").in("match_id", chunk).order("match_id") as never
      ),
    ]);
    const machineIds = Array.from(new Set(ma.data.map((m) => String(m.machine_id ?? "")).filter(Boolean)));
    const mn = await fetchAllIn<{ id: string; name: string | null }>(machineIds, (chunk) => sb.from("machines").select("id, name").in("id", chunk).order("id") as never);
    const nameOfMachine = new Map(mn.data.map((m) => [String(m.id), String(m.name ?? "")]));
    const machineOfMatch = new Map(ma.data.map((m) => [String(m.id), nameOfMachine.get(String(m.machine_id ?? "")) ?? ""]));
    const countOf = new Map<string, number>();
    for (const x of all.data) if (!x.absent) countOf.set(String(x.match_id), (countOf.get(String(x.match_id)) ?? 0) + 1);
    const playedKeys = new Set<string>();
    const plays: { machine: string; key: string; place: number; of: number }[] = [];
    for (const x of played) {
      const nm = machineOfMatch.get(String(x.match_id)) ?? "";
      const key = machineKey(nm);
      if (!key) continue;
      playedKeys.add(key);
      if (x.position != null) plays.push({ machine: nm, key, place: Number(x.position), of: countOf.get(String(x.match_id)) ?? 0 });
    }
    newMachines = todayMachines.filter((m) => !playedKeys.has(machineKey(m.name) as string)).map((m) => String(m.name));
    // Name wie heute geschrieben
    const fav = favoriteMachine(plays, todayKeys);
    if (fav) {
      const todayName = todayMachines.find((m) => machineKey(m.name) === machineKey(fav.name))?.name;
      favorite = { ...fav, name: String(todayName ?? fav.name) };
    }
  }

  // ⭐ XP + 🎭 Thema
  const [xpRes, theme] = await Promise.all([loadXpTotals(sb, [prof]).catch(() => null), loadXpRankTheme(sb).catch(() => null)]);
  const xp = xpRes && !xpRes.missingTable ? xpRes.totals.get(prof) ?? 0 : null;

  // 🔮 letztes Turnier mit eigenen Tipps
  let tips: WelcomeCard["tips"] = null;
  if (oldIds.length) {
    const { data: tt, error: ttErr } = await sb.from("tournament_tips").select("tournament_id").in("player_id", oldIds).limit(1000);
    if (!ttErr && tt?.length) {
      const tippedIn = new Set((tt as { tournament_id: string }[]).map((x) => String(x.tournament_id)));
      const lastTip = before.filter((x) => tippedIn.has(x.id)).pop();
      if (lastTip) {
        try {
          const board = await loadTipsBoard(sb, { id: lastTip.id, status: "finished", format: lastTip.format });
          const row = board.rows.find((r) => r.playerId === myPlayerIds.get(lastTip.id));
          if (row) tips = { hits: row.hits, decided: row.decided, name: lastTip.name ?? lastTip.code ?? "Turnier" };
        } catch {
          /* Tipps sind nur Zusatz */
        }
      }
    }
  }

  // ⭐ Stern-Name · 🎉 Jubiläum · 🏆 Rekord-Jagd · 📈 Elo im Feld (alles nur Zusatz – Fehler → Zeile fehlt)
  const [sternAsk, jubilee, hunt, eloField, appInvite] = await Promise.all([
    needsSternName(sb, prof, t),
    countTournaments(sb, prof, tid)
      .then((n) => (isJubilee(n) ? n : null))
      .catch(() => null),
    cachedRecords(sb, t)
      .then((rec) => {
        if (!rec?.enabled) return null;
        const ms = todayMachines.map((m) => ({ name: String(m.name), key: String(machineKey(m.name) ?? "") }));
        const best: Record<string, number> = {};
        for (const m of ms) if (m.key) best[m.key] = Number(rec.personal[personalKey(prof, m.key)] ?? 0);
        return recordHunt(ms, rec.records, best);
      })
      .catch(() => null),
    loadEloField(sb, tid, Array.from(presentToday.keys()), prof).catch(() => null),
    // 📲 noch kein App-Login mit diesem Profil verknüpft (profile_links) – Fehler → nicht einladen
    Promise.resolve(sb.from("profile_links").select("profile_id", { count: "exact", head: true }).eq("profile_id", prof))
      .then((r) => !r.error && (r.count ?? 0) === 0)
      .catch(() => false),
  ]);

  return {
    name: String(meRow.name ?? "?"),
    returner,
    firstHere: st.firstHere,
    streak: st.streak,
    last,
    lastBoard,
    newMachines: st.firstHere ? [] : newMachines,
    favorite,
    xp,
    theme,
    tips,
    sternAsk,
    jubilee,
    recordHunt: hunt,
    eloField,
    appInvite,
  };
}

/** 🎉 Anzahl echter Turniere des Profils inkl. heute (alle Locations; wie Location-Verlauf: beendet, kein Abenteuer/Arcade,
 *  mind. 2 Menschen – 🏋️ Training zählt nicht) */
async function countTournaments(sb: Sb, profileId: string, currentId: string): Promise<number> {
  const { data: mine, error } = await sb.from("players").select("tournament_id").eq("profile_id", profileId).limit(5000);
  if (error) throw new Error(error.message);
  const ids = Array.from(new Set(((mine ?? []) as { tournament_id: string | null }[]).map((x) => String(x.tournament_id ?? "")).filter(Boolean)));
  if (!ids.length) return 0;
  type TR = { id: string; status: string | null; adventure_run_id?: string | null; arcade_mode?: boolean | null };
  let tr = await fetchAllIn<TR>(ids, (c) => sb.from("tournaments").select("id, status, adventure_run_id, arcade_mode").in("id", c).order("id") as never);
  if (tr.error) tr = await fetchAllIn<TR>(ids, (c) => sb.from("tournaments").select("id, status, adventure_run_id").in("id", c).order("id") as never);
  if (tr.error) tr = await fetchAllIn<TR>(ids, (c) => sb.from("tournaments").select("id, status").in("id", c).order("id") as never);
  if (tr.error) throw new Error(tr.error.message);
  const real = tr.data.filter((x) => (String(x.id) === currentId || x.status === "finished") && !x.adventure_run_id && !x.arcade_mode).map((x) => String(x.id));
  if (!real.length) return 0;
  const ex = await loadStatsExclusions(sb);
  const pl = await fetchAllIn<{ tournament_id: string; profile_id: string | null }>(real, (c) =>
    sb.from("players").select("tournament_id, profile_id").in("tournament_id", c).order("tournament_id") as never
  );
  if (pl.error) throw new Error(pl.error.message);
  const humans = new Map<string, Set<string>>();
  for (const p of pl.data) {
    if (!p.profile_id || isExcludedProfile(ex, String(p.profile_id))) continue;
    const set = humans.get(String(p.tournament_id)) ?? new Set<string>();
    set.add(String(p.profile_id));
    humans.set(String(p.tournament_id), set);
  }
  return real.filter((id) => (humans.get(id)?.size ?? 0) >= 2 || id === currentId).length;
}

/** 🏆 Rekorde der Location – je Turnier 10 Min. zwischengespeichert (alle Begrüßungskarten eines Abends teilen sie) */
const RECORDS_MS = 10 * 60_000;
const recordsCache = new Map<string, { at: number; p: Promise<MachineRecordsResult | null> }>();
function cachedRecords(sb: Sb, t: TRow): Promise<MachineRecordsResult | null> {
  const hit = recordsCache.get(t.id);
  if (hit && Date.now() - hit.at < RECORDS_MS) return hit.p;
  const p = loadMachineRecords(sb, { id: t.id, location_id: t.location_id, format: t.format }).catch(() => null);
  if (recordsCache.size > 50) recordsCache.clear();
  recordsCache.set(t.id, { at: Date.now(), p });
  return p;
}

/** 📈 Elo vor dem Turnier (tournament_ratings, sonst aktuelle Profil-Elo) der heutigen Menschen → eigener Platz */
async function loadEloField(sb: Sb, tid: string, profiles: string[], me: string) {
  if (profiles.length < 2) return null;
  const ratings = new Map<string, number>();
  const { data: tr } = await sb.from("tournament_ratings").select("profile_id, rating_before").eq("tournament_id", tid);
  for (const r of (tr ?? []) as { profile_id: string | null; rating_before: number | null }[])
    if (r.profile_id && r.rating_before != null && profiles.includes(String(r.profile_id))) ratings.set(String(r.profile_id), Number(r.rating_before));
  const missing = profiles.filter((p) => !ratings.has(p));
  if (missing.length) {
    const { data: pr } = await sb.from("profiles").select("id, rating").in("id", missing);
    for (const r of (pr ?? []) as { id: string; rating: number | null }[]) if (r.rating != null) ratings.set(String(r.id), Number(r.rating));
  }
  return eloFieldRank(ratings, me);
}

/** ⭐ Stern-Namen erfragen? Nur mit Stern-Zugang, wenn die Location Stern-Flipper hat (nicht Best-Score)
 *  und der Spieler noch keinen Stern-Namen hat. Fehlt die Spalte (SQL nicht gelaufen) → nicht fragen. */
async function needsSternName(sb: Sb, profileId: string, t: TRow): Promise<boolean> {
  try {
    if (!sternConfigured() || !t.location_id || String(t.format ?? "") === "best_score") return false;
    const [pr, lm] = await Promise.all([
      sb.from("profiles").select("stern_username, is_bot").eq("id", profileId).maybeSingle(),
      sb
        .from("location_machines")
        .select("id", { count: "exact", head: true })
        .eq("location_id", t.location_id)
        .not("stern_machine_id", "is", null),
    ]);
    if (pr.error || lm.error || !pr.data) return false;
    const p = pr.data as { stern_username: string | null; is_bot: boolean | null };
    return !p.is_bot && !String(p.stern_username ?? "").trim() && (lm.count ?? 0) > 0;
  } catch {
    return false;
  }
}
