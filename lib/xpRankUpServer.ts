// ⬆️ Aufstiegs-Meldungen (nur Server): wer heute einen neuen Rang erreicht, kommt in den Ticker + aufs eigene Handy.
// Angestoßen von der Admin-Karte „⭐ XP heute“ (GET /api/tournaments/xp – rechnet nach jedem fertigen Match ohnehin neu).
// Je Spieler und erreichtem Rang höchstens EINE Meldung (event_key rankUp|<playerId>|<index>).
// Sicherheit: erst, wenn XP gebucht sind (sonst stünde vor „XP von Anfang an neu rechnen“ jeder bei 0 → Aufstieg für alle).

import type { supabaseAdmin } from "@/lib/supabaseServer";
import { NOTIFICATION_SETTINGS_KEY, normalizeNotificationSettings, notifSetting } from "@/lib/notifications";
import { xpRank } from "@/lib/xpRanks";

type Sb = ReturnType<typeof supabaseAdmin>;

let bookingsSeen = false;

export async function postRankUps(
  sb: Sb,
  tournamentId: string,
  rows: readonly { playerId: string; profileId: string; name: string; total: number }[],
  before: Readonly<Record<string, number>>,
  theme: string | null
): Promise<number> {
  const ups = rows
    .map((r) => {
      const b = before[r.profileId] ?? 0;
      const from = xpRank(b, theme);
      const to = xpRank(b + r.total, theme);
      return { ...r, from, to, xp: b + r.total };
    })
    .filter((u) => u.to.index > u.from.index);
  if (!ups.length) return 0;

  if (!bookingsSeen) {
    const { count, error } = await sb.from("xp_bookings").select("id", { count: "exact", head: true });
    if (error || !count) return 0;
    bookingsSeen = true;
  }

  const { data: setRow } = await sb.from("app_settings").select("value").eq("key", NOTIFICATION_SETTINGS_KEY).maybeSingle();
  const settings = normalizeNotificationSettings((setRow as { value?: unknown } | null)?.value);
  if (!notifSetting(settings, "rankUp", "ticker").enabled && !notifSetting(settings, "rankUp", "phone").enabled) return 0;

  const feedRows = ups.map((u) => ({
    tournament_id: tournamentId,
    event_key: `rankUp|${u.playerId}|${u.to.index}`,
    kind: "rankUp",
    icon: "⬆️",
    title: `${u.name} steigt auf!`,
    body: `Jetzt ${u.to.label} (vorher ${u.from.label}) · ${u.xp.toLocaleString("de-DE")} XP`,
    player_ids: [u.playerId],
    data: { index: u.to.index, from: u.from.index, label: u.to.label, fromLabel: u.from.label, xp: u.xp },
  }));
  const { error } = await sb.from("tournament_feed").upsert(feedRows, { onConflict: "tournament_id,event_key", ignoreDuplicates: true });
  return error ? 0 : feedRows.length;
}
