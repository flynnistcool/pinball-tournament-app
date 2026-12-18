// 👋 „Willkommen zurück“ im Ticker (nur Server) – angestoßen von der Server-Ticker-Nachrechnung (/api/public/feed/sync).
// Regel wie die XP (lib/xpRules welcomeBackEvents: mind. 60 Tage UND 6 verpasste Turniere an dieser Location).
// ⚠️ Die Meldung ist NUR Anzeige – die +20 XP kommen aus den Turnierdaten (XP_FEED enthält welcomeBack absichtlich nicht).
// Sparsam: je Server-Instanz nur neu rechnen, wenn sich die Spielerliste des Turniers ändert.

import type { supabaseAdmin } from "@/lib/supabaseServer";
import { isExcludedProfile, loadStatsExclusions } from "@/lib/statsExclusions";
import { asXpLocationList, loadLocationTournaments, type LocTournament } from "@/lib/locationHistoryServer";
import { welcomeBackEvents } from "@/lib/xpRules";

type Sb = ReturnType<typeof supabaseAdmin>;

const doneSig = new Map<string, string>();

export async function postWelcomeBackNews(
  sb: Sb,
  t: { id: string; location_id: string | null },
  players: readonly { id: string; name: string | null; profile_id: string | null }[],
  existing: ReadonlySet<string>
): Promise<number> {
  const tid = String(t.id);
  if (!t.location_id) return 0;
  const sig = players
    .map((p) => `${p.id}:${p.profile_id ?? ""}`)
    .sort()
    .join(",");
  if (doneSig.get(tid) === sig) return 0;

  const ex = await loadStatsExclusions(sb);
  const humans = players.filter((p) => p.profile_id && !isExcludedProfile(ex, String(p.profile_id)));
  if (humans.length < 2) {
    doneSig.set(tid, sig);
    return 0;
  }
  const { data: tr } = await sb.from("tournaments").select("created_at").eq("id", tid).maybeSingle();
  const at = ((tr as { created_at?: string | null } | null)?.created_at ?? null) as string | null;
  const loc = await loadLocationTournaments(sb, { id: tid, location_id: String(t.location_id), created_at: at }, ex);
  const list: LocTournament[] = [
    ...loc.filter((x) => !x.current),
    { id: tid, code: null, name: null, format: null, at, current: true, players: [], profiles: Array.from(new Set(humans.map((p) => String(p.profile_id)))) },
  ];
  const rows = [];
  for (const e of welcomeBackEvents(asXpLocationList(list))) {
    if (e.tournamentId !== tid) continue;
    const p = humans.find((h) => String(h.profile_id) === e.profileId);
    if (!p) continue;
    const key = `welcomeBack|${p.id}`;
    if (existing.has(key)) continue;
    const name = String(p.name ?? "?");
    const days = e.meta?.days ?? 0;
    const missed = e.meta?.missed ?? 0;
    rows.push({
      tournament_id: tid,
      event_key: key,
      kind: "welcomeBack",
      icon: "👋",
      title: `Willkommen zurück, ${name}!`,
      body: `Nach ${days} Tagen wieder dabei – ${missed} Turniere fanden ohne ${name} statt · +${e.xp} XP`,
      player_ids: [String(p.id)],
      data: { days, missed, xp: e.xp },
    });
  }
  if (rows.length) {
    const { error } = await sb.from("tournament_feed").upsert(rows, { onConflict: "tournament_id,event_key", ignoreDuplicates: true });
    if (error) return 0; // nächstes Mal noch einmal versuchen
  }
  doneSig.set(tid, sig);
  return rows.length;
}
