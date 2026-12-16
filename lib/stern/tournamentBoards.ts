// 🏁 Stern-Ranglisten für Turniere (nur Server!) – Tabelle aus supabase_stern_turniere.sql + _2.sql
//
// Stern merkt sich je Rangliste nur den BESTEN Score je Spieler und Flipper. Darum gilt eine Liste nur so lange,
// bis eine Kombination Spieler + Flipper zum zweiten Mal drankommt – dann beginnt ein neuer Abschnitt mit neuer Liste.
//   Round the Pinball → meist eine Liste je Block · Matchplay → oft mehrere Runden je Liste · Best-Score → eine Liste
//
// syncTournament() ist der Abgleich (beliebig oft aufrufbar, macht nur, was fehlt):
//   • laufender Abschnitt ohne Liste → bei Stern anlegen (alle verknüpften Turnier-Flipper)
//   • früherer Abschnitt → abschließen: Spiele NACH closed_at zählen nicht mehr (Stern-Liste läuft noch kurz weiter,
//     damit das letzte Spiel – ~1 Minute Verzögerung – noch ankommt)
//   • Turnier beendet → alle Listen abschließen; cleanupBoards() löscht sie nach DELETE_AFTER_MS bei Stern
//   • 🏆 Finale läuft → Runden-Listen abschließen; je Finale-Spiel eine eigene Liste (lib/stern/finalBoards.ts)
// fetchTournamentBoards(): EINE Stern-Anfrage liefert alle Heim-Ranglisten samt Scores (höchstens ~1×/Minute).

import { supabaseAdmin } from "@/lib/supabaseServer";
import { STERN_API, STERN_CMS, SternError, sternDelete, sternGet, sternPost } from "./client";
import { claimGate, deleteState, readState, SternTablesMissing, writeState } from "./store";
import { recordArrivals } from "./delayLog";
import { loadSuggestions, type Suggestion } from "./tournamentApply";
import { isFinalBoard, loadFinalGames, syncFinalBoards } from "./finalBoards";

const FETCH_GAP_MS = 45 * 1000;
const FETCH_GATE = "tournament_boards_fetch"; // { at } – Zeit des letzten Abholens bei Stern
const BOARD_HOURS = 48; // Laufzeit bei Stern (wird nach dem Turnier ohnehin gelöscht)
const GRACE_MS = 10 * 60 * 1000; // abgeschlossene Listen noch 10 Minuten abholen (verspätete Scores)
const DELETE_AFTER_MS = GRACE_MS; // so lange nach Turnierende bei Stern löschen

function check(error: { code?: string; message?: string } | null): void {
  if (!error) return;
  const msg = error.message || "";
  if (error.code === "42P01" || error.code === "PGRST205" || /does not exist|could not find the table/i.test(msg)) {
    throw new SternTablesMissing("supabase_stern_turniere.sql");
  }
  if (/segment|closed_at|stern_deleted_at|"rounds"|column .*rounds/i.test(msg) || error.code === "42703") throw new SternTablesMissing("supabase_stern_turniere_2.sql");
  if (/stern_username|stern_machine_id/i.test(msg)) throw new SternTablesMissing("supabase_stern_verknuepfung.sql");
  throw new Error(msg || "Datenbankfehler");
}

export type BoardMachine = { machine_id: string; name: string; stern_machine_id: number | null; title_code: string | null };
export type BoardScore = { rank: number; score: number; userId: string; nickname: string; when: string; session: string | null; playerCount: number | null };
export type BoardTitleScores = { title: string; scores: BoardScore[] };
export type BoardRound = { id: string; number: number };
export type BoardRow = {
  id: string;
  tournament_id: string;
  segment: number | null;
  rounds: BoardRound[];
  suite_id: string;
  name: string;
  start_at: string;
  end_at: string;
  machines: BoardMachine[];
  scores: BoardTitleScores[];
  fetched_at: string | null;
  closed_at: string | null;
  stern_deleted_at: string | null;
  created_at: string;
};
type HomeLocation = { id: string; name: string };
type TournamentInfo = { id: string; code: string; name: string; status: string; location_id: string | null };

// ---------- Hilfen ----------

/** Dein Stern-Heimort (Nummer + Name) – einmal über ein Heimgerät ermittelt und gemerkt */
async function homeLocation(anyMachineId: number): Promise<HomeLocation> {
  const known = await readState<HomeLocation>("home_location");
  if (known?.id) return known;
  const m = await sternGet<{ location?: { pk?: number; name?: string } }>(`${STERN_CMS}/v1/portal/game_machines/${anyMachineId}`);
  if (!m?.location?.pk) throw new Error("Stern-Heimort nicht gefunden");
  const loc = { id: String(m.location.pk), name: m.location.name || "Zuhause" };
  await writeState("home_location", loc);
  return loc;
}

async function tournamentInfo(tournamentId: string): Promise<TournamentInfo> {
  const t = await supabaseAdmin().from("tournaments").select("id, code, name, status, location_id").eq("id", tournamentId).maybeSingle();
  check(t.error);
  if (!t.data) throw new Error("Turnier nicht gefunden");
  return t.data as TournamentInfo;
}

/** Turnier-Flipper mit ihrem Stern-Gerät (über den Flipper-Namen an der Location) */
export async function tournamentMachines(tournamentId: string, locationId?: string | null): Promise<BoardMachine[]> {
  const sb = supabaseAdmin();
  const locId = locationId === undefined ? (await tournamentInfo(tournamentId)).location_id : locationId;
  if (!locId) return [];
  const lm = await sb.from("location_machines").select("name, stern_machine_id").eq("location_id", locId).not("stern_machine_id", "is", null);
  check(lm.error);
  const byName = new Map(((lm.data || []) as { name: string; stern_machine_id: number }[]).map((r) => [r.name.trim().toLowerCase(), Number(r.stern_machine_id)]));
  if (!byName.size) return [];
  const ms = await sb.from("machines").select("id, name, active").eq("tournament_id", tournamentId);
  check(ms.error);
  const sm = await sb.from("stern_machines").select("stern_machine_id, title_code");
  const codeOf = new Map(((sm.data || []) as { stern_machine_id: number; title_code: string | null }[]).map((r) => [Number(r.stern_machine_id), r.title_code]));
  return ((ms.data || []) as { id: string; name: string; active: boolean }[])
    .filter((m) => m.active !== false)
    .map((m) => {
      const sid = byName.get(m.name.trim().toLowerCase()) ?? null;
      return { machine_id: m.id, name: m.name, stern_machine_id: sid, title_code: sid ? codeOf.get(sid) ?? null : null };
    });
}

// ---------- Abschnitte ----------

type Segment = { index: number; rounds: BoardRound[]; finished: boolean };

/** Runden in Abschnitte teilen: neuer Abschnitt, sobald Spieler + (Stern-)Flipper sich wiederholen */
async function computeSegments(tournamentId: string, sternMachineIds: Set<string>): Promise<{ segments: Segment[]; active: number }> {
  const r = await supabaseAdmin()
    .from("rounds")
    .select("id, number, status, matches(machine_id, match_players(player_id))")
    .eq("tournament_id", tournamentId)
    .order("number");
  check(r.error);
  type Raw = { id: string; number: number; status: string; matches: { machine_id: string | null; match_players: { player_id: string }[] }[] };
  const segments: Segment[] = [];
  let seen = new Set<string>();
  for (const round of (r.data || []) as Raw[]) {
    const pairs = new Set<string>();
    for (const m of round.matches || []) {
      if (!m.machine_id || !sternMachineIds.has(m.machine_id)) continue;
      for (const p of m.match_players || []) pairs.add(`${p.player_id}|${m.machine_id}`);
    }
    const repeats = [...pairs].some((x) => seen.has(x));
    if (!segments.length || repeats) {
      segments.push({ index: segments.length + 1, rounds: [], finished: true });
      seen = new Set();
    }
    const seg = segments[segments.length - 1];
    seg.rounds.push({ id: round.id, number: round.number });
    if (round.status !== "finished") seg.finished = false;
    for (const x of pairs) seen.add(x);
  }
  const open = segments.find((s) => !s.finished);
  return { segments, active: open ? open.index : segments.length };
}

// ---------- Stern: anlegen / löschen ----------

async function createSternBoard(name: string, machines: BoardMachine[]): Promise<{ suite: string; start: Date; end: Date }> {
  try {
    return await createSternBoardRaw(name, machines);
  } catch (err) {
    throw new Error(`Stern-Liste anlegen fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function createSternBoardRaw(name: string, machines: BoardMachine[]): Promise<{ suite: string; start: Date; end: Date }> {
  const linked = machines.filter((m) => m.stern_machine_id && m.title_code);
  if (!linked.length) throw new Error("Keiner der Turnier-Flipper ist mit Stern verknüpft (⭐ Stern → 🔗 Verknüpfen)");
  const loc = await homeLocation(linked[0].stern_machine_id!);
  const start = new Date(Math.floor(Date.now() / 60000) * 60000);
  const end = new Date(start.getTime() + BOARD_HOURS * 3600 * 1000);
  const res = await sternPost<{ success?: boolean; message?: string; data?: { SuiteID?: string; message?: string } }>(
    `${STERN_API}/v1/portal/home-leaderboard/new/`,
    {
      Leaderboard: {
        Name: name.slice(0, 50),
        HomeLocationName: loc.name,
        StartWhen: start.toISOString(),
        EndWhen: end.toISOString(),
        Kiosk: false,
        Filter: {
          Locations: [loc.id],
          Machines: linked.map((m) => String(m.stern_machine_id)),
          Titles: [...new Set(linked.map((m) => m.title_code!))],
          GameGroupTypes: ["home"],
        },
      },
    }
  );
  const suite = res?.data?.SuiteID;
  if (!suite) throw new Error(`Stern hat keine Rangliste angelegt: ${res?.data?.message || res?.message || "unbekannter Fehler"}`);
  return { suite, start, end };
}

/** Stern-Liste löschen. Klappt das nicht, läuft sie bei Stern einfach bis zu ihrem Ende (max. 48 h) aus –
 *  darum nie abbrechen, nur melden. */
async function deleteSternBoard(suite: string): Promise<boolean> {
  try {
    await sternDelete(`${STERN_API}/v1/portal/home-leaderboard/${encodeURIComponent(suite)}/`);
    return true;
  } catch (err) {
    if (err instanceof SternError && err.status === 404) return true; // schon weg
    console.warn(`[stern] Löschen der Stern-Liste ${suite} fehlgeschlagen:`, err instanceof Error ? err.message : err);
    return false;
  }
}

// ---------- Stern je Turnier an/aus (Standard: an) ----------

const OFF_KEY = (id: string) => `stern_off:${id}`;

/** Turniere, bei denen Stern ausgeschaltet wurde */
export async function sternOffIds(): Promise<Set<string>> {
  const r = await supabaseAdmin().from("stern_state").select("key").like("key", "stern_off:%");
  return new Set(((r.data || []) as { key: string }[]).map((x) => x.key.slice("stern_off:".length)));
}

export async function isSternOff(tournamentId: string): Promise<boolean> {
  return Boolean(await readState<boolean>(OFF_KEY(tournamentId)));
}

export async function setSternOn(tournamentId: string, on: boolean): Promise<void> {
  if (on) await deleteState(OFF_KEY(tournamentId));
  else await writeState(OFF_KEY(tournamentId), true);
}

// ---------- Nur ein Stern-Turnier gleichzeitig + Pause nach 12 h ohne Aktivität ----------
// Stern kennt unsere Turniere nicht: laufen zwei Listen mit demselben Flipper, landet ein Spiel in beiden.
// Darum ist immer nur EIN Turnier „aktiv“ (das mit der letzten Aktivität: Runde, Timer, Platzierung, Stern an).
// Alle anderen – und das aktive nach 12 h ohne Aktivität – sind in Stern-Pause: Listen abgeschlossen und
// kurz danach bei Stern gelöscht. Bei der nächsten Aktivität entsteht eine neue Liste (alte Scores bleiben).

const IDLE_MS = 12 * 3600 * 1000;
type ActiveState = { id: string; at: string };
export type PauseReason = "other" | "idle" | null;

export async function activeTournament(): Promise<ActiveState | null> {
  return readState<ActiveState>("stern_active");
}

export function pauseReason(tournamentId: string, active: ActiveState | null): PauseReason {
  if (!active || active.id !== tournamentId) return "other";
  if (Date.now() - Date.parse(active.at) > IDLE_MS) return "idle";
  return null;
}

/** Aktivität in einem Turnier: es wird DAS Stern-Turnier, andere laufende gehen in Pause */
export async function markActivity(tournamentId: string): Promise<string[]> {
  const sb = supabaseAdmin();
  const prev = await activeTournament();
  const now = Date.now();
  // War die letzte Aktivität länger als 12 h her, gelten Spiele nach Ablauf der 12 h nicht mehr
  if (!prev || now - Date.parse(prev.at) > IDLE_MS) {
    const closeAt = new Date(prev ? Math.min(now, Date.parse(prev.at) + IDLE_MS) : now).toISOString();
    check((await sb.from("stern_tournament_boards").update({ closed_at: closeAt }).is("closed_at", null)).error);
  }
  await writeState("stern_active", { id: tournamentId, at: new Date(now).toISOString() });
  const changed: string[] = [];
  const open = await sb.from("stern_tournament_boards").select("tournament_id").is("closed_at", null).neq("tournament_id", tournamentId);
  check(open.error);
  for (const id of new Set(((open.data || []) as { tournament_id: string }[]).map((b) => b.tournament_id))) {
    changed.push(...(await syncTournament(id)).changed);
  }
  return changed;
}

// ---------- Abgleich ----------

/** Name der Liste bei Stern: Turnier-Code zuerst (eindeutig – Namen wiederholen sich oft), z. B. „ECSGLQ · MF · Liste 1“ */
function boardName(t: TournamentInfo, segment: number): string {
  const tail = ` · Liste ${segment}`;
  const head = `${String(t.code || "").toUpperCase()} · ${String(t.name || "Turnier").trim()}`;
  return head.slice(0, 50 - tail.length) + tail;
}

export type SyncResult = { changed: string[] };
const inFlight = new Map<string, Promise<SyncResult>>();

/** Abgleich eines Turniers (nur einer gleichzeitig je Turnier) */
export function syncTournament(tournamentId: string): Promise<SyncResult> {
  const running = inFlight.get(tournamentId);
  if (running) return running;
  const job = doSync(tournamentId).finally(() => inFlight.delete(tournamentId));
  inFlight.set(tournamentId, job);
  return job;
}

async function doSync(tournamentId: string): Promise<SyncResult> {
  const sb = supabaseAdmin();
  const changed: string[] = [];
  const t = await tournamentInfo(tournamentId);
  const bs = await sb.from("stern_tournament_boards").select("*").eq("tournament_id", tournamentId);
  check(bs.error);
  const boards = (bs.data || []) as BoardRow[];
  const now = new Date().toISOString();

  // Turnier beendet, Stern aus oder Stern-Pause → alle Listen abschließen (gelöscht wird später in cleanupBoards)
  const pause = pauseReason(tournamentId, await activeTournament());
  if (t.status === "finished" || pause || (await isSternOff(tournamentId))) {
    for (const b of boards.filter((x) => !x.closed_at)) {
      check((await sb.from("stern_tournament_boards").update({ closed_at: now }).eq("id", b.id)).error);
      changed.push(`„${b.name}“ ${pause && t.status !== "finished" ? "pausiert" : "abgeschlossen"}`);
    }
    return { changed };
  }

  const machines = await tournamentMachines(tournamentId, t.location_id);
  const linked = machines.filter((m) => m.stern_machine_id && m.title_code);
  if (!linked.length) return { changed };

  // 🏆 Finale: Runden-Listen sind vorbei, jedes Finale-Spiel bekommt seine eigene Liste
  const finals = await loadFinalGames(tournamentId);
  if (finals) {
    for (const b of boards.filter((x) => !x.closed_at && !isFinalBoard(x))) {
      check((await sb.from("stern_tournament_boards").update({ closed_at: now }).eq("id", b.id)).error);
      changed.push(`„${b.name}“ abgeschlossen (Finale läuft)`);
    }
    changed.push(...(await syncFinalBoards(t.code, tournamentId, finals, boards.filter(isFinalBoard), linked, createSternBoard, deleteSternBoard)));
    return { changed };
  }
  // Finale gelöscht → seine noch offenen Listen abschließen
  for (const b of boards.filter((x) => !x.closed_at && isFinalBoard(x))) {
    check((await sb.from("stern_tournament_boards").update({ closed_at: now }).eq("id", b.id)).error);
    b.closed_at = now;
    changed.push(`„${b.name}“ abgeschlossen`);
  }

  const { segments, active } = await computeSegments(tournamentId, new Set(linked.map((m) => m.machine_id)));
  if (!segments.length) return { changed };

  // Runden-Zuordnung bestehender Listen aktuell halten
  for (const b of boards) {
    const seg = b.segment ? segments[b.segment - 1] : null;
    if (seg && JSON.stringify(seg.rounds) !== JSON.stringify(b.rounds || [])) {
      check((await sb.from("stern_tournament_boards").update({ rounds: seg.rounds }).eq("id", b.id)).error);
    }
  }
  const current = boards.find((b) => b.segment === active);
  if (current && !current.closed_at) return { changed };
  if (current) {
    // Nach Pause / Stern aus / wieder geöffnetem Turnier: frische Stern-Liste (Spiele aus der Pause zählen nicht),
    // die bisherigen Scores dieses Abschnitts werden mitgenommen.
    let carry = current.scores || [];
    if (!current.stern_deleted_at) {
      await fetchTournamentBoards(true, [current.id]).catch(() => undefined);
      const fresh = await sb.from("stern_tournament_boards").select("scores").eq("id", current.id).maybeSingle();
      carry = ((fresh.data as { scores: BoardTitleScores[] } | null)?.scores || carry) as BoardTitleScores[];
      await deleteSternBoard(current.suite_id);
    }
    const again = await createSternBoard(boardName(t, active), machines);
    await writeState(CARRY_KEY(current.id), carry);
    check(
      (
        await sb
          .from("stern_tournament_boards")
          .update({
            suite_id: again.suite,
            name: boardName(t, active),
            start_at: again.start.toISOString(),
            end_at: again.end.toISOString(),
            machines,
            scores: carry,
            fetched_at: null,
            closed_at: null,
            stern_deleted_at: null,
          })
          .eq("id", current.id)
      ).error
    );
    changed.push(`Liste ${active} geht weiter`);
    return { changed };
  }

  // Frühere Listen abschließen, neue anlegen
  for (const b of boards.filter((x) => !x.closed_at && (x.segment === null || x.segment < active))) {
    check((await sb.from("stern_tournament_boards").update({ closed_at: now }).eq("id", b.id)).error);
    changed.push(`„${b.name}“ abgeschlossen`);
  }
  const seg = segments[active - 1];
  const nums = seg.rounds.map((r) => r.number);
  const name = boardName(t, active);
  const created = await createSternBoard(name, machines);
  const ins = await sb.from("stern_tournament_boards").insert({
    tournament_id: tournamentId,
    segment: active,
    rounds: seg.rounds,
    suite_id: created.suite,
    name,
    start_at: created.start.toISOString(),
    end_at: created.end.toISOString(),
    machines,
  });
  if (ins.error) {
    // z. B. gleichzeitig schon angelegt (eindeutig je Abschnitt) → doppelte Stern-Liste wieder entfernen
    await deleteSternBoard(created.suite).catch(() => undefined);
    if (ins.error.code === "23505") return { changed };
    check(ins.error);
  }
  changed.push(`Liste ${active} angelegt (Runde ${nums[0]}${nums.length > 1 ? `–${nums[nums.length - 1]}` : ""})`);
  return { changed };
}

type StatusJoin = { tournaments: { status: string } | { status: string }[] | null };
const statusOf = (r: StatusJoin) => (Array.isArray(r.tournaments) ? r.tournaments[0]?.status : r.tournaments?.status);

/** Abgeschlossene Listen beendeter Turniere nach der Wartezeit bei Stern löschen – vorher letzten Stand holen */
export async function cleanupBoards(): Promise<number> {
  const sb = supabaseAdmin();
  const before = new Date(Date.now() - DELETE_AFTER_MS).toISOString();
  const r = await sb
    .from("stern_tournament_boards")
    .select("id, suite_id, tournament_id, closed_at, fetched_at, rounds, tournaments!inner(status)")
    .is("stern_deleted_at", null)
    .not("closed_at", "is", null)
    .lt("closed_at", before);
  check(r.error);
  type Raw = StatusJoin & { id: string; suite_id: string; tournament_id: string; closed_at: string; fetched_at: string | null; rounds: BoardRound[] };
  const off = await sternOffIds();
  const active = await activeTournament();
  const due = ((r.data || []) as unknown as Raw[]).filter(
    (b) => isFinalBoard(b) || statusOf(b) === "finished" || off.has(b.tournament_id) || pauseReason(b.tournament_id, active) !== null
  );
  if (!due.length) return 0;
  if (due.some((b) => !b.fetched_at || Date.parse(b.fetched_at) < Date.parse(b.closed_at) + 90 * 1000)) {
    await fetchTournamentBoards(true, due.map((b) => b.id));
  }
  let n = 0;
  for (const b of due) {
    await deleteSternBoard(b.suite_id);
    check((await sb.from("stern_tournament_boards").update({ stern_deleted_at: new Date().toISOString() }).eq("id", b.id)).error);
    n += 1;
  }
  return n;
}

// ---------- Scores abholen ----------

type RawBoard = { SuiteID?: string; scores?: { Leaderboard?: { Title?: string }; Scores?: Record<string, unknown>[] }[] };

function parseScores(raw: RawBoard): BoardTitleScores[] {
  return (raw.scores || []).map((blk) => ({
    title: String(blk.Leaderboard?.Title || ""),
    scores: (blk.Scores || []).map((s) => ({
      rank: Number(s.Rank) || 0,
      score: Number(s.Score) || 0,
      userId: String(s.UserID ?? ""),
      nickname: String(s.Nickname ?? ""),
      when: String(s.When ?? ""),
      session: s.Session ? String(s.Session) : null,
      playerCount: s.PlayerCount === undefined ? null : Number(s.PlayerCount),
    })),
  }));
}

const CARRY_KEY = (boardId: string) => `board_carry:${boardId}`;

/** Bester Score je Spieler und Spiel aus zwei Ständen (Scores von vor einer Pause + neue Liste) */
function mergeMax(a: BoardTitleScores[], b: BoardTitleScores[]): BoardTitleScores[] {
  const titles = new Set([...a.map((t) => t.title), ...b.map((t) => t.title)]);
  return [...titles].map((title) => {
    const all = [...(a.find((t) => t.title === title)?.scores || []), ...(b.find((t) => t.title === title)?.scores || [])];
    const best = new Map<string, BoardScore>();
    for (const s of all) if (!best.has(s.userId) || best.get(s.userId)!.score < s.score) best.set(s.userId, s);
    return { title, scores: [...best.values()].sort((x, y) => y.score - x.score) };
  });
}

/** Abgeschlossene Liste: Spiele nach closed_at gehören nicht mehr dazu → dort alten Stand behalten */
function mergeClosed(old: BoardTitleScores[], fresh: BoardTitleScores[], closedAt: string): BoardTitleScores[] {
  const limit = Date.parse(closedAt);
  const titles = new Set([...old.map((t) => t.title), ...fresh.map((t) => t.title)]);
  return [...titles].map((title) => {
    const o = old.find((t) => t.title === title)?.scores || [];
    const f = fresh.find((t) => t.title === title)?.scores || [];
    const users = new Set([...o.map((s) => s.userId), ...f.map((s) => s.userId)]);
    const scores = [...users]
      .map((u) => {
        const n = f.find((s) => s.userId === u);
        if (n && Date.parse(n.when) <= limit) return n;
        return o.find((s) => s.userId === u) || null;
      })
      .filter((s): s is BoardScore => s !== null)
      .sort((a, b) => b.score - a.score);
    return { title, scores };
  });
}

/** „⭐ prüfen“ im Match: sofort bei Stern nachsehen – aber höchstens alle 15 s (schont das Stern-Konto) */
export async function fetchTournamentBoardsNow(): Promise<{ fetched: boolean; boards: number; skipped?: string }> {
  if (!(await claimGate(FETCH_GATE, 15 * 1000))) return { fetched: false, boards: 0, skipped: "gerade erst geholt" };
  return fetchTournamentBoards(true);
}

export async function fetchTournamentBoards(force = false, onlyIds?: string[]): Promise<{ fetched: boolean; boards: number; skipped?: string }> {
  const sb = supabaseAdmin();
  const graceStart = new Date(Date.now() - GRACE_MS).toISOString();
  let q = sb
    .from("stern_tournament_boards")
    .select("id, suite_id, end_at, machines, scores, closed_at, fetched_at")
    .is("stern_deleted_at", null)
    .gte("end_at", new Date(Date.now() - 3600 * 1000).toISOString());
  q = onlyIds?.length ? q.in("id", onlyIds) : q.or(`closed_at.is.null,closed_at.gt."${graceStart}"`);
  const open = await q;
  check(open.error);
  const boards = (open.data || []) as Pick<BoardRow, "id" | "suite_id" | "end_at" | "machines" | "scores" | "closed_at" | "fetched_at">[];
  if (!boards.length) return { fetched: false, boards: 0, skipped: "keine laufende Turnier-Rangliste" };
  const anyMachine = boards.flatMap((b) => b.machines || []).find((m) => m.stern_machine_id)?.stern_machine_id;
  if (!anyMachine) return { fetched: false, boards: boards.length, skipped: "keine Stern-Geräte" };
  // 🔒 feste Sperre: alle Handys, Admin-Seiten und der Wecker zusammen höchstens alle 45 s (erzwungen: Zeit nur eintragen)
  if (force) await writeState(FETCH_GATE, { at: new Date().toISOString() });
  else if (!(await claimGate(FETCH_GATE, FETCH_GAP_MS))) return { fetched: false, boards: boards.length, skipped: "gerade erst geholt" };
  const loc = await homeLocation(anyMachine);
  const list = await sternGet<{ data?: RawBoard[] }>(`${STERN_API}/v2/portal/home-leaderboards/?event_state=all&location=${encodeURIComponent(loc.id)}`);
  const at = new Date().toISOString();
  const carryRows = await sb.from("stern_state").select("key, value").like("key", "board_carry:%");
  const carryOf = new Map(((carryRows.data || []) as { key: string; value: BoardTitleScores[] }[]).map((r) => [r.key.slice("board_carry:".length), r.value]));
  for (const b of boards) {
    const raw = (list?.data || []).find((x) => x.SuiteID === b.suite_id);
    if (!raw) continue;
    const carry = carryOf.get(b.id);
    const fresh = carry ? mergeMax(carry, parseScores(raw)) : parseScores(raw);
    const scores = b.closed_at ? mergeClosed(b.scores || [], fresh, b.closed_at) : fresh;
    check((await sb.from("stern_tournament_boards").update({ scores, fetched_at: at }).eq("id", b.id)).error);
    // ⏱ Messung: wann kam welcher Score bei Stern an? (Fehler hier dürfen das Abholen nie stören)
    await recordArrivals([...(b.scores || []), ...(carry || [])], scores, b.fetched_at, at).catch(() => undefined);
  }
  return { fetched: true, boards: boards.length };
}

/** Regelmäßiger Takt: laufende Turniere abgleichen, Scores holen, Beendetes aufräumen */
export async function tickTournaments(force = false) {
  const sb = supabaseAdmin();
  const since = new Date(Date.now() - 3 * 86400 * 1000).toISOString();
  const ts = await sb.from("tournaments").select("id, location_id").neq("status", "finished").gte("created_at", since);
  check(ts.error);
  const changed: string[] = [];
  for (const t of (ts.data || []) as { id: string; location_id: string | null }[]) {
    if (t.location_id) changed.push(...(await syncTournament(t.id)).changed);
  }
  // Beendete Turniere mit noch offener Liste ebenfalls abschließen
  const openBoards = await sb.from("stern_tournament_boards").select("tournament_id, tournaments!inner(status)").is("closed_at", null);
  check(openBoards.error);
  for (const b of (openBoards.data || []) as unknown as (StatusJoin & { tournament_id: string })[]) {
    if (statusOf(b) === "finished") changed.push(...(await syncTournament(b.tournament_id)).changed);
  }
  const fetch = await fetchTournamentBoards(force);
  const deleted = await cleanupBoards();
  return { changed, deleted, fetch };
}

// ---------- Kurzstatus für die Stern-Leiste auf der Turnier-Seite ----------

export type TournamentSternStatus = {
  tournamentId: string;
  linked: number;
  total: number;
  finished: boolean;
  sternOn: boolean;
  pause: PauseReason;
  board: { name: string; segment: number | null; rounds: BoardRound[]; closed: boolean; fetched_at: string | null } | null;
};

export async function tournamentSternStatus(code: string): Promise<TournamentSternStatus | null> {
  const sb = supabaseAdmin();
  const t = await sb.from("tournaments").select("id, status, location_id").eq("code", code.trim().toUpperCase()).maybeSingle();
  check(t.error);
  const tour = t.data as { id: string; status: string; location_id: string | null } | null;
  if (!tour) return null;
  const machines = await tournamentMachines(tour.id, tour.location_id);
  const bs = await sb
    .from("stern_tournament_boards")
    .select("name, segment, rounds, closed_at, fetched_at, created_at")
    .eq("tournament_id", tour.id)
    .order("created_at", { ascending: false })
    .limit(1);
  check(bs.error);
  const last = ((bs.data || []) as (Pick<BoardRow, "name" | "segment" | "rounds" | "closed_at" | "fetched_at">)[])[0];
  return {
    tournamentId: tour.id,
    linked: machines.filter((m) => m.stern_machine_id).length,
    total: (await sb.from("machines").select("id", { count: "exact", head: true }).eq("tournament_id", tour.id).eq("active", true)).count || 0,
    finished: tour.status === "finished",
    sternOn: !(await isSternOff(tour.id)),
    pause: tour.status === "finished" ? null : pauseReason(tour.id, await activeTournament()),
    board: last ? { name: last.name, segment: last.segment, rounds: last.rounds || [], closed: Boolean(last.closed_at), fetched_at: last.fetched_at } : null,
  };
}

// ---------- Anzeige ----------

export type MatchedScore = {
  nickname: string;
  profileName: string | null;
  machineName: string | null;
  title: string;
  score: number;
  when: string;
  playerCount: number | null;
};
export type BoardView = BoardRow & { matched: MatchedScore[] };
export type TournamentWithBoards = {
  id: string;
  code: string;
  name: string;
  format: string | null;
  status: string;
  created_at: string;
  machines: BoardMachine[];
  boards: BoardView[];
  /** Teil 3: Stern-Scores als Vorschläge für die Turnier-Plätze (nur laufende Turniere) */
  suggestions: Suggestion[];
  /** ⭐ Stern für dieses Turnier an (Standard) */
  sternOn: boolean;
  /** ⏸ Stern-Pause: anderes Turnier aktiv oder 12 h ohne Aktivität */
  pause: PauseReason;
};

export async function loadTournamentBoards(): Promise<TournamentWithBoards[]> {
  const sb = supabaseAdmin();
  const since = new Date(Date.now() - 14 * 86400 * 1000).toISOString();
  const ts = await sb
    .from("tournaments")
    .select("id, code, name, format, status, created_at, location_id")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(30);
  check(ts.error);
  const tournaments = (ts.data || []) as (Omit<TournamentWithBoards, "machines" | "boards" | "suggestions" | "sternOn" | "pause"> & { location_id: string | null })[];
  if (!tournaments.length) return [];
  const bs = await sb.from("stern_tournament_boards").select("*").in("tournament_id", tournaments.map((t) => t.id)).order("created_at");
  check(bs.error);
  const boards = (bs.data || []) as BoardRow[];
  const ps = await sb.from("profiles").select("name, stern_username").not("stern_username", "is", null);
  check(ps.error);
  const profileOf = new Map(((ps.data || []) as { name: string; stern_username: string }[]).map((p) => [p.stern_username.trim().toLowerCase(), p.name]));

  const off = await sternOffIds();
  const activeNow = await activeTournament();

  const out: TournamentWithBoards[] = [];
  for (const { location_id, ...t } of tournaments) {
    const own = boards.filter((b) => b.tournament_id === t.id);
    // Flipper nur für laufende Turniere nachschlagen (spart Datenbank-Abfragen)
    const machines = own.length ? own[own.length - 1].machines : t.status === "finished" ? [] : await tournamentMachines(t.id, location_id);
    const suggestions = own.length && t.status !== "finished" && t.format !== "best_score" ? await loadSuggestions(t.id, own) : [];
    out.push({
      ...t,
      machines,
      suggestions,
      sternOn: !off.has(t.id),
      pause: t.status === "finished" ? null : pauseReason(t.id, activeNow),
      boards: own.map((b) => {
        const machineOfTitle = new Map((b.machines || []).filter((m) => m.title_code).map((m) => [m.title_code!, m.name]));
        const matched = (b.scores || []).flatMap((blk) =>
          blk.scores.map((s) => ({
            nickname: s.nickname,
            profileName: profileOf.get(s.nickname.trim().toLowerCase()) ?? null,
            machineName: machineOfTitle.get(blk.title) ?? null,
            title: blk.title,
            score: s.score,
            when: s.when,
            playerCount: s.playerCount,
          }))
        );
        matched.sort((a, b) => Date.parse(b.when) - Date.parse(a.when));
        return { ...b, matched };
      }),
    });
  }
  return out;
}
