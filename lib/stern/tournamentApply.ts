// ⭐ Teil 3: Stern-Scores als Vorschläge fürs Turnier (nur Server!)
//
// Je Stern-Liste (Abschnitt) gilt: jede Kombination Spieler + Flipper kommt darin höchstens einmal vor.
// Darum passt ein Stern-Score (Stern-Name + Spiel-Titel) zu genau einem Platz im Turnier:
//   Stern-Name → Profil (profiles.stern_username) → Turnier-Spieler (players.profile_id)
//   Spiel-Titel → Turnier-Flipper dieses Titels → Match in den Runden des Abschnitts, in dem der Spieler steht
// Übernommen wird nur auf Knopfdruck, nur in leere Felder (Hand-/Foto-Eingaben werden nie überschrieben),
// und über die bestehenden Turnier-Routen (set-score / set-position) – wie beim Eintragen am Handy.
// Best-Score-Turniere sind (noch) ausgenommen: dort zählt jeder Versuch einzeln.

import { supabaseAdmin } from "@/lib/supabaseServer";
import { entryMode, positionsFromScores, toScore } from "@/lib/myMatch";
import type { BoardRow } from "./tournamentBoards";

export type SuggestionStatus = "new" | "same" | "different" | "no_slot" | "unknown_player" | "ambiguous";
export type Suggestion = {
  segment: number;
  roundNumber: number | null;
  matchId: string | null;
  playerId: string | null;
  playerName: string;
  machineName: string;
  sternScore: number;
  when: string;
  currentScore: number | null;
  status: SuggestionStatus;
};

const ENTERED_BY = "⭐ Stern"; // = STERN_ENTERED_BY in tournamentHook.ts (zählt nicht als Turnier-Aktivität)

type RoundRaw = {
  id: string;
  number: number;
  matches: { id: string; machine_id: string | null; match_players: { player_id: string; score: number | string | null }[] }[];
};

export async function loadSuggestions(tournamentId: string, boards: BoardRow[]): Promise<Suggestion[]> {
  const segBoards = boards.filter((b) => b.segment !== null && (b.rounds || []).length);
  if (!segBoards.length) return [];
  const sb = supabaseAdmin();
  const [pl, pr, rd] = await Promise.all([
    sb.from("players").select("id, name, profile_id").eq("tournament_id", tournamentId),
    sb.from("profiles").select("id, stern_username").not("stern_username", "is", null),
    sb.from("rounds").select("id, number, matches(id, machine_id, match_players(player_id, score))").eq("tournament_id", tournamentId),
  ]);
  if (pl.error || pr.error || rd.error) throw new Error((pl.error || pr.error || rd.error)!.message);
  const profileBySternName = new Map(((pr.data || []) as { id: string; stern_username: string }[]).map((p) => [p.stern_username.trim().toLowerCase(), p.id]));
  const players = (pl.data || []) as { id: string; name: string; profile_id: string | null }[];
  const rounds = new Map(((rd.data || []) as RoundRaw[]).map((r) => [r.id, r]));

  const out: Suggestion[] = [];
  for (const b of segBoards) {
    const titleOf = new Map((b.machines || []).filter((m) => m.title_code).map((m) => [m.machine_id, m.title_code!]));
    const nameOf = new Map((b.machines || []).map((m) => [m.machine_id, m.name]));
    const segRounds = (b.rounds || []).map((r) => rounds.get(r.id)).filter((r): r is RoundRaw => Boolean(r));
    for (const blk of b.scores || []) {
      const machineNames = (b.machines || []).filter((m) => m.title_code === blk.title).map((m) => m.name);
      for (const s of blk.scores) {
        const base = { segment: b.segment!, sternScore: s.score, when: s.when, machineName: machineNames.join(" / ") || blk.title };
        const profileId = profileBySternName.get(s.nickname.trim().toLowerCase());
        const player = profileId ? players.find((p) => p.profile_id === profileId) : undefined;
        if (!player) {
          out.push({ ...base, roundNumber: null, matchId: null, playerId: null, playerName: s.nickname, currentScore: null, status: "unknown_player" });
          continue;
        }
        const slots = segRounds.flatMap((r) =>
          r.matches
            .filter((m) => m.machine_id && titleOf.get(m.machine_id) === blk.title)
            .flatMap((m) => m.match_players.filter((mp) => mp.player_id === player.id).map((mp) => ({ r, m, mp })))
        );
        if (slots.length !== 1) {
          out.push({ ...base, roundNumber: null, matchId: null, playerId: player.id, playerName: player.name, currentScore: null, status: slots.length ? "ambiguous" : "no_slot" });
          continue;
        }
        const { r, m, mp } = slots[0];
        const current = toScore(mp.score);
        out.push({
          ...base,
          machineName: nameOf.get(m.machine_id!) || base.machineName,
          roundNumber: r.number,
          matchId: m.id,
          playerId: player.id,
          playerName: player.name,
          currentScore: current,
          status: current === null ? "new" : current === s.score ? "same" : "different",
        });
      }
    }
  }
  return out.sort((a, b) => (a.roundNumber ?? 999) - (b.roundNumber ?? 999) || a.machineName.localeCompare(b.machineName) || b.sternScore - a.sternScore);
}

async function callRoute(handler: (req: Request) => Promise<Response>, body: Record<string, unknown>): Promise<string | null> {
  const res = await handler(
    new Request("http://localhost/internal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  );
  if (res.ok) return null;
  const j = (await res.json().catch(() => ({}))) as { error?: string };
  return j.error || `Fehler ${res.status}`;
}

export type ApplyItem = { matchId: string; playerId: string; score: number };

/** Vorschläge übernehmen: nur in leere Felder; danach Plätze aus Scores, wenn das Match komplett ist */
export async function applySuggestions(tournamentId: string, items: ApplyItem[]): Promise<{ applied: number; skipped: string[]; positions: number }> {
  const sb = supabaseAdmin();
  const t = await sb.from("tournaments").select("code, format").eq("id", tournamentId).maybeSingle();
  if (t.error || !t.data) throw new Error("Turnier nicht gefunden");
  const { code, format } = t.data as { code: string; format: string | null };
  const mode = entryMode(format);
  if (String(format || "").toLowerCase() === "best_score") throw new Error("Best-Score-Turniere werden noch nicht automatisch befüllt");

  // erst hier laden (die Routen hängen selbst am Stern-Abgleich → sonst Kreis-Import)
  const { POST: setScorePost } = await import("@/app/api/match_players/set-score/route");
  const { POST: setPositionPost } = await import("@/app/api/match_players/set-position/route");

  const skipped: string[] = [];
  let applied = 0;
  const touched = new Set<string>();
  for (const it of items) {
    const cur = await sb.from("match_players").select("score").eq("match_id", it.matchId).eq("player_id", it.playerId).maybeSingle();
    if (cur.error || !cur.data) {
      skipped.push("Platz nicht gefunden");
      continue;
    }
    if (toScore((cur.data as { score: unknown }).score) !== null) {
      skipped.push("schon eingetragen");
      continue;
    }
    const err = await callRoute(setScorePost, { code, match_id: it.matchId, player_id: it.playerId, score: it.score, entered_by: ENTERED_BY });
    if (err) {
      skipped.push(err);
      continue;
    }
    applied += 1;
    touched.add(it.matchId);
  }

  // Plätze wie beim Handy-Eintragen: nur wenn alle Scores da sind, noch keine Plätze vergeben und kein Gleichstand
  let positions = 0;
  if (mode === "own" || mode === "full") {
    for (const matchId of touched) {
      const mp = await sb.from("match_players").select("player_id, score, position").eq("match_id", matchId);
      const rows = (mp.data || []) as { player_id: string; score: unknown; position: number | null }[];
      if (rows.some((r) => r.position != null && Number(r.position) > 0)) continue;
      const pos = positionsFromScores(rows.map((r) => ({ player_id: String(r.player_id), score: toScore(r.score) })), false);
      if (!pos || pos === "tie") continue;
      for (const [pid, p] of Object.entries(pos)) {
        const err = await callRoute(setPositionPost, { code, match_id: matchId, player_id: pid, position: p, entered_by: ENTERED_BY });
        if (err) skipped.push(`Platz: ${err}`);
      }
      positions += 1;
    }
  }
  return { applied, skipped, positions };
}
