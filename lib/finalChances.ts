// 🔒 / ❌ Super-Finale (Top 4) rechnerisch sicher bzw. nicht mehr möglich – nur Round the Pinball.
// Reine Logik (Admin, Handy, TV), speichert nichts.
//
// Grundlage: nur die GEPLANTEN Flipper (angelegte Matches). Wird ein Block nachgelegt, rechnet alles neu.
// Ein Gleichstand gilt immer als "offen" (beim Finale-Start entscheiden Siege/Direktvergleich).
// Grundsatz: lieber zu spät als falsch – im Zweifel (zu viele Möglichkeiten) wird nichts behauptet.
//
// 🔒 sicher:  Es gibt KEINEN möglichen Verlauf, in dem 4 andere am Ende mindestens so viele Punkte haben wie ich.
//            Geprüft wird realistisch: je Flipper gibt es jeden Platz nur einmal, bereits eingetragene Scores
//            legen die Reihenfolge der Spieler, die schon gespielt haben, fest. Für jede Vierergruppe der anderen
//            wird der für mich schlechteste Verlauf gesucht (ich möglichst weit hinten, die vier möglichst weit vorn).
// ❌ raus:    Selbst wenn ich überall gewinne und alle anderen überall ihr schlechtestmögliches Ergebnis haben,
//            bleiben mindestens 4 echt vor mir (vorsichtige Schranke – kommt evtl. etwas später, aber nie falsch).
//
// Gleiche Scores in der Zukunft (exakter Gleichstand) werden nicht betrachtet – bei Flipper-Scores praktisch ausgeschlossen.

import { matchPoints } from "@/lib/points";
import { FINAL_SIZE } from "@/lib/finalMark";

export type FinalChance = "safe" | "out" | null;

export type FcPlayer = { id: string; placeholder?: boolean; isBot?: boolean };
export type FcMatch = { id: string };
export type FcMatchPlayer = {
  match_id: string;
  player_id: string;
  position?: number | null;
  score?: number | string | null;
  absent?: boolean | null;
};

/** Obergrenzen, damit die Suche auf schwachen Geräten nie hängt (dann: keine Aussage) */
const MAX_ORDERINGS_PER_MATCH = 1_500; // früh im Turnier (viele offene Flipper) ist "sicher" ohnehin unmöglich
const MAX_FRONT = 4_000;

type OpenMatch = {
  n: number; // Teilnehmer gesamt (inkl. nicht angetreten) → Punkte-Basis wie in der App
  scored: { id: string; s: number }[]; // haben schon gespielt (absteigend)
  unscored: string[]; // spielen noch
  inMatch: Set<string>; // nicht "nicht angetreten"
};

function toScore(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function prepare(matches: readonly FcMatch[], mps: readonly FcMatchPlayer[]) {
  const byMatch = new Map<string, FcMatchPlayer[]>();
  for (const mp of mps) {
    const k = String(mp.match_id);
    const a = byMatch.get(k);
    if (a) a.push(mp);
    else byMatch.set(k, [mp]);
  }
  const base: Record<string, number> = {};
  const open: OpenMatch[] = [];
  for (const m of matches) {
    const rows = byMatch.get(String(m.id)) ?? [];
    const n = rows.length;
    if (!n) continue;
    const playing = rows.filter((r) => r.absent !== true);
    const done = playing.length > 0 && playing.every((r) => r.position != null);
    if (done) {
      for (const r of rows) {
        if (r.position != null) base[String(r.player_id)] = (base[String(r.player_id)] ?? 0) + matchPoints(Number(r.position), n, "rotation");
      }
      continue;
    }
    const scored: { id: string; s: number }[] = [];
    const unscored: string[] = [];
    for (const r of playing) {
      const s = toScore(r.score);
      if (s != null) scored.push({ id: String(r.player_id), s });
      else unscored.push(String(r.player_id));
    }
    scored.sort((a, b) => b.s - a.s);
    open.push({ n, scored, unscored, inMatch: new Set(playing.map((r) => String(r.player_id))) });
  }
  return { base, open };
}

/** Platz je Position in einer fertigen Reihenfolge (gleiche eingetragene Scores teilen sich den Platz) */
function placesOf(order: { id: string; s: number | null }[]): Map<string, number> {
  const out = new Map<string, number>();
  let place = 0;
  order.forEach((x, i) => {
    const prev = i > 0 ? order[i - 1] : null;
    if (!(prev && prev.s != null && x.s != null && prev.s === x.s)) place = i + 1;
    out.set(x.id, place);
  });
  return out;
}

/** bester / schlechtester Platz eines Spielers in einem offenen Match (unabhängig von den anderen) */
function placeRange(m: OpenMatch, id: string): { best: number; worst: number } | null {
  if (!m.inMatch.has(id)) return null;
  const k = m.inMatch.size;
  const me = m.scored.find((x) => x.id === id);
  if (!me) return { best: 1, worst: k };
  const above = m.scored.filter((x) => x.s > me.s).length;
  // schlechtester Fall: alle, die noch spielen, ziehen vorbei
  return { best: above + 1, worst: above + 1 + m.unscored.length };
}

/**
 * Alle möglichen Ausgänge eines offenen Matches für (ich, g1..g4) als Differenzen g_i − ich.
 * Spieler außerhalb der Gruppe, die noch nicht gespielt haben, sind austauschbar ("O").
 * Gibt null zurück, wenn es zu viele Möglichkeiten sind.
 */
function matchOutcomes(m: OpenMatch, me: string, group: string[]): number[][] | null {
  const gSet = new Set(group);
  const tokens: string[] = []; // noch offene Spieler: Gruppenmitglieder (eigene Id), ich ("ME"), andere ("O")
  let others = 0;
  for (const id of m.unscored) {
    if (gSet.has(id)) tokens.push(id);
    else if (id === me) tokens.push("ME");
    else others++;
  }
  const S = m.scored.map((x) => ({ id: x.id === me ? "ME" : x.id, s: x.s as number | null }));
  const seen = new Set<string>();
  const res: number[][] = [];
  let count = 0;
  let aborted = false;
  const order: { id: string; s: number | null }[] = [];
  const used = new Array(tokens.length).fill(false);

  const finish = () => {
    count++;
    if (count > MAX_ORDERINGS_PER_MATCH) {
      aborted = true;
      return;
    }
    const pl = placesOf(order);
    const pts = (id: string) => (pl.has(id) ? matchPoints(pl.get(id) as number, m.n, "rotation") : 0);
    const mine = m.inMatch.has(me) ? pts("ME") : 0;
    const vec = group.map((g) => (m.inMatch.has(g) ? pts(g) : 0) - mine);
    const key = vec.join(",");
    if (!seen.has(key)) {
      seen.add(key);
      res.push(vec);
    }
  };
  const rec = (si: number, oLeft: number) => {
    if (aborted) return;
    const done = si >= S.length && oLeft === 0 && used.every(Boolean);
    if (done) return finish();
    if (si < S.length) {
      order.push(S[si]);
      rec(si + 1, oLeft);
      order.pop();
    }
    if (oLeft > 0) {
      order.push({ id: `O${oLeft}`, s: null });
      rec(si, oLeft - 1);
      order.pop();
    }
    for (let t = 0; t < tokens.length; t++) {
      if (used[t]) continue;
      used[t] = true;
      order.push({ id: tokens[t], s: null });
      rec(si, oLeft);
      order.pop();
      used[t] = false;
    }
  };
  rec(0, others);
  if (aborted) return null;
  return paretoMax(res);
}

/** nur Vektoren behalten, die von keinem anderen in allen Werten übertroffen werden */
function paretoMax(list: number[][]): number[][] {
  const sorted = list.slice().sort((a, b) => b.reduce((s, x) => s + x, 0) - a.reduce((s, x) => s + x, 0));
  const out: number[][] = [];
  for (const v of sorted) {
    if (out.some((w) => w.every((x, i) => x >= v[i]))) continue;
    out.push(v);
  }
  return out;
}

/**
 * Kann diese Vierergruppe mich einholen (alle vier am Ende ≥ meine Punkte)?
 * true = ja / möglich, false = nein, null = zu viele Möglichkeiten (keine Aussage)
 */
function groupCanCatch(open: OpenMatch[], base: Record<string, number>, me: string, group: string[]): boolean | null {
  const relevant = open.filter((m) => m.inMatch.has(me) || group.some((g) => m.inMatch.has(g)));
  const options: number[][][] = [];
  for (const m of relevant) {
    const o = matchOutcomes(m, me, group);
    if (!o) return null;
    options.push(o);
  }
  // kleinstmöglicher Beitrag der restlichen Matches → Kappungsgrenze (darüber ist "genug" gleich gut)
  const minRest: number[][] = new Array(options.length + 1);
  minRest[options.length] = group.map(() => 0);
  for (let i = options.length - 1; i >= 0; i--) {
    minRest[i] = group.map((_, j) => minRest[i + 1][j] + Math.min(...options[i].map((v) => v[j])));
  }
  const maxRest: number[][] = new Array(options.length + 1);
  maxRest[options.length] = group.map(() => 0);
  for (let i = options.length - 1; i >= 0; i--) {
    maxRest[i] = group.map((_, j) => maxRest[i + 1][j] + Math.max(...options[i].map((v) => v[j])));
  }
  let front: number[][] = [group.map((g) => (base[g] ?? 0) - (base[me] ?? 0))];
  for (let i = 0; i < options.length; i++) {
    const next: number[][] = [];
    const cap = group.map((_, j) => -minRest[i + 1][j]); // ab hier reicht es sicher
    for (const f of front) {
      for (const o of options[i]) {
        const v = f.map((x, j) => Math.min(x + o[j], cap[j]));
        // kann dieser Zweig überhaupt noch alle ≥ 0 schaffen?
        if (v.some((x, j) => x + maxRest[i + 1][j] < 0)) continue;
        next.push(v);
      }
    }
    front = paretoMax(next);
    if (!front.length) return false;
    if (front.length > MAX_FRONT) return null;
  }
  return front.some((v) => v.every((x) => x >= 0));
}

function combinations<T>(arr: T[], k: number): T[][] {
  const out: T[][] = [];
  const cur: T[] = [];
  const rec = (start: number) => {
    if (cur.length === k) {
      out.push(cur.slice());
      return;
    }
    for (let i = start; i < arr.length; i++) {
      cur.push(arr[i]);
      rec(i + 1);
      cur.pop();
    }
  };
  rec(0);
  return out;
}

/**
 * 🔒/❌ je Spieler (Round the Pinball). Keine Aussage bei Turnierende, Bots, höchstens 4 echten Spielern
 * oder solange noch niemand Punkte hat.
 */
export function computeFinalChances(
  input: { players: readonly FcPlayer[]; matches: readonly FcMatch[]; match_players: readonly FcMatchPlayer[] },
  opts: { finished?: boolean; size?: number } = {}
): Record<string, FinalChance> {
  const size = opts.size ?? FINAL_SIZE;
  const result: Record<string, FinalChance> = {};
  const humans = input.players.filter((p) => !p.placeholder);
  for (const p of input.players) result[String(p.id)] = null;
  if (opts.finished || input.players.some((p) => p.isBot) || humans.length <= size) return result;

  const ids = humans.map((p) => String(p.id));
  const { base, open } = prepare(input.matches, input.match_players);
  if (!ids.some((id) => (base[id] ?? 0) > 0) && !open.some((m) => m.scored.length > 0)) return result;

  // Schranken je Spieler: kleinst-/größtmögliche Endpunkte (jeder für sich betrachtet)
  const minT: Record<string, number> = {};
  const maxT: Record<string, number> = {};
  for (const id of ids) {
    let lo = base[id] ?? 0;
    let hi = base[id] ?? 0;
    for (const m of open) {
      const r = placeRange(m, id);
      if (!r) continue;
      lo += matchPoints(r.worst, m.n, "rotation");
      hi += matchPoints(r.best, m.n, "rotation");
    }
    minT[id] = lo;
    maxT[id] = hi;
  }

  for (const me of ids) {
    const others = ids.filter((x) => x !== me);
    // ❌ raus: mindestens `size` andere liegen selbst im schlechtesten Fall echt vor meinem besten Fall
    if (others.filter((o) => minT[o] > maxT[me]).length >= size) {
      result[me] = "out";
      continue;
    }
    // 🔒 sicher – schnelle Prüfung: weniger als `size` andere können mich überhaupt noch erreichen
    const threats = others.filter((o) => maxT[o] >= minT[me]);
    if (threats.length < size) {
      result[me] = "safe";
      continue;
    }
    // 🔒 sicher – genaue Prüfung: kann irgendeine Vierergruppe der möglichen Verfolger mich gemeinsam einholen?
    let safe = true;
    for (const g of combinations(threats, size)) {
      const can = groupCanCatch(open, base, me, g);
      if (can !== false) {
        safe = false; // möglich oder unklar → nicht "sicher"
        break;
      }
    }
    if (safe) result[me] = "safe";
  }
  return result;
}
