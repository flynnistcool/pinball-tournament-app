// 🌍📰 IFPA-Rang-Änderungen in den Turnier-Ticker (nur Server).
// Jede Änderung (profiles.ifpa_data.change) wird genau EINMAL gemeldet – im ersten laufenden Turnier,
// in dem der Spieler mitspielt. Danach announced = true. Ticker ist nur Zusatz → Fehler schlucken.

import type { supabaseAdmin } from "@/lib/supabaseServer";
import type { IfpaChange } from "@/lib/ifpa";

type Sb = ReturnType<typeof supabaseAdmin>;
type PlayerRow = { id: string; name: string | null; profile_id: string | null };

const fmt = (n: number) => n.toLocaleString("de-DE");

/** "▲2 auf WPPR #15" / "▼3 auf WPPR #40" */
function rankText(from: number | null, to: number | null, label: string): string | null {
  if (from === null || to === null || from === to) return null;
  const d = from - to; // kleiner = besser
  return `${d > 0 ? "▲" : "▼"}${Math.abs(d)} auf ${label} #${fmt(to)}`;
}

export function ifpaChangeText(name: string, c: IfpaChange): { title: string; body: string } | null {
  const w = rankText(c.from, c.to, "WPPR");
  const l = rankText(c.countryFrom, c.countryTo, "in Deutschland");
  if (!w && !l) return null;
  const up = (c.from !== null && c.to !== null && c.to < c.from) || (c.countryFrom !== null && c.countryTo !== null && c.countryTo < c.countryFrom);
  return {
    title: `${name} ${up ? "klettert in der Weltrangliste" : "in der Weltrangliste"}`,
    body: [w, l].filter(Boolean).join(" · "),
  };
}

export async function postIfpaRankNews(sb: Sb, tournamentId: string, players: PlayerRow[]): Promise<void> {
  try {
    const byProfile = new Map(players.filter((p) => p.profile_id).map((p) => [String(p.profile_id), p]));
    if (!byProfile.size) return;
    const { data } = await sb.from("profiles").select("id, name, ifpa_data").in("id", Array.from(byProfile.keys()));
    for (const pr of (data ?? []) as { id: string; name: string | null; ifpa_data: { change?: IfpaChange | null } | null }[]) {
      const c = pr.ifpa_data?.change;
      if (!c || c.announced) continue;
      const pl = byProfile.get(String(pr.id));
      const txt = ifpaChangeText(pl?.name || pr.name || "?", c);
      if (txt) {
        await sb.from("tournament_feed").upsert(
          {
            tournament_id: tournamentId,
            event_key: `ifpa|${pr.id}|${c.at}`,
            kind: "ifpaRank",
            icon: "🌍",
            title: txt.title,
            body: txt.body,
            player_ids: pl ? [String(pl.id)] : [],
            data: null,
          },
          { onConflict: "tournament_id,event_key", ignoreDuplicates: true }
        );
      }
      // als gemeldet markieren (auch wenn kein Text – z. B. nur fehlende Werte)
      await sb
        .from("profiles")
        .update({ ifpa_data: { ...(pr.ifpa_data ?? {}), change: { ...c, announced: true } } })
        .eq("id", pr.id);
    }
  } catch {
    /* Ticker ist nur Zusatz */
  }
}
