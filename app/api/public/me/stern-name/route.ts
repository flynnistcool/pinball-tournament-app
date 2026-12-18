// ⭐ Handy: eigenen Stern-Namen (Stern Insider Connected) eintragen – aus der 📱 Begrüßungskarte.
// POST { code, t, sternUsername }  (öffentlich, nur mit gültigem QR-Token)
// Nur, solange das Turnier läuft, und nur wenn das Profil noch KEINEN Stern-Namen hat (ändern/löschen nur Admin
// auf /stern). Ein Name, der schon einem anderen Spieler gehört, wird abgelehnt.
// Danach ordnet der Stern-Abgleich die Scores dieses Namens zu – auch schon gespielte (lib/stern/tournamentApply).
// → { ok: true, sternUsername }

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { readPlayerToken } from "@/lib/playerLink";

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
  const name = String(body.sternUsername ?? "").trim().replace(/\s+/g, " ");
  if (!code) return fail("Code fehlt", 400);
  if (!myId) return fail("Ungültiger QR-Code", 403);
  if (name.length < 2 || name.length > 60 || /[\u0000-\u001f<>]/.test(name)) return fail("Bitte einen gültigen Stern-Namen eingeben (2–60 Zeichen).", 400);

  try {
    const sb = supabaseAdmin();
    const { data: t, error: tErr } = await sb.from("tournaments").select("id, status").eq("code", code).maybeSingle();
    if (tErr) throw new Error(tErr.message);
    if (!t) return fail("Turnier nicht gefunden", 404);
    if (String((t as { status: string | null }).status ?? "") === "finished") return fail("Das Turnier ist schon beendet.", 409);

    const { data: pl, error: pErr } = await sb
      .from("players")
      .select("id, profile_id")
      .eq("id", myId)
      .eq("tournament_id", String((t as { id: string }).id))
      .maybeSingle();
    if (pErr) throw new Error(pErr.message);
    const profileId = (pl as { profile_id: string | null } | null)?.profile_id;
    if (!profileId) return fail("Spieler nicht gefunden", 404);

    const { data: prof, error: prErr } = await sb.from("profiles").select("id, stern_username, is_bot").eq("id", profileId).maybeSingle();
    if (prErr) {
      if (/stern_username/i.test(prErr.message) || prErr.code === "42703") return fail("Stern ist noch nicht eingerichtet.", 409);
      throw new Error(prErr.message);
    }
    const p = prof as { stern_username: string | null; is_bot: boolean | null } | null;
    if (!p || p.is_bot) return fail("Spieler nicht gefunden", 404);
    if (String(p.stern_username ?? "").trim()) return fail("Du hast schon einen Stern-Namen – ändern kann ihn der Turnierleiter.", 409);

    // schon bei einem anderen Spieler? (Groß-/Kleinschreibung egal – so vergleicht auch der Stern-Abgleich)
    const like = name.replace(/[\\%_]/g, (c) => `\\${c}`);
    const { data: taken, error: dErr } = await sb.from("profiles").select("id").ilike("stern_username", like).limit(1);
    if (dErr) throw new Error(dErr.message);
    if ((taken ?? []).length) return fail("Dieser Stern-Name gehört schon einem anderen Spieler – sag bitte dem Turnierleiter Bescheid.", 409);

    const { data: upd, error: uErr } = await sb
      .from("profiles")
      .update({ stern_username: name })
      .eq("id", profileId)
      .or("stern_username.is.null,stern_username.eq.") // nur, wenn noch leer (zwei Handys gleichzeitig)
      .select("id");
    if (uErr) throw new Error(uErr.message);
    if (!(upd ?? []).length) return fail("Du hast schon einen Stern-Namen – ändern kann ihn der Turnierleiter.", 409);
    return NextResponse.json({ ok: true, sternUsername: name });
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e), 500);
  }
}
