// 🔧 Reparaturen / ⏱️ Nachspielzeit (nur Server): laden, speichern, aktuellen Flipper eines Spielers finden.
// Gespeichert in tournaments.rotation_repairs (supabase_rotation_repairs.sql). Logik: lib/rotationRepairs.ts

import type { SupabaseClient } from "@supabase/supabase-js";
import { rotationActiveMap, rotationBlocksFrom } from "@/lib/rotationTurn";
import {
  activeRepairOf,
  applyTimerChange,
  emptyRepairs,
  fmtRepairMs,
  normalizeRepairs,
  setRepairStatus,
  startRepair,
  type RotationRepairs,
  type TimerLike,
} from "@/lib/rotationRepairs";

const MISSING_HINT = " – bitte zuerst supabase_rotation_repairs.sql im Supabase SQL-Editor ausführen";

export async function loadRepairs(
  sb: SupabaseClient,
  tournamentId: string
): Promise<{ ok: true; repairs: RotationRepairs } | { ok: false; error: string; missing: boolean }> {
  const { data, error } = await sb.from("tournaments").select("rotation_repairs").eq("id", tournamentId).maybeSingle();
  if (error) {
    const missing = /rotation_repairs/i.test(error.message);
    return { ok: false, error: error.message + (missing ? MISSING_HINT : ""), missing };
  }
  const raw = (data as { rotation_repairs?: unknown } | null)?.rotation_repairs;
  return { ok: true, repairs: raw ? normalizeRepairs(raw) : emptyRepairs() };
}

export async function saveRepairs(
  sb: SupabaseClient,
  tournamentId: string,
  repairs: RotationRepairs
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await sb.from("tournaments").update({ rotation_repairs: repairs }).eq("id", tournamentId);
  if (error) return { ok: false, error: error.message + (/rotation_repairs/i.test(error.message) ? MISSING_HINT : "") };
  return { ok: true };
}

/** Timer geändert → laufende Reparatur-Uhren anpassen (wirft nie; ohne Spalte/ohne Reparaturen: nichts) */
export async function syncRepairsWithTimer(
  sb: SupabaseClient,
  code: string,
  state: string,
  endAt: number | null,
  now: number
): Promise<void> {
  try {
    const { data, error } = await sb.from("tournaments").select("id, rotation_repairs").eq("code", code).maybeSingle();
    if (error || !data) return;
    const row = data as { id: string; rotation_repairs?: unknown };
    if (!row.rotation_repairs) return;
    const before = normalizeRepairs(row.rotation_repairs);
    const after = applyTimerChange(before, state, endAt, now);
    if (after === before) return;
    await saveRepairs(sb, String(row.id), after);
  } catch (e) {
    console.error("rotation repairs: Timer-Abgleich fehlgeschlagen:", e);
  }
}

/** An welchem Flipper ist der Spieler GERADE dran (Round the Pinball)? */
export async function currentRotationMatchOf(
  sb: SupabaseClient,
  tournamentId: string,
  playerId: string
): Promise<{ matchId: string; machineName: string | null } | null> {
  const { data: rounds } = await sb.from("rounds").select("id, number, created_at").eq("tournament_id", tournamentId);
  const roundIds = (rounds ?? []).map((r: { id: string }) => r.id);
  if (!roundIds.length) return null;
  const { data: matches } = await sb.from("matches").select("id, machine_id, round_id").in("round_id", roundIds);
  const allIds = (matches ?? []).map((x: { id: string }) => String(x.id));
  if (!allIds.length) return null;
  const { data: mps } = await sb
    .from("match_players")
    .select("match_id, player_id, start_position, score, absent")
    .in("match_id", allIds);
  // 🧱 mehrere Blöcke: dran ist man nur im ersten noch nicht fertigen Block
  const active = rotationActiveMap(allIds, mps ?? [], undefined, rotationBlocksFrom(rounds ?? [], matches ?? []));
  const mine = allIds.filter((id) => active[id] === String(playerId));
  if (!mine.length) return null;
  // mehrere (selten): der, an dem am wenigsten Spieler vor ihm standen (wie am Handy)
  const before = (mid: string) =>
    ((mps ?? []) as { match_id: string; player_id: string; start_position: number | null }[])
      .filter((x) => String(x.match_id) === mid)
      .sort((a, b) => Number(a.start_position ?? 999) - Number(b.start_position ?? 999))
      .findIndex((x) => String(x.player_id) === String(playerId));
  const matchId = mine.sort((a, b) => before(a) - before(b))[0];
  const m = (matches ?? []).find((x: { id: string }) => String(x.id) === matchId) as { machine_id?: string | null } | undefined;
  let machineName: string | null = null;
  if (m?.machine_id) {
    const { data: mach } = await sb.from("machines").select("name").eq("id", m.machine_id).maybeSingle();
    machineName = (mach as { name?: string | null } | null)?.name ?? null;
  }
  return { matchId, machineName };
}

/** 📣 Ticker-Meldung (Fehler egal – Ticker ist nur Zusatz) */
export async function repairFeed(
  sb: SupabaseClient,
  tournamentId: string,
  key: string,
  title: string,
  body: string,
  players: string[]
): Promise<void> {
  try {
    await sb.from("tournament_feed").upsert(
      [
        {
          tournament_id: tournamentId,
          event_key: key,
          kind: "repair",
          icon: "🔧",
          title,
          body,
          player_ids: players,
          data: null,
        },
      ],
      { onConflict: "tournament_id,event_key", ignoreDuplicates: true }
    );
  } catch {
    /* egal */
  }
}

/**
 * 📣 Ticker: "✅ <Flipper> läuft wieder" + Nachspielzeit je Spieler (Reparatur id und verknüpfte Uhren,
 * z. B. 👑 Admin repariert mit). Nach dem Beenden (stopRepair/selfStopRepair) aufrufen.
 */
export async function repairFixedFeed(
  sb: SupabaseClient,
  tournamentId: string,
  repairs: RotationRepairs,
  id: string,
  now: number
): Promise<void> {
  try {
    const main = repairs.items.find((x) => x.id === id);
    if (!main) return;
    // Hauptmeldung = die Reparatur, an deren Flipper repariert wurde (nicht die Admin-Uhr)
    const root = main.linkedTo ? repairs.items.find((x) => x.id === main.linkedTo) ?? main : main;
    const group = repairs.items.filter((it) => it.id === root.id || it.linkedTo === root.id);
    const ids = Array.from(new Set(group.map((it) => it.playerId)));
    const { data: pl } = await sb.from("players").select("id, name").in("id", ids);
    const names = new Map(((pl ?? []) as { id: string; name: string | null }[]).map((p) => [String(p.id), String(p.name ?? "?")]));
    const parts: string[] = [];
    let anyLater = false;
    for (const it of group) {
      if (it.status !== "confirmed") continue;
      const ms = it.extraMs ?? 0;
      if (ms < 1000 || (it.extraAt == null && !it.extraWait)) continue;
      if (it.extraWait || (it.extraAt != null && it.extraAt > now + 1000)) anyLater = true;
      const where = it.machineName && it.machineName !== root.machineName ? ` (an ${it.machineName})` : "";
      parts.push(`${names.get(it.playerId) ?? "?"} ${fmtRepairMs(ms)}${where}`);
    }
    const body = parts.length
      ? `⏱️ Nachspielzeit ${anyLater ? "ab Timer-Ende" : "ab jetzt"}:\n${parts.join("\n")}`
      : root.status === "confirmed"
      ? "Keine Nachspielzeit nötig."
      : "Nachspielzeit nach Bestätigung durch den Admin.";
    await repairFeed(
      sb,
      tournamentId,
      `repair-fixed:${root.id}`,
      `✅ ${root.machineName ?? "Flipper"} läuft wieder`,
      body,
      ids
    );
  } catch {
    /* Ticker ist nur Zusatz */
  }
}

export async function timerOf(sb: SupabaseClient, tournamentId: string): Promise<TimerLike> {
  const { data } = await sb.from("tournaments").select("rotation_timer").eq("id", tournamentId).maybeSingle();
  return (data as { rotation_timer?: { state?: string; endAt?: number | null } | null } | null)?.rotation_timer ?? null;
}

/**
 * ✅ Meldung bestätigen + 👑 Admin repariert selbst: für den Admin-Spieler läuft eine eigene,
 * verknüpfte Reparatur-Uhr (an dem Flipper, an dem ER gerade dran ist), optional mit Vorsprung.
 * Ist der Admin gerade an keinem Flipper dran, wird nur bestätigt (note erklärt es).
 */
export async function confirmWithAdminRepair(
  sb: SupabaseClient,
  tournamentId: string,
  repairs: RotationRepairs,
  id: string,
  now: number,
  bonusMs: number
): Promise<{ repairs: RotationRepairs; note: string | null }> {
  return attachAdminRepair(sb, tournamentId, setRepairStatus(repairs, id, "confirmed", now), id, now, bonusMs);
}

/**
 * 👑 Admin-Spieler hängt sich an eine Reparatur (id) an: eigene, verknüpfte Uhr an SEINEM Flipper
 * (z. B. Reparatur am PC gestartet, oder nachträglich "ich repariere mit"). Status der Reparatur bleibt.
 */
export async function attachAdminRepair(
  sb: SupabaseClient,
  tournamentId: string,
  repairs: RotationRepairs,
  id: string,
  now: number,
  bonusMs: number
): Promise<{ repairs: RotationRepairs; note: string | null }> {
  const item = repairs.items.find((it) => it.id === id);
  let next = repairs;
  const admin = next.adminPlayerId;
  if (!item || !admin || admin === item.playerId) return { repairs: next, note: null };
  // Flipper läuft schon wieder (Spieler hat selbst beendet) → keine Admin-Uhr mehr
  if (!item.active) return { repairs: next, note: null };
  if (activeRepairOf(next, admin)) return { repairs: next, note: "Für dich läuft schon eine Reparatur-Uhr." };
  const cur = await currentRotationMatchOf(sb, tournamentId, admin);
  if (!cur) return { repairs: next, note: "Du bist gerade an keinem Flipper dran – für dich läuft keine Uhr." };
  const timer = await timerOf(sb, tournamentId);
  next = applyTimerChange(next, String(timer?.state ?? "off"), typeof timer?.endAt === "number" ? timer.endAt : null, now);
  const r = startRepair(next, {
    playerId: admin,
    matchId: cur.matchId,
    machineName: cur.machineName,
    by: "admin",
    timer,
    now,
    bonusMs,
    linkedTo: id,
  });
  return r.ok ? { repairs: r.repairs, note: null } : { repairs: next, note: r.error };
}
