// 🏆 Best-Score abschließen (vor "Turnier beenden", Admin)
// POST { code }
//   Laufen noch Spiele → 409 mit Liste (erst Score eintragen oder abbrechen).
//   Sonst: Warteschlangen leeren, Bestwerte/Plätze ein letztes Mal abgleichen,
//   alle Flipper-Matches + Runden auf "finished" (erst dann rechnet recalc-elo: Elo einmal je Flipper).
//   Danach ruft das iPad wie gewohnt /api/tournaments/finish auf (Turnierpunkte, Archiv).
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { loadBestScore, syncMatchBest } from "@/lib/bestScoreServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

function fail(error: string, status: number, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, error, ...extra }, { status });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const code = String(body?.code ?? "").trim().toUpperCase();
  if (!code) return fail("code fehlt", 400);
  const sb = supabaseAdmin();
  const r = await loadBestScore(sb, code);
  if (!r.ok) return fail(r.error, r.status);
  const st = r.data;
  if (st.finished) return fail("Turnier ist schon beendet", 400);

  const running = st.games.filter((g) => g.status === "playing");
  if (running.length) {
    const [{ data: pl }, { data: ms }] = await Promise.all([
      sb.from("players").select("id, name").eq("tournament_id", st.tournamentId),
      sb.from("machines").select("id, name").eq("tournament_id", st.tournamentId),
    ]);
    const pName = new Map(((pl ?? []) as { id: string; name: string | null }[]).map((p) => [String(p.id), String(p.name ?? "?")]));
    const mName = new Map(((ms ?? []) as { id: string; name: string | null }[]).map((m) => [String(m.id), String(m.name ?? "Flipper")]));
    const list = running.map((g) => `${pName.get(String(g.player_id)) ?? "?"} an ${mName.get(String(st.machineOf[g.match_id] ?? "")) ?? "Flipper"}`);
    return fail(
      `Es ${running.length === 1 ? "läuft noch 1 Spiel" : `laufen noch ${running.length} Spiele`}:\n\n• ${list.join("\n• ")}\n\nBitte zuerst den Score eintragen oder „✖ abgebrochen“ tippen.`,
      409,
      { running: list }
    );
  }

  // Warteschlangen leeren
  const { error: qErr } = await sb.from("best_score_queue").delete().eq("tournament_id", st.tournamentId);
  if (qErr) return fail(qErr.message, 500);

  // Bestwerte + Plätze ein letztes Mal abgleichen (Sicherheit, falls etwas zwischendurch schiefging)
  const matchIds = st.machines.map((m) => m.id);
  for (const mid of matchIds) {
    const e = await syncMatchBest(sb, mid, st.games);
    if (e) return fail(e, 500);
  }

  // Flipper-Matches + Runden fertig → Elo kann rechnen (recalc-elo nimmt nur fertige Runden)
  if (matchIds.length) {
    const { error: mErr } = await sb.from("matches").update({ status: "finished" }).in("id", matchIds);
    if (mErr) return fail(mErr.message, 500);
  }
  const { error: rErr } = await sb.from("rounds").update({ status: "finished" }).eq("tournament_id", st.tournamentId);
  if (rErr) return fail(rErr.message, 500);

  return NextResponse.json({ ok: true, games: st.games.length, machines: matchIds.length });
}
