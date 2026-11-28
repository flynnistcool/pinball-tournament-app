// 📣 Live-Ticker im Abenteuer.
// - Im Abenteuer spielt ein Mensch gegen Bots → die meisten Turnier-Meldungen (Shortnews, Überraschungssieg,
//   knappes Match, Titelverteidiger, Runden, Turnierende, Premiere …) passen nicht und werden weggelassen.
//   Erlaubt bleiben nur ADVENTURE_FEED_KINDS (geprüft beim Eintragen: /api/feed/add + /api/public/feed/sync).
// - Abenteuer-Meldungen (Art "adventure") entstehen aus neuen Tagebuch-Einträgen einer Aktion
//   und gehen in ALLE Turniere des Abenteuers (je Spielweise eins), damit der TV sie immer zeigt.

import type { supabaseAdmin } from "@/lib/supabaseServer";
import type { FeedItemInput } from "@/lib/feed";
import { placeById, type AdvMapData, type AdvState } from "@/lib/adventure";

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

/** Welche neuen Tagebuch-Einträge gehören in den Ticker? (reine Funktion) */
export function adventureFeedItems(
  map: AdvMapData,
  before: AdvState,
  after: AdvState,
  opts: { runId: string; heroName: string; levelBefore: number; levelAfter: number }
): FeedItemInput[] {
  const items: FeedItemInput[] = [];
  const hero = opts.heroName || "Held";
  const seen = new Set(before.log.map((e) => `${e.at}|${e.text}`));
  for (const e of after.log) {
    if (seen.has(`${e.at}|${e.text}`)) continue;
    let title: string | null = null;
    if (e.icon === "🏆") title = `${hero} siegt`;
    else if (e.icon === "💔") title = `${hero} verliert`;
    else if (e.icon === "💀" && /Game Over/.test(e.text)) title = `Game Over für ${hero}`;
    else if (e.icon === "🎉") title = "Kapitel geschafft!";
    else if (e.icon === "🎸" && /geschafft/.test(e.text)) title = "Herausforderung geschafft";
    else if (e.icon === "📋" && /erfüllt|erledigt/.test(e.text)) title = "Auftrag erfüllt";
    if (!title) continue;
    items.push({
      key: `adv:${opts.runId}:${e.at}:${shortHash(e.text)}`,
      kind: "adventure",
      icon: e.icon,
      title,
      body: e.text,
      data: { player: hero },
    });
  }
  // 🗺️ neu entdeckte Orte
  const known = new Set(before.world.visited);
  for (const id of after.world.visited) {
    if (known.has(id)) continue;
    const p = placeById(map, id);
    if (!p) continue;
    items.push({
      key: `adv:${opts.runId}:ort:${id}`,
      kind: "adventure",
      icon: "🗺️",
      title: "Neuer Ort entdeckt",
      body: `${hero} entdeckt ${p.icon ? p.icon + " " : ""}${p.name}.`,
      data: { player: hero },
    });
  }
  // ⭐ Stufenaufstieg
  if (opts.levelAfter > opts.levelBefore) {
    items.push({
      key: `adv:${opts.runId}:stufe:${opts.levelAfter}:${after.step}`,
      kind: "adventure",
      icon: "⭐",
      title: "Stufenaufstieg",
      body: `${hero} erreicht Stufe ${opts.levelAfter}!`,
      data: { player: hero },
    });
  }
  return items;
}

/** Abenteuer-Meldungen in alle Turniere des Abenteuers schreiben. Ticker ist nur Zusatz → Fehler werden geschluckt. */
export async function postAdventureFeed(sb: Sb, runId: string, items: FeedItemInput[]): Promise<void> {
  if (!items.length) return;
  try {
    const { data: ts } = await sb.from("tournaments").select("id").eq("adventure_run_id", runId);
    const rows = ((ts ?? []) as { id: string }[]).flatMap((t) =>
      items.map((it) => ({
        tournament_id: t.id,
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
}
