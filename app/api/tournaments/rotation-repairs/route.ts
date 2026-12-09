// 🔧 Admin (Round the Pinball): Reparaturen verwalten + ⏱️ Nachspielzeit. Login nötig (middleware).
// GET  ?code=XYZ → { ok, repairs, server_now }
// POST { code, action, id?, player_id? } → { ok, repairs, server_now }
//   action: "start" (player_id – Reparatur am aktuellen Flipper, gleich bestätigt)
//           "stop" | "confirm" | "reject" (id)
//           "confirm_self" (id – bestätigen + 👑 Admin-Spieler repariert selbst)
//           "set_admin" (player_id oder leer – 👑 welcher Spieler der Admin ist)
//           "extra_start" | "extra_end"

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import {
  adjustRepair,
  applyTimerChange,
  endExtraTime,
  fmtRepairMs,
  setAdminPlayer,
  setRepairStatus,
  startExtraTime,
  startRepair,
  stopRepair,
} from "@/lib/rotationRepairs";
import {
  confirmWithAdminRepair,
  attachAdminRepair,
  currentRotationMatchOf,
  loadRepairs,
  repairFeed,
  saveRepairs,
} from "@/lib/rotationRepairsServer";

/** Weg vom Admin-PC zum Flipper */
const WALK_BONUS_MS = 0; // kein Vorsprung mehr für den Weg vom PC (Nutzerwunsch) – Korrektur geht von Hand (±30 s)

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const NO_STORE = { "Cache-Control": "no-store" } as const;

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });
}

async function tournamentOf(code: string) {
  const sb = supabaseAdmin();
  const { data: t, error } = await sb.from("tournaments").select("id, format, status").eq("code", code).maybeSingle();
  return { sb, t: t as { id: string; format: string | null; status: string | null } | null, error };
}

export async function GET(req: Request) {
  const code = String(new URL(req.url).searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) return fail("Code fehlt", 400);
  const { sb, t, error } = await tournamentOf(code);
  if (error) return fail(error.message, 500);
  if (!t) return fail("Turnier nicht gefunden", 404);
  const loaded = await loadRepairs(sb, String(t.id));
  if (!loaded.ok) return fail(loaded.error, 500);
  return NextResponse.json({ ok: true, repairs: loaded.repairs, server_now: Date.now() }, { headers: NO_STORE });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const code = String(body.code ?? "").trim().toUpperCase();
  const action = String(body.action ?? "");
  const id = String(body.id ?? "");
  if (!code) return fail("Code fehlt", 400);

  const { sb, t, error } = await tournamentOf(code);
  if (error) return fail(error.message, 500);
  if (!t) return fail("Turnier nicht gefunden", 404);
  if (String(t.format ?? "") !== "rotation") return fail("Nur bei Round the Pinball", 400);
  const tid = String(t.id);

  const loaded = await loadRepairs(sb, tid);
  if (!loaded.ok) return fail(loaded.error, 500);
  let repairs = loaded.repairs;
  let note: string | null = null;
  const now = Date.now();
  const nameOf = async (pid: string) => {
    const { data } = await sb.from("players").select("name").eq("id", pid).maybeSingle();
    return String((data as { name?: string | null } | null)?.name ?? "Spieler");
  };

  if (action === "start") {
    const pid = String(body.player_id ?? "");
    if (!pid) return fail("player_id fehlt", 400);
    const cur = await currentRotationMatchOf(sb, tid, pid);
    if (!cur) return fail("Dieser Spieler ist gerade an keinem Flipper dran", 400);
    const { data: tm } = await sb.from("tournaments").select("rotation_timer").eq("id", tid).maybeSingle();
    const timer = (tm as { rotation_timer?: { state?: string; endAt?: number | null } | null } | null)?.rotation_timer ?? null;
    // veraltete Reparaturen (Durchgang ohne Abmeldung vorbei) erst aufräumen
    const cleaned = applyTimerChange(repairs, String(timer?.state ?? "off"), typeof timer?.endAt === "number" ? timer.endAt : null, now);
    // ⏪ "läuft schon seit …" (0 … 10 min)
    const headStartMs = Math.min(10 * 60_000, Math.max(0, Math.round(Number(body.head_start_ms) || 0)));
    const r = startRepair(cleaned, { playerId: pid, matchId: cur.matchId, machineName: cur.machineName, by: "admin", timer, now, headStartMs });
    if (!r.ok) return fail(r.error, 400);
    repairs = r.repairs;
    await repairFeed(
      sb,
      tid,
      `repair:${r.item.id}`,
      `🔧 ${cur.machineName ?? "Flipper"} wird repariert`,
      `${await nameOf(pid)} bekommt die Zeit gutgeschrieben – Nachspielzeit am Ende.`,
      [pid]
    );
    // 👑 "ich repariere" (Häkchen am PC): Admin-Spieler bekommt verknüpft auch Zeit (+ Weg vom PC)
    if (body.with_admin === true && repairs.adminPlayerId && repairs.adminPlayerId !== pid) {
      const a = await attachAdminRepair(sb, tid, repairs, r.item.id, now, WALK_BONUS_MS);
      repairs = a.repairs;
      note = a.note;
    }
  } else if (action === "join_admin") {
    // 👑 nachträglich "ich repariere mit" an eine laufende Reparatur
    if (!id) return fail("id fehlt", 400);
    const target = repairs.items.find((it) => it.id === id);
    if (!target) return fail("Reparatur nicht gefunden", 404);
    if (!target.active) return fail("Diese Reparatur ist schon beendet", 400);
    if (!repairs.adminPlayerId) return fail("Kein 👑 Admin-Spieler festgelegt", 400);
    const a = await attachAdminRepair(sb, tid, repairs, id, now, WALK_BONUS_MS);
    repairs = a.repairs;
    note = a.note;
  } else if (action === "adjust") {
    // ✏️ Zeit von Hand korrigieren (−10 … +10 min je Druck)
    if (!id) return fail("id fehlt", 400);
    const target = repairs.items.find((it) => it.id === id);
    if (!target) return fail("Reparatur nicht gefunden", 404);
    if (target.status === "rejected") return fail("Abgelehnte Meldungen zählen nicht", 400);
    const delta = Math.round(Number(body.delta_ms) || 0);
    if (!delta || Math.abs(delta) > 10 * 60_000) return fail("Ungültige Korrektur", 400);
    repairs = adjustRepair(repairs, id, delta, now);
  } else if (action === "stop") {
    if (!id) return fail("id fehlt", 400);
    repairs = stopRepair(repairs, id, now);
  } else if (action === "confirm" || action === "reject") {
    if (!id) return fail("id fehlt", 400);
    if (!repairs.items.some((it) => it.id === id)) return fail("Meldung nicht gefunden", 404);
    repairs = setRepairStatus(repairs, id, action === "confirm" ? "confirmed" : "rejected", now);
  } else if (action === "confirm_self") {
    if (!id) return fail("id fehlt", 400);
    if (!repairs.items.some((it) => it.id === id)) return fail("Meldung nicht gefunden", 404);
    if (!repairs.adminPlayerId) return fail("Kein 👑 Admin-Spieler festgelegt", 400);
    const r = await confirmWithAdminRepair(sb, tid, repairs, id, now, WALK_BONUS_MS);
    repairs = r.repairs;
    note = r.note;
  } else if (action === "set_admin") {
    const pid = String(body.player_id ?? "").trim();
    if (pid) {
      const { data: pl } = await sb.from("players").select("id").eq("id", pid).eq("tournament_id", tid).maybeSingle();
      if (!pl) return fail("Spieler gehört nicht zu diesem Turnier", 400);
    }
    repairs = setAdminPlayer(repairs, pid || null);
  } else if (action === "extra_start") {
    const r = startExtraTime(repairs, now);
    if (!r.ok) return fail(r.error, 400);
    repairs = r.repairs;
    const slots = repairs.extra?.slots ?? [];
    const names = await Promise.all(slots.map(async (s) => `${await nameOf(s.playerId)} (${s.machineName ?? "?"} ${fmtRepairMs(s.ms)})`));
    await repairFeed(
      sb,
      tid,
      `repair-extra:${now}`,
      "⏱️ Nachspielzeit läuft",
      `Wegen Flipper-Reparaturen spielen noch: ${names.join(", ")}.`,
      slots.map((s) => s.playerId)
    );
  } else if (action === "extra_end") {
    repairs = endExtraTime(repairs);
  } else {
    return fail("Unbekannte Aktion", 400);
  }

  const sv = await saveRepairs(sb, tid, repairs);
  if (!sv.ok) return fail(sv.error, 500);
  return NextResponse.json({ ok: true, repairs, note, server_now: now }, { headers: NO_STORE });
}
