import { withSternSync } from "@/lib/stern/tournamentHook";
import { rotationStartOrder } from "@/lib/rotationPlan";
import { eloAllowedInFormat } from "@/lib/botRules";
import { loadStatsExclusions } from "@/lib/statsExclusions";
import { dypCounts, dypPlanText, planDypRound, type DypHistoryMatch } from "@/lib/dypPlan";
import { clampPinballWeight, DYP_PINBALL_WEIGHT_DEFAULT, pickDypMachine, type DypMachine } from "@/lib/dypMachinePick";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
type StartOrderMode = "random" | "standings_asc" | "last_round_asc";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PlayerRow = {
  id: string;
  name: string;
  active: boolean;
  profile_id?: string | null;
};




function pairKey(a: string, b: string) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

// DYP helpers (2vs2)
function teamKey(a: string, b: string) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function matchupKey(teamA: string, teamB: string) {
  return teamA < teamB ? `${teamA}||${teamB}` : `${teamB}||${teamA}`;
}

function buildDypCountsFromHistory(
  mpByMatch: Record<string, { player_id: string; team?: number | null }[]>
) {
  const partnerCounts = new Map<string, number>();
  const matchupCounts = new Map<string, number>();

  for (const mps of Object.values(mpByMatch)) {
    const t1 = (mps ?? [])
      .filter((x) => x.team === 1)
      .map((x) => x.player_id)
      .filter(Boolean);
    const t2 = (mps ?? [])
      .filter((x) => x.team === 2)
      .map((x) => x.player_id)
      .filter(Boolean);

    if (t1.length === 2) {
      const k = pairKey(t1[0], t1[1]);
      partnerCounts.set(k, (partnerCounts.get(k) ?? 0) + 1);
    }
    if (t2.length === 2) {
      const k = pairKey(t2[0], t2[1]);
      partnerCounts.set(k, (partnerCounts.get(k) ?? 0) + 1);
    }

    if (t1.length === 2 && t2.length === 2) {
      const k1 = teamKey(t1[0], t1[1]);
      const k2 = teamKey(t2[0], t2[1]);
      const mk = matchupKey(k1, k2);
      matchupCounts.set(mk, (matchupCounts.get(mk) ?? 0) + 1);
    }
  }

  return { partnerCounts, matchupCounts };
}

function bestMatchingForIds(
  ids: string[],
  weight: (a: string, b: string) => number
): { pairs: [string, string][]; cost: number } {
  let best: { pairs: [string, string][]; cost: number } | null = null;
  const idsSet = new Set(ids);
  const idsArr = Array.from(idsSet);

  function rec(remaining: string[], pairs: [string, string][], cost: number) {
    if (best && cost > best.cost) return;
    if (remaining.length < 2) {
      if (!best || cost < best.cost || (cost === best.cost && Math.random() < 0.5)) {
        best = { pairs: pairs.slice(), cost };
      }
      return;
    }

    const a = remaining[0];
    const rest = remaining.slice(1);

    const candidates = rest
      .map((b) => ({ b, w: weight(a, b) }))
      .sort((x, y) => (x.w !== y.w ? x.w - y.w : Math.random() < 0.5 ? -1 : 1));

    for (const c of candidates) {
      const b = c.b;
      const w = c.w;
      const nextRemaining = rest.filter((x) => x !== b);
      pairs.push([a, b]);
      rec(nextRemaining, pairs, cost + w);
      pairs.pop();
      if (best && best.cost === 0) return;
    }
  }

  rec(idsArr.sort(() => (Math.random() < 0.5 ? -1 : 1)), [], 0);
  return best ?? { pairs: [], cost: Number.POSITIVE_INFINITY };
}

function groupRepeatCost(group: PlayerRow[], pairCounts: Map<string, number>) {
  let cost = 0;
  for (let i = 0; i < group.length; i++) {
    for (let j = i + 1; j < group.length; j++) {
      cost += pairCounts.get(pairKey(group[i].id, group[j].id)) ?? 0;
    }
  }
  return cost;
}

function buildPairCountsFromHistory(mpByMatch: Record<string, { player_id: string }[]>) {
  const pairCounts = new Map<string, number>();
  for (const mps of Object.values(mpByMatch)) {
    const ids = (mps ?? []).map((x) => x.player_id).filter(Boolean);
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const k = pairKey(ids[i], ids[j]);
        pairCounts.set(k, (pairCounts.get(k) ?? 0) + 1);
      }
    }
  }
  return pairCounts;
}

// Wie oft hat ein Spieler in der Vergangenheit "ausgesetzt" (Bye)?
// Wir leiten das aus bestehenden Runden ab:
// - pro Round zählen wir nur dann einen Bye, wenn GENAU 1 aktiver Spieler in dieser Runde in keinem Match war.
//   (bei 5 Spielern in 1vs1: 2 Matches -> 4 Spieler spielen -> 1 Bye)
function buildByeCountsFromHistory(opts: {
  rounds: { id: string }[];
  matches: { id: string; round_id: string }[];
  matchPlayers: { match_id: string; player_id: string }[];
  activePlayerIds: string[];
}): Map<string, number> {
  const byeCounts = new Map<string, number>();
  for (const pid of opts.activePlayerIds) byeCounts.set(pid, 0);

  const matchIdToRoundId = new Map<string, string>();
  for (const m of opts.matches ?? []) {
    if (m?.id && m?.round_id) matchIdToRoundId.set(m.id, m.round_id);
  }

  const playedByRound = new Map<string, Set<string>>();
  for (const r of opts.rounds ?? []) {
    playedByRound.set(r.id, new Set());
  }

  for (const mp of opts.matchPlayers ?? []) {
    const rid = matchIdToRoundId.get(mp.match_id);
    if (!rid) continue;
    if (!playedByRound.has(rid)) playedByRound.set(rid, new Set());
    playedByRound.get(rid)!.add(mp.player_id);
  }

  const activeSet = new Set(opts.activePlayerIds);
  for (const [rid, played] of playedByRound.entries()) {
    // nur Spieler berücksichtigen, die aktuell aktiv sind (minimiert Nebenwirkungen bei später aktiv/inaktiv)
    const missing: string[] = [];
    for (const pid of activeSet) {
      if (!played.has(pid)) missing.push(pid);
    }
    if (missing.length === 1) {
      const pid = missing[0];
      byeCounts.set(pid, (byeCounts.get(pid) ?? 0) + 1);
    }
  }

  return byeCounts;
}

function makeMatchplayGroupsAvoidingRepeats(
  players: PlayerRow[],
  groupSize: 2 | 3 | 4,
  pairCounts: Map<string, number>,
  byeCounts?: Map<string, number>
): { groups: PlayerRow[][]; lone?: PlayerRow } {
  const ps = players.slice();

  // --- 1vs1 (groupSize=2): exakte Suche nach der besten Paarung (minimale Wiederholungen) ---
  if (groupSize === 2) {
    const byId = new Map(ps.map((p) => [p.id, p] as const));
    const idsAll = ps.map((p) => p.id);

    function bestMatchingForIds(ids: string[]): { pairs: [string, string][]; cost: number } {
      let best: { pairs: [string, string][]; cost: number } | null = null;

      const idsSet = new Set(ids);
      const idsArr = Array.from(idsSet);

      function rec(remaining: string[], pairs: [string, string][], cost: number) {
        if (best && cost > best.cost) return;
        if (remaining.length < 2) {
          if (!best || cost < best.cost || (cost === best.cost && Math.random() < 0.5)) {
            best = { pairs: pairs.slice(), cost };
          }
          return;
        }

        const a = remaining[0];
        const rest = remaining.slice(1);

        // Kandidaten nach "wie oft schon gegeneinander" sortieren (aufsteigend), bei Gleichstand zufällig.
        const candidates = rest
          .map((b) => ({ b, w: pairCounts.get(pairKey(a, b)) ?? 0 }))
          .sort((x, y) => (x.w !== y.w ? x.w - y.w : Math.random() < 0.5 ? -1 : 1));

        for (const c of candidates) {
          const b = c.b;
          const w = c.w;
          const nextRemaining = rest.filter((x) => x !== b);
          pairs.push([a, b]);
          rec(nextRemaining, pairs, cost + w);
          pairs.pop();
          // Wenn wir schon die perfekte Lösung gefunden haben: früh raus.
          if (best && best.cost === 0) return;
        }
      }

      rec(idsArr.sort(() => (Math.random() < 0.5 ? -1 : 1)), [], 0);
      return best ?? { pairs: [], cost: Number.POSITIVE_INFINITY };
    }

    // Bei ungerader Spielerzahl: probiere jede Bye-Option und nimm die beste.
    let bestOverall: {
      pairs: [string, string][];
      cost: number;
      lone?: string;
    } | null = null;

    const candidatesForBye = idsAll.length % 2 === 1 ? idsAll : [null];

    // Bye-Fairness: wenn möglich nicht denselben Spieler mehrfach aussetzen lassen.
    // Wir berücksichtigen das als Zusatzkosten (starker Malus pro bisherigem Bye).
    const byePenaltyWeight = 1000;

    for (const byeId of candidatesForBye as any[]) {
      const ids = byeId ? idsAll.filter((x) => x !== byeId) : idsAll.slice();
      const res = bestMatchingForIds(ids);
      const byePenalty = byeId ? (byeCounts?.get(String(byeId)) ?? 0) * byePenaltyWeight : 0;
      const totalCost = res.cost + byePenalty;
      if (
        !bestOverall ||
        totalCost < bestOverall.cost ||
        (totalCost === bestOverall.cost && Math.random() < 0.5)
      ) {
        bestOverall = { pairs: res.pairs, cost: totalCost, lone: byeId ?? undefined };
      }

      // Kein Early-Break hier: bei ungerader Spielerzahl müssen wir ALLE Bye-Kandidaten prüfen,
      // sonst kann derselbe Spieler immer wieder "gewinnen" (stabile Reihenfolge / Zufall) und mehrfach aussetzen.
    }

    const groups: PlayerRow[][] = (bestOverall?.pairs ?? []).map(([a, b]) => [byId.get(a)!, byId.get(b)!]);
    const lone = bestOverall?.lone ? byId.get(bestOverall.lone) : undefined;
    return { groups, lone };
  }

  // --- 3/4er Matchplay: viele Zufallsversuche und den besten nehmen (minimale Wiederholungen) ---
  const maxAttempts = 400;
  let bestGroups: PlayerRow[][] = [];
  let bestCost = Number.POSITIVE_INFINITY;
  let bestLone: PlayerRow | undefined;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const shuffled = shuffle(ps);
    const groups: PlayerRow[][] = [];
    const pool = shuffled.slice();
    while (pool.length >= groupSize) groups.push(pool.splice(0, groupSize));

    let lone: PlayerRow | undefined;
    if (pool.length >= 2) {
      groups.push(pool.splice(0));
    } else if (pool.length === 1) {
      lone = pool[0];
    }

    const cost = groups.reduce((sum, g) => sum + groupRepeatCost(g, pairCounts), 0);
    if (cost < bestCost || (cost === bestCost && Math.random() < 0.5)) {
      bestCost = cost;
      bestGroups = groups;
      bestLone = lone;
      if (bestCost === 0) break;
    }
  }

  return { groups: bestGroups, lone: bestLone };
}

function shuffle<T>(arr: T[]): T[] {
  return arr
    .slice()
    .map((v) => ({ v, k: Math.random() }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.v);
}

// Maschine für ein Match auswählen
function pickMachine(
  machines: any[],
  usedByPlayer: Record<string, Record<string, number>>,
  players: string[],
  usedInThisRound: Set<string>
) {
  const candidates = machines.filter((m: any) => m.active);
  if (!candidates.length) return null;

  const fresh = candidates.filter((m: any) => !usedInThisRound.has(m.id));
  const pool = fresh.length ? fresh : candidates;

  const scored = pool.map((m: any) => {
    let usedCount = 0;
    for (const pid of players) {
      usedCount += usedByPlayer[pid]?.[m.id] ?? 0;
    }
    return { m, usedCount };
  });

  scored.sort((a, b) => a.usedCount - b.usedCount);

  const min = scored[0].usedCount;
  const best = scored.filter((s) => s.usedCount === min);

  const chosen = best[Math.floor(Math.random() * best.length)];
  return chosen?.m ?? pool[Math.floor(Math.random() * pool.length)];
}

async function pickRandomTaskForLocationMachine(
  supabase: any,
  locationId: string,
  machineName: string,
  taskDifficulties: string[]
) {
  // location_machine finden (location_id + name)
  const { data: lm } = await supabase
    .from("location_machines")
    .select("id")
    .eq("location_id", locationId)
    .eq("name", machineName)
    .eq("active", true)
    .maybeSingle();

  if (!lm?.id) return null;

  // Tasks laden
  const { data: tasks } = await supabase
    .from("machine_tasks")
    .select("id, title, difficulty")
    .eq("location_machine_id", lm.id)
    .eq("active", true)
    .in("difficulty", taskDifficulties as any);

  if (!tasks || tasks.length === 0) return null;

  return tasks[Math.floor(Math.random() * tasks.length)] ?? null;
}


async function handlePost(req: Request) {
  const body = await req.json().catch(() => ({}));

  const code = String(body.code ?? "").trim().toUpperCase();
  if (!code) {
    return NextResponse.json({ error: "Code fehlt" }, { status: 400 });
  }

  const startOrderModeRaw = String(body.startOrderMode ?? "random").trim();
  const startOrderMode: StartOrderMode =
    startOrderModeRaw === "standings_asc"
      ? "standings_asc"
      : startOrderModeRaw === "last_round_asc"
      ? "last_round_asc"
      : "random";

  const useEloRequested = Boolean(body.useElo);

  // ✅ Preview-Mode: UI will nur wissen, welche Maschinen "eligible" sind
  const previewOnly = Boolean(body.previewOnly);
  // 🎱 DYP: Flipper-Gewicht direkt aus dem Geräte-Mix-Fenster (vor der 1. Runde) – sonst aus der DB
  const dypWeightFromBody =
    body.dypPinballWeight != null && Number.isFinite(Number(body.dypPinballWeight))
      ? clampPinballWeight(body.dypPinballWeight)
      : null;
  // 🎰 Round the Pinball: gewünschte Anzahl Flipper (leer = wie früher: so viele wie Spieler)
  const rotationMachineCountRaw = Number(body.rotationMachineCount);
  const rotationMachineCount =
    Number.isFinite(rotationMachineCountRaw) && rotationMachineCountRaw >= 1 ? Math.floor(rotationMachineCountRaw) : null;
  // 🧱 Round the Pinball: gleich 2 Blöcke anlegen (nur beim ersten Erzeugen; Block 2 = zuerst noch freie Flipper)
  const rotationTwoBlocks = body.rotationTwoBlocks === true;

  const allowedDiffs = ["easy", "medium", "hard"] as const;
  type TaskDifficulty = (typeof allowedDiffs)[number];

  const requestedDiffsRaw = Array.isArray(body.taskDifficulties) ? body.taskDifficulties : [];
  const requestedDiffs = requestedDiffsRaw
    .map((x: any) => String(x ?? "").trim().toLowerCase())
    .filter((x: string) => (allowedDiffs as readonly string[]).includes(x)) as TaskDifficulty[];

  // Wenn nix gewählt wurde: Default = alle
  const taskDifficulties: TaskDifficulty[] = requestedDiffs.length ? requestedDiffs : (allowedDiffs as any);


  // ✅✅✅ NEU: optionales Format-Override (nur wenn du es mitsendest)
  // unterstützt body.format oder body.forceFormat
  const requestedFormatRaw = String(body.format ?? body.forceFormat ?? "").trim();
  const requestedFormat:
    | "matchplay"
    | "timeplay"
    | "swiss"
    | "round_robin"
    | "dyp_round_robin"
    | "elimination"
    | "rotation"
    | null =
    requestedFormatRaw === "matchplay" ||
    requestedFormatRaw === "timeplay" ||
    requestedFormatRaw === "swiss" ||
    requestedFormatRaw === "round_robin" ||
    requestedFormatRaw === "dyp_round_robin" ||
    requestedFormatRaw === "elimination" ||
    requestedFormatRaw === "rotation"
      ? (requestedFormatRaw as any)
      : null;

  const sb = supabaseAdmin();

  // Turnier laden
  const { data: t, error: tErr } = await sb
    .from("tournaments")
    .select("id, format, match_size, status,location_id")
    .eq("code", code)
    .single();

  if (tErr || !t) {
    return NextResponse.json(
      { error: "Turnier nicht gefunden" },
      { status: 404 }
    );
  }

  if (t.status === "finished") {
    return NextResponse.json(
      { error: "Turnier ist beendet, keine neuen Runden möglich" },
      { status: 400 }
    );
  }

  // 🏆 Best-Score hat einen eigenen Start (/api/best-score/start) – hier nie als Matchplay behandeln
  if (t.format === "best_score") {
    return NextResponse.json(
      { ok: false, error: "Best-Score: Turnier über „🏆 Turnier starten“ beginnen (eigenes Fenster)." },
      { status: 400 }
    );
  }

  const locationId = String((t as any)?.location_id ?? "").trim();

  const tournamentFormat: "matchplay" | "timeplay" | "swiss" | "round_robin" | "dyp_round_robin" | "elimination" | "rotation" =
    t.format === "swiss" ||
    t.format === "round_robin" ||
    t.format === "dyp_round_robin" ||
    t.format === "elimination" ||
    t.format === "rotation" ||
    t.format === "timeplay"
      ? (t.format as any)
      : "matchplay";

  // ✅✅✅ NEU: effective format (Override > DB)
  const format: "matchplay" | "timeplay" | "swiss" | "round_robin" | "dyp_round_robin" | "elimination" | "rotation" =
    requestedFormat ?? tournamentFormat;

  // 🔒 Keine zweite Runde, solange noch eine offen ist (Doppeltipp, veraltete Seite, zwei Geräte).
  //    Ausnahmen: Round the Pinball (erzeugt alle Runden auf einmal, eigene Sperre) und Elimination (eigene Logik).
  //    Vorschau (previewOnly) legt nichts an → nicht sperren.
  if (!previewOnly && format !== "rotation" && format !== "elimination") {
    const { data: openRounds, error: orErr } = await sb
      .from("rounds")
      .select("id, number")
      .eq("tournament_id", t.id)
      .eq("status", "open")
      .limit(1);
    if (orErr) {
      return NextResponse.json({ ok: false, error: `Runden prüfen fehlgeschlagen: ${orErr.message}` }, { status: 500 });
    }
    if (openRounds && openRounds.length) {
      const no = (openRounds[0] as { number?: number | null }).number;
      return NextResponse.json(
        {
          ok: false,
          error: `Es läuft noch eine Runde${no ? ` (Runde ${no})` : ""} – bitte erst alle Plätze eintragen, dann die nächste Runde erzeugen.`,
        },
        { status: 409 }
      );
    }
  }

  // 🚫 DYP: nie Elo (Spaßturniere – würde die Flipper-Elo verfälschen)
  const useElo = useEloRequested && eloAllowedInFormat(tournamentFormat) && eloAllowedInFormat(format);

const groupSizeAny =
  format === "dyp_round_robin"
    ? 4
    : format === "rotation"
    ? Math.max(2, Number(t.match_size ?? 4)) // rotation: beliebig
    : Math.min(4, Math.max(2, Number(t.match_size ?? 4))); // andere: 2..4

const groupSizeFixed = (Math.min(4, Math.max(2, Number(t.match_size ?? 4))) as 2 | 3 | 4);

const groupSize = format === "rotation" ? groupSizeAny : groupSizeFixed;

  // Spieler + Maschinen holen (mit profile_id!)
  const [{ data: playersRaw }, { data: machinesRaw }] = await Promise.all([
    sb
      .from("players")
      .select("id, name, active, profile_id, eliminated_round")
      .eq("tournament_id", t.id)
      .order("created_at"),
    sb
      .from("machines")
      .select("id, name, active")
      .eq("tournament_id", t.id)
      .order("created_at"),
  ]);

  // ✅ Elimination: ausgeschiedene Spieler bleiben sichtbar (Option A),
  // aber werden für neue Matches nicht mehr verwendet.
  const players = (playersRaw ?? []).filter((p: any) => {
    if (!p?.active) return false;
    if (format === "elimination") return p.eliminated_round == null;
    return true;
  });
  const machines = (machinesRaw ?? []).filter((m: any) => m.active);

  // ✅ Timeplay: Maschinen nur dann zulassen, wenn es an der Location aktive Tasks in den gewählten Difficulties gibt
let machinesForThisRound = machines;

if (String(format).toLowerCase() === "timeplay") {
  //const locationId = String((t as any)?.location_id ?? "").trim();

  // 1) Location-Machines für diese Location laden (Map name -> id)
  const { data: lms } = await sb
    .from("location_machines")
    .select("id, name, active")
    .eq("location_id", locationId)
    .eq("active", true);

  const lmByName = new Map<string, string>();
  for (const lm of lms ?? []) {
    const n = String((lm as any)?.name ?? "").trim();
    const id = String((lm as any)?.id ?? "").trim();
    if (n && id) lmByName.set(n, id);
  }

  const lmIds = Array.from(lmByName.values());
  if (lmIds.length) {
    // 2) Welche location_machines haben mindestens 1 aktiven Task mit gewünschter difficulty?
    const { data: mt } = await sb
      .from("machine_tasks")
      .select("location_machine_id")
      .in("location_machine_id", lmIds)
      .in("difficulty", taskDifficulties as any)
      .eq("active", true);

    const okLmIds = new Set<string>((mt ?? []).map((r: any) => String(r.location_machine_id)));

    // 3) Maschinen im Turnier (Snapshot) nur behalten, wenn mapping über name -> lmId existiert und ok ist
    machinesForThisRound = machines.filter((m: any) => {
      const name = String(m?.name ?? "").trim();
      const lmId = lmByName.get(name);
      return lmId ? okLmIds.has(lmId) : false;
    });
  } else {
    machinesForThisRound = [];
  }

  if (!machinesForThisRound.length) {
    return NextResponse.json(
      { error: `Keine Maschinen mit aktiven Tasks für (${taskDifficulties.join(", ")}) gefunden.` },
      { status: 400 }
    );
  }
}




// ✅ PREVIEW: nur erlaubte Maschinen zurückgeben – keine Runde erstellen
if (previewOnly) {
  return new NextResponse(
    JSON.stringify({
      ok: true,
      eligibleMachineIds: (machinesForThisRound ?? []).map((m: any) => String(m.id)),
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    }
  );
}



  if (!players.length) {
    return NextResponse.json(
      { error: "Keine aktiven Spieler im Turnier" },
      { status: 400 }
    );
  }

  if (format === "elimination" && players.length < 2) {
    return NextResponse.json(
      { error: "Elimination benötigt mindestens 2 nicht ausgeschiedene Spieler" },
      { status: 400 }
    );
  }

const machinesToValidate = String(format).toLowerCase() === "timeplay" ? machinesForThisRound : machines;

if (!machinesToValidate.length) {
  return NextResponse.json(
    { error: "Keine aktiven Maschinen im Turnier" },
    { status: 400 }
  );
}

  // Bisherige Runden / Matches / Match-Players laden (für Swiss + Standings)
  const { data: rounds } = await sb
    .from("rounds")
    .select("id, number")
    .eq("tournament_id", t.id)
    .order("number", { ascending: true });

  const nextRoundNumber =
    (rounds ?? []).reduce(
      (max, r: any) => Math.max(max, r.number ?? 0),
      0
    ) + 1;

  const roundIds = (rounds ?? []).map((r: any) => r.id);

  const { data: matches } = roundIds.length
    ? await sb
        .from("matches")
        .select("id, round_id, machine_id")
        .in("round_id", roundIds)
    : { data: [] as any[] };

  const matchIds = (matches ?? []).map((m: any) => m.id);

  const { data: matchPlayers } = matchIds.length
    ? await sb
        .from("match_players")
        .select("match_id, player_id, position, team")
        .in("match_id", matchIds)
    : { data: [] as any[] };

  // ================================
  // ROTATION
  // - erstellt ALLE Runden auf einmal: 1 Runde pro aktiver Maschine
  // - sind alle fertig, können weitere Runden nachgelegt werden (neuer Block, ungespielte Flipper zuerst)
  // - jede Runde enthält GENAU 1 Match
  // - in jedem Match spielen ALLE aktiven Spieler (n = 2..4 in dieser App)
  // ================================
  if (format === "rotation") {
    const warnings: string[] = [];

    // 🧱 Weitere Flipper-Runden nachlegen: nur wenn ALLE bisherigen Runden fertig sind
    //    (beendetes Turnier ist oben schon gesperrt). Durchgänge zählen danach weiter (lib/rotationTurn.ts, Blöcke).
    const addingBlock = (rounds ?? []).length > 0;
    if (addingBlock) {
      const { data: openRounds, error: orErr } = await sb
        .from("rounds")
        .select("id")
        .eq("tournament_id", t.id)
        .eq("status", "open")
        .limit(1);
      if (orErr) {
        return NextResponse.json({ ok: false, error: `Runden prüfen fehlgeschlagen: ${orErr.message}` }, { status: 500 });
      }
      if (openRounds && openRounds.length) {
        return NextResponse.json(
          {
            ok: false,
            error: "Round the Pinball: Es sind noch Durchgänge offen – weitere Runden erst, wenn alle Scores eingetragen sind.",
          },
          { status: 409 }
        );
      }
    }



    // Standings-basierte Startreihenfolgen passen bei Rotation nicht sauber (weil wir 0 History haben).
    // Wir degradieren deshalb auf random.
    const startOrderModeRaw2 = String(startOrderMode ?? "random");
    const effectiveStartOrderMode: StartOrderMode =
      startOrderModeRaw2 === "standings_asc" || startOrderModeRaw2 === "last_round_asc"
        ? "random"
        : "random";
    if (startOrderModeRaw2 !== "random") {
      warnings.push(
        "Rotation: Startreihenfolge wird aktuell immer zufällig gesetzt (Timer/Rotation-Modus)."
      );
    }



    // Rotation-Regel:
    // Standard: so viele Runden wie SPIELER. Optional (rotationMachineCount): mehr oder weniger Flipper –
    // dann bekommt jeder je Welle zufällig einen seiner Flipper (lib/rotationTurn.ts, lib/rotationPlan.ts).
    // Die Maschinen werden zufällig aus dem Pool aktiver Maschinen gezogen, ohne Wiederholung.
    const playerCount = (players as any[]).length;
    const allMachines = (machines as any[]) ?? [];
    const wantedMachineCount = rotationMachineCount ?? playerCount;
    const useMachineCount = Math.min(wantedMachineCount, allMachines.length);
    // Nachlegen: zuerst Flipper, die in diesem Turnier noch nicht gespielt wurden (zufällig), danach die übrigen.
    // Vergleich über den NAMEN (gleicher Flipper kann mehrfach in der Liste stehen bzw. wurde getauscht);
    // je Block jeder Name höchstens einmal, solange genug verschiedene da sind.
    const nameKey = (m: any) => String(m?.name ?? "").trim().toLowerCase() || `id:${String(m?.id ?? "")}`;
    const machineById = new Map(allMachines.map((m: any) => [String(m.id), m]));
    const usedNames = new Set(
      (matches ?? [])
        .map((m: any) => machineById.get(String(m.machine_id ?? "")) ?? (machinesRaw ?? []).find((x: any) => String(x.id) === String(m.machine_id ?? "")))
        .filter(Boolean)
        .map(nameKey)
    );
    const isUsed = (m: any) => usedNames.has(nameKey(m));
    const pickOrder = [...shuffle(allMachines.filter((m: any) => !isUsed(m))), ...shuffle(allMachines.filter((m: any) => isUsed(m)))];
    const firstOfName: any[] = [];
    const dupes: any[] = [];
    const seenNames = new Set<string>();
    for (const m of pickOrder) {
      if (seenNames.has(nameKey(m))) dupes.push(m);
      else {
        seenNames.add(nameKey(m));
        firstOfName.push(m);
      }
    }
    const machinesForRotation = [...firstOfName, ...dupes].slice(0, useMachineCount);
    const usedMachineIds = new Set(machinesForRotation.filter((m: any) => isUsed(m)).map((m: any) => String(m.id)));

    // 🧱 Gleich 2 Blöcke (Nutzer 2026-12-12): Block 2 gleich groß, zuerst Flipper, die in Block 1 nicht vorkommen,
    //    der Rest aus Block 1 (zufällig). Block 2 bekommt einen späteren created_at → zählt wie ein nachgelegter Block.
    const twoBlocks = rotationTwoBlocks && !addingBlock && machinesForRotation.length > 0;
    let machinesBlock2: any[] = [];
    if (twoBlocks) {
      const b1Names = new Set(machinesForRotation.map(nameKey));
      const freshNames = new Set<string>();
      const fresh: any[] = [];
      for (const m of shuffle(allMachines.filter((m: any) => !b1Names.has(nameKey(m))))) {
        if (freshNames.has(nameKey(m))) continue;
        freshNames.add(nameKey(m));
        fresh.push(m);
      }
      machinesBlock2 = [...fresh, ...shuffle(machinesForRotation.slice())].slice(0, machinesForRotation.length);
    }
    const machinesAll = twoBlocks ? [...machinesForRotation, ...machinesBlock2] : machinesForRotation;
    const block1At = new Date();
    const block2At = new Date(block1At.getTime() + 1000);

    if (twoBlocks) {
      const fresh2 = machinesBlock2.filter((m: any) => !machinesForRotation.some((x: any) => nameKey(x) === nameKey(m))).length;
      warnings.push(
        `Round the Pinball: 2 Blöcke mit je ${machinesForRotation.length} Flippern erzeugt` +
          ` (Block 2: ${fresh2} neue Flipper, ${machinesBlock2.length - fresh2} aus Block 1). Block 2 startet, sobald Block 1 fertig ist.`
      );
    } else if (addingBlock) {
      const fresh = machinesForRotation.filter((m: any) => !usedMachineIds.has(String(m.id))).length;
      const again = machinesForRotation.length - fresh;
      warnings.push(
        `Round the Pinball: ${machinesForRotation.length} weitere Flipper-Runden erzeugt` +
          (again > 0 ? ` (${fresh} neue Flipper, ${again} schon gespielte).` : ` (alles Flipper, die noch nicht dran waren).`) +
          " Du kannst einen Flipper je Runde noch tauschen, solange dort kein Score steht."
      );
    } else if (allMachines.length > useMachineCount) {
      warnings.push(
        rotationMachineCount != null
          ? `Rotation: Es sind ${allMachines.length} Maschinen aktiv, genutzt werden ${useMachineCount} (wie gewählt).`
          : `Rotation: Es sind ${allMachines.length} Maschinen aktiv, aber es werden nur ${useMachineCount} genutzt (= Spieleranzahl).`
      );
    }
    if (allMachines.length < wantedMachineCount) {
      warnings.push(
        `Rotation: Es sind nur ${allMachines.length} Maschinen aktiv – es werden daher nur ${useMachineCount} Runden erzeugt.`
      );
    }
    // 1) Runden anlegen (1 pro Maschine)
    const roundsToInsert = (machinesAll ?? []).map((m: any, i: number) => ({
      tournament_id: t.id,
      format: "rotation",
      number: nextRoundNumber + i,
      status: "open",
      elo_enabled: useElo,
      // 🧱 2 Blöcke: created_at trennt die Blöcke (lib/rotationTurn.ts rotationBlocksFrom)
      ...(twoBlocks ? { created_at: (i < machinesForRotation.length ? block1At : block2At).toISOString() } : {}),
    }));

    const { data: newRounds, error: roundsErr } = await sb
      .from("rounds")
      .insert(roundsToInsert)
      .select("id, number");

    if (roundsErr || !newRounds?.length) {
      return NextResponse.json(
        { error: roundsErr?.message ?? "Rotation-Runden konnten nicht erstellt werden" },
        { status: 500 }
      );
    }

    // 2) tournament_ratings sicherstellen (wie im Standard-Flow)
    const { data: trExisting, error: trErr } = await sb
      .from("tournament_ratings")
      .select("profile_id")
      .eq("tournament_id", t.id);

    if (trErr) {
      return NextResponse.json(
        { error: trErr.message ?? "Fehler beim Laden von tournament_ratings" },
        { status: 500 }
      );
    }

    const existingTrProfiles = new Set<string>(
      (trExisting ?? []).map((r: any) => r.profile_id)
    );

    const allProfileIds = Array.from(
      new Set(
        (players as any[])
          .map((p: any) => p.profile_id)
          .filter(Boolean)
          .map(String)
      )
    );

    const missingProfileIds = allProfileIds.filter(
      (pid) => !existingTrProfiles.has(pid)
    );

    // ✅ WICHTIG: tournament_ratings braucht die Startwerte (rating_before / provisional_before / matches_before),
    // sonst bricht /api/tournaments/recalc-elo später mit 400 ab.
    if (missingProfileIds.length) {
      const { data: profs, error: profErr } = await sb
        .from("profiles")
        .select("id, rating, provisional_matches, matches_played")
        .in("id", missingProfileIds);

      if (profErr) {
        return NextResponse.json(
          { error: profErr.message ?? "Fehler beim Laden der Profile für Elo-Startwerte" },
          { status: 500 }
        );
      }

      if (!profs || profs.length === 0) {
        return NextResponse.json(
          {
            error:
              "Keine Profile gefunden, um Elo-Startwerte anzulegen (profiles-Abfrage leer).",
          },
          { status: 500 }
        );
      }

      const rows = profs.map((p: any) => ({
        tournament_id: t.id,
        profile_id: p.id,
        rating_before: p.rating,
        provisional_before: p.provisional_matches,
        matches_before: p.matches_played,
      }));

      const { error: trInsErr } = await sb.from("tournament_ratings").insert(rows);

      if (trInsErr) {
        return NextResponse.json(
          { error: trInsErr.message ?? "Elo-Startwerte konnten nicht gespeichert werden" },
          { status: 500 }
        );
      }

      for (const p of profs) {
        existingTrProfiles.add(p.id);
      }
    }

    // 3) pro Runde genau 1 Match erstellen und ALLE Spieler als match_players eintragen
    // Wichtig:
    // - Maschinen: zufällig, aber ohne Wiederholung (siehe machinesForRotation)
    // - Spieler-Reihenfolge: einmalig pro Runde (zyklische Verschiebung)
    //   Bei 3 Spielern entstehen z.B. genau die 3 möglichen Startreihenfolgen.

    const baseOrder = shuffle((players as any[]).slice());

    for (let i = 0; i < (machinesAll ?? []).length; i++) {
      const machine = (machinesAll as any[])[i];
      const round = (newRounds as any[])[i];
      if (!machine?.id || !round?.id) continue;

      const { data: match, error: matchErr } = await sb
        .from("matches")
        .insert({
          round_id: round.id,
          machine_id: machine.id,
          status: "open",
          game_number: 1,
        })
        .select("id")
        .single();

      if (matchErr || !match?.id) {
        warnings.push(
          `Rotation: Match konnte nicht erstellt werden (${machine?.name ?? "Maschine"}).`
        );
        continue;
      }

      // Einmalige Startreihenfolge pro Runde:
      // wir nehmen eine Basisreihenfolge (random) und verschieben sie pro Runde um (i mod Spielerzahl).
      // Bei mehr Flippern als Spielern wiederholt sich die Verschiebung (siehe lib/rotationPlan.ts).
      const playersInThisMatch = rotationStartOrder(baseOrder, i);

      const mpsToInsert = playersInThisMatch.map((p: any, idx: number) => ({
        match_id: match.id,
        player_id: p.id,
        position: null,
        start_position: idx + 1,
        team: null,
      }));

      await sb.from("match_players").insert(mpsToInsert);
    }

    return new NextResponse(
      JSON.stringify({
        created_rounds: newRounds,
        warnings,
        effective_format: format,
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      }
    );
  }

  // Standings berechnen (wie Leaderboard)
  const mpByMatch: Record<
    string,
    { player_id: string; position: number | null; team?: number | null }[]
  > = {};
  for (const mp of matchPlayers ?? []) {
    mpByMatch[mp.match_id] = mpByMatch[mp.match_id] || [];
    mpByMatch[mp.match_id].push({
      player_id: mp.player_id,
      position: mp.position,
      team: (mp as any).team ?? null,
    });
  }

  type Standing = { player_id: string; points: number; matches: number };

  const standingsMap = new Map<string, Standing>();

  function addPoints(playerId: string, pts: number) {
    const cur = standingsMap.get(playerId) ?? {
      player_id: playerId,
      points: 0,
      matches: 0,
    };
    cur.points += pts;
    cur.matches += 1;
    standingsMap.set(playerId, cur);
  }

  for (const [, mps] of Object.entries(mpByMatch)) {
    const size = mps.length;
    if (!size) continue;

    for (const mp of mps) {
      if (mp.position == null) continue;
      const pos = mp.position;

      let pts = 0;
      if (size === 2) {
        pts = pos === 1 ? 3 : 0;
      } else if (size === 3) {
        pts = pos === 1 ? 3 : pos === 2 ? 1 : 0;
      } else {
        const only12 = mps.every(
          (x) => x.position == null || x.position === 1 || x.position === 2
        );
        if (only12) {
          pts = pos === 1 ? 3 : 0;
        } else {
          pts = pos === 1 ? 4 : pos === 2 ? 2 : pos === 3 ? 1 : 0;
        }
      }

      addPoints(mp.player_id, pts);
    }
  }

  const standings: Standing[] = players.map((p: any) => {
    const st = standingsMap.get(p.id);
    return st ?? { player_id: p.id, points: 0, matches: 0 };
  });

  const standingByPlayerId = new Map<string, Standing>();
  for (const st of standings) standingByPlayerId.set(st.player_id, st);

  const pairCounts = buildPairCountsFromHistory(mpByMatch);

  // Bye-Historie (nur relevant bei ungerader Spielerzahl / 1vs1 Matchplay)
  // Minimal-invasiv: wir nutzen diese Counts nur als Zusatzkosten bei der Bye-Auswahl,
  // damit nicht derselbe Spieler mehrfach in derselben "jeder-gegen-jeden"-Phase aussetzen muss.
  const byeCounts = buildByeCountsFromHistory({
    rounds: (rounds ?? []) as any[],
    matches: (matches ?? []) as any[],
    matchPlayers: (matchPlayers ?? []) as any[],
    activePlayerIds: (players as any[]).map((p) => p.id),
  });

  const warnings: string[] = [];

  // Gruppen bilden
  type PlannedGroup = {
    group: PlayerRow[];
    teamByPlayerId?: Record<string, 1 | 2>;
  };
  let plannedGroups: PlannedGroup[] = [];

  const byId = new Map((players as PlayerRow[]).map((p) => [p.id, p] as const));

  // ✅ Elimination: immer genau EIN Match pro Runde.
  // Gruppe = alle aktuell noch nicht ausgeschiedenen Spieler.
  // match_size wird hier bewusst ignoriert.
  if (format === "elimination") {
    plannedGroups = [{ group: players as PlayerRow[] }];
  } else if (format === "dyp_round_robin") {
    // 🤝 So viele echte 2-gegen-2 (4 Menschen) wie möglich; Rest 1–3 Spieler → Rest-Match mit Ghosts
    //    (1 gegen 1 / 2 gegen 1) bzw. Aussetzen – gerecht nach bisherigen Zählern (lib/dypPlan.ts).
    const ex = await loadStatsExclusions(sb);
    const isGhost = (p: PlayerRow) =>
      !!(p as any).profile_id &&
      ex.placeholderProfileIds.has(String((p as any).profile_id)) &&
      !ex.botProfileIds.has(String((p as any).profile_id));
    const humanIds = (players as PlayerRow[]).filter((p) => !isGhost(p)).map((p) => p.id);
    const ghostIdList = (players as PlayerRow[]).filter(isGhost).map((p) => p.id);
    const ghostSet = new Set(ghostIdList);

    const roundNoById = new Map((rounds ?? []).map((r: any) => [String(r.id), Number(r.number ?? 0)]));
    const dypHistory: DypHistoryMatch[] = (matches ?? []).map((m: any) => ({
      round: roundNoById.get(String(m.round_id)) ?? 0,
      players: (mpByMatch[m.id] ?? []).map((x: any) => ({ id: String(x.player_id), team: x.team ?? null })),
    }));
    let dCounts = dypCounts(dypHistory, humanIds, ghostSet);
    let dPlan = planDypRound(humanIds, ghostIdList, dCounts);
    // 🧪 Testmodus: ergibt die Ghost-Regel kein einziges Match (z. B. nur Test-/Platzhalter-Profile),
    //    spielen alle ganz normal mit – Platzhalter zählen dann wie echte Spieler fürs Paaren.
    if (dPlan.full.length === 0 && !dPlan.rest) {
      const allIds = (players as PlayerRow[]).map((p) => p.id);
      ghostSet.clear();
      dCounts = dypCounts(dypHistory, allIds, ghostSet);
      dPlan = planDypRound(allIds, [], dCounts);
      warnings.push("🧪 Testmodus: zu wenige echte Spieler – Platzhalter spielen diese Runde normal mit.");
    }
    warnings.push(
      dypPlanText(dPlan, nextRoundNumber, dPlan.full.length / 4, (id) => byId.get(id)?.name ?? "?", dCounts, ghostSet)
    );
    const idsForPairing = dPlan.full;

    const { partnerCounts, matchupCounts } = buildDypCountsFromHistory(mpByMatch);

    const teamPairs = bestMatchingForIds(idsForPairing, (a, b) => partnerCounts.get(pairKey(a, b)) ?? 0);
    const teams = teamPairs.pairs.map(([a, b]) => ({ id: teamKey(a, b), a, b }));

    const teamById = new Map(teams.map((t) => [t.id, t] as const));
    const matchPairs = bestMatchingForIds(
      teams.map((t) => t.id),
      (ta, tb) => matchupCounts.get(matchupKey(ta, tb)) ?? 0
    );

    plannedGroups = matchPairs.pairs
      .map(([ta, tb]) => {
        const A = teamById.get(ta);
        const B = teamById.get(tb);
        if (!A || !B) return null;

        const pA1 = byId.get(A.a);
        const pA2 = byId.get(A.b);
        const pB1 = byId.get(B.a);
        const pB2 = byId.get(B.b);
        if (!pA1 || !pA2 || !pB1 || !pB2) return null;

        const teamByPlayerId: Record<string, 1 | 2> = {
          [pA1.id]: 1,
          [pA2.id]: 1,
          [pB1.id]: 2,
          [pB2.id]: 2,
        };

        return { group: [pA1, pA2, pB1, pB2], teamByPlayerId } as PlannedGroup;
      })
      .filter(Boolean) as PlannedGroup[];

    // Rest-Match (1 gegen 1 / 2 gegen 1 mit Ghosts) – normales DYP-Match mit 4 Plätzen (gleiche Punkte)
    if (dPlan.rest) {
      const ids = [...dPlan.rest.team1, ...dPlan.rest.team2];
      const ps = ids.map((id) => byId.get(id));
      if (ps.every(Boolean)) {
        plannedGroups.push({
          group: ps as PlayerRow[],
          teamByPlayerId: {
            [dPlan.rest.team1[0]]: 1,
            [dPlan.rest.team1[1]]: 1,
            [dPlan.rest.team2[0]]: 2,
            [dPlan.rest.team2[1]]: 2,
          },
        });
      }
    }
  } else {
    let groups: PlayerRow[][] = [];

    if (format === "swiss") {
      let orderedPlayersForGrouping: PlayerRow[] = [];
      if ((rounds ?? []).length === 0) {
        orderedPlayersForGrouping = shuffle(players as PlayerRow[]);
      } else {
        orderedPlayersForGrouping = (players as PlayerRow[])
          .slice()
          .sort((a, b) => {
            const sa = standingByPlayerId.get(a.id)?.points ?? 0;
            const sb = standingByPlayerId.get(b.id)?.points ?? 0;
            if (sa !== sb) return sb - sa; // höherer Score zuerst
            return Math.random() < 0.5 ? -1 : 1;
          });
      }

      // ✅ Swiss-Bye fair rotieren:
      // Ziel: Bevor jemand ein 2. Bye bekommt, sollen alle einmal dran gewesen sein.
      // Wir wählen daher aus den "unteren" Kandidaten den Spieler mit den wenigsten bisherigen Byes.
      // Bei Gleichstand: weniger Punkte bevorzugen (typisches Swiss), danach Zufall.
      const pool = orderedPlayersForGrouping.slice();

      const needsBye = groupSize > 0 && pool.length % groupSize === 1;
      if (needsBye) {
        // Kandidaten aus dem unteren Bereich (damit Top-Spieler nicht unnötig Byes bekommen)
        const takeN = Math.min(pool.length, Math.max(groupSize + 1, 6));
        const candidates = pool.slice(-takeN);

        candidates.sort((a, b) => {
          const ba = byeCounts?.get(a.id) ?? 0;
          const bb = byeCounts?.get(b.id) ?? 0;
          if (ba !== bb) return ba - bb; // weniger Byes zuerst (Rotation)
          const sa = standingByPlayerId.get(a.id)?.points ?? 0;
          const sb = standingByPlayerId.get(b.id)?.points ?? 0;
          if (sa !== sb) return sa - sb; // weniger Punkte zuerst
          return Math.random() < 0.5 ? -1 : 1;
        });

        const byePlayer = candidates[0];
        if (byePlayer?.id) {
          const idx = pool.findIndex((p) => p.id === byePlayer.id);
          if (idx >= 0) pool.splice(idx, 1);
          warnings.push(
            `Ein Spieler ohne Gruppe: ${byePlayer.name ?? "?"} (setzt diese Runde aus)`
          );
        }
      }

      while (pool.length >= groupSize) groups.push(pool.splice(0, groupSize));

      // Restgruppe (2..groupSize-1) darf noch ein Match bekommen
      if (pool.length >= 2) {
        groups.push(pool.splice(0));
      } else if (pool.length === 1) {
        // Sollte durch needsBye oben eigentlich nicht mehr passieren – aber als Fallback:
        const lone = pool[0];
        warnings.push(
          `Ein Spieler ohne Gruppe: ${lone.name ?? "?"} (setzt diese Runde aus)`
        );
      }
    } else if (format === "matchplay") {
      // Nur bei 1vs1 ist die Bye-Fairness relevant.
      const res = makeMatchplayGroupsAvoidingRepeats(
        players as PlayerRow[],
        groupSizeFixed,
        pairCounts,
        groupSizeFixed === 2 ? byeCounts : undefined
      );
      groups = res.groups;
      if (res.lone) warnings.push(`Ein Spieler ohne Gruppe: ${res.lone.name ?? "?"} (setzt diese Runde aus)`);
    } else if (format === "timeplay" && players.length === 1) {
      // ⏱️ Timeplay allein (Nutzer 2026-11-29): nur 1 Spieler im Turnier → eigenes Match gegen die Uhr (ohne Elo)
      groups = [[(players as PlayerRow[])[0]]];
    } else {
      const pool = shuffle(players as PlayerRow[]).slice();
      while (pool.length >= groupSize) groups.push(pool.splice(0, groupSize));
      if (pool.length >= 2) groups.push(pool.splice(0));
      else if (pool.length === 1)
        warnings.push(`Ein Spieler ohne Gruppe: ${pool[0].name ?? "?"} (setzt diese Runde aus)`);
    }

    plannedGroups = groups.map((g) => ({ group: g }));
  }

  if (!plannedGroups.length) {
    return NextResponse.json(
      { error: "Keine Gruppen gefunden (zu wenige Spieler?)" },
      { status: 400 }
    );
  }

  const singleMatchThisRound = plannedGroups.length === 1;
  let effectiveStartOrderMode: StartOrderMode = startOrderMode;

  const lastRoundPosByPlayerId = new Map<string, number | null>();

  if (startOrderMode === "last_round_asc") {
    const lastRound = (rounds ?? []).reduce(
      (best: any | null, r: any) => (!best || (r.number ?? 0) > (best.number ?? 0) ? r : best),
      null
    );
    const lastRoundId = lastRound?.id as string | undefined;

    const lastRoundMatchIds = lastRoundId
      ? (matches ?? []).filter((m: any) => m.round_id === lastRoundId).map((m: any) => m.id)
      : [];

    const singleMatchLastRound = lastRoundMatchIds.length === 1;

    if (!singleMatchThisRound || !singleMatchLastRound) {
      effectiveStartOrderMode = "random";
      warnings.push(
        "Start-Reihenfolge 'Schlechtester zuerst (nach letzter Runde)' ist nur möglich, wenn pro Runde genau ein Match existiert. Es wird zufällig sortiert."
      );
    } else {
      const lastMatchId = lastRoundMatchIds[0];
      for (const mp of matchPlayers ?? []) {
        if (mp.match_id !== lastMatchId) continue;
        lastRoundPosByPlayerId.set(mp.player_id, mp.position ?? null);
      }
    }
  }

  const { data: hist } = await sb
    .from("match_players")
    .select("player_id, matches(machine_id)")
    .in(
      "player_id",
      players.map((p: any) => p.id)
    );

  const usedByPlayer: Record<string, Record<string, number>> = {};
  for (const p of players) {
    usedByPlayer[p.id] = {};
  }

  for (const row of (hist ?? []) as any[]) {
    const pid = row.player_id as string;
    const mid = row.matches?.machine_id as string | null;
    if (pid && mid && usedByPlayer[pid]) {
      usedByPlayer[pid][mid] = (usedByPlayer[pid][mid] ?? 0) + 1;
    }
  }

  const usedMachinesInRound = new Set<string>();

  // 🎱 DYP: Geräte gewichtet verteilen (jedes Nicht-Flipper-Gerät 1, alle Flipper zusammen = einstellbar, Standard 3)
  //    Fehlen Spalten (SQL nicht ausgeführt) → Standard 3 bzw. alles Flipper = wie bisher.
  let dypMachines: DypMachine[] | null = null;
  let dypPinWeight = DYP_PINBALL_WEIGHT_DEFAULT;
  const dypMachineCount: Record<string, number> = {};
  if (format === "dyp_round_robin") {
    const { data: wRow, error: wErr } = await sb
      .from("tournaments")
      .select("dyp_pinball_weight")
      .eq("id", t.id)
      .maybeSingle();
    if (!wErr && wRow && (wRow as any).dyp_pinball_weight != null) {
      dypPinWeight = clampPinballWeight((wRow as any).dyp_pinball_weight);
    }
    if (dypWeightFromBody != null) dypPinWeight = dypWeightFromBody;
    const notPinball = new Set<string>();
    if (locationId) {
      const { data: flags, error: flErr } = await sb
        .from("location_machines")
        .select("name, is_pinball")
        .eq("location_id", locationId);
      if (!flErr) {
        for (const f of (flags ?? []) as any[]) {
          if (f.is_pinball === false) notPinball.add(String(f.name ?? "").trim().toLowerCase());
        }
      }
    }
    dypMachines = (machinesForThisRound as any[])
      .filter((m: any) => m.active)
      .map((m: any) => ({ id: String(m.id), isPinball: !notPinball.has(String(m.name ?? "").trim().toLowerCase()) }));
    for (const m of (matches ?? []) as any[]) {
      if (m.machine_id) dypMachineCount[String(m.machine_id)] = (dypMachineCount[String(m.machine_id)] ?? 0) + 1;
    }
  }

  const { data: newRound, error: roundErr } = await sb
    .from("rounds")
    .insert({
      tournament_id: t.id,
      format,
      number: nextRoundNumber,
      status: "open",
      elo_enabled: useElo,
    })
    .select("id")
    .single();

  if (roundErr || !newRound) {
    return NextResponse.json(
      { error: roundErr?.message ?? "Runde konnte nicht erstellt werden" },
      { status: 500 }
    );
  }

  const roundId = newRound.id as string;

  const { data: trExisting, error: trErr } = await sb
    .from("tournament_ratings")
    .select("profile_id")
    .eq("tournament_id", t.id);

  if (trErr) {
    return NextResponse.json(
      { error: trErr.message ?? "Fehler beim Laden von tournament_ratings" },
      { status: 500 }
    );
  }

  const existingTrProfiles = new Set<string>(
    (trExisting ?? []).map((r: any) => r.profile_id)
  );

  for (const planned of plannedGroups) {
    const group = planned.group;
    const teamByPlayerId = planned.teamByPlayerId;

    const playerIds = group.map((p: any) => p.id);
    const playerProfileIds = group
      .map((p: any) => p.profile_id)
      .filter(Boolean);

    const dypPick = dypMachines
      ? pickDypMachine(dypMachines, dypMachineCount, usedMachinesInRound, dypPinWeight, (mid) =>
          playerIds.reduce((s: number, pid: string) => s + (usedByPlayer[pid]?.[mid] ?? 0), 0)
        )
      : null;
    const machine = dypPick
      ? (machinesForThisRound as any[]).find((m: any) => String(m.id) === dypPick.id)
      : pickMachine(
          machinesForThisRound,
          usedByPlayer,
          playerIds,
          usedMachinesInRound
        );

    if (!machine) {
      warnings.push(
        "Match konnte nicht erstellt werden: keine geeignete Maschine gefunden"
      );
      continue;
    }

    usedMachinesInRound.add(machine.id);
    if (dypMachines) dypMachineCount[String(machine.id)] = (dypMachineCount[String(machine.id)] ?? 0) + 1;

    for (const pid of playerIds) {
      if (!usedByPlayer[pid]) usedByPlayer[pid] = {};
      usedByPlayer[pid][machine.id] =
        (usedByPlayer[pid][machine.id] ?? 0) + 1;
    }

    const { data: match, error: matchErr } = await sb
      .from("matches")
      .insert({
        round_id: roundId,
        machine_id: machine.id,
        status: "open",
        game_number: 1,
      })
      .select("id")
      .single();

    if (matchErr || !match) {
      warnings.push(
        `Match konnte nicht erstellt werden: ${
          matchErr?.message ?? "Unbekannter Fehler"
        }`
      );
      continue;
    }

    const matchId = match.id as string;

   

// ✅ Timeplay: Task direkt beim Erzeugen setzen (weil machine_id schon gesetzt ist)
if (String(format).toLowerCase() === "timeplay" && locationId && machine?.name) {
  const picked = await pickRandomTaskForLocationMachine(
    sb,
    locationId,
    String(machine.name),
    taskDifficulties
  );


  if (picked?.id) {
    await sb
      .from("matches")
      .update({
        task_id: picked.id,
        task_text: String((picked as any)?.title ?? "").trim() || null,
        task_difficulty: String((picked as any)?.difficulty ?? "").trim() || null,
      })
      .eq("id", matchId);
  }
}


    let playersInThisMatch = group.slice();

    if (effectiveStartOrderMode === "standings_asc") {
      playersInThisMatch.sort((a: any, b: any) => {
        const sa = standingByPlayerId.get(a.id)?.points ?? 0;
        const sb = standingByPlayerId.get(b.id)?.points ?? 0;
        if (sa !== sb) return sa - sb;
        return String(b.name ?? "").localeCompare(String(a.name ?? ""));
      });
    } else if (effectiveStartOrderMode === "last_round_asc") {
      playersInThisMatch.sort((a: any, b: any) => {
        const pa = lastRoundPosByPlayerId.get(a.id) ?? null;
        const pb = lastRoundPosByPlayerId.get(b.id) ?? null;

        if (pa == null && pb == null) return a.name.localeCompare(b.name);
        if (pa == null) return 1;
        if (pb == null) return -1;

        if (pa !== pb) return pb - pa;
        return a.name.localeCompare(b.name);
      });
    } else {
      playersInThisMatch = shuffle(playersInThisMatch);
    }

    const isDypMatch = format === "dyp_round_robin" && group.length === 4;

    const effectiveTeamByPlayerId: Record<string, 1 | 2> | undefined = isDypMatch
      ? ((teamByPlayerId && Object.keys(teamByPlayerId).length > 0
          ? (teamByPlayerId as any)
          : ({
              [group[0]?.id]: 1,
              [group[1]?.id]: 1,
              [group[2]?.id]: 2,
              [group[3]?.id]: 2,
            } as any)) as any)
      : undefined;

    const mpsToInsert = playersInThisMatch.map((p: any, idx: number) => ({
      match_id: matchId,
      player_id: p.id,
      position: null,
      start_position: idx + 1,
      team: effectiveTeamByPlayerId ? (effectiveTeamByPlayerId[p.id] ?? null) : null,
    }));

    const newProfileIds = playerProfileIds.filter(
      (pid: string) => !existingTrProfiles.has(pid)
    );

    if (newProfileIds.length) {
      const { data: profs, error: profErr } = await sb
        .from("profiles")
        .select("id, rating, provisional_matches, matches_played")
        .in("id", newProfileIds);

      if (!profErr && profs && profs.length) {
        const rows = profs.map((p: any) => ({
          tournament_id: t.id,
          profile_id: p.id,
          rating_before: p.rating,
          provisional_before: p.provisional_matches,
          matches_before: p.matches_played,
        }));

        await sb.from("tournament_ratings").insert(rows);

        for (const p of profs) {
          existingTrProfiles.add(p.id);
        }
      }
    }

    const { error: mpErr } = await sb
      .from("match_players")
      .insert(mpsToInsert);

    if (mpErr) {
      warnings.push(
        `Spieler im Match konnten nicht gespeichert werden: ${mpErr.message}`
      );
    }
  }

  await sb
    .from("tournaments")
    .update({ current_round: nextRoundNumber })
    .eq("id", t.id);

  return new NextResponse(
    JSON.stringify({
      ok: true,
      warnings,
      round_number: nextRoundNumber,
      startOrderMode,
      effectiveStartOrderMode,
      // ✅✅✅ NEU: Debug, damit wir sofort sehen, ob DYP wirklich aktiv war
      tournament_format: tournamentFormat,
      requested_format: requestedFormat,
      effective_format: format,
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    }
  );
}


// ⭐ Danach Stern-Ranglisten des Turniers abgleichen (ohne verknüpfte Stern-Flipper passiert nichts)
export const POST = withSternSync(handlePost);
