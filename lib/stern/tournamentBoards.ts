// 🏁 Stern-Rangliste je Turnier (nur Server!) – Tabelle aus supabase_stern_turniere.sql
//
// Ablauf:
//  1) Turnier-Flipper → Flipper der Location (gleicher Name) → Stern-Gerät (location_machines.stern_machine_id)
//  2) createTournamentBoard(): legt bei Stern eine Heim-Rangliste mit genau diesen Geräten an (1 Anfrage)
//  3) fetchTournamentBoards(): EINE Anfrage liefert alle Heim-Ranglisten samt Scores → in die Tabelle
//  4) loadTournamentBoards(): Anzeige; Stern-Namen werden über profiles.stern_username Spielern zugeordnet
//
// Wichtig: Eine Stern-Rangliste zeigt je Spieler und Spiel nur den BESTEN Score (mit Uhrzeit „When“).
// Für „Best-Score“-Turniere passt das genau; spielt jemand denselben Flipper mehrmals (z. B. in mehreren
// Runden), braucht es später eine eigene Rangliste je Runde (Spalte round_id ist dafür schon da).

import { supabaseAdmin } from "@/lib/supabaseServer";
import { STERN_API, STERN_CMS, sternGet, sternPost } from "./client";
import { readState, SternTablesMissing, writeState } from "./store";

const FETCH_GAP_MS = 45 * 1000; // höchstens ~1 Abfrage pro Minute, egal wie viele Fenster offen sind
const DEFAULT_HOURS = 12;

function check(error: { code?: string; message?: string } | null): void {
  if (!error) return;
  if (error.code === "42P01" || error.code === "PGRST205" || /does not exist|could not find the table/i.test(error.message || "")) {
    throw new SternTablesMissing("supabase_stern_turniere.sql");
  }
  if (/stern_username|stern_machine_id/i.test(error.message || "")) throw new SternTablesMissing("supabase_stern_verknuepfung.sql");
  throw new Error(error.message || "Datenbankfehler");
}

export type BoardMachine = { machine_id: string; name: string; stern_machine_id: number | null; title_code: string | null };
export type BoardScore = { rank: number; score: number; userId: string; nickname: string; when: string; session: string | null; playerCount: number | null };
export type BoardTitleScores = { title: string; scores: BoardScore[] };
export type BoardRow = {
  id: string;
  tournament_id: string;
  round_id: string | null;
  suite_id: string;
  name: string;
  start_at: string;
  end_at: string;
  machines: BoardMachine[];
  scores: BoardTitleScores[];
  fetched_at: string | null;
  created_at: string;
};
type HomeLocation = { id: string; name: string };

// ---------- Hilfen ----------

/** Dein Stern-Heimort (Nummer + Name) – einmal über ein Heimgerät ermittelt und gemerkt */
async function homeLocation(anyMachineId: number): Promise<HomeLocation> {
  const known = await readState<HomeLocation>("home_location");
  if (known?.id) return known;
  const m = await sternGet<{ location?: { pk?: number; name?: string } }>(`${STERN_CMS}/v1/portal/game_machines/${anyMachineId}`);
  if (!m.location?.pk) throw new Error("Stern-Heimort nicht gefunden");
  const loc = { id: String(m.location.pk), name: m.location.name || "Zuhause" };
  await writeState("home_location", loc);
  return loc;
}

/** Turnier-Flipper mit ihrem Stern-Gerät (über den Flipper-Namen an der Location) */
export async function tournamentMachines(tournamentId: string): Promise<BoardMachine[]> {
  const sb = supabaseAdmin();
  const t = await sb.from("tournaments").select("id, location_id").eq("id", tournamentId).maybeSingle();
  check(t.error);
  if (!t.data) throw new Error("Turnier nicht gefunden");
  const ms = await sb.from("machines").select("id, name, active").eq("tournament_id", tournamentId);
  check(ms.error);
  const byName = new Map<string, number>();
  const locId = (t.data as { location_id: string | null }).location_id;
  if (locId) {
    const lm = await sb.from("location_machines").select("name, stern_machine_id").eq("location_id", locId);
    check(lm.error);
    for (const r of (lm.data || []) as { name: string; stern_machine_id: number | null }[]) {
      if (r.stern_machine_id) byName.set(r.name.trim().toLowerCase(), r.stern_machine_id);
    }
  }
  const sm = await sb.from("stern_machines").select("stern_machine_id, title_code");
  const codeOf = new Map(((sm.data || []) as { stern_machine_id: number; title_code: string | null }[]).map((r) => [Number(r.stern_machine_id), r.title_code]));
  return ((ms.data || []) as { id: string; name: string; active: boolean }[])
    .filter((m) => m.active !== false)
    .map((m) => {
      const sid = byName.get(m.name.trim().toLowerCase()) ?? null;
      return { machine_id: m.id, name: m.name, stern_machine_id: sid, title_code: sid ? codeOf.get(sid) ?? null : null };
    });
}

// ---------- Anlegen ----------

export async function createTournamentBoard(tournamentId: string, hours = DEFAULT_HOURS): Promise<BoardRow> {
  const sb = supabaseAdmin();
  const t = await sb.from("tournaments").select("id, name").eq("id", tournamentId).maybeSingle();
  check(t.error);
  if (!t.data) throw new Error("Turnier nicht gefunden");
  const existing = await sb.from("stern_tournament_boards").select("id").eq("tournament_id", tournamentId).is("round_id", null).maybeSingle();
  check(existing.error);
  if (existing.data) throw new Error("Für dieses Turnier gibt es schon eine Stern-Rangliste");

  const machines = await tournamentMachines(tournamentId);
  const linked = machines.filter((m) => m.stern_machine_id && m.title_code);
  if (!linked.length) throw new Error("Keiner der Turnier-Flipper ist mit Stern verknüpft (⭐ Stern → 🔗 Verknüpfen)");

  const loc = await homeLocation(linked[0].stern_machine_id!);
  const start = new Date(Math.floor(Date.now() / 60000) * 60000);
  const end = new Date(start.getTime() + Math.min(Math.max(hours, 1), 72) * 3600 * 1000);
  const name = `Turnier ${String((t.data as { name: string }).name || "").trim()}`.slice(0, 50);
  const res = await sternPost<{ success?: boolean; message?: string; data?: { SuiteID?: string; message?: string } }>(
    `${STERN_API}/v1/portal/home-leaderboard/new/`,
    {
      Leaderboard: {
        Name: name,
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
  const suite = res.data?.SuiteID;
  if (!suite) throw new Error(`Stern hat keine Rangliste angelegt: ${res.data?.message || res.message || "unbekannter Fehler"}`);
  const ins = await sb
    .from("stern_tournament_boards")
    .insert({ tournament_id: tournamentId, suite_id: suite, name, start_at: start.toISOString(), end_at: end.toISOString(), machines })
    .select("*")
    .single();
  check(ins.error);
  return ins.data as BoardRow;
}

// ---------- Scores abholen ----------

type RawBoard = { SuiteID?: string; scores?: { Leaderboard?: { Title?: string }; Scores?: Record<string, unknown>[] }[] };

export async function fetchTournamentBoards(force = false): Promise<{ fetched: boolean; boards: number; skipped?: string }> {
  const sb = supabaseAdmin();
  const open = await sb.from("stern_tournament_boards").select("id, suite_id, end_at, machines").gte("end_at", new Date(Date.now() - 3600 * 1000).toISOString());
  check(open.error);
  const boards = (open.data || []) as Pick<BoardRow, "id" | "suite_id" | "end_at" | "machines">[];
  if (!boards.length) return { fetched: false, boards: 0, skipped: "keine laufende Turnier-Rangliste" };
  const last = await readState<{ at: string }>("tournament_boards_fetch");
  if (!force && last && Date.now() - Date.parse(last.at) < FETCH_GAP_MS) return { fetched: false, boards: boards.length, skipped: "gerade erst geholt" };

  const anyMachine = boards.flatMap((b) => b.machines).find((m) => m.stern_machine_id)?.stern_machine_id;
  if (!anyMachine) return { fetched: false, boards: boards.length, skipped: "keine Stern-Geräte" };
  const loc = await homeLocation(anyMachine);
  await writeState("tournament_boards_fetch", { at: new Date().toISOString() });
  const list = await sternGet<{ data?: RawBoard[] }>(`${STERN_API}/v2/portal/home-leaderboards/?event_state=all&location=${encodeURIComponent(loc.id)}`);
  const at = new Date().toISOString();
  for (const b of boards) {
    const raw = (list.data || []).find((x) => x.SuiteID === b.suite_id);
    if (!raw) continue;
    const scores: BoardTitleScores[] = (raw.scores || []).map((blk) => ({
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
    check((await sb.from("stern_tournament_boards").update({ scores, fetched_at: at }).eq("id", b.id)).error);
  }
  return { fetched: true, boards: boards.length };
}

// ---------- Anzeige ----------

export type TournamentWithBoard = {
  id: string;
  code: string;
  name: string;
  format: string | null;
  status: string;
  created_at: string;
  machines: BoardMachine[];
  board: BoardRow | null;
  /** Stern-Scores mit zugeordnetem Spieler und Flipper */
  matched: { nickname: string; profileName: string | null; machineName: string | null; title: string; score: number; when: string; playerCount: number | null }[];
};

export async function loadTournamentBoards(): Promise<TournamentWithBoard[]> {
  const sb = supabaseAdmin();
  const since = new Date(Date.now() - 14 * 86400 * 1000).toISOString();
  const ts = await sb
    .from("tournaments")
    .select("id, code, name, format, status, created_at")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(30);
  check(ts.error);
  const tournaments = (ts.data || []) as Omit<TournamentWithBoard, "machines" | "board" | "matched">[];
  if (!tournaments.length) return [];
  const bs = await sb.from("stern_tournament_boards").select("*").in("tournament_id", tournaments.map((t) => t.id)).is("round_id", null);
  check(bs.error);
  const boardOf = new Map(((bs.data || []) as BoardRow[]).map((b) => [b.tournament_id, b]));
  const ps = await sb.from("profiles").select("name, stern_username").not("stern_username", "is", null);
  check(ps.error);
  const profileOf = new Map(((ps.data || []) as { name: string; stern_username: string }[]).map((p) => [p.stern_username.trim().toLowerCase(), p.name]));

  const out: TournamentWithBoard[] = [];
  for (const t of tournaments) {
    const board = boardOf.get(t.id) || null;
    // Flipper nur für laufende Turniere ohne Rangliste nachschlagen (spart Datenbank-Abfragen)
    const machines = board ? board.machines : t.status === "finished" ? [] : await tournamentMachines(t.id);
    const machineOfTitle = new Map(machines.filter((m) => m.title_code).map((m) => [m.title_code!, m.name]));
    const matched = (board?.scores || []).flatMap((blk) =>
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
    out.push({ ...t, machines, board, matched });
  }
  return out;
}
