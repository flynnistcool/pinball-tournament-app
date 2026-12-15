// 📣 Finale-Meldungen in den Live-Ticker schreiben (nur Server, nach dem Speichern in app/api/final-stage/*).
// Texte: lib/finaleFeed.ts. Gleiche Kennung = gleiche Meldung → wird nur einmal gespeichert.
// Fehler werden geschluckt – der Ticker ist nur Zusatz und darf das Eintragen nie verhindern.

import { cleanFeedItem, type FeedItemInput } from "@/lib/feed";
import { finaleChampionItem, finaleGameItem, finaleStartItem, type FinaleGameRef } from "@/lib/finaleFeed";
import { finaleMachines, loadStage, stageView, type LoadedStage } from "@/lib/finalStageServer";
import { supabaseAdmin } from "@/lib/supabaseServer";

type Sb = ReturnType<typeof supabaseAdmin>;

export async function postFinaleFeed(
  sb: Sb,
  tournamentId: string,
  what: { start?: boolean; game?: FinaleGameRef },
  loadedIn?: LoadedStage | null
): Promise<void> {
  try {
    const loaded = loadedIn ?? (await loadStage(sb, tournamentId));
    if (!loaded) return;
    const view = stageView(loaded, await finaleMachines(sb, tournamentId, loaded));
    const items: FeedItemInput[] = [];
    if (what.start) items.push(finaleStartItem(view));
    if (what.game) {
      const it = finaleGameItem(view, what.game, String(Date.now()));
      if (it) items.push(it);
    }
    const champ = finaleChampionItem(view);
    if (champ && what.game) items.push(champ); // nur direkt nach einem Spiel (nicht beim Neuladen)
    const rows = items
      .map(cleanFeedItem)
      .filter((x): x is FeedItemInput => !!x)
      .map((it) => ({
        tournament_id: tournamentId,
        event_key: it.key,
        kind: it.kind,
        icon: it.icon,
        title: it.title,
        body: it.body,
        player_ids: it.players ?? [],
        data: it.data ?? null,
      }));
    if (!rows.length) return;
    let { error } = await sb.from("tournament_feed").upsert(rows, { onConflict: "tournament_id,event_key", ignoreDuplicates: true });
    if (error && /player_ids|data/i.test(error.message)) {
      ({ error } = await sb
        .from("tournament_feed")
        .upsert(
          rows.map(({ player_ids: _p, data: _d, ...r }) => r),
          { onConflict: "tournament_id,event_key", ignoreDuplicates: true }
        ));
    }
    if (error) console.error("[finale-feed]", error.message);
  } catch (e) {
    console.error("[finale-feed]", e);
  }
}
