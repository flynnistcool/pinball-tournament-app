// 📱 Handy: im Finale Flipper wählen + Ergebnis eintragen – öffentlich, aber nur mit gültigem QR-Token
// und NUR für das eigene Spiel (beide Spieler des Spiels dürfen). Zurücknehmen bleibt am iPad.
// Gespeichert wird über die BESTEHENDEN Admin-Routen (app/api/final-stage/ko|race|duel), damit
// Abschluss, Elo, Ticker-Meldung und 🔢 Tippfehler-Prüfung genau wie im Admin-Bereich laufen.
//
// POST { code, t, kind: "ko"|"race"|"duel", ref, action: "machine"|"win", machineId?, winnerId?, scores?, confirmed? }
//   ko:   ref = seriesId · race: ref = Block (field) · duel (Jeder gegen jeden): ref = duelId
//   Antwort = Antwort der Admin-Route ({ ok } bzw. { ok:false, check:[…] } bei ungewöhnlichem Score)

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { readPlayerToken } from "@/lib/playerLink";
import { isKoKind } from "@/lib/finalStage";
import { loadStage, tournamentIdByCode } from "@/lib/finalStageServer";
import { POST as koPost } from "@/app/api/final-stage/ko/route";
import { POST as racePost } from "@/app/api/final-stage/race/route";
import { POST as duelPost } from "@/app/api/final-stage/duel/route";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

/** Admin-Route intern aufrufen und deren Antwort unverändert weitergeben */
async function forward(handler: (req: Request) => Promise<Response>, body: Record<string, unknown>) {
  const res = await handler(
    new Request("http://localhost/internal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
  const j = await res.json().catch(() => ({ ok: false, error: `Fehler ${res.status}` }));
  return NextResponse.json(j, { status: res.status });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const code = String(body.code ?? "").trim().toUpperCase();
  const myId = readPlayerToken(String(body.t ?? ""));
  const kind = String(body.kind ?? "");
  const ref = String(body.ref ?? "").trim();
  const action = String(body.action ?? "");
  if (!code) return fail("Code fehlt", 400);
  if (!myId) return fail("Ungültiger QR-Code", 403);
  if (!ref) return fail("Spiel fehlt", 400);
  if (action !== "machine" && action !== "win") return fail("Unbekannte Aktion", 400);

  const sb = supabaseAdmin();
  const tid = await tournamentIdByCode(sb, code);
  if (!tid) return fail("Turnier nicht gefunden", 404);
  const { data: t } = await sb.from("tournaments").select("status").eq("id", tid).maybeSingle();
  if (String(t?.status ?? "") === "finished") return fail("Das Turnier ist beendet – Eintragen nicht mehr möglich", 403);

  const loaded = await loadStage(sb, tid).catch(() => null);
  if (!loaded) return fail("Kein Finale gestartet", 400);
  if (!loaded.players.some((p) => p.player_id === myId)) return fail("Du bist nicht im Finale", 403);
  const mine = (ids: readonly (string | null | undefined)[]) => ids.includes(myId);

  const extra = {
    ...(action === "machine" ? { machineId: body.machineId ?? null } : {}),
    ...(action === "win"
      ? {
          winnerId: body.winnerId ?? "",
          scores: body.scores ?? undefined,
          confirmed: body.confirmed === true,
        }
      : {}),
  };

  if (kind === "ko") {
    if (!isKoKind(loaded.stage.kind)) return fail("Kein K.-o.-Finale", 400);
    const row = loaded.duels.find((d) => d.id === ref);
    if (!row || !mine([row.a, row.b])) return fail("Das ist nicht dein Spiel", 403);
    return forward(koPost, { code, seriesId: ref, action, ...extra });
  }

  if (kind === "race") {
    if (loaded.stage.kind !== "race") return fail("Kein Super-Finale", 400);
    const field = loaded.fields.find((f) => f.field === ref);
    if (!field || !mine(field.ids)) return fail("Das ist nicht dein Block", 403);
    if (loaded.paused.includes(myId)) return fail("Du bist gerade pausiert", 403);
    return forward(racePost, { code, field: ref, action, ...extra });
  }

  if (kind === "duel") {
    if (loaded.stage.kind !== "round_robin") return fail("Kein Finale „Jeder gegen jeden“", 400);
    const d = loaded.duels.find((x) => x.id === ref);
    if (!d || !mine([d.a, d.b])) return fail("Das ist nicht dein Spiel", 403);
    // Jeder gegen jeden: Scores als scoreA/scoreB, Aktion heißt dort "result"
    const sc = (body.scores ?? {}) as Record<string, unknown>;
    if (action === "machine") return forward(duelPost, { code, duelId: ref, action, machineId: body.machineId ?? null });
    return forward(duelPost, {
      code,
      duelId: ref,
      action: "result",
      winnerId: body.winnerId ?? "",
      scoreA: sc[d.a] ?? null,
      scoreB: sc[d.b] ?? null,
    });
  }

  return fail("Unbekanntes Finale-Format", 400);
}
