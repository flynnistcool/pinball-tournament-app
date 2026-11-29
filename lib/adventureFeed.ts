// 📣 Live-Ticker im Abenteuer.
// - Im Abenteuer spielt ein Mensch gegen Bots → die meisten Turnier-Meldungen (Shortnews, Überraschungssieg,
//   knappes Match, Titelverteidiger, Runden, Turnierende, Premiere …) passen nicht und werden weggelassen.
//   Erlaubt bleiben nur ADVENTURE_FEED_KINDS (geprüft beim Eintragen: /api/feed/add + /api/public/feed/sync).
// - Abenteuer-Meldungen (Art "adventure") = der 📖 Erzähler: JEDER neue Tagebuch-Eintrag einer Aktion, ausgeschmückt
//   (lib/adventureNarrator.ts), in ALLE Turniere des Abenteuers (je Spielweise eins) – iPad, Handy und TV lesen mit.

import type { supabaseAdmin } from "@/lib/supabaseServer";
import type { FeedItemInput } from "@/lib/feed";
import { placeById, type AdvMapData, type AdvState } from "@/lib/adventure";
import { narrate, narrateLevelUp } from "@/lib/adventureNarrator";

type Sb = ReturnType<typeof supabaseAdmin>;

/** Arten, die im Abenteuer in den Ticker dürfen */
export const ADVENTURE_FEED_KINDS: ReadonlySet<string> = new Set([
  "adventure", // 🗺️ Abenteuer-Meldungen
  "record", // 🏆 Allzeit-Highscore
  "month", // 🥇 30-Tage-Highscore
  "personal", // 💪 persönlicher Highscore
  "scoreForm", // 📊 Score im Vergleich zum eigenen Schnitt
  "botRating", // 🤖 Bot: 🤩 Sahnetag / 😖 rabenschwarzer Tag
]);

export function adventureFeedAllowed(kind: string): boolean {
  return ADVENTURE_FEED_KINDS.has(kind);
}

/** Gehört das Turnier zu einem Abenteuer? (Spalte fehlt → nein) */
export async function isAdventureTournament(sb: Sb, tournamentId: string): Promise<boolean> {
  const { data, error } = await sb.from("tournaments").select("adventure_run_id").eq("id", tournamentId).maybeSingle();
  if (error) return false;
  return !!(data as { adventure_run_id?: string | null } | null)?.adventure_run_id;
}

function shortHash(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** 🎬 Einblendung einer Abenteuer-Meldung (FeedPopups): groß in der Mitte, klein unten links oder keine */
export type AdvPopup = "big" | "small" | null;

/** Welche Einblendung bekommt ein Tagebuch-Eintrag? (Nutzer 2026-11-29) */
export function adventurePopupOf(text: string, icon: string, opts: { newPlace: boolean; bossWin: boolean }): AdvPopup {
  if (/^Das Abenteuer beginnt /.test(text)) return "big";
  if (icon === "🎉" || / bezwungen – das Kapitel ist geschafft!$/.test(text)) return "big";
  if (/^Kapitel abgeschlossen\.$/.test(text)) return "big"; // 🏁
  if (/^Game Over/.test(text)) return "big";
  if (icon === "🏆" && opts.bossWin) return "big"; // 👑 Boss besiegt
  if (icon === "🏆" || icon === "💔") return "small"; // Sieg / Niederlage
  if (opts.newPlace) return "small"; // 🌲 neuer Ort
  if (/^Unterwegs nach .+: /.test(text)) return "small"; // Ereignis unterwegs
  if (icon === "🎸" && / geschafft! /.test(text)) return "small"; // Herausforderung geschafft
  if (icon === "📋" && /erfüllt|erledigt/.test(text)) return "small"; // Auftrag erfüllt
  return null; // Rasten, Einkaufen, Tränke, Zauber, Speichern … nur im Ticker
}

/** 📖 Neue Tagebuch-Einträge erzählt in den Ticker (Schritt 15: der Ticker ist der Erzähler – ALLE Einträge).
 *  Erster Besuch eines Orts → Überschrift "🗺️ Neuer Ort: …"; Stufenaufstieg kommt dazu. (reine Funktion) */
export function adventureFeedItems(
  map: AdvMapData,
  before: AdvState,
  after: AdvState,
  opts: { runId: string; heroName: string; levelBefore: number; levelAfter: number }
): FeedItemInput[] {
  const items: FeedItemInput[] = [];
  const hero = opts.heroName || "Held";
  const seen = new Set(before.log.map((e) => `${e.at}|${e.text}`));
  const known = new Set(before.world.visited);
  const newPlaceNames = new Set(
    after.world.visited.filter((id) => !known.has(id)).map((id) => placeById(map, id)?.name ?? "").filter(Boolean)
  );
  for (const e of after.log) {
    if (seen.has(`${e.at}|${e.text}`)) continue;
    const n = narrate(e, hero);
    // 🗺️ Ankunft an einem neuen Ort → als Entdeckung überschreiben
    const arrived = /^(?:Mit dem Fluchttrank entkommen – )?(.+) erreicht\.$/.exec(e.text)?.[1];
    const title = arrived && newPlaceNames.has(arrived) ? `Neuer Ort: ${arrived}` : n.title || "Abenteuer";
    items.push({
      key: `adv:${opts.runId}:${e.at}:${shortHash(e.text)}`,
      kind: "adventure",
      icon: e.icon, // gleiches Icon wie in "📖 Ganze Geschichte" (z. B. 🌲 des Orts)
      title,
      body: n.story,
      data: {
        player: hero,
        big: n.big || title.startsWith("Neuer Ort"),
        popup: adventurePopupOf(e.text, e.icon, {
          newPlace: !!(arrived && newPlaceNames.has(arrived)),
          // 👑 Sieg an einem Boss-Ort (nicht unterwegs)
          bossWin: e.icon === "🏆" && !/^Unterwegs/.test(e.text) && placeById(map, after.world.place)?.type === "boss",
        }),
      },
    });
  }
  // ⭐ Stufenaufstieg
  if (opts.levelAfter > opts.levelBefore) {
    const n = narrateLevelUp(hero, opts.levelAfter, `${opts.runId}:${opts.levelAfter}`);
    items.push({
      key: `adv:${opts.runId}:stufe:${opts.levelAfter}:${after.step}`,
      kind: "adventure",
      icon: "⭐",
      title: n.title,
      body: n.story,
      data: { player: hero, big: true, popup: "big" },
    });
  }
  return items;
}

/** Abenteuer-Meldungen in alle Turniere des Abenteuers schreiben. Ticker ist nur Zusatz → Fehler werden geschluckt. */
export async function postAdventureFeed(sb: Sb, runId: string, items: FeedItemInput[]): Promise<void> {
  if (!items.length) return;
  try {
    const { data: ts } = await sb.from("tournaments").select("id").eq("adventure_run_id", runId);
    // ⏱️ eigene Zeit je Meldung (+1 ms): eine Aktion erzeugt oft mehrere Meldungen in derselben Sekunde –
    // mit gleicher Zeit wäre die Reihenfolge in den kopierten Turnieren zufällig.
    const base = Date.now();
    const rows = ((ts ?? []) as { id: string }[]).flatMap((t) =>
      items.map((it, i) => ({
        tournament_id: t.id,
        created_at: new Date(base + i).toISOString(),
        event_key: it.key,
        kind: it.kind,
        icon: it.icon,
        title: it.title,
        body: it.body,
        player_ids: it.players ?? [],
        data: it.data ?? null,
      }))
    );
    for (let i = 0; i < rows.length; i += 40) {
      const chunk = rows.slice(i, i + 40);
      const { error } = await sb.from("tournament_feed").upsert(chunk, { onConflict: "tournament_id,event_key", ignoreDuplicates: true });
      if (error && /player_ids|data/i.test(error.message)) {
        await sb
          .from("tournament_feed")
          .upsert(
            chunk.map(({ player_ids: _p, data: _d, ...r }) => r),
            { onConflict: "tournament_id,event_key", ignoreDuplicates: true }
          );
      }
    }
  } catch {
    /* Ticker ist nur Zusatz */
  }
  await copyAdventureFeed(sb, runId); // 📖 alle Turniere des Abenteuers auf denselben Stand bringen
}

/** 📖 Ticker aller Turniere eines Abenteuers abgleichen: jedes Turnier bekommt die fehlenden Abenteuer-Meldungen
 *  (mit Original-Zeit) – auch Turniere, die erst später dazukamen oder vor dieser Regel entstanden sind.
 *  newTournamentId: nur dieses Turnier auffüllen. Ticker ist nur Zusatz → Fehler schlucken. */
export async function copyAdventureFeed(sb: Sb, runId: string, newTournamentId?: string): Promise<void> {
  try {
    const { data: ts } = await sb.from("tournaments").select("id").eq("adventure_run_id", runId);
    const ids = ((ts ?? []) as { id: string }[]).map((t) => String(t.id));
    if (ids.length < 2) return;
    const { data: rows } = await sb
      .from("tournament_feed")
      .select("id, tournament_id, event_key, kind, icon, title, body, created_at, player_ids, data")
      .in("tournament_id", ids)
      .eq("kind", "adventure")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }) // gleiche Zeit → Reihenfolge wie im Original
      .limit(1000);
    const list = (rows ?? []) as Record<string, unknown>[];
    const byKey = new Map<string, Record<string, unknown>>();
    const have = new Map<string, Set<string>>(ids.map((id) => [id, new Set<string>()]));
    for (const r of list) {
      const k = String(r.event_key);
      if (!byKey.has(k)) byKey.set(k, r);
      have.get(String(r.tournament_id))?.add(k);
    }
    const targets = newTournamentId ? [String(newTournamentId)] : ids;
    const missing: Record<string, unknown>[] = [];
    for (const tid of targets) {
      const got = have.get(tid) ?? new Set<string>();
      for (const [k, r] of byKey) {
        if (got.has(k)) continue;
        const { tournament_id: _t, id: _id, ...rest } = r;
        missing.push({ ...rest, tournament_id: tid });
      }
    }
    for (let i = 0; i < missing.length; i += 40) {
      await sb.from("tournament_feed").upsert(missing.slice(i, i + 40), { onConflict: "tournament_id,event_key", ignoreDuplicates: true });
    }
  } catch {
    /* Ticker ist nur Zusatz */
  }
}
