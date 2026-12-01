// 🗺️ Abenteuer: eine Aktion des Helden ausführen und den Spielstand speichern.
// POST { code, action, target? } -> { ok: true, state, message?, openCode? } | { ok: false, error }
//   code = Code eines Turniers des Abenteuers (welches, ist egal – der Spielstand liegt in adventure_runs)
//   openCode = Turnier, in dem der neue Kampf läuft (andere Spielweise → dorthin wechseln)
//   action "move"    target = Ort-ID (Nachbar)        → hinziehen (Speicherpunkt: speichert)
//   action "heal"                                     → rasten / heilen (kostet ggf. Gold)
//   action "fight"                                    → Kampf gegen den Gegner hier: 1 neue Runde mit 1 Match
//                                                       (Held vs. Bot), Flipper nach Wunsch/Tags/zufällig
//   action "resolve"                                  → Ergebnis des laufenden Kampfs verbuchen (❤️/Gold/⭐)
//   action "endEvening"                               → zurück zum letzten Speicherpunkt
//   action "buy"     target = Gegenstand            → 🏪 beim Händler kaufen
//   action "drink"   target = Trank                 → 🧪 Heiltrank sofort trinken
//   action "prep"    target = Trank                 → 🧪 für den nächsten Kampf bereitlegen / weglegen
//   action "reroll"                                   → 🎲 Glückstrank: Flipper im laufenden Kampf neu auslosen
//   action "learn"   target = Zauber                → 📜 Zauber lernen (Tempel)
//   action "relic"                                  → 🌟 Herz des Flippers kaufen (wo Zauber gelehrt werden)
//   action "finishChapter"                          → 🏁 Kapitel abschließen (erst nach dem Endboss)
//   action "portal"                                 → 🌀 Heimweh-Portal: zurück zum Start (Orte ≥ 5 Schritte entfernt)
//   action "cast"    target = Zauber                → 📜 Zauber für den nächsten Kampf bereitlegen / weglegen
//   action "light"                                    → 🕯️ Lichtzauber: Nebel ringsum aufdecken
//   action "timeloop"                                 → ⏳ Zeitschleife: verlorenen Kampf ungeschehen machen
//   action "chooseSkill" target = Fähigkeit          → ⭐ beim Stufenaufstieg eine Fähigkeit wählen
//   action "event"   target = fight|pay|ok|spin|buy:<key> → 🛤️ Weg-Ereignis klären (fight = Kampf unterwegs)
//   action "giveup"                                   → ⏱️ Time-Attack: Aufgabe nicht geschafft (= Niederlage)
//   action "room"    target = Raum-ID               → 🏰 in der Ortskarte in einen verbundenen Raum gehen
//   action "enterRooms" / "leaveRooms" (flee?)     → 🏰 Ortskarte betreten / über den Eingang verlassen
//   action "challenge" target = accept (bet?)    → 🎸 Herausforderung annehmen (Score-Ziel / Aufgabe / Duell)
//   action "quest"   target = take:<id> | claim | drop → 📋 Anschlagbrett
//   action "undo"                                     → ⏪ einen Schritt zurück (Kampf: Runde/Match wird gelöscht,
//                                                       Erfahrung wieder abgezogen – als ob es nie passiert wäre)
// Spiellogik: lib/adventure.ts

import { withDisplayNews } from "@/lib/adventureDisplay";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseServer";
import {
  currentEnemy,
  endEvening,
  enemyBotKey,
  heal,
  moveTo,
  pickMachine,
  placeById,
  resolveFight,
  resolveGroupFight,
  resolveGroupTimeFight,
  resolveGroupScoreChallenge,
  challengeFallback,
  groupPctOf,
  startFight,
  recordStep,
  snapshotOf,
  undoStep,
  buy,
  drinkNow,
  togglePrep,
  parseState,
  learnSpell,
  buyRelic,
  usePortal,
  finishChapter,
  toggleCast,
  castLight,
  timeLoop,
  levelForXp,
  eventChoice,
  startPathFight,
  remainingEnemies,
  enemiesOf,
  togetherHere,
  moveRoom,
  attachChallenge,
  challengeOpen,
  startChallengeFight,
  takeQuest,
  claimQuest,
  dropQuest,
  enterRooms,
  leaveRooms,
  baseTimeLimit,
  boostedTimeLimit,
  fightMods,
  type AdvPlace,
  type AdvEnemy,
  type AdvFightMate,
  type GroupHeroResult,
  type AdvState,
} from "@/lib/adventure";
import { arcadeDuelWon } from "@/lib/arcade";
import { ensureArcadeBots } from "@/lib/arcadeServer";
import { addHeroXp, ensureStyleTournament, loadRunByCode, saveRun, teamName, type AdvRun } from "@/lib/adventureServer";
import { adventureFeedItems, postAdventureFeed } from "@/lib/adventureFeed";
import { NOTIFICATION_SETTINGS_KEY, adventureUndoOn, normalizeNotificationSettings } from "@/lib/notifications";
import { skillChoices } from "@/lib/adventureItems";
import { difficultyDef } from "@/lib/adventureEvents";
import { normalizeMachineTags } from "@/lib/machineTags";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Sb = ReturnType<typeof supabaseAdmin>;

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const code = String(body?.code ?? "").trim().toUpperCase();
    const action = String(body?.action ?? "");
    if (!code) return fail("Code fehlt", 400);
    const sb = supabaseAdmin();
    const r = await loadRunByCode(sb, code);
    if (!r.run) return fail(r.error ?? "?", r.status);
    const run = r.run;
    if (run.status === "finished" && action !== "resolve") return fail("Das Abenteuer ist beendet", 400);
    const map = run.map.data;

    let next: AdvState;
    let message: string | undefined;
    let openCode: string | undefined;
    if (action === "move") {
      // flee: true = mit 🏃 Fluchttrank aus einem Ort ohne Rückzug fliehen
      const res = moveTo(map, run.state, String(body?.target ?? ""), new Date(), Math.random, body?.flee === true);
      if (!res.ok) return fail(res.error, 400);
      next = recordStep(run.state, res.state, "move");
    } else if (action === "portal") {
      // 🌀 Heimweh-Portal: von weit draußen gratis zurück ins Heimatdorf
      const res = usePortal(map, run.state);
      if (!res.ok) return fail(res.error, 400);
      next = recordStep(run.state, res.state, "move");
    } else if (action === "heal") {
      const res = heal(map, run.state);
      if (!res.ok) return fail(res.error, 400);
      next = recordStep(run.state, res.state, "heal");
    } else if (action === "endEvening") {
      const res = endEvening(map, run.state);
      if (!res.ok) return fail(res.error, 400);
      next = recordStep(run.state, res.state, "endEvening");
    } else if (action === "fight") {
      const res = await createFight(sb, run);
      if (!res.ok) return fail(res.error, res.status);
      next = { ...res.state, fightBase: snapshotOf(run.state) }; // ⏪ Stand vor dem Kampf merken
      openCode = res.state.fight?.code;
    } else if (action === "resolve" || action === "giveup") {
      const f = run.state.fight;
      const res = await resolve(sb, run, action === "giveup");
      if (!res.ok) return fail(res.error, res.status);
      next = recordStep(run.state, res.state, "fight", { code: f?.code, matchId: f?.matchId, xp: res.xp ?? 0 });
      message = res.message;
    } else if (action === "buy") {
      const res = buy(map, run.state, String(body?.target ?? ""));
      if (!res.ok) return fail(res.error, 400);
      next = recordStep(run.state, res.state, "buy");
    } else if (action === "drink") {
      const res = drinkNow(run.state, String(body?.target ?? ""), new Date(), body?.forHero ? String(body.forHero) : null);
      if (!res.ok) return fail(res.error, 400);
      next = recordStep(run.state, res.state, "potion");
    } else if (action === "prep") {
      const res = togglePrep(run.state, String(body?.target ?? ""));
      if (!res.ok) return fail(res.error, 400);
      next = res.state;
    } else if (action === "reroll") {
      const res = await rerollMachine(sb, run);
      if (!res.ok) return fail(res.error, res.status);
      next = res.state;
      message = res.message;
    } else if (action === "finishChapter") {
      // 🏁 Kapitel abschließen (nach dem Endboss) – nicht über ⏪ zurücknehmbar (Turniere werden beendet)
      const res = finishChapter(run.state);
      if (!res.ok) return fail(res.error, 400);
      next = res.state;
    } else if (action === "relic") {
      // 🌟 Herz des Flippers (Kugeltempel)
      const res = buyRelic(map, run.state);
      if (!res.ok) return fail(res.error, 400);
      next = recordStep(run.state, res.state, "buy");
    } else if (action === "learn") {
      const res = learnSpell(map, run.state, String(body?.target ?? ""));
      if (!res.ok) return fail(res.error, 400);
      next = recordStep(run.state, res.state, "spell");
    } else if (action === "cast") {
      const res = toggleCast(run.state, String(body?.target ?? ""));
      if (!res.ok) return fail(res.error, 400);
      next = res.state;
    } else if (action === "light") {
      const res = castLight(map, run.state);
      if (!res.ok) return fail(res.error, 400);
      next = recordStep(run.state, res.state, "spell");
    } else if (action === "timeloop") {
      const res = timeLoop(run.state);
      if (!res.ok) return fail(res.error, 400);
      next = recordStep(run.state, res.state, "spell");
      message = "⏳ Zeitschleife – der Kampf ist ungeschehen";
    } else if (action === "chooseSkill") {
      // ⭐ je Stufenaufstieg eine Fähigkeit (gilt für den Helden auf allen Karten)
      // 👥 forHero = Mitspieler (sonst der Held, der gestartet hat)
      const who = body?.forHero ? run.companions.find((c) => String(c.id) === String(body.forHero)) : run.hero;
      if (!who) return fail("Diesen Helden gibt es in der Gruppe nicht", 400);
      const have = who.skills ?? [];
      const pending = levelForXp(who.xp) - 1 - have.length;
      if (pending <= 0) return fail("Gerade ist keine Fähigkeit zu wählen", 400);
      const target = String(body?.target ?? "");
      if (!skillChoices(who.id, have).includes(target as never)) return fail("Diese Fähigkeit steht nicht zur Wahl", 400);
      const { error: skErr } = await sb.from("adventure_heroes").update({ skills: [...have, target] }).eq("id", who.id);
      if (skErr) return fail(`Fähigkeit speichern fehlgeschlagen (supabase_adventure_skills.sql ausgeführt?): ${skErr.message}`, 500);
      next = run.companions.length ? run.state : { ...run.state, heroSkills: [...have, target] };
      message = "⭐ Neue Fähigkeit gelernt";
    } else if (action === "event") {
      const choice = String(body?.target ?? "");
      if (choice === "fight") {
        const res = await createFight(sb, run, true);
        if (!res.ok) return fail(res.error, res.status);
        next = { ...res.state, fightBase: snapshotOf(run.state) };
        openCode = res.state.fight?.code;
      } else {
        const res = eventChoice(map, run.state, choice);
        if (!res.ok) return fail(res.error, 400);
        next = recordStep(run.state, res.state, "event");
      }
    } else if (action === "room") {
      const res = moveRoom(map, run.state, String(body?.target ?? ""));
      if (!res.ok) return fail(res.error, 400);
      next = recordStep(run.state, res.state, "move");
    } else if (action === "enterRooms") {
      const res = enterRooms(map, run.state);
      if (!res.ok) return fail(res.error, 400);
      next = recordStep(run.state, res.state, "move");
    } else if (action === "leaveRooms") {
      const res = leaveRooms(map, run.state, body?.flee === true);
      if (!res.ok) return fail(res.error, 400);
      next = recordStep(run.state, res.state, "move");
    } else if (action === "challenge") {
      const res = await createChallenge(sb, run, body?.bet === true);
      if (!res.ok) return fail(res.error, res.status);
      next = { ...res.state, fightBase: snapshotOf(run.state) };
      openCode = res.state.fight?.code;
      message = res.message;
    } else if (action === "quest") {
      const t = String(body?.target ?? "");
      const res = t === "claim" ? claimQuest(map, run.state) : t === "drop" ? dropQuest(run.state) : takeQuest(map, run.state, t.replace(/^take:/, ""));
      if (!res.ok) return fail(res.error, 400);
      if (t === "claim" && run.state.world.quest) await addHeroXp(sb, run.hero.id, run.state.world.quest.rewardXp);
      next = recordStep(run.state, res.state, "event");
    } else if (action === "undo") {
      // 🧪 nur im Testmodus (Admin → Abenteuer) – sonst kein Zurück (kein Mogeln)
      const { data: setRow } = await sb.from("app_settings").select("value").eq("key", NOTIFICATION_SETTINGS_KEY).maybeSingle();
      if (!adventureUndoOn(normalizeNotificationSettings((setRow as { value?: unknown } | null)?.value))) {
        return fail("⏪ Zurück ist ausgeschaltet (Admin → Abenteuer → 🧪 Testmodus)", 403);
      }
      const u = undoStep(run.state);
      if (!u.ok) return fail(u.error, 400);
      if (u.deleteMatch) {
        const err = await deleteFightMatch(sb, u.deleteMatch.matchId);
        if (err) return fail(err, 500);
      }
      if (u.xp) {
        await addHeroXp(sb, run.hero.id, -u.xp);
        for (const c of run.companions) await addHeroXp(sb, c.id, -u.xp); // 👥 in der Gruppe bekommen alle dieselbe Erfahrung
      }
      next = parseState(u.state, map); // ältere Stände ergänzen (z. B. ohne Ausrüstung)
      message = `⏪ ${u.text}`;
    } else {
      return fail("Unbekannte Aktion", 400);
    }

    // 📟 Display-Meldung (Sieg/Niederlage/Stufe/Game Over/Kapitel) – nicht beim ⏪ Zurück
    if (action !== "undo") {
      const xpB = Number(run.hero.xp ?? 0);
      next = withDisplayNews(run.state, next, {
        mapName: run.map.name,
        savedPlaceName: placeById(map, next.world.place)?.name ?? null,
        xpBefore: xpB,
        xpAfter: Math.max(0, xpB + (Number(next.xpGained ?? 0) - Number(run.state.xpGained ?? 0))),
        leaderName: run.hero.name,
      });
    }

    const err = await saveRun(sb, run.id, next);
    if (err) return fail(err, 500);
    // 📣 wichtige neue Tagebuch-Einträge in den Ticker (alle Turniere des Abenteuers); nicht beim ⏪ Zurück
    if (action !== "undo") {
      const xpBefore = Number(run.hero.xp ?? 0);
      const xpAfter = Math.max(0, xpBefore + (Number(next.xpGained ?? 0) - Number(run.state.xpGained ?? 0)));
      await postAdventureFeed(
        sb,
        run.id,
        adventureFeedItems(map, run.state, next, {
          runId: run.id,
          heroName: teamName(run),
          levelBefore: levelForXp(xpBefore),
          levelAfter: levelForXp(xpAfter),
        })
      );
    }
    return NextResponse.json({ ok: true, state: next, message, openCode });
  } catch (e: unknown) {
    console.error("adventure/action crash:", e);
    return fail(String((e as Error)?.message ?? e), 500);
  }
}

type Res = { ok: true; state: AdvState; message?: string; xp?: number } | { ok: false; error: string; status: number };

/** 🏋️ Solo-Kampf (nur der Held im Match: Score-Ziel, Time-Attack) nach dem Verbuchen sauber abschließen:
 *  Platz 1, Match + Runde "finished" – sonst bleiben sie ewig "läuft". Statistik: zählt als Training (nur 1 Mensch). */
async function closeSoloMatch(sb: Sb, matchId: string): Promise<void> {
  const { data: m } = await sb.from("matches").select("id, round_id").eq("id", matchId).maybeSingle();
  if (!m) return;
  const { data: mps } = await sb.from("match_players").select("player_id, position").eq("match_id", matchId);
  const rows = (mps ?? []) as { player_id: string; position: number | null }[];
  if (rows.length !== 1) return; // nur echte Solo-Matches
  if (rows[0].position == null) await sb.from("match_players").update({ position: 1 }).eq("match_id", matchId).eq("player_id", rows[0].player_id);
  await sb.from("matches").update({ status: "finished" }).eq("id", matchId);
  const roundId = String((m as { round_id: string }).round_id);
  const { data: others } = await sb.from("matches").select("status").eq("round_id", roundId);
  if (((others ?? []) as { status: string | null }[]).every((x) => x.status === "finished")) {
    await sb.from("rounds").update({ status: "finished" }).eq("id", roundId);
  }
}

/** ⏪ Kampf-Match samt Spielern löschen (👥 Gruppe: alle Matches dieser Kampf-Runde), die Runde auch, wenn sie danach leer ist */
async function deleteFightMatch(sb: Sb, matchId: string): Promise<string | null> {
  const { data: m, error } = await sb.from("matches").select("id, round_id").eq("id", matchId).maybeSingle();
  if (error) return `Match laden fehlgeschlagen: ${error.message}`;
  if (!m) return null; // schon weg
  const roundId = String((m as { round_id: string }).round_id);
  const { data: inRound } = await sb.from("matches").select("id").eq("round_id", roundId);
  const ids = Array.from(new Set([matchId, ...((inRound ?? []) as { id: string }[]).map((x) => String(x.id))]));
  const { error: e1 } = await sb.from("match_players").delete().in("match_id", ids);
  if (e1) return `Scores löschen fehlgeschlagen: ${e1.message}`;
  const { error: e2 } = await sb.from("matches").delete().in("id", ids);
  if (e2) return `Match löschen fehlgeschlagen: ${e2.message}`;
  const { data: rest } = await sb.from("matches").select("id").eq("round_id", roundId).limit(1);
  if (!rest?.length) {
    const { error: e3 } = await sb.from("rounds").delete().eq("id", roundId);
    if (e3) return `Runde löschen fehlgeschlagen: ${e3.message}`;
  }
  return null;
}

/** ⚔️ Runde + Match anlegen: Held vs. Bot des aktuellen Gegners */
async function createFight(sb: Sb, run: AdvRun, onPath = false, group = true): Promise<Res> {
  const map = run.map.data;
  const st = run.state;
  if (st.fight) return { ok: false, error: "Es läuft schon ein Kampf", status: 409 };
  const travel = st.world.travel;
  if (onPath && !travel?.event.enemy) return { ok: false, error: "Unterwegs wartet kein Gegner", status: 400 };
  if (!onPath && travel) return { ok: false, error: "Du bist unterwegs – erst das Ereignis klären", status: 409 };
  // Ort für die Flipper-Wünsche: unterwegs das Ziel
  const place = placeById(map, onPath ? travel?.to : st.world.place);
  if (!place) return { ok: false, error: "Ort nicht gefunden", status: 400 };
  const cur = onPath ? null : currentEnemy(place, st.world);
  if (!onPath && !cur) return { ok: false, error: "Hier wartet kein Gegner", status: 400 };
  let style = onPath ? travel?.event.style ?? "matchplay" : place.style;
  const minutes = onPath ? travel?.event.playMinutes ?? null : place.playMinutes;
  let fallbackNote: string | undefined;
  if (style === "timeplay") {
    const tf = await createTimeFight(sb, run, onPath, place);
    if (tf.ok || tf.status !== 404) return tf;
    // kein passender Flipper mit Aufgaben → Matchplay
    style = "matchplay";
    fallbackNote = "⏱️ Kein Flipper mit Timeplay-Aufgaben – statt Time-Attack gibt es Matchplay";
  }
  // 🎚️ Schwierigkeit: Gegner der Karte ±Elo (unterwegs schon beim Auswürfeln eingerechnet)
  const foe: AdvEnemy = onPath
    ? (travel?.event.enemy as AdvEnemy)
    : { ...(cur?.enemy as AdvEnemy), elo: Math.max(800, (cur?.enemy.elo ?? 1400) + difficultyDef(st.difficulty).elo) };
  // ⚔️ gleichzeitig: alle restlichen Gegner des Orts in EINEM Matchplay-Match (höchstens 3 + Held)
  const diffElo = difficultyDef(st.difficulty).elo;
  const foes: AdvEnemy[] =
    !onPath && togetherHere(place, st.world) && remainingEnemies(place, st.world).length > 1
      ? remainingEnemies(place, st.world)
          .slice(0, 3)
          .map((e) => ({ ...e, elo: Math.max(800, e.elo + diffElo) }))
      : [foe];
  // gleiche Gegner (Name/Art/Elo) bekämen denselben Bot → Nummer anhängen, damit jeder sein eigener Spieler ist
  const seenKeys = new Map<string, number>();
  for (const f of foes) {
    const k0 = enemyBotKey(f);
    const n = (seenKeys.get(k0) ?? 0) + 1;
    seenKeys.set(k0, n);
    if (n > 1) f.name = `${f.name} ${n}`;
  }
  const fightStyle = foes.length > 1 ? "matchplay" : style; // mehrere gleichzeitig: immer Matchplay
  const fightMinutes = foes.length > 1 ? null : minutes;
  // Turnier dieser Spielweise (eins je Spielweise – Statistik + Bots bleiben sauber)
  const ens = await ensureStyleTournament(sb, run, fightStyle, fightMinutes);
  if (!ens.t) return { ok: false, error: ens.error ?? "Turnier fehlt", status: 500 };
  const tid = ens.t.id;
  const tFormat = ens.t.format;

  // Spieler (Held) im Turnier
  const { data: players, error: plErr } = await sb.from("players").select("id, name, profile_id").eq("tournament_id", tid);
  if (plErr) return { ok: false, error: plErr.message, status: 500 };
  const heroProfile = run.hero.profile_id;
  const me = (players ?? []).find((p: { profile_id: string | null }) => heroProfile && String(p.profile_id) === String(heroProfile)) as
    | { id: string }
    | undefined;
  if (!me) return { ok: false, error: "Der Held fehlt im Turnier", status: 400 };

  // 🤖 Gegner-Bots (gleicher Gegner = gleicher Bot, über profiles.arcade_key)
  const specs = foes.map((f) => ({ key: enemyBotKey(f), name: f.name, kind: f.kind, elo: f.elo }));
  const bots = await ensureArcadeBots(sb, specs);
  if (bots.error) return { ok: false, error: bots.error, status: 500 };
  const botPlayers: { id: string }[] = [];
  const botProfileIds: string[] = [];
  for (const sp of specs) {
    const botProfileId = bots.ids[sp.key];
    botProfileIds.push(botProfileId);
    let bp = (players ?? []).find((p: { profile_id: string | null }) => String(p.profile_id) === botProfileId) as { id: string } | undefined;
    if (!bp) {
      const { data: np, error: npErr } = await sb
        .from("players")
        .insert({ tournament_id: tid, name: bots.names[sp.key] ?? sp.name, profile_id: botProfileId })
        .select("id")
        .single();
      if (npErr || !np) return { ok: false, error: `Gegner hinzufügen fehlgeschlagen: ${npErr?.message ?? "?"}`, status: 500 };
      bp = np as { id: string };
    }
    botPlayers.push(bp);
  }
  const botPlayer = botPlayers[0];

  // 👥 Gruppe: Mitspieler kämpfen parallel mit (nicht bei Herausforderungen)
  const mateHeroes = group ? run.companions : [];
  // Elo-Stand vor dem Turnier festhalten (wie Arcade) – für die Bot-Rechnung
  const needTr = [String(heroProfile), ...mateHeroes.map((c) => String(c.profile_id)), ...botProfileIds];
  const { data: trHave } = await sb.from("tournament_ratings").select("profile_id").eq("tournament_id", tid);
  const have = new Set(((trHave ?? []) as { profile_id: string }[]).map((x) => String(x.profile_id)));
  const missing = needTr.filter((id) => !have.has(id));
  if (missing.length) {
    const { data: profs } = await sb.from("profiles").select("id, rating, provisional_matches, matches_played").in("id", missing);
    if (profs?.length) {
      await sb.from("tournament_ratings").insert(
        (profs as { id: string; rating: number | null; provisional_matches: number | null; matches_played: number | null }[]).map((p) => ({
          tournament_id: tid,
          profile_id: p.id,
          rating_before: p.rating,
          provisional_before: p.provisional_matches,
          matches_before: p.matches_played,
        }))
      );
    }
  }

  // 🎱 Flipper: Wunschflipper → Wunsch-Tags → zufällig (nicht derselbe wie zuletzt)
  const { data: machines, error: mcErr } = await sb.from("machines").select("id, name, active").eq("tournament_id", tid);
  if (mcErr) return { ok: false, error: mcErr.message, status: 500 };
  const active = ((machines ?? []) as { id: string; name: string | null; active: boolean | null }[]).filter((m) => m.active !== false);
  if (!active.length) return { ok: false, error: "Keine aktiven Flipper", status: 400 };
  const tagsByName = new Map<string, string[]>();
  if (run.locationId) {
    const { data: lm, error: lmErr } = await sb.from("location_machines").select("name, tags").eq("location_id", run.locationId);
    if (!lmErr) {
      for (const x of (lm ?? []) as { name: string | null; tags?: unknown }[]) {
        tagsByName.set(String(x.name ?? "").trim().toLowerCase(), normalizeMachineTags(x.tags));
      }
    }
  }
  const withTags = active.map((m) => ({ id: String(m.id), name: m.name, tags: tagsByName.get(String(m.name ?? "").trim().toLowerCase()) ?? [] }));
  const { data: rounds } = await sb.from("rounds").select("id, number").eq("tournament_id", tid);
  const roundNo = new Map(((rounds ?? []) as { id: string; number: number | null }[]).map((x) => [String(x.id), x.number ?? 0]));
  let lastMachineId: string | null = null;
  if (roundNo.size) {
    const lastRoundId = [...roundNo.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const { data: lm } = await sb.from("matches").select("machine_id").eq("round_id", lastRoundId).limit(1);
    lastMachineId = (lm?.[0] as { machine_id?: string | null } | undefined)?.machine_id ?? null;
  }
  const pick = pickMachine(withTags, place, lastMachineId);
  if (!pick.machine) return { ok: false, error: "Kein Flipper gefunden", status: 400 };

  const nextNumber = Math.max(0, ...Array.from(roundNo.values())) + 1;
  const { data: round, error: nrErr } = await sb
    .from("rounds")
    .insert({
      tournament_id: tid,
      format: tFormat === "rotation" ? "rotation" : "matchplay",
      number: nextNumber,
      status: "open",
      elo_enabled: false,
    })
    .select("id")
    .single();
  if (nrErr || !round) return { ok: false, error: `Runde anlegen fehlgeschlagen: ${nrErr?.message ?? "?"}`, status: 500 };
  const { data: match, error: nmErr } = await sb
    .from("matches")
    .insert({ round_id: (round as { id: string }).id, machine_id: pick.machine.id, status: "open", game_number: 1 })
    .select("id")
    .single();
  if (nmErr || !match) return { ok: false, error: `Match anlegen fehlgeschlagen: ${nmErr?.message ?? "?"}`, status: 500 };
  // Startreihenfolge zufällig (Held + alle Bots)
  const order = [me.id, ...botPlayers.map((b) => b.id)]
    .map((id) => ({ id, r: Math.random() }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.id);
  const { error: mpErr } = await sb.from("match_players").insert(
    order.map((pid, i) => ({ match_id: (match as { id: string }).id, player_id: pid, position: null, start_position: i + 1 }))
  );
  if (mpErr) return { ok: false, error: `Spieler ins Match setzen fehlgeschlagen: ${mpErr.message}`, status: 500 };

  // 👥 Gruppe: jeder Mitspieler bekommt ein eigenes Match in derselben Runde – eigener Flipper, dieselben Gegner
  const mates: AdvFightMate[] = [];
  if (mateHeroes.length) {
    const used = new Set<string>([String(pick.machine.id)]);
    for (const c of mateHeroes) {
      let cp = (players ?? []).find((p: { profile_id: string | null }) => String(p.profile_id) === String(c.profile_id)) as { id: string } | undefined;
      if (!cp) {
        const { data: np, error: npErr } = await sb.from("players").insert({ tournament_id: tid, name: c.name, profile_id: c.profile_id }).select("id").single();
        if (npErr || !np) return { ok: false, error: `Mitspieler hinzufügen fehlgeschlagen: ${npErr?.message ?? "?"}`, status: 500 };
        cp = np as { id: string };
      }
      const free = withTags.filter((x) => !used.has(x.id));
      const pk = free.length ? pickMachine(free, place, null) : pick; // nur 1 Flipper → nacheinander am selben
      const mach = pk.machine ?? pick.machine;
      used.add(String(mach.id));
      const { data: mm, error: mmErr } = await sb
        .from("matches")
        .insert({ round_id: (round as { id: string }).id, machine_id: mach.id, status: "open", game_number: 1 })
        .select("id")
        .single();
      if (mmErr || !mm) return { ok: false, error: `Match für ${c.name} anlegen fehlgeschlagen: ${mmErr?.message ?? "?"}`, status: 500 };
      // 👥 gleicher Startplatz wie der erste Held (sonst muss einer warten) – die Gegner in derselben Reihenfolge
      const heroSlot = order.indexOf(me.id);
      const botOrder = order.filter((id) => id !== me.id);
      const ord = [...botOrder.slice(0, heroSlot), cp.id, ...botOrder.slice(heroSlot)];
      const { error: mpErr2 } = await sb
        .from("match_players")
        .insert(ord.map((pid, i) => ({ match_id: (mm as { id: string }).id, player_id: pid, position: null, start_position: i + 1 })));
      if (mpErr2) return { ok: false, error: `${c.name} ins Match setzen fehlgeschlagen: ${mpErr2.message}`, status: 500 };
      mates.push({ heroId: String(c.id), name: c.name, profileId: String(c.profile_id), matchId: String((mm as { id: string }).id), machineName: mach.name });
    }
  }

  const fightInfo = {
    code: ens.t.code,
    style: fightStyle,
    matchId: String((match as { id: string }).id),
    roundNumber: nextNumber,
    machineName: pick.machine.name,
    fallback: pick.fallback,
    machineTags: pick.machine.tags,
    botPlayerId: String(botPlayer.id),
    botPlayerIds: botPlayers.map((b) => String(b.id)),
    ...(mates.length ? { mates } : {}),
  };
  const res = onPath ? startPathFight(st, fightInfo) : startFight(map, st, fightInfo);
  if (!res.ok) return { ok: false, error: res.error, status: 400 };
  if (fallbackNote) return { ok: true, state: res.state, message: fallbackNote };
  return { ok: true, state: res.state };
}

/** 🏁 Ergebnis des laufenden Kampfs verbuchen */
async function resolve(sb: Sb, run: AdvRun, gaveUp = false): Promise<Res> {
  const f = run.state.fight;
  if (!f) return { ok: false, error: "Kein laufender Kampf", status: 400 };
  const { data: mps, error } = await sb
    .from("match_players")
    .select("player_id, position, score, time_ms, players(profile_id)")
    .eq("match_id", f.matchId);
  if (error) return { ok: false, error: error.message, status: 500 };
  const rows = (mps ?? []) as {
    player_id: string;
    position: number | null;
    score: number | string | null;
    time_ms?: number | string | null;
    players: { profile_id?: string | null } | { profile_id?: string | null }[] | null;
  }[];
  // 👥⏱️ Gruppen-Time-Attack: alle Zeiten (Anführer + Mitspieler)
  if (f.task && f.mates?.length) {
    const ids = [f.matchId, ...f.mates.map((m) => m.matchId)];
    const { data: all, error: aErr } = await sb.from("match_players").select("match_id, time_ms, players(profile_id)").in("match_id", ids);
    if (aErr) return { ok: false, error: aErr.message, status: 500 };
    const allRows = (all ?? []) as { match_id: string; time_ms: number | string | null; players: { profile_id?: string | null } | { profile_id?: string | null }[] | null }[];
    const timeFor = (matchId: string, profileId: string): number | null => {
      const x = allRows.find((r) => {
        const p = Array.isArray(r.players) ? r.players[0] : r.players;
        return String(r.match_id) === String(matchId) && String(p?.profile_id ?? "") === String(profileId);
      });
      return x?.time_ms != null && x.time_ms !== "" ? Number(x.time_ms) : null;
    };
    const results = [
      { heroId: null, name: run.hero.name, timeMs: timeFor(f.matchId, String(run.hero.profile_id)) },
      ...f.mates.map((m) => ({ heroId: m.heroId, name: m.name, timeMs: timeFor(m.matchId, m.profileId) })),
    ];
    const res = resolveGroupTimeFight(run.map.data, run.state, results, gaveUp);
    if (!res.ok) return { ok: false, error: res.error, status: 409 };
    if (res.xp) {
      await addHeroXp(sb, run.hero.id, res.xp);
      for (const m of f.mates) await addHeroXp(sb, m.heroId, res.xp);
    }
    for (const id of ids) await closeSoloMatch(sb, id);
    const last = res.state.log[res.state.log.length - 1];
    return { ok: true, state: res.state, message: last ? `${last.icon} ${last.text}` : undefined, xp: res.xp };
  }
  // ⏱️ Time-Attack: nur der Held im Match – seine Zeit gegen das Limit
  if (f.task) {
    const heroP = String(run.hero.profile_id);
    const me = rows.find((x) => {
      const pr = Array.isArray(x.players) ? x.players[0] : x.players;
      return String(pr?.profile_id ?? "") === heroP;
    });
    const timeMs = me?.time_ms != null && me.time_ms !== "" ? Number(me.time_ms) : null;
    if (timeMs == null && !gaveUp) return { ok: false, error: "Noch keine Zeit eingetragen", status: 409 };
    const res = resolveFight(run.map.data, run.state, { won: false, heroScore: null, enemyScore: null, timeMs, gaveUp });
    if (!res.ok) return { ok: false, error: res.error, status: 409 };
    if (res.xp) await addHeroXp(sb, run.hero.id, res.xp);
    await closeSoloMatch(sb, f.matchId);
    const last = res.state.log[res.state.log.length - 1];
    return { ok: true, state: res.state, message: last ? `${last.icon} ${last.text}` : undefined, xp: res.xp };
  }
  if (gaveUp) return { ok: false, error: "Aufgeben gibt es nur bei Time-Attack", status: 400 };
  // 👥🎯 Score-Ziel in der Gruppe: jeder gegen sein eigenes Ziel
  if (f.challenge?.kind === "score" && f.mates?.length) {
    const ids = [f.matchId, ...f.mates.map((m) => m.matchId)];
    const { data: all, error: aErr } = await sb.from("match_players").select("match_id, score, players(profile_id)").in("match_id", ids);
    if (aErr) return { ok: false, error: aErr.message, status: 500 };
    const allRows = (all ?? []) as { match_id: string; score: number | string | null; players: { profile_id?: string | null } | { profile_id?: string | null }[] | null }[];
    const scoreFor = (matchId: string, profileId: string): number | null => {
      const x = allRows.find((r) => {
        const p = Array.isArray(r.players) ? r.players[0] : r.players;
        return String(r.match_id) === String(matchId) && String(p?.profile_id ?? "") === String(profileId);
      });
      return x?.score != null && x.score !== "" ? Number(x.score) : null;
    };
    const results = [
      { heroId: null, name: run.hero.name, score: scoreFor(f.matchId, String(run.hero.profile_id)), target: f.challenge.target ?? 0 },
      ...f.mates.map((m) => ({ heroId: m.heroId, name: m.name, score: scoreFor(m.matchId, m.profileId), target: m.target ?? 0 })),
    ];
    const res = resolveGroupScoreChallenge(run.map.data, run.state, results);
    if (!res.ok) return { ok: false, error: res.error, status: 409 };
    if (res.xp) {
      await addHeroXp(sb, run.hero.id, res.xp);
      for (const m of f.mates) await addHeroXp(sb, m.heroId, res.xp);
    }
    for (const id of ids) await closeSoloMatch(sb, id);
    const last = res.state.log[res.state.log.length - 1];
    return { ok: true, state: res.state, message: last ? `${last.icon} ${last.text}` : undefined, xp: res.xp };
  }
  // 🎸 Score-Ziel: nur der Held im Match
  if (f.challenge?.kind === "score") {
    const heroP = String(run.hero.profile_id);
    const me = rows.find((x) => {
      const pr = Array.isArray(x.players) ? x.players[0] : x.players;
      return String(pr?.profile_id ?? "") === heroP;
    });
    const sc = me?.score != null && me.score !== "" ? Number(me.score) : null;
    if (sc == null) return { ok: false, error: "Noch kein Score eingetragen", status: 409 };
    const res = resolveFight(run.map.data, run.state, { won: false, heroScore: sc, enemyScore: null });
    if (!res.ok) return { ok: false, error: res.error, status: 409 };
    if (res.xp) await addHeroXp(sb, run.hero.id, res.xp);
    await closeSoloMatch(sb, f.matchId);
    const last = res.state.log[res.state.log.length - 1];
    return { ok: true, state: res.state, message: last ? `${last.icon} ${last.text}` : undefined, xp: res.xp };
  }
  // 👥 Gruppenkampf: alle Matches der Runde (Anführer + Mitspieler) – erst verbuchen, wenn alle Scores da sind
  if (f.mates?.length) {
    const ids = [f.matchId, ...f.mates.map((m) => m.matchId)];
    const { data: all, error: aErr } = await sb.from("match_players").select("match_id, player_id, score, players(profile_id)").in("match_id", ids);
    if (aErr) return { ok: false, error: aErr.message, status: 500 };
    const allRows = (all ?? []) as { match_id: string; player_id: string; score: number | string | null; players: { profile_id?: string | null } | { profile_id?: string | null }[] | null }[];
    const sc = (x: { score: number | string | null }) => (x.score != null && x.score !== "" ? Number(x.score) : null);
    const pr = (x: (typeof allRows)[number]) => {
      const p = Array.isArray(x.players) ? x.players[0] : x.players;
      return p?.profile_id ? String(p.profile_id) : null;
    };
    const resultFor = (matchId: string, profileId: string, heroId: string | null, name: string): GroupHeroResult => {
      const list = allRows.filter((x) => String(x.match_id) === String(matchId));
      const me = list.find((x) => pr(x) === String(profileId));
      const foes = list.filter((x) => x !== me);
      const fs = foes.map(sc);
      return { heroId, name, heroScore: me ? sc(me) : null, enemyScore: fs.length && fs.every((v) => v != null) ? Math.max(...(fs as number[])) : null };
    };
    const results = [
      resultFor(f.matchId, String(run.hero.profile_id), null, run.hero.name),
      ...f.mates.map((m) => resultFor(m.matchId, m.profileId, m.heroId, m.name)),
    ];
    const res = resolveGroupFight(run.map.data, run.state, results);
    if (!res.ok) return { ok: false, error: res.error, status: 409 };
    if (res.xp) {
      await addHeroXp(sb, run.hero.id, res.xp);
      for (const m of f.mates) await addHeroXp(sb, m.heroId, res.xp);
    }
    const last = res.state.log[res.state.log.length - 1];
    return { ok: true, state: res.state, message: last ? `${last.icon} ${last.text}` : undefined, xp: res.xp };
  }
  const profOf = (x: (typeof rows)[number]) => {
    const p = Array.isArray(x.players) ? x.players[0] : x.players;
    return p?.profile_id ? String(p.profile_id) : null;
  };
  const heroProfile = String(run.hero.profile_id);
  const mine = rows.find((x) => heroProfile && profOf(x) === heroProfile);
  const others = rows.filter((x) => x !== mine);
  const bot = others[0];
  if (!mine || !bot) return { ok: false, error: "Match unvollständig", status: 400 };
  const v = (x: (typeof rows)[number]) => ({
    position: x.position ?? null,
    score: x.score != null && x.score !== "" ? Number(x.score) : null,
  });
  let won: boolean | null;
  if (others.length > 1) {
    // ⚔️ gleichzeitig: erst verbuchen, wenn alle ein Ergebnis haben; gewonnen = vor allen
    if (![mine, ...others].every((x) => v(x).score != null || v(x).position != null)) won = null;
    else if ([mine, ...others].every((x) => v(x).score != null)) won = others.every((o) => (v(mine).score as number) > (v(o).score as number));
    else won = v(mine).position === 1;
  } else won = arcadeDuelWon(v(mine), v(bot));
  if (won == null) return { ok: false, error: "Der Kampf hat noch kein Ergebnis", status: 409 };
  const res = resolveFight(run.map.data, run.state, {
    won,
    heroScore: v(mine).score,
    enemyScore: v(bot).score,
    enemyScores: others.map((o) => v(o).score),
  });
  if (!res.ok) return { ok: false, error: res.error, status: 409 };
  if (res.xp) await addHeroXp(sb, run.hero.id, res.xp);
  const last = res.state.log[res.state.log.length - 1];
  return { ok: true, state: res.state, message: last ? `${last.icon} ${last.text}` : undefined, xp: res.xp };
}

/** 🎲 Glückstrank: Flipper des laufenden Kampfs neu auslosen (nur solange noch kein Score eingetragen ist) */
async function rerollMachine(sb: Sb, run: AdvRun): Promise<Res> {
  const st = run.state;
  const f = st.fight;
  if (!f) return { ok: false, error: "Kein laufender Kampf", status: 400 };
  if (!(f.potions ?? []).includes("glueckstrank")) return { ok: false, error: "Dafür brauchst du einen bereitgelegten 🎲 Glückstrank", status: 400 };
  if (f.rerolled) return { ok: false, error: "Der Glückstrank ist schon verbraucht", status: 400 };
  const { data: mps, error: mpErr } = await sb.from("match_players").select("score, position").eq("match_id", f.matchId);
  if (mpErr) return { ok: false, error: mpErr.message, status: 500 };
  if ((mps ?? []).some((x: { score: unknown; position: unknown }) => x.score != null || x.position != null)) {
    return { ok: false, error: "Es ist schon ein Ergebnis eingetragen – neu auslosen geht nur vorher", status: 409 };
  }
  const { data: m, error: mErr } = await sb.from("matches").select("id, machine_id, rounds(tournament_id)").eq("id", f.matchId).maybeSingle();
  if (mErr || !m) return { ok: false, error: mErr?.message ?? "Match nicht gefunden", status: 500 };
  const roundRel = (m as { rounds?: { tournament_id?: string } | { tournament_id?: string }[] | null }).rounds;
  const tid = String((Array.isArray(roundRel) ? roundRel[0] : roundRel)?.tournament_id ?? "");
  const { data: machines } = await sb.from("machines").select("id, name, active").eq("tournament_id", tid);
  const active = ((machines ?? []) as { id: string; name: string | null; active: boolean | null }[]).filter((x) => x.active !== false);
  const tagsByName = new Map<string, string[]>();
  if (run.locationId) {
    const { data: lm, error: lmErr } = await sb.from("location_machines").select("name, tags").eq("location_id", run.locationId);
    if (!lmErr) for (const x of (lm ?? []) as { name: string | null; tags?: unknown }[]) tagsByName.set(String(x.name ?? "").trim().toLowerCase(), normalizeMachineTags(x.tags));
  }
  const curId = String((m as { machine_id: string | null }).machine_id ?? "");
  const others = active
    .filter((x) => String(x.id) !== curId)
    .map((x) => ({ id: String(x.id), name: x.name, tags: tagsByName.get(String(x.name ?? "").trim().toLowerCase()) ?? [] }));
  if (!others.length) return { ok: false, error: "Es gibt keinen anderen Flipper", status: 400 };
  const place = placeById(run.map.data, f.placeId);
  const pick = pickMachine(others, place ?? { wishMachine: null, wishTags: [] }, null);
  if (!pick.machine) return { ok: false, error: "Kein Flipper gefunden", status: 400 };
  const { error: upErr } = await sb.from("matches").update({ machine_id: pick.machine.id }).eq("id", f.matchId);
  if (upErr) return { ok: false, error: `Flipper wechseln fehlgeschlagen: ${upErr.message}`, status: 500 };
  const msg = `🎲 Glückstrank: neuer Flipper ${pick.machine.name ?? "?"}`;
  const next: AdvState = {
    ...st,
    fight: { ...f, machineName: pick.machine.name, fallback: pick.fallback, rerolled: true },
    log: [...st.log, { at: new Date().toISOString(), icon: "🎲", text: msg.slice(3) }].slice(-40),
  };
  return { ok: true, state: next, message: msg };
}

/** ⏱️ Time-Attack-Kampf: eigenes Timeplay-Turnier, Flipper mit Aufgaben (Wunsch/Tags), Aufgabe + Zeitlimit,
 *  nur der Held im Match. status 404 = kein Flipper mit Aufgaben (→ die Route nimmt dann Matchplay). */
async function createTimeFight(sb: Sb, run: AdvRun, onPath: boolean, place: AdvPlace, challengeNpc: string | null = null): Promise<Res> {
  const map = run.map.data;
  const st = run.state;
  if (!run.locationId) return { ok: false, error: "Das Abenteuer hat keine Location", status: 400 };
  // Flipper der Location mit aktiven Aufgaben
  const { data: lms, error: lmErr } = await sb.from("location_machines").select("id, name, tags").eq("location_id", run.locationId);
  if (lmErr) return { ok: false, error: lmErr.message, status: 500 };
  const lmList = (lms ?? []) as { id: string; name: string | null; tags?: unknown }[];
  const { data: tasks, error: tkErr } = lmList.length
    ? await sb
        .from("machine_tasks")
        .select("id, title, difficulty, active, location_machine_id")
        .in("location_machine_id", lmList.map((x) => x.id))
    : { data: [], error: null };
  if (tkErr) return { ok: false, error: tkErr.message, status: 500 };
  const activeTasks = ((tasks ?? []) as { id: string; title: string | null; difficulty: string | null; active: boolean | null; location_machine_id: string }[]).filter(
    (t) => t.active !== false
  );
  const tasksByName = new Map<string, typeof activeTasks>();
  for (const lm of lmList) {
    const list = activeTasks.filter((t) => String(t.location_machine_id) === String(lm.id));
    if (list.length) tasksByName.set(String(lm.name ?? "").trim().toLowerCase(), list);
  }
  if (!tasksByName.size) return { ok: false, error: "Keine Timeplay-Aufgaben", status: 404 };

  const ens = await ensureStyleTournament(sb, run, "timeplay", null);
  if (!ens.t) return { ok: false, error: ens.error ?? "Turnier fehlt", status: 500 };
  const tid = ens.t.id;
  const { data: players, error: plErr } = await sb.from("players").select("id, profile_id").eq("tournament_id", tid);
  if (plErr) return { ok: false, error: plErr.message, status: 500 };
  const me = (players ?? []).find((p: { profile_id: string | null }) => String(p.profile_id) === String(run.hero.profile_id)) as { id: string } | undefined;
  if (!me) return { ok: false, error: "Der Held fehlt im Turnier", status: 400 };

  const { data: machines, error: mcErr } = await sb.from("machines").select("id, name, active").eq("tournament_id", tid);
  if (mcErr) return { ok: false, error: mcErr.message, status: 500 };
  const tagsByName = new Map(lmList.map((x) => [String(x.name ?? "").trim().toLowerCase(), normalizeMachineTags(x.tags)]));
  const candidates = ((machines ?? []) as { id: string; name: string | null; active: boolean | null }[])
    .filter((m) => m.active !== false && tasksByName.has(String(m.name ?? "").trim().toLowerCase()))
    .map((m) => ({ id: String(m.id), name: m.name, tags: tagsByName.get(String(m.name ?? "").trim().toLowerCase()) ?? [] }));
  if (!candidates.length) return { ok: false, error: "Keine Timeplay-Aufgaben", status: 404 };
  const pick = pickMachine(candidates, place, null);
  if (!pick.machine) return { ok: false, error: "Kein Flipper gefunden", status: 404 };
  const mTasks = tasksByName.get(String(pick.machine.name ?? "").trim().toLowerCase()) ?? [];
  const task = mTasks[Math.floor(Math.random() * mTasks.length)];

  // 📏 gelernt: ab 5 echten Zeiten zu dieser Aufgabe → Ø + 20 %
  const learnedAvg = async (taskId: string): Promise<number | null> => {
    const { data: tm } = await sb.from("matches").select("id").eq("task_id", taskId).limit(500);
    const tmIds = ((tm ?? []) as { id: string }[]).map((x) => String(x.id));
    if (!tmIds.length) return null;
    const { data: times } = await sb.from("match_players").select("time_ms").in("match_id", tmIds.slice(0, 200)).not("time_ms", "is", null);
    const vals = ((times ?? []) as { time_ms: number | string }[]).map((x) => Number(x.time_ms)).filter((x) => Number.isFinite(x) && x > 0);
    return vals.length >= 5 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  };
  const avgMs = await learnedAvg(String(task.id));
  const base = baseTimeLimit(String(task.difficulty ?? "medium"), avgMs, onPath ? 100 : place.timeTight, st.difficulty);

  const { data: rounds } = await sb.from("rounds").select("number").eq("tournament_id", tid);
  const nextNumber = Math.max(0, ...((rounds ?? []) as { number: number | null }[]).map((x) => x.number ?? 0)) + 1;
  const { data: round, error: nrErr } = await sb
    .from("rounds")
    .insert({ tournament_id: tid, format: "timeplay", number: nextNumber, status: "open", elo_enabled: false })
    .select("id")
    .single();
  if (nrErr || !round) return { ok: false, error: `Runde anlegen fehlgeschlagen: ${nrErr?.message ?? "?"}`, status: 500 };
  const { data: match, error: nmErr } = await sb
    .from("matches")
    .insert({ round_id: (round as { id: string }).id, machine_id: pick.machine.id, status: "open", game_number: 1, task_id: task.id })
    .select("id")
    .single();
  if (nmErr || !match) return { ok: false, error: `Match anlegen fehlgeschlagen: ${nmErr?.message ?? "?"}`, status: 500 };
  const { error: mpErr } = await sb
    .from("match_players")
    .insert({ match_id: (match as { id: string }).id, player_id: me.id, position: null, start_position: 1 });
  if (mpErr) return { ok: false, error: `Spieler ins Match setzen fehlgeschlagen: ${mpErr.message}`, status: 500 };

  // 👥 Gruppe (13c): jeder Mitspieler eigener Flipper + eigene Aufgabe + eigenes Limit, in derselben Runde
  const mates: AdvFightMate[] = [];
  if (run.companions.length) {
    const used = new Set<string>([String(pick.machine.id)]);
    for (const c of run.companions) {
      let cp = (players ?? []).find((p: { profile_id: string | null }) => String(p.profile_id) === String(c.profile_id)) as { id: string } | undefined;
      if (!cp) {
        const { data: np, error: npErr } = await sb.from("players").insert({ tournament_id: tid, name: c.name, profile_id: c.profile_id }).select("id").single();
        if (npErr || !np) return { ok: false, error: `Mitspieler hinzufügen fehlgeschlagen: ${npErr?.message ?? "?"}`, status: 500 };
        cp = np as { id: string };
      }
      const free = candidates.filter((x) => !used.has(x.id));
      const pk = free.length ? pickMachine(free, place, null) : pick;
      const mach = pk.machine ?? pick.machine;
      used.add(String(mach.id));
      const cTasks = tasksByName.get(String(mach.name ?? "").trim().toLowerCase()) ?? mTasks;
      const cTask = cTasks[Math.floor(Math.random() * cTasks.length)];
      const cBase = baseTimeLimit(String(cTask.difficulty ?? "medium"), await learnedAvg(String(cTask.id)), onPath ? 100 : place.timeTight, st.difficulty);
      const { data: mm, error: mmErr } = await sb
        .from("matches")
        .insert({ round_id: (round as { id: string }).id, machine_id: mach.id, status: "open", game_number: 1, task_id: cTask.id })
        .select("id")
        .single();
      if (mmErr || !mm) return { ok: false, error: `Match für ${c.name} anlegen fehlgeschlagen: ${mmErr?.message ?? "?"}`, status: 500 };
      const { error: mpErr2 } = await sb.from("match_players").insert({ match_id: (mm as { id: string }).id, player_id: cp.id, position: null, start_position: 1 });
      if (mpErr2) return { ok: false, error: `${c.name} ins Match setzen fehlgeschlagen: ${mpErr2.message}`, status: 500 };
      mates.push({
        heroId: String(c.id),
        name: c.name,
        profileId: String(c.profile_id),
        matchId: String((mm as { id: string }).id),
        machineName: mach.name,
        task: {
          id: String(cTask.id),
          title: String(cTask.title ?? "Aufgabe"),
          difficulty: String(cTask.difficulty ?? "medium"),
          baseLimitSec: cBase.sec,
          limitSec: cBase.sec,
          learned: cBase.learned,
        },
      });
    }
  }

  const fightInfo = {
    ...(mates.length ? { mates } : {}),
    code: ens.t.code,
    style: "timeplay" as const,
    matchId: String((match as { id: string }).id),
    roundNumber: nextNumber,
    machineName: pick.machine.name,
    fallback: pick.fallback,
    machineTags: pick.machine.tags,
    botPlayerId: null,
    task: {
      id: String(task.id),
      title: String(task.title ?? "Aufgabe"),
      difficulty: String(task.difficulty ?? "medium"),
      baseLimitSec: base.sec,
      limitSec: base.sec,
      learned: base.learned,
    },
  };
  const res = challengeNpc
    ? startChallengeFight(st, place.id, challengeNpc, fightInfo)
    : onPath
      ? startPathFight(st, fightInfo)
      : startFight(map, st, fightInfo);
  if (!res.ok) return { ok: false, error: res.error, status: 400 };
  // ⏱️ Boni (Ausrüstung, Tränke, Zauber, Fähigkeiten, Gegner) aufs Limit rechnen
  const f = res.state.fight;
  if (f?.task) {
    const foe = f.pathEnemy ?? (enemiesOf(place, res.state.world)[f.enemyIndex] ?? null);
    const modsFor = (skills: string[]) =>
      fightMods(res.state.world, f.potions ?? [], f.spell ?? null, !!f.spellBlocked, f.spellsCast ?? [], skills, foe, !f.pathEnemy && !f.roomId && !!place.final);
    const mods = modsFor(run.hero.skills ?? st.heroSkills ?? []);
    f.task.limitSec = boostedTimeLimit(base.sec, mods);
    // 👥 Gruppe: alle Limits um den Gruppen-Zuschlag knapper, Mitspieler mit denselben Boni
    if (f.mates?.length) {
      const g = 1 + groupPctOf(map) / 100;
      f.task.limitSec = Math.max(20, Math.round(f.task.limitSec / g));
      for (const m of f.mates) {
        const cs = run.companions.find((c) => String(c.id) === String(m.heroId))?.skills ?? [];
        if (m.task) m.task.limitSec = Math.max(20, Math.round(boostedTimeLimit(m.task.baseLimitSec, modsFor(cs)) / g));
      }
    }
  }
  return { ok: true, state: res.state };
}

/** 🎸 Herausforderung annehmen: Score-Ziel (nur der Held, Ziel = eigener Ø + x %), Aufgabe (Time-Attack) oder Duell */
async function createChallenge(sb: Sb, run: AdvRun, bet: boolean): Promise<Res> {
  const map = run.map.data;
  const st = run.state;
  if (st.fight) return { ok: false, error: "Es läuft schon ein Kampf", status: 409 };
  const place = placeById(map, st.world.place);
  const c = place?.challenge;
  if (!place || !c) return { ok: false, error: "Hier gibt es keine Herausforderung", status: 400 };
  if (!challengeOpen(place, st.world)) return { ok: false, error: "Diese Herausforderung hast du schon gemacht", status: 400 };
  const stake = bet ? c.stake : 0;
  if (stake > st.world.gold) return { ok: false, error: `Zu wenig Gold für den Einsatz (${stake})`, status: 400 };

  if (c.kind === "duel") {
    const res = await createFight(sb, run, false, true);
    if (!res.ok) return res;
    return { ok: true, state: attachChallenge(res.state, place.id, "duel", null, stake) };
  }
  if (c.kind === "task") {
    const res = await createTimeFight(sb, run, false, place, c.npc);
    if (!res.ok) return res.status === 404 ? { ok: false, error: "An keinem passenden Flipper gibt es Timeplay-Aufgaben", status: 400 } : res;
    return { ok: true, state: attachChallenge(res.state, place.id, "task", null, stake) };
  }

  // 🎯 Score-Ziel
  const ens = await ensureStyleTournament(sb, run, "matchplay", null);
  if (!ens.t) return { ok: false, error: ens.error ?? "Turnier fehlt", status: 500 };
  const tid = ens.t.id;
  const { data: players } = await sb.from("players").select("id, profile_id").eq("tournament_id", tid);
  const me = (players ?? []).find((p: { profile_id: string | null }) => String(p.profile_id) === String(run.hero.profile_id)) as { id: string } | undefined;
  if (!me) return { ok: false, error: "Der Held fehlt im Turnier", status: 400 };
  const { data: machines } = await sb.from("machines").select("id, name, active").eq("tournament_id", tid);
  const active = ((machines ?? []) as { id: string; name: string | null; active: boolean | null }[]).filter((m) => m.active !== false);
  if (!active.length) return { ok: false, error: "Keine aktiven Flipper", status: 400 };
  const tagsByName = new Map<string, string[]>();
  if (run.locationId) {
    const { data: lm } = await sb.from("location_machines").select("name, tags").eq("location_id", run.locationId);
    for (const x of (lm ?? []) as { name: string | null; tags?: unknown }[]) tagsByName.set(String(x.name ?? "").trim().toLowerCase(), normalizeMachineTags(x.tags));
  }
  const pick = pickMachine(
    active.map((m) => ({ id: String(m.id), name: m.name, tags: tagsByName.get(String(m.name ?? "").trim().toLowerCase()) ?? [] })),
    place,
    null
  );
  if (!pick.machine) return { ok: false, error: "Kein Flipper gefunden", status: 400 };
  const avg = await heroAvgAt(sb, String(run.hero.profile_id), run.locationId, String(pick.machine.name ?? ""));
  const target = avg ? Math.round(avg * (1 + c.scorePct / 100)) : challengeFallback(c, pick.machine.name);

  const { data: rounds } = await sb.from("rounds").select("number").eq("tournament_id", tid);
  const nextNumber = Math.max(0, ...((rounds ?? []) as { number: number | null }[]).map((x) => x.number ?? 0)) + 1;
  const { data: round, error: nrErr } = await sb
    .from("rounds")
    .insert({ tournament_id: tid, format: "matchplay", number: nextNumber, status: "open", elo_enabled: false })
    .select("id")
    .single();
  if (nrErr || !round) return { ok: false, error: `Runde anlegen fehlgeschlagen: ${nrErr?.message ?? "?"}`, status: 500 };
  const { data: match, error: nmErr } = await sb
    .from("matches")
    .insert({ round_id: (round as { id: string }).id, machine_id: pick.machine.id, status: "open", game_number: 1 })
    .select("id")
    .single();
  if (nmErr || !match) return { ok: false, error: `Match anlegen fehlgeschlagen: ${nmErr?.message ?? "?"}`, status: 500 };
  const { error: mpErr } = await sb
    .from("match_players")
    .insert({ match_id: (match as { id: string }).id, player_id: me.id, position: null, start_position: 1 });
  if (mpErr) return { ok: false, error: mpErr.message, status: 500 };
  // 👥 Gruppe: jeder Held eigener Flipper + eigenes Ziel (eigener Ø + Aufschlag)
  const mates: AdvFightMate[] = [];
  if (run.companions.length) {
    const used = new Set<string>([String(pick.machine.id)]);
    const all = active.map((m) => ({ id: String(m.id), name: m.name, tags: tagsByName.get(String(m.name ?? "").trim().toLowerCase()) ?? [] }));
    for (const cmp of run.companions) {
      let cp = (players ?? []).find((p: { profile_id: string | null }) => String(p.profile_id) === String(cmp.profile_id)) as { id: string } | undefined;
      if (!cp) {
        const { data: np, error: npErr } = await sb.from("players").insert({ tournament_id: tid, name: cmp.name, profile_id: cmp.profile_id }).select("id").single();
        if (npErr || !np) return { ok: false, error: `Mitspieler hinzufügen fehlgeschlagen: ${npErr?.message ?? "?"}`, status: 500 };
        cp = np as { id: string };
      }
      const free = all.filter((x) => !used.has(x.id));
      const pk = free.length ? pickMachine(free, place, null) : pick;
      const mach = pk.machine ?? pick.machine;
      used.add(String(mach.id));
      const cAvg = await heroAvgAt(sb, String(cmp.profile_id), run.locationId, String(mach.name ?? ""));
      const cTarget = cAvg ? Math.round(cAvg * (1 + c.scorePct / 100)) : challengeFallback(c, mach.name);
      const { data: mm, error: mmErr } = await sb
        .from("matches")
        .insert({ round_id: (round as { id: string }).id, machine_id: mach.id, status: "open", game_number: 1 })
        .select("id")
        .single();
      if (mmErr || !mm) return { ok: false, error: `Match für ${cmp.name} anlegen fehlgeschlagen: ${mmErr?.message ?? "?"}`, status: 500 };
      const { error: mpErr2 } = await sb.from("match_players").insert({ match_id: (mm as { id: string }).id, player_id: cp.id, position: null, start_position: 1 });
      if (mpErr2) return { ok: false, error: mpErr2.message, status: 500 };
      mates.push({
        heroId: String(cmp.id),
        name: cmp.name,
        profileId: String(cmp.profile_id),
        matchId: String((mm as { id: string }).id),
        machineName: mach.name,
        target: cTarget,
        avg: cAvg ?? null,
        pct: cAvg ? c.scorePct : null,
      });
    }
  }
  const res = startChallengeFight(st, place.id, c.npc, {
    code: ens.t.code,
    style: "matchplay",
    matchId: String((match as { id: string }).id),
    roundNumber: nextNumber,
    machineName: pick.machine.name,
    fallback: pick.fallback,
    machineTags: pick.machine.tags,
    botPlayerId: null,
    ...(mates.length ? { mates } : {}),
  });
  if (!res.ok) return { ok: false, error: res.error, status: 400 };
  const fmt = (n: number) => Math.round(n).toLocaleString("de-DE");
  return {
    ok: true,
    state: attachChallenge(res.state, place.id, "score", target, stake, { avg: avg ?? null, pct: avg ? c.scorePct : null }),
    message: `🎯 Ziel: ${fmt(target)}${avg ? ` (dein Ø hier ${fmt(avg)} + ${c.scorePct} %)` : " (noch kein Ø an diesem Flipper)"}`,
  };
}

/** Ø des Helden an einem Flipper (Name) dieser Location – Turniere ohne Timeplay/DYP, ab 3 Scores */
async function heroAvgAt(sb: Sb, profileId: string, locationId: string | null, machineName: string): Promise<number | null> {
  if (!locationId || !machineName) return null;
  const { data: pl } = await sb.from("players").select("id, tournament_id").eq("profile_id", profileId);
  const players = (pl ?? []) as { id: string; tournament_id: string }[];
  if (!players.length) return null;
  const { data: ts } = await sb
    .from("tournaments")
    .select("id, format")
    .eq("location_id", locationId)
    .in("id", Array.from(new Set(players.map((p) => p.tournament_id))).slice(0, 300));
  const okT = new Set(((ts ?? []) as { id: string; format: string | null }[]).filter((t) => !["timeplay", "dyp", "dyp_round_robin"].includes(String(t.format))).map((t) => String(t.id)));
  if (!okT.size) return null;
  const { data: ms } = await sb.from("machines").select("id, name").in("tournament_id", Array.from(okT));
  const mIds = ((ms ?? []) as { id: string; name: string | null }[])
    .filter((m) => String(m.name ?? "").trim().toLowerCase() === machineName.trim().toLowerCase())
    .map((m) => String(m.id));
  if (!mIds.length) return null;
  const { data: mt } = await sb.from("matches").select("id").in("machine_id", mIds);
  const matchIds = ((mt ?? []) as { id: string }[]).map((x) => String(x.id));
  if (!matchIds.length) return null;
  const myIds = players.filter((p) => okT.has(String(p.tournament_id))).map((p) => String(p.id));
  const { data: mp } = await sb.from("match_players").select("score").in("match_id", matchIds.slice(0, 300)).in("player_id", myIds).not("score", "is", null);
  const vals = ((mp ?? []) as { score: number | string }[]).map((x) => Number(x.score)).filter((x) => Number.isFinite(x) && x > 0);
  return vals.length >= 3 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}
