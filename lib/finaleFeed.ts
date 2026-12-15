// 📣 Finale-Meldungen für den Live-Ticker (Admin/TV-Karten, Handy nur eigene) – reine Logik.
// Nutzt die vorhandenen Arten aus lib/notifications.ts (an/aus + Ton unter 🔔 Meldungen & Sounds):
//   superfinalStart    🏆 Finale gestartet
//   superfinalGame     🕹️ jedes Finale-Spiel (Sieger + Stand)
//   superfinalChampion 👑 Finale-Sieger (große Gold-Karte)
// Eingabe = stageView(...) aus lib/finalStageServer.ts (gleiche Daten wie Admin/TV/Handy).

import type { FeedItemInput } from "@/lib/feed";
import type { stageView } from "@/lib/finalStageServer";

export type StageView = ReturnType<typeof stageView>;

/** welches Spiel gerade eingetragen wurde */
export type FinaleGameRef = { duelId: string } | { gameId: string };

const num = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });
const score = (n: number | null | undefined) => (typeof n === "number" ? n.toLocaleString("de-DE") : null);

/** Format-Name für Texte */
export function finaleFormatText(v: StageView): string {
  switch (v.kind) {
    case "round_robin":
      return v.round_trip ? "Jeder gegen jeden (Hin + Rück)" : "Jeder gegen jeden";
    case "race":
      return `Super-Finale (Ziel ${v.target_points ?? 4})`;
    case "knockout":
      return `K.-o. (Best of ${v.best_of ?? 3})`;
    case "double_knockout":
      return `Doppel-K.-o. (Best of ${v.best_of ?? 3})`;
    default:
      return "Finale";
  }
}

const multi = (v: StageView) => v.fields.length > 1;
const fieldLabel = (v: StageView, field: string) => (v.kind === "race" ? `Block ${field}` : `${field}-Feld`);

/** alle Finalisten eines Feldes (Namen + Vorrunden-Platz), Reihenfolge = Setzliste */
function fieldPlayers(f: StageView["fields"][number]): { id: string; name: string; qual_rank: number | null }[] {
  if (f.ko) {
    const seen = new Map<string, { id: string; name: string; qual_rank: number | null }>();
    for (const m of f.ko.matches) for (const p of [m.a, m.b]) if (p && !seen.has(p.id)) seen.set(p.id, p);
    for (const p of f.ko.placed) if (!seen.has(p.id)) seen.set(p.id, p);
    return Array.from(seen.values()).sort((x, y) => (x.qual_rank ?? 99) - (y.qual_rank ?? 99));
  }
  return f.standings
    .map((s: { id: string; name: string; qual_rank: number | null }) => ({ id: s.id, name: s.name, qual_rank: s.qual_rank }))
    .sort((x, y) => (x.qual_rank ?? 99) - (y.qual_rank ?? 99));
}

/** 🏆 Finale gestartet */
export function finaleStartItem(v: StageView): FeedItemInput {
  const parts = v.fields.map((f) => {
    const list = fieldPlayers(f)
      .map((p) => (p.qual_rank ? `${p.name} (V#${p.qual_rank})` : p.name))
      .join(" · ");
    return multi(v) ? `${fieldLabel(v, f.field)}: ${list}` : list;
  });
  const ids = v.fields.flatMap((f) => fieldPlayers(f).map((p) => p.id));
  return {
    key: `fsStart|${v.id}`,
    kind: "superfinalStart",
    icon: "🏆",
    title: "Finale gestartet",
    body: `${finaleFormatText(v)}: ${parts.join(" | ")}`,
    players: ids,
    data: { format: finaleFormatText(v) },
  };
}

/** 🕹️ ein Finale-Spiel – null, wenn das Spiel (noch) nicht gefunden wird */
export function finaleGameItem(v: StageView, ref: FinaleGameRef, stamp: string): FeedItemInput | null {
  for (const f of v.fields) {
    const pre = multi(v) ? `${fieldLabel(v, f.field)} · ` : "";

    // 🔄 Jeder gegen jeden: ein Duell = ein Spiel
    if ("duelId" in ref && f.duels.length) {
      const d = f.duels.find((x: { id: string }) => x.id === ref.duelId);
      if (!d || !d.winner) continue;
      const w = d.winner === d.a.id ? d.a : d.b;
      const l = d.winner === d.a.id ? d.b : d.a;
      const sw = d.winner === d.a.id ? d.score_a : d.score_b;
      const sl = d.winner === d.a.id ? d.score_b : d.score_a;
      const scores = score(sw) && score(sl) ? ` (${score(sw)} : ${score(sl)})` : "";
      const table = f.standings
        .slice(0, 6)
        .map((s: { name: string; score?: number }) => `${s.name} ${num(Number(s.score ?? 0))}`)
        .join(" · ");
      return {
        key: `fsGame|${d.id}|${stamp}`,
        kind: "superfinalGame",
        icon: "🕹️",
        title: `${pre}${w.name} schlägt ${l.name}`,
        body: `${d.machine_name ? `${d.machine_name}${scores} · ` : ""}Tabelle: ${table}`,
        players: [d.a.id, d.b.id],
        data: { winner: w.id, machine: d.machine_name ?? null, standing: `Tabelle: ${table}` },
      };
    }
    if (!("gameId" in ref)) continue;

    // ⚔️ K.-o.: Spiel in einem Match (Best of …)
    if (f.ko) {
      for (const m of f.ko.matches) {
        const g = m.games.find((x: { id: string }) => x.id === ref.gameId);
        if (!g || !g.winner || !m.a || !m.b) continue;
        const loser = g.winner === m.a.id ? m.b : m.a;
        const stand = `${m.a.name} ${m.wins_a}:${m.wins_b} ${m.b.name}`;
        const endName = m.is_grand ? "das Große Finale" : m.is_final ? "das Endspiel" : "das Match";
        const decided = m.winner ? ` – ${m.winner === m.a.id ? m.a.name : m.b.name} gewinnt ${endName}` : "";
        return {
          key: `fsGame|${g.id}|${stamp}`,
          kind: "superfinalGame",
          icon: "🕹️",
          title: `${pre}${m.round_name}: ${g.winner_name} gewinnt Spiel ${g.game_no}`,
          body: `${g.machine_name ? `${g.machine_name} · ` : ""}Stand ${stand}${decided}`,
          players: [m.a.id, m.b.id],
          data: {
            winner: g.winner,
            loser: loser.id,
            machine: g.machine_name ?? null,
            standing: `Stand ${stand}`,
            matchWinner: m.winner ?? null,
            final: !!(m.is_grand || m.is_final),
          },
        };
      }
      continue;
    }

    // 👑 Super-Finale in Blöcken
    if (f.race) {
      const g = f.race.games.find((x: { id: string }) => x.id === ref.gameId);
      if (!g || !g.winner) continue;
      const table = f.standings.map((s: { name: string; points?: number }) => `${s.name} ${num(Number(s.points ?? 0))}`).join(" · ");
      const absent = new Set((g.absent_ids ?? []).map(String));
      return {
        key: `fsGame|${g.id}|${stamp}`,
        kind: "superfinalGame",
        icon: "🕹️",
        title: `${pre}Finalspiel ${g.game_no}: ${g.winner_name} gewinnt`,
        body: `${g.machine_name ? `${g.machine_name} · ` : ""}Stand: ${table} (Ziel ${v.target_points ?? 4})`,
        players: f.standings.map((s: { id: string }) => s.id).filter((id: string) => !absent.has(id)),
        data: { winner: g.winner, machine: g.machine_name ?? null, standing: `Stand: ${table}`, champion: f.race.champion ?? null },
      };
    }
  }
  return null;
}

/** 👑 Finale-Sieger (Platz 1 im ersten Feld) – null, solange das erste Feld nicht entschieden ist */
export function finaleChampionItem(v: StageView): FeedItemInput | null {
  const f = v.fields[0];
  if (!f || !f.finished) return null;
  let top: { id: string; name: string }[] = [];
  if (f.ko) top = f.ko.ranks.slice().sort((x: { rank: number }, y: { rank: number }) => x.rank - y.rank);
  else top = f.standings.slice().sort((x: { rank: number }, y: { rank: number }) => x.rank - y.rank);
  const champ = top[0];
  if (!champ) return null;
  const end = top
    .slice(0, 4)
    .map((p, i) => `${i + 1}. ${p.name}`)
    .join(" · ");
  return {
    key: `fsChampion|${v.id}|${champ.id}`,
    kind: "superfinalChampion",
    icon: "👑",
    title: v.kind === "race" ? "Super Grand Champion!" : "Finalsieger!",
    body: `${champ.name} gewinnt das Finale – Endstand: ${end}`,
    players: [champ.id],
    data: { winner: champ.id },
  };
}
