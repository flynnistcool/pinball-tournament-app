// 🏆 Finale „Jeder gegen jeden“ – Stand (Admin)
// GET ?code=XXXX → { ok, exists, stage?, overall? } (stage = Felder, Tabellen, Duelle …; overall = 🏆 Leaderboard Finale)

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { applyPauses, loadStage, refreshStage, stageOverall, stageView, tournamentIdByCode, tournamentMachines } from "@/lib/finalStageServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(req: Request) {
  const code = String(new URL(req.url).searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) return NextResponse.json({ ok: false, error: "Code fehlt" }, { status: 400 });

  const sb = supabaseAdmin();
  const tid = await tournamentIdByCode(sb, code);
  if (!tid) return NextResponse.json({ ok: false, error: "Turnier nicht gefunden" }, { status: 404 });

  try {
    let loaded = await loadStage(sb, tid);
    if (!loaded) return NextResponse.json({ ok: true, exists: false });
    // ⏸️ pausierte Finalisten: fällige kampflose Matches/Duelle eintragen (schreibt nur, wenn etwas fällig ist)
    //    (fehlt die SQL-Ergänzung, einfach den Stand ohne kampflos zeigen)
    if (loaded.paused.length && loaded.stage.status !== "finished") {
      const done = await applyPauses(sb, loaded).catch(() => false);
      if (done) loaded = (await refreshStage(sb, tid).catch(() => null)) ?? (await loadStage(sb, tid)) ?? loaded;
    }
    const all = await tournamentMachines(sb, tid);
    const blocked = new Set(loaded.stage.blocked_machine_ids ?? []);
    const machines = all.filter((m) => !blocked.has(m.id)); // 🎰 fürs Finale gesperrte nicht anbieten
    return NextResponse.json({
      ok: true,
      exists: true,
      stage: {
        ...stageView(loaded, machines),
        // alle Turnier-Flipper mit Schalter „im Finale“ (für den 🎰-Knopf in der Finale-Karte)
        all_machines: all.map((m) => ({ ...m, blocked: blocked.has(m.id) })),
      },
      overall: stageOverall(loaded),
      // 📈 Elo der Finalisten: jetzt + Änderung im ganzen Turnier (schon gebucht, nichts neu gerechnet)
      elo: await finalistElo(sb, tid, loaded.players.map((p) => p.player_id)).catch(() => ({})),
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message ?? e) }, { status: 500 });
  }
}

/**
 * 📈 Elo je Finalist (players.id): now = Elo nach diesem Turnier (Start + gebucht), delta = Änderung im ganzen Turnier
 * (Vorrunde + Finale). Ohne Buchungs-Spalte (applied_rating) oder für 🤖 Bots: kein Eintrag.
 */
async function finalistElo(
  sb: ReturnType<typeof supabaseAdmin>,
  tournamentId: string,
  playerIds: string[]
): Promise<Record<string, { now: number; delta: number }>> {
  if (!playerIds.length) return {};
  const [{ data: pl }, tr] = await Promise.all([
    sb.from("players").select("id, profile_id").in("id", playerIds),
    sb.from("tournament_ratings").select("profile_id, rating_before, applied_rating").eq("tournament_id", tournamentId),
  ]);
  if (tr.error) return {};
  const byProfile = new Map(
    ((tr.data ?? []) as { profile_id: string | null; rating_before: number | null; applied_rating: number | null }[]).map((r) => [
      String(r.profile_id ?? ""),
      r,
    ])
  );
  const profIds = ((pl ?? []) as { profile_id: string | null }[]).map((p) => String(p.profile_id ?? "")).filter(Boolean);
  const { data: bots } = profIds.length ? await sb.from("profiles").select("id").in("id", profIds).eq("is_bot", true) : { data: [] };
  const botIds = new Set(((bots ?? []) as { id: string }[]).map((b) => String(b.id)));
  const out: Record<string, { now: number; delta: number }> = {};
  for (const p of (pl ?? []) as { id: string; profile_id: string | null }[]) {
    const prof = String(p.profile_id ?? "");
    if (!prof || botIds.has(prof)) continue;
    const r = byProfile.get(prof);
    const before = r?.rating_before == null ? NaN : Number(r.rating_before);
    const delta = r?.applied_rating == null ? NaN : Number(r.applied_rating);
    if (Number.isFinite(before) && Number.isFinite(delta)) out[String(p.id)] = { now: before + delta, delta };
  }
  return out;
}
