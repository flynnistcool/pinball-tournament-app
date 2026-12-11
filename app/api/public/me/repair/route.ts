// 🔧 Handy (Round the Pinball): "Flipper defekt" melden bzw. "Flipper läuft wieder".
// POST { code, t, action: "report" | "stop" | "confirm" | "reject", id? }  (öffentlich, nur mit gültigem QR-Token)
// report:  Reparatur am Flipper, an dem der Spieler GERADE dran ist (wartet auf ✅ vom Admin;
//          beim 👑 Admin-Spieler gleich bestätigt = "Ich repariere")
// stop:    eigene laufende Reparatur beenden (Kleinigkeit selbst behoben) – 👑 Admin auch die Meldung id
// confirm: 👑 nur Admin-Spieler: Meldung id bestätigen + eigene Reparatur-Uhr starten ("✅ Ich repariere")
// reject:  👑 nur Admin-Spieler: Meldung id ablehnen
// extra_done: eigene ⏱️ Nachspielzeit am Flipper match_id beenden (Spieler hat gespeichert)
// → { ok: true, repairs }

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { readPlayerToken } from "@/lib/playerLink";
import {
  activeRepairOf,
  applyTimerChange,
  endMyExtra,
  selfStopRepair,
  setRepairStatus,
  startRepair,
  stopRepair,
} from "@/lib/rotationRepairs";
import {
  confirmWithAdminRepair,
  currentRotationMatchOf,
  loadRepairs,
  repairFeed,
  repairFixedFeed,
  saveRepairs,
  timerOf,
} from "@/lib/rotationRepairsServer";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const code = String(body.code ?? "").trim().toUpperCase();
  const myId = readPlayerToken(String(body.t ?? ""));
  const action = String(body.action ?? "");
  if (!code) return fail("Code fehlt", 400);
  if (!myId) return fail("Ungültiger QR-Code", 403);
  if (!["report", "stop", "confirm", "reject", "extra_done"].includes(action)) return fail("Unbekannte Aktion", 400);
  const id = String(body.id ?? "");

  const sb = supabaseAdmin();
  const { data: t, error: tErr } = await sb.from("tournaments").select("id, format, status").eq("code", code).maybeSingle();
  if (tErr) return fail(tErr.message, 500);
  if (!t) return fail("Turnier nicht gefunden", 404);
  if (String(t.format ?? "") !== "rotation") return fail("Nur bei Round the Pinball", 400);
  if (String(t.status ?? "") === "finished") return fail("Das Turnier ist beendet", 403);

  const { data: me } = await sb.from("players").select("id, name").eq("id", myId).eq("tournament_id", t.id).maybeSingle();
  if (!me) return fail("Spieler gehört nicht zu diesem Turnier", 403);
  const myName = String((me as { name?: string | null }).name ?? "Spieler");

  const loaded = await loadRepairs(sb, String(t.id));
  if (!loaded.ok) return fail(loaded.error, 500);
  const now = Date.now();
  const iAmAdmin = loaded.repairs.adminPlayerId === String(myId);

  if (action === "confirm" || action === "reject") {
    if (!iAmAdmin) return fail("Nur der Admin kann Meldungen bestätigen", 403);
    if (!loaded.repairs.items.some((x) => x.id === id && x.status === "pending")) return fail("Meldung nicht (mehr) offen", 400);
    let next = loaded.repairs;
    let note: string | null = null;
    if (action === "reject") next = setRepairStatus(next, id, "rejected", now);
    else {
      const r = await confirmWithAdminRepair(sb, String(t.id), next, id, now, 0);
      next = r.repairs;
      note = r.note;
    }
    const sv = await saveRepairs(sb, String(t.id), next);
    if (!sv.ok) return fail(sv.error, 500);
    return NextResponse.json({ ok: true, repairs: next, note, server_now: now });
  }

  if (action === "extra_done") {
    // ✅ nur die EIGENE Nachspielzeit (an diesem Flipper)
    const matchId = String(body.match_id ?? "");
    if (!matchId) return fail("match_id fehlt", 400);
    const next = endMyExtra(loaded.repairs, String(myId), matchId, now);
    const sv = await saveRepairs(sb, String(t.id), next);
    if (!sv.ok) return fail(sv.error, 500);
    return NextResponse.json({ ok: true, repairs: next, server_now: now });
  }

  if (action === "stop") {
    // "▶ Flipper läuft wieder": der Spieler selbst (nur die EIGENE Reparatur – früher beenden schadet nur ihm)
    // oder der 👑 Admin-Spieler (auch fremde Meldung id); verknüpfte Uhren (Admin repariert mit) stoppen mit
    const it = iAmAdmin && id ? loaded.repairs.items.find((x) => x.id === id && x.active) : activeRepairOf(loaded.repairs, myId);
    if (!it) return fail("Keine laufende Reparatur", 400);
    // ⏱️ Nachspielzeit: Timer läuft → nahtlos ab Timer-Ende, Timer aus → sofort
    // eigene Meldung selbst behoben → gilt als bestätigt (Admin-Meldung verschwindet, Nachspielzeit steht gleich fest)
    const timerNow = await timerOf(sb, String(t.id));
    const next =
      it.playerId === String(myId) && !iAmAdmin
        ? selfStopRepair(loaded.repairs, it.id, now, timerNow)
        : stopRepair(loaded.repairs, it.id, now, timerNow);
    const sv = await saveRepairs(sb, String(t.id), next);
    if (!sv.ok) return fail(sv.error, 500);
    await repairFixedFeed(sb, String(t.id), next, it.id, now); // 📣 Ticker
    return NextResponse.json({ ok: true, repairs: next, server_now: now });
  }

  // report: am aktuellen Flipper
  const cur = await currentRotationMatchOf(sb, String(t.id), myId);
  if (!cur) return fail("Du bist gerade an keinem Flipper dran", 400);
  const { data: tm } = await sb.from("tournaments").select("rotation_timer").eq("id", t.id).maybeSingle();
  const timer = (tm as { rotation_timer?: { state?: string; endAt?: number | null } | null } | null)?.rotation_timer ?? null;
  // veraltete Reparaturen (Durchgang ohne Abmeldung vorbei) erst aufräumen
  const cleaned = applyTimerChange(loaded.repairs, String(timer?.state ?? "off"), typeof timer?.endAt === "number" ? timer.endAt : null, now);
  const r = startRepair(cleaned, {
    playerId: myId,
    matchId: cur.matchId,
    machineName: cur.machineName,
    by: iAmAdmin ? "admin" : "player",
    timer,
    now,
  });
  if (!r.ok) return fail(r.error, 400);
  const sv = await saveRepairs(sb, String(t.id), r.repairs);
  if (!sv.ok) return fail(sv.error, 500);
  await repairFeed(
    sb,
    String(t.id),
    `repair:${r.item.id}`,
    iAmAdmin ? `🔧 ${cur.machineName ?? "Flipper"} wird repariert` : `🔧 ${cur.machineName ?? "Flipper"} defekt gemeldet`,
    iAmAdmin
      ? `${myName} repariert – die Spielzeit wird gutgeschrieben.`
      : `${myName} meldet ein Problem – die Spielzeit wird ab jetzt gutgeschrieben.`,
    [myId]
  );
  return NextResponse.json({ ok: true, repairs: r.repairs, server_now: now });
}
