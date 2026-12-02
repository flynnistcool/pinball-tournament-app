// 🕐 Round the Pinball: Spieler kommt später dazu (reine Logik, Nutzer 2026-12-02)
//
// K = Flipper je Spieler und Stufe (4 Spieler/4 Flipper → 1, 4/8 → 2, 2/6 → 3; weniger Flipper als Spieler → 1).
//
// NACHZÜGLER (Variante 3): Der Neue L steigt ab der nächsten freien Stufe ein. In jeder Stufe k bekommt er
// bis zu K Flipper: Er übernimmt dort den Platz k von Spieler X, und X rutscht an diesem Flipper ans ENDE
// (neue letzte Stufe). Jeder X wird höchstens K-mal verschoben (möglichst gleichmäßig) → am Ende höchstens
// K Extra-Durchgänge, in denen nur die Verschobenen spielen. Übrige Flipper: L am Ende "nicht angetreten".
//
// NEUE FLIPPER (Variante 2, während/direkt nach der ersten Stufe): Es kommen K neue Flipper dazu.
// L übernimmt wie oben je Stufe K Plätze; die Verschobenen spielen in DERSELBEN Stufe auf den neuen
// Flippern → niemand pausiert. Auf den neuen Flippern hat L den ersten Platz (Stufe 0); so viele davon,
// wie Durchgänge schon gespielt sind, sind "nicht angetreten".
//
// Regeln für die Auswahl:
//  • verschiedene Flipper (L spielt keinen Flipper doppelt)
//  • X: Platz noch offen (kein Score, nicht "nicht angetreten")
//  • gesperrte Plätze (z. B. gerade blau = spielt gerade) werden nicht übernommen
//  • möglichst viele Plätze (Suche mit Zurückgehen, begrenzt)

export type LcSlot = {
  player_id: string;
  /** Score eingetragen oder nicht angetreten */
  done: boolean;
};

export type LcInput = {
  /** Flipper-Matches des laufenden Blocks, je Match die Spieler in Startreihenfolge */
  orders: { matchId: string; slots: LcSlot[] }[];
  /** ab dieser Stufe planen (0-basiert) */
  startLevel: number;
  /** Flipper je Spieler und Stufe (K) */
  perStage: number;
  /** matchId → Spieler, dessen Platz in startLevel nicht übernommen werden darf (spielt gerade) */
  blocked?: Record<string, string | null>;
  /** Nachzügler (für festen "Zufall" bei der Reihenfolge) */
  latecomerId: string;
};

export type LcPick = {
  matchId: string;
  /** Stufe (0-basiert = Index in der Startreihenfolge) */
  level: number;
  /** verschobener Spieler (rutscht an diesem Flipper ans Ende) */
  displacedId: string;
};

export type LcPlan = {
  picks: LcPick[];
  /** höchste Anzahl Verschiebungen eines Spielers (= Extra-Durchgänge beim Nachzügler) */
  maxDisplaced: number;
  /** Anzahl Plätze je Flipper vorher */
  levels: number;
};

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Flipper je Spieler und Stufe: ⌈Flipper / Spieler⌉, mindestens 1 */
export function perStageOf(machines: number, players: number): number {
  if (players <= 0) return 1;
  return Math.max(1, Math.ceil(machines / players));
}

type Cand = { matchId: string; displacedId: string };

/** Plant die Platz-Übernahmen des Nachzüglers (je Stufe bis zu K, je Flipper höchstens einmal). */
export function planLatecomer(input: LcInput): LcPlan {
  const { orders, startLevel, perStage, blocked, latecomerId } = input;
  const K = Math.max(1, Math.floor(perStage));
  let levels = 0;
  for (const o of orders) levels = Math.max(levels, o.slots.length);

  const stages: { level: number; cands: Cand[] }[] = [];
  for (let k = Math.max(0, startLevel); k < levels; k++) {
    const cands: Cand[] = [];
    for (const o of orders) {
      const s = o.slots[k];
      if (!s || s.done) continue;
      const pid = String(s.player_id);
      if (pid === latecomerId) continue;
      if (k === startLevel && blocked?.[o.matchId] === pid) continue;
      cands.push({ matchId: o.matchId, displacedId: pid });
    }
    cands.sort(
      (a, b) =>
        hash(a.matchId + "|" + k + "|" + latecomerId) - hash(b.matchId + "|" + k + "|" + latecomerId) ||
        (a.matchId < b.matchId ? -1 : a.matchId > b.matchId ? 1 : 0)
    );
    stages.push({ level: k, cands });
  }
  const players = new Set<string>();
  stages.forEach((st) => st.cands.forEach((c) => players.add(c.displacedId)));
  const stageCap = stages.map((st) => Math.min(K, st.cands.length));
  const ideal = Math.min(
    stageCap.reduce((a, b) => a + b, 0),
    orders.length
  );

  // Suche mit wachsender Obergrenze je Spieler (erst jeder höchstens 1×, dann 2× … bis K) → möglichst gleichmäßig
  let best: Cand[][] = stages.map(() => []);
  let bestCount = -1;
  for (let cap = 1; cap <= K; cap++) {
    const r = search(stages, stageCap, cap, ideal, players.size);
    if (r.count > bestCount) {
      bestCount = r.count;
      best = r.chosen;
    }
    if (bestCount >= ideal) break;
  }

  const picks: LcPick[] = [];
  const cnt = new Map<string, number>();
  stages.forEach((st, i) =>
    (best[i] ?? []).forEach((c) => {
      picks.push({ matchId: c.matchId, level: st.level, displacedId: c.displacedId });
      cnt.set(c.displacedId, (cnt.get(c.displacedId) ?? 0) + 1);
    })
  );
  let maxDisplaced = 0;
  cnt.forEach((v) => (maxDisplaced = Math.max(maxDisplaced, v)));
  return { picks, maxDisplaced, levels };
}

function search(
  stages: { level: number; cands: Cand[] }[],
  stageCap: number[],
  playerCap: number,
  ideal: number,
  playerCount: number
): { count: number; chosen: Cand[][] } {
  const usedMatch = new Set<string>();
  const usedPlayer = new Map<string, number>();
  const cur: Cand[][] = stages.map(() => []);
  let best: Cand[][] = stages.map(() => []);
  let bestCount = -1;
  let bestScore = Infinity; // Summe der Quadrate der Verschiebungen je Spieler → klein = gleichmäßig
  let score = 0;
  let budget = 300000;
  // bestmögliche Gleichverteilung (ideal Plätze auf playerCount Spieler)
  const q = playerCount > 0 ? Math.floor(ideal / playerCount) : 0;
  const rr = playerCount > 0 ? ideal % playerCount : 0;
  const bestPossible = rr * (q + 1) * (q + 1) + (playerCount - rr) * q * q;
  const finished = () => bestCount >= ideal && bestScore <= bestPossible;
  // restliche Kapazität ab Stufe i (für die Obergrenze)
  const restCap: number[] = new Array(stages.length + 1).fill(0);
  for (let i = stages.length - 1; i >= 0; i--) restCap[i] = restCap[i + 1] + stageCap[i];

  function dfs(i: number, from: number, count: number) {
    if (budget-- <= 0) return;
    if (count > bestCount || (count === bestCount && score < bestScore)) {
      bestCount = count;
      bestScore = score;
      best = cur.map((x) => x.slice());
    }
    if (finished() || i >= stages.length) return;
    const inStage = cur[i].length;
    if (count + (stageCap[i] - inStage) + restCap[i + 1] <= bestCount) return;
    if (inStage < stageCap[i]) {
      const cands = stages[i].cands;
      for (let c = from; c < cands.length; c++) {
        const x = cands[c];
        if (usedMatch.has(x.matchId) || (usedPlayer.get(x.displacedId) ?? 0) >= playerCap) continue;
        const had = usedPlayer.get(x.displacedId) ?? 0;
        usedMatch.add(x.matchId);
        usedPlayer.set(x.displacedId, had + 1);
        score += 2 * had + 1;
        cur[i].push(x);
        dfs(i, c + 1, count + 1);
        cur[i].pop();
        score -= 2 * had + 1;
        usedMatch.delete(x.matchId);
        usedPlayer.set(x.displacedId, had);
        if (finished() || budget <= 0) return;
      }
    }
    // weiter zur nächsten Stufe
    dfs(i + 1, 0, count);
  }
  dfs(0, 0, 0);
  return { count: Math.max(0, bestCount), chosen: best };
}

/**
 * Neue Startreihenfolge eines bisherigen Flippers:
 * Übernahme → L ersetzt X auf Platz k, X ans Ende; sonst L ans Ende.
 */
export function orderAfterLatecomer(slots: readonly string[], latecomerId: string, pick: LcPick | undefined): string[] {
  if (!pick) return [...slots, latecomerId];
  const order = slots.slice();
  order[pick.level] = latecomerId;
  order.push(pick.displacedId);
  return order;
}

/**
 * ➕ Variante 2: Reihenfolgen der K neuen Flipper.
 * F[j][0] = L. Die übrigen Plätze (Stufen 1..n) werden so verteilt, dass jeder bisherige Spieler auf jedem
 * neuen Flipper genau einmal steht und je Stufe insgesamt höchstens K Flipper hat (dann pausiert niemand).
 * Nacheinander je Flipper eine Zuordnung Spieler ↔ Stufe ("augmenting path"); Reste auf freie Stufen.
 * @param newOrders  neue Reihenfolgen der bisherigen Flipper (Index = Stufe)
 * @param oldPlayers alle bisherigen Spieler (ohne L)
 */
export function newMachineOrders(
  newOrders: readonly (readonly string[])[],
  oldPlayers: readonly string[],
  latecomerId: string,
  perStage: number
): string[][] {
  const K = Math.max(1, Math.floor(perStage));
  const n = oldPlayers.length; // Stufen 1..n auf jedem neuen Flipper
  const load: Map<string, number>[] = [];
  for (let k = 0; k <= n; k++) load.push(new Map());
  for (const o of newOrders) o.forEach((pid, k) => k <= n && load[k].set(String(pid), (load[k].get(String(pid)) ?? 0) + 1));
  const free = (pid: string, k: number) => (load[k].get(pid) ?? 0) < K;

  const out: string[][] = [];
  for (let j = 0; j < K; j++) {
    const playerAt = new Map<number, string>();
    const levelOf = new Map<string, number>();
    const tryAssign = (pid: string, seen: Set<number>): boolean => {
      for (let k = 1; k <= n; k++) {
        if (!free(pid, k) || seen.has(k)) continue;
        seen.add(k);
        const other = playerAt.get(k);
        if (other == null || tryAssign(other, seen)) {
          playerAt.set(k, pid);
          levelOf.set(pid, k);
          return true;
        }
      }
      return false;
    };
    // knappe Spieler (wenige freie Stufen) zuerst
    const order = oldPlayers
      .map(String)
      .map((pid) => ({ pid, f: Array.from({ length: n }, (_, i) => i + 1).filter((k) => free(pid, k)).length }))
      .sort((a, b) => a.f - b.f || (a.pid < b.pid ? -1 : 1))
      .map((x) => x.pid);
    for (const pid of order) tryAssign(pid, new Set());
    // nicht zuordenbar (dann gibt es einen Durchgang mehr) → auf freie Stufen
    const freeLevels: number[] = [];
    for (let k = 1; k <= n; k++) if (!playerAt.has(k)) freeLevels.push(k);
    for (const pid of order) {
      if (levelOf.has(pid)) continue;
      const k = freeLevels.shift();
      if (k == null) break;
      playerAt.set(k, pid);
      levelOf.set(pid, k);
    }
    playerAt.forEach((pid, k) => load[k].set(pid, (load[k].get(pid) ?? 0) + 1));
    const f: string[] = [latecomerId];
    for (let k = 1; k <= n; k++) {
      const pid = playerAt.get(k);
      if (pid) f.push(pid);
    }
    out.push(f);
  }
  return out;
}
