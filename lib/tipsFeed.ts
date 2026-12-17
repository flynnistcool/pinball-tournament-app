// 🔮 Tippspiel-Meldungen (Nutzer 2026-12-17) – reine Rechnung, Server UND Handy.
//
//   📣 Ticker / 📺 TV (Server schreibt in tournament_feed, lib/tipsFeedServer.ts):
//     tipHit     🎯 Volltreffer: großer Treffer (ab 50 Punkten oder Außenseiter unter 20 %)
//     tipsOracle 🔮 Orakel des Abends: wenn alles gewertet ist (Turnier beendet bzw. Finale entschieden)
//   📱 Handy (nur auf dem Gerät, components/PhoneTipNotices.tsx):
//     tipResult   ✅/❌ eigener Tipp entschieden
//     tipReminder ⏰ neue Tipp-Frage offen, noch nicht getippt
//     tipSummary  🔮 eigene Bilanz am Ende
//
// Stand + Wertung kommen aus /api/public/tips (gleiche Daten wie im Reiter 🔮).

import { effectiveTips, finalChanceKey, tipPlaceIndex, tipStandings, type TipChances, type TipKind, type TipOutcome, type TipResult, type TipRow, type TipStanding } from "@/lib/tips";
import type { FeedItemInput } from "@/lib/feed";
import type { FinaleTipState } from "@/lib/tipsFinaleServer";
import type { MatchTipState } from "@/lib/tipsMatchServer";

/** Ausschnitt aus dem Tipp-Stand (lib/tipsServer.ts TipState), den die Meldungen brauchen */
export type TipFeedState = {
  finished: boolean;
  rounds: { match_id: string; winner: string | null }[];
  finale?: FinaleTipState | null;
  matchTips?: MatchTipState | null;
};

/** 🎯 Volltreffer ab so vielen Punkten … */
export const TIP_HIT_MIN_POINTS = 50;
/** … oder bei einem Außenseiter-Treffer (Chance unter 20 %, mind. 20 Punkte) */
export const TIP_HIT_UNDERDOG = 0.2;

/** Chancen, die schon im Stand stecken (Finale vom Server); alles andere steht als gespeicherte Chance am Tipp */
export function tipFeedChances(st: TipFeedState): TipChances {
  const final: Record<string, Record<string, number>> = {};
  for (const p of st.finale?.places ?? []) final[finalChanceKey(p)] = p.chances;
  for (const q of st.finale?.questions ?? []) final[q.ref] = q.chances;
  return { place: {}, round: {}, final, match: {} };
}

/** Ergebnisse aus dem Stand (humanOrder = Menschen im Vorrunden-Leaderboard, Platz 1 zuerst) */
export function tipFeedOutcome(st: TipFeedState, humanOrder: readonly string[]): TipOutcome {
  const roundWinner: Record<string, string> = {};
  for (const r of st.rounds) if (r.winner) roundWinner[r.match_id] = r.winner;
  const finalWinner: Record<string, string> = {};
  for (const q of st.finale?.questions ?? []) if (q.winner && !q.void) finalWinner[q.ref] = q.winner;
  const matchWinners: Record<string, string[]> = {};
  const matchSides: Record<string, number> = {};
  for (const q of st.matchTips?.questions ?? []) {
    if (q.winners?.length) matchWinners[q.match_id] = q.winners;
    matchSides[q.match_id] = q.sides.length;
  }
  return {
    humanOrder,
    finished: st.finished,
    roundWinner,
    finalOrder: st.finale?.order ?? null,
    finalWinner,
    matchWinners,
    matchSides,
  };
}

export function tipFeedStandings(rows: readonly TipRow[], st: TipFeedState, humanOrder: readonly string[]): TipStanding[] {
  return tipStandings(rows, tipFeedChances(st), tipFeedOutcome(st, humanOrder));
}

/** Ist ALLES gewertet? Finale da → wenn es entschieden ist; sonst wenn das Turnier beendet ist */
export function tipsAllDone(st: TipFeedState, tournamentFinished: boolean): boolean {
  if (st.finale) return st.finale.finished || tournamentFinished;
  return tournamentFinished && st.finished;
}

/** Kennung einer Frage (für Meldungs-Schlüssel) */
export function tipResultKey(t: { kind: string; match_id?: string | null; ref?: string | null }): string {
  return `${t.kind}:${t.match_id ?? t.ref ?? ""}`;
}

export type TipTextCtx = {
  nameOf: (id: string) => string;
  /** Flippername eines Matches (Rundensieger / Match-Sieger) */
  machineOfMatch: (matchId: string) => string | null;
  st: TipFeedState;
};

/** Tipp-Ziel als Text: bei DYP beide Team-Spieler ("Anna & Ben") */
function targetName(t: TipResult, ctx: TipTextCtx): string {
  if (t.kind === "match_winner") {
    const q = ctx.st.matchTips?.questions.find((x) => x.match_id === String(t.match_id ?? ""));
    const side = q?.sides.find((sd) => sd.includes(String(t.target_player_id)));
    if (side && side.length > 1) return side.map(ctx.nameOf).join(" & ");
  }
  return ctx.nameOf(String(t.target_player_id));
}

/** "Ben holt den Höchstscore an Godzilla" – was wurde getippt (Satz ohne Punkt) */
export function tipClaimText(t: TipResult, ctx: TipTextCtx): string {
  const who = targetName(t, ctx);
  const kind = t.kind as TipKind;
  if (kind === "round_winner") {
    const m = ctx.machineOfMatch(String(t.match_id ?? ""));
    return `${who} holt den Höchstscore${m ? ` an ${m}` : ""}`;
  }
  if (kind === "match_winner") {
    const q = ctx.st.matchTips?.questions.find((x) => x.match_id === String(t.match_id ?? ""));
    const m = ctx.machineOfMatch(String(t.match_id ?? ""));
    const plural = who.includes(" & ");
    return `${who} ${plural ? "gewinnen" : "gewinnt"} das Match${q ? ` in Runde ${q.roundNo}` : ""}${m ? ` (${m})` : ""}`;
  }
  if (kind === "place1" || kind === "place2" || kind === "place3") {
    return `${who} wird ${tipPlaceIndex(kind) + 1}. im Leaderboard`;
  }
  if (kind === "final_place1" || kind === "final_place2" || kind === "final_place3") {
    return `${who} wird ${tipPlaceIndex(kind) + 1}. im Finale`;
  }
  const q = ctx.st.finale?.questions.find((x) => x.ref === String(t.ref ?? ""));
  return `${who} gewinnt im Finale${q?.label ? ` (${q.label})` : ""}`;
}

/** Wer hat die Frage stattdessen gewonnen? (für "❌ daneben – gewonnen hat …") */
export function tipActualText(t: TipResult, ctx: TipTextCtx, humanOrder: readonly string[]): string | null {
  const kind = t.kind as TipKind;
  if (kind === "round_winner") {
    const w = ctx.st.rounds.find((r) => r.match_id === String(t.match_id ?? ""))?.winner;
    return w ? ctx.nameOf(w) : null;
  }
  if (kind === "match_winner") {
    const w = ctx.st.matchTips?.questions.find((x) => x.match_id === String(t.match_id ?? ""))?.winners ?? [];
    return w.length ? w.map(ctx.nameOf).join(" & ") : null;
  }
  if (kind === "place1" || kind === "place2" || kind === "place3") {
    const w = humanOrder[tipPlaceIndex(kind)];
    return w ? ctx.nameOf(w) : null;
  }
  if (kind === "final_place1" || kind === "final_place2" || kind === "final_place3") {
    const w = ctx.st.finale?.order?.[tipPlaceIndex(kind)];
    return w ? ctx.nameOf(w) : null;
  }
  const w = ctx.st.finale?.questions.find((x) => x.ref === String(t.ref ?? ""))?.winner;
  return w ? ctx.nameOf(w) : null;
}

/** 🎯 Großer Treffer? */
export function isBigTipHit(t: TipResult): boolean {
  if (t.hit !== true || t.points <= 0) return false;
  return t.points >= TIP_HIT_MIN_POINTS || (t.chance < TIP_HIT_UNDERDOG && t.points >= 20);
}

/** 🎯 Volltreffer-Meldungen für den Ticker (je Tipper + Frage eine) */
export function tipHitItems(standings: readonly TipStanding[], ctx: TipTextCtx): FeedItemInput[] {
  const out: FeedItemInput[] = [];
  for (const s of standings) {
    for (const t of s.tips) {
      if (!isBigTipHit(t)) continue;
      const tipper = ctx.nameOf(s.player_id);
      const underdog = t.chance < TIP_HIT_UNDERDOG;
      out.push({
        key: `tipHit|${s.player_id}|${tipResultKey(t)}`,
        kind: "tipHit",
        icon: "🔮",
        title: underdog ? "Außenseiter-Tipp!" : "Volltreffer im Tippspiel",
        body: `${tipper} lag richtig: ${tipClaimText(t, ctx)} → +${t.points} Pkt${underdog ? ` (nur ${Math.round(t.chance * 100)} % Chance)` : ""}`,
        players: [s.player_id],
        data: { player: tipper, points: t.points, chance: Math.round(t.chance * 100) },
      });
    }
  }
  return out;
}

/** 🔮 Orakel des Abends (Platz 1 der Tipp-Rangliste + Top 3); null = keiner hat Punkte */
export function tipsOracleItem(standings: readonly TipStanding[], ctx: Pick<TipTextCtx, "nameOf">): FeedItemInput | null {
  const top = standings.filter((s) => s.points > 0).slice(0, 3);
  if (!top.length) return null;
  const medal = ["🔮", "🥈", "🥉"];
  const first = top[0];
  const rest = top.slice(1).map((s, i) => `${medal[i + 1]} ${ctx.nameOf(s.player_id)} ${s.points}`);
  return {
    key: "tipsOracle",
    kind: "tipsOracle",
    icon: "🔮",
    title: "Orakel des Abends",
    body: `${ctx.nameOf(first.player_id)} – ${first.points} Pkt, ${first.hits} richtig${rest.length ? ` · ${rest.join(" · ")}` : ""}`,
    players: top.map((s) => s.player_id),
    data: {
      top: top.map((s) => ({ id: s.player_id, name: ctx.nameOf(s.player_id), points: s.points, hits: s.hits })),
      tippers: standings.length,
    },
  };
}

/** 📱 eigene Bilanz: "4 von 7 richtig · 186 Pkt – Platz 2 von 9" */
export function tipSummaryOf(standings: readonly TipStanding[], meId: string): { rank: number; of: number; points: number; hits: number; tips: number } | null {
  const i = standings.findIndex((s) => s.player_id === String(meId));
  if (i < 0) return null;
  const me = standings[i];
  // gleiche Punkte = gleicher Platz
  const rank = standings.findIndex((s) => s.points === me.points && s.hits === me.hits && s.underdogHits === me.underdogHits) + 1;
  return { rank, of: standings.length, points: me.points, hits: me.hits, tips: me.tips.filter((t) => t.hit != null).length };
}

/** zählt die gültigen Tipps je Frage (für Erinnerungen: "schon getippt?") */
export function myTipKeys(rows: readonly TipRow[], meId: string): Set<string> {
  return new Set(effectiveTips(rows.filter((r) => String(r.player_id) === String(meId))).map((t) => tipResultKey(t)));
}
