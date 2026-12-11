// 🔧 Round the Pinball: Flipper-Reparaturen mit Zeit-Gutschrift + ⏱️ Nachspielzeit (reine Logik, testbar).
//
// Ablauf:
// - Ein Spieler meldet am Handy "🔧 Flipper defekt" (status "pending") oder der Admin startet die
//   Reparatur selbst (status "confirmed"). Ab dann sammelt der Spieler Zeit – aber NUR, solange der
//   gemeinsame Durchgangs-Timer läuft (pausiert/aus = Uhr steht) und höchstens bis zu dessen Ende.
// - Der Admin bestätigt (✅) oder lehnt ab (❌). Nur bestätigte Zeit zählt.
// - "▶ Flipper läuft wieder" (nur Admin) beendet die Reparatur und legt die ⏱️ Nachspielzeit fest:
//     · Timer läuft noch  → Nachspielzeit beginnt NAHTLOS beim Timer-Ende (Spieler spielt einfach weiter)
//     · Timer pausiert    → beginnt beim Ende des Timers, sobald er wieder läuft
//     · Timer schon aus   → beginnt SOFORT (Reparatur hat länger gedauert als der Durchgang)
// - Läuft der Timer ab, während noch repariert wird: Uhr steht (Gutschrift endet mit dem Timer),
//   die Reparatur bleibt offen, bis der Admin "läuft wieder" drückt.
// - Beginnt ein neuer Durchgang (Countdown/Start), enden vergessene Reparaturen des alten Durchgangs;
//   ihre Nachspielzeit kann der Admin von Hand starten.
//
// Alle Zeiten sind SERVER-Millisekunden (Date.now() auf dem Server).

export type RepairStatus = "pending" | "confirmed" | "rejected";

export type RepairItem = {
  id: string;
  playerId: string;
  matchId: string;
  machineName: string | null;
  createdAt: number;
  by: "player" | "admin";
  status: RepairStatus;
  /** Reparatur läuft noch (Uhr kann laufen) */
  active: boolean;
  /** schon gesammelte Zeit */
  accMs: number;
  /** zählt seit (nur wenn der Timer läuft), sonst null */
  since: number | null;
  /** Ende des laufenden Timers – weiter wird nicht gezählt */
  capAt: number | null;
  endedAt: number | null;
  /** 👑 Admin-Reparatur gehört zu dieser Meldung (▶ "läuft wieder" beendet beide) */
  linkedTo: string | null;
  /** Ende des Durchgangs-Timers, in dem diese Reparatur gezählt hat */
  roundEndAt: number | null;
  /** ⏱️ Nachspielzeit: Beginn (Server-Zeit) – null = noch nicht festgelegt */
  extraAt: number | null;
  /** ⏱️ Nachspielzeit: Länge (beim Beenden der Reparatur festgelegt) */
  extraMs: number | null;
  /** ⏱️ beendet während der Pause → beginnt beim Ende des Timers, sobald er wieder läuft */
  extraWait: boolean;
  /** ⏱️ Spieler hat gespeichert = mit der Nachspielzeit fertig (Handy zeigt sie nicht mehr) */
  extraDoneAt?: number | null;
  /** ▶ Spieler hat den Flipper selbst wieder zum Laufen gebracht (Meldung gilt damit als bestätigt) */
  selfFixed?: boolean;
};

export type ExtraSlot = { playerId: string; matchId: string; machineName: string | null; ms: number };

/** ⏱️ Nachspielzeit eines Spielers an einem Flipper (mehrere Reparaturen zusammengezählt) */
export type ExtraWindow = {
  playerId: string;
  matchId: string;
  machineName: string | null;
  startAt: number;
  endsAt: number;
  ms: number;
  /** Kennung für Ansagen (ändert sich, wenn Zeit dazukommt) */
  key: string;
  /** ⏸ gerade pausiert (Zeit steht) */
  paused: boolean;
  /** ✅ Spieler hat gespeichert / beendet */
  done: boolean;
};

export type RotationRepairs = {
  /** 👑 Spieler, der der Admin ist (repariert selbst → bekommt auch Zeit) */
  adminPlayerId: string | null;
  items: RepairItem[];
  /** ⏸ alle laufenden Nachspielzeiten pausiert seit (Server-Zeit), sonst null */
  extraPausedAt: number | null;
};

/** Timer-Stand wie in tournaments.rotation_timer */
export type TimerLike = { state?: string | null; endAt?: number | null } | null | undefined;

/** So lange nach Ende der Nachspielzeit darf noch eingetragen werden (Score abtippen) */
export const EXTRA_GRACE_MS = 3 * 60 * 1000;

export function emptyRepairs(): RotationRepairs {
  return { adminPlayerId: null, items: [], extraPausedAt: null };
}

const num = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Gespeicherten Wert (jsonb) robust einlesen */
export function normalizeRepairs(raw: unknown): RotationRepairs {
  const r = (raw && typeof raw === "object" ? raw : {}) as { items?: unknown; adminPlayerId?: unknown; extraPausedAt?: unknown };
  const items: RepairItem[] = Array.isArray(r.items)
    ? (r.items as Record<string, unknown>[])
        .filter((x) => x && typeof x === "object" && x.id && x.playerId && x.matchId)
        .map((x) => ({
          id: String(x.id),
          playerId: String(x.playerId),
          matchId: String(x.matchId),
          machineName: x.machineName == null ? null : String(x.machineName),
          createdAt: num(x.createdAt),
          by: x.by === "admin" ? "admin" : "player",
          status: x.status === "confirmed" || x.status === "rejected" ? x.status : "pending",
          active: x.active === true,
          accMs: Math.max(0, num(x.accMs)),
          since: numOrNull(x.since),
          capAt: numOrNull(x.capAt),
          endedAt: numOrNull(x.endedAt),
          linkedTo: x.linkedTo == null ? null : String(x.linkedTo),
          roundEndAt: numOrNull(x.roundEndAt) ?? numOrNull(x.capAt),
          extraAt: numOrNull(x.extraAt),
          extraMs: numOrNull(x.extraMs),
          extraWait: x.extraWait === true,
          extraDoneAt: numOrNull(x.extraDoneAt),
          selfFixed: x.selfFixed === true,
        }))
    : [];
  return { adminPlayerId: r.adminPlayerId ? String(r.adminPlayerId) : null, items, extraPausedAt: numOrNull(r.extraPausedAt) };
}

/** Läuft der gemeinsame Timer gerade (und ist noch nicht abgelaufen)? */
export function timerRunningAt(timer: TimerLike, now: number): { running: boolean; endAt: number | null } {
  const endAt = numOrNull(timer?.endAt);
  const running = timer?.state === "running" && endAt != null && endAt > now;
  return { running, endAt: running ? endAt : null };
}

/** Gesammelte Zeit eines Eintrags bis jetzt */
export function repairCreditMs(it: RepairItem, now: number): number {
  let ms = it.accMs;
  if (it.since != null) {
    const until = it.capAt != null ? Math.min(now, it.capAt) : now;
    ms += Math.max(0, until - it.since);
  }
  return Math.max(0, ms);
}

/** Uhr anhalten (Zeit gutschreiben), Reparatur bleibt aktiv */
function freeze(it: RepairItem, now: number): RepairItem {
  return { ...it, accMs: repairCreditMs(it, now), since: null, capAt: null };
}

/** Reparatur beenden + Nachspielzeit festlegen (je nach Timer-Stand) */
function finish(it: RepairItem, now: number, timer: TimerLike): RepairItem {
  const f = freeze(it, now);
  const ms = Math.ceil(f.accMs / 1000) * 1000;
  const base = { ...f, active: false, endedAt: now, extraMs: ms };
  if (ms < 1000) return { ...base, extraAt: null, extraWait: false };
  const { running, endAt } = timerRunningAt(timer, now);
  if (running && endAt != null) return { ...base, extraAt: endAt, extraWait: false }; // nahtlos ab Timer-Ende
  if (timer?.state === "paused") return { ...base, extraAt: null, extraWait: true }; // beim Ende nach der Pause
  return { ...base, extraAt: now, extraWait: false }; // Timer schon aus → sofort
}

function newId(now: number): string {
  return `r${now.toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/** gehört die (aktive) Reparatur zu einem schon abgelaufenen Durchgang? */
function staleAt(it: RepairItem, now: number): boolean {
  return it.roundEndAt != null && it.roundEndAt <= now;
}

/**
 * Der gemeinsame Timer hat sich geändert (rotation-timer-Route):
 * - running  → aktive Reparaturen zählen ab jetzt (bis zum Timer-Ende); wartende Nachspielzeiten
 *              beginnen beim Ende dieses Timers; Reparaturen aus einem alten Durchgang enden
 * - paused   → Uhr steht, Reparatur bleibt aktiv
 * - off      → Timer abgelaufen: Uhr steht, Reparatur bleibt offen (Admin beendet sie → Nachspielzeit sofort);
 *              abgebrochen (Reset mitten im Durchgang): Reparatur endet
 * - prestart → neuer Durchgang beginnt: Reparaturen aus dem alten Durchgang enden
 */
export function applyTimerChange(r: RotationRepairs, stateIn: string, endAt: number | null, now: number): RotationRepairs {
  // "running" mit abgelaufenem Ende (Abmeldung noch nicht angekommen) = Timer ist aus
  const state = stateIn === "running" && (endAt == null || endAt <= now) ? "off" : stateIn;
  // ⏳ schon beendete Reparatur, deren Nachspielzeit erst am (alten) Timer-Ende beginnt
  const upcoming = (it: RepairItem) => !it.active && !it.extraWait && it.extraAt != null && it.extraAt > now;
  if (!r.items.some((it) => it.active || it.extraWait || upcoming(it))) return r;
  return {
    ...r,
    items: r.items.map((it) => {
      if (upcoming(it)) {
        // Pause → wartet aufs neue Ende; neues/korrigiertes Ende → wandert mit
        if (state === "paused") return { ...it, extraAt: null, extraWait: true };
        if (state === "running" && endAt != null && endAt > now) return { ...it, extraAt: endAt };
        // Timer vorzeitig aus / neuer Durchgang → wie bei "wartet": sofort
        if (state === "off" || state === "prestart") return { ...it, extraAt: now };
        return it;
      }
      if (it.extraWait) {
        if (state === "running" && endAt != null && endAt > now) return { ...it, extraWait: false, extraAt: endAt };
        if (state === "off" || state === "prestart") return { ...it, extraWait: false, extraAt: now };
        return it;
      }
      if (!it.active) return it;
      const f = freeze(it, now);
      const stale = staleAt(it, now);
      // Reparatur aus einem früheren Durchgang, nie beendet → endet jetzt (Nachspielzeit von Hand)
      const endStale = { ...f, active: false, endedAt: it.roundEndAt ?? now };
      if (state === "running" && endAt != null && endAt > now) {
        if (stale) return endStale;
        return { ...f, since: now, capAt: endAt, roundEndAt: endAt };
      }
      // Pause: Ende verschiebt sich → beim Weiterlaufen kommt das neue Ende (sonst gälte sie fälschlich als alt)
      if (state === "paused") return { ...f, roundEndAt: null };
      if (state === "off") {
        // Timer regulär abgelaufen → Reparatur läuft weiter, nur die Uhr steht
        if (stale) return f;
        return { ...f, active: false, endedAt: now };
      }
      // prestart / sonst: neuer Durchgang
      return stale ? endStale : { ...f, active: false, endedAt: now };
    }),
  };
}

export function activeRepairOf(r: RotationRepairs, playerId: string): RepairItem | null {
  return r.items.find((it) => it.active && it.playerId === String(playerId)) ?? null;
}

/** Neue Reparatur (Spieler-Meldung = pending, Admin = confirmed) */
export function startRepair(
  r: RotationRepairs,
  opts: {
    playerId: string;
    matchId: string;
    machineName: string | null;
    by: "player" | "admin";
    timer: TimerLike;
    now: number;
    /** Vorsprung (z. B. Weg vom PC) – nur wenn der Timer läuft */
    bonusMs?: number;
    /** "läuft schon seit …" (Admin am PC) – Flipper steht schon so lange; zählt immer */
    headStartMs?: number;
    linkedTo?: string | null;
  }
): { ok: true; repairs: RotationRepairs; item: RepairItem } | { ok: false; error: string } {
  if (activeRepairOf(r, opts.playerId)) return { ok: false, error: "Für diesen Spieler läuft schon eine Reparatur" };
  const { running, endAt } = timerRunningAt(opts.timer, opts.now);
  const item: RepairItem = {
    id: newId(opts.now),
    playerId: String(opts.playerId),
    matchId: String(opts.matchId),
    machineName: opts.machineName,
    createdAt: opts.now,
    by: opts.by,
    status: opts.by === "admin" ? "confirmed" : "pending",
    active: true,
    accMs: (running ? Math.max(0, opts.bonusMs ?? 0) : 0) + Math.max(0, opts.headStartMs ?? 0),
    since: running ? opts.now : null,
    capAt: running ? endAt : null,
    endedAt: null,
    linkedTo: opts.linkedTo ?? null,
    roundEndAt: running ? endAt : null,
    extraAt: null,
    extraMs: null,
    extraWait: false,
  };
  return { ok: true, repairs: { ...r, items: [...r.items, item] }, item };
}

/**
 * ✏️ Zeit von Hand korrigieren (+/−). Die Uhr läuft (falls sie läuft) einfach weiter.
 * Abziehen: erst von der gesammelten Zeit, der Rest verschiebt den Startpunkt der laufenden Uhr – nie unter 0.
 * Ist die Reparatur schon beendet, ändert sich die Nachspielzeit mit (nie unter 0).
 */
export function adjustRepair(r: RotationRepairs, id: string, deltaMs: number, now: number): RotationRepairs {
  return {
    ...r,
    items: r.items.map((it) => {
      if (it.id !== id) return it;
      const extraMs = it.extraMs != null ? Math.max(0, it.extraMs + deltaMs) : it.extraMs;
      if (deltaMs >= 0) return { ...it, accMs: it.accMs + deltaMs, extraMs };
      let take = -deltaMs;
      const fromAcc = Math.min(it.accMs, take);
      take -= fromAcc;
      let since = it.since;
      if (take > 0 && since != null) {
        const lim = it.capAt != null ? Math.min(now, it.capAt) : now;
        since = Math.min(lim, since + take);
      }
      return { ...it, accMs: it.accMs - fromAcc, since, extraMs };
    }),
  };
}

/** "▶ Flipper läuft wieder" – beendet auch die verknüpfte Reparatur (Spieler ↔ 👑 Admin) + legt Nachspielzeit fest */
export function stopRepair(r: RotationRepairs, id: string, now: number, timer: TimerLike = null): RotationRepairs {
  const target = r.items.find((it) => it.id === id);
  const ids = new Set<string>([id]);
  if (target?.linkedTo) ids.add(target.linkedTo);
  for (const it of r.items) if (it.linkedTo === id) ids.add(it.id);
  return {
    ...r,
    items: r.items.map((it) => (ids.has(it.id) && it.active ? finish(it, now, timer) : it)),
  };
}

/**
 * ▶ Spieler beendet seine EIGENE Reparatur selbst (Kleinigkeit behoben): wie stopRepair, und eine noch offene
 * Meldung gilt damit als bestätigt (Admin muss nichts mehr tun) → Nachspielzeit steht gleich fest.
 */
export function selfStopRepair(r: RotationRepairs, id: string, now: number, timer: TimerLike = null): RotationRepairs {
  const stopped = stopRepair(r, id, now, timer);
  return {
    ...stopped,
    items: stopped.items.map((it) =>
      it.id === id ? { ...it, selfFixed: true, status: it.status === "pending" ? "confirmed" : it.status } : it
    ),
  };
}

/** ⏱️ Nachspielzeit von Hand starten (Reparatur aus altem Durchgang, die nie "läuft wieder" bekam) */
export function startExtraNow(r: RotationRepairs, id: string, now: number): { ok: true; repairs: RotationRepairs } | { ok: false; error: string } {
  const it = r.items.find((x) => x.id === id);
  if (!it) return { ok: false, error: "Reparatur nicht gefunden" };
  if (it.active) return { ok: false, error: "Erst \"Flipper läuft wieder\" drücken" };
  if (it.extraAt != null) return { ok: false, error: "Die Nachspielzeit ist schon festgelegt" };
  const ms = Math.ceil((it.extraMs ?? repairCreditMs(it, now)) / 1000) * 1000;
  if (ms < 1000) return { ok: false, error: "Keine Zeit gutgeschrieben" };
  return {
    ok: true,
    repairs: { ...r, items: r.items.map((x) => (x.id === id ? { ...x, extraAt: now, extraMs: ms, extraWait: false } : x)) },
  };
}

/** ⏱️ mehrere Reparaturen (gleicher Spieler + Flipper) gemeinsam starten → eine zusammengezählte Nachspielzeit */
export function startExtraGroup(r: RotationRepairs, ids: string[], now: number): { ok: true; repairs: RotationRepairs } | { ok: false; error: string } {
  let cur = r;
  let started = 0;
  for (const id of ids) {
    const x = startExtraNow(cur, id, now);
    if (x.ok) {
      cur = x.repairs;
      started++;
    }
  }
  return started ? { ok: true, repairs: cur } : { ok: false, error: "Nichts zu starten" };
}

/** ✏️ Korrektur auf eine Gruppe (gleicher Spieler + Flipper): Plus aufs neueste, Minus der Reihe nach (nie unter 0) */
export function adjustGroup(r: RotationRepairs, ids: string[], deltaMs: number, now: number): RotationRepairs {
  const its = ids.map((id) => r.items.find((x) => x.id === id)).filter((x): x is RepairItem => !!x);
  if (!its.length) return r;
  if (deltaMs >= 0) return adjustRepair(r, its[0].id, deltaMs, now);
  let left = -deltaMs;
  let cur = r;
  for (const it of its) {
    if (left <= 0) break;
    const have = it.extraMs != null && !it.active ? it.extraMs : repairCreditMs(it, now);
    const take = Math.min(have, left);
    if (take > 0) cur = adjustRepair(cur, it.id, -take, now);
    left -= take;
  }
  return cur;
}

/** 🗑 wartende Nachspielzeit verwerfen (z. B. Spieler ist längst weiter, Gutschrift nicht mehr nötig) */
export function discardExtra(r: RotationRepairs, ids: string[], now: number): RotationRepairs {
  const set = new Set(ids);
  return {
    ...r,
    items: r.items.map((it) => (set.has(it.id) && !it.active ? { ...it, extraAt: now, extraMs: 0, extraWait: false } : it)),
  };
}

/** braucht der (beendete) Eintrag noch einen Hand-Start der Nachspielzeit? */
export function needsExtraStart(it: RepairItem, now: number): boolean {
  return !it.active && !it.extraWait && it.extraAt == null && it.status === "confirmed" && repairCreditMs(it, now) >= 1000;
}

export function setAdminPlayer(r: RotationRepairs, playerId: string | null): RotationRepairs {
  return { ...r, adminPlayerId: playerId ? String(playerId) : null };
}

/** ✅ bestätigen / ❌ ablehnen (ablehnen beendet die Uhr, ohne Nachspielzeit) */
export function setRepairStatus(r: RotationRepairs, id: string, status: RepairStatus, now: number): RotationRepairs {
  return {
    ...r,
    items: r.items.map((it) => {
      if (it.id !== id) return it;
      const next = { ...it, status };
      // ✅ erst nach dem Beenden bestätigt (Spieler hat selbst "läuft wieder" gedrückt):
      //    Nachspielzeit kann nicht vor der Bestätigung begonnen haben → beginnt jetzt
      if (status === "confirmed" && !it.active && it.extraAt != null && it.extraAt < now) return { ...next, extraAt: now };
      return status === "rejected" && it.active
        ? { ...freeze(next, now), active: false, endedAt: now, extraAt: null, extraMs: null, extraWait: false }
        : next;
    }),
  };
}

export function pendingRepairs(r: RotationRepairs): RepairItem[] {
  return r.items.filter((it) => it.status === "pending");
}

/** Bestätigte Gutschriften je Spieler + Flipper (auf volle Sekunden aufgerundet, ab 1 s) */
export function creditTotals(r: RotationRepairs, now: number): ExtraSlot[] {
  const map = new Map<string, ExtraSlot>();
  for (const it of r.items) {
    if (it.status !== "confirmed") continue;
    const k = `${it.playerId}:${it.matchId}`;
    const cur = map.get(k) ?? { playerId: it.playerId, matchId: it.matchId, machineName: it.machineName, ms: 0 };
    cur.ms += repairCreditMs(it, now);
    map.set(k, cur);
  }
  return Array.from(map.values())
    .map((s) => ({ ...s, ms: Math.ceil(s.ms / 1000) * 1000 }))
    .filter((s) => s.ms >= 1000);
}

/**
 * ⏱️ Alle festgelegten Nachspielzeiten (bestätigt, ≥ 1 s), je Spieler + Flipper + Beginn zusammengefasst.
 * Enthält auch noch nicht begonnene (startAt in der Zukunft = nahtlos ab Timer-Ende) und gerade vorbei
 * (bis endsAt + graceMs).
 */
export function extraWindows(r: RotationRepairs, now: number, graceMs = EXTRA_GRACE_MS): ExtraWindow[] {
  const map = new Map<string, ExtraWindow>();
  const pAt = r.extraPausedAt;
  for (const it of r.items) {
    if (it.status !== "confirmed" || it.extraAt == null || !it.extraMs || it.extraMs < 1000) continue;
    const k = `${it.playerId}:${it.matchId}:${it.extraAt}`;
    const cur = map.get(k) ?? {
      playerId: it.playerId,
      matchId: it.matchId,
      machineName: it.machineName,
      startAt: it.extraAt,
      endsAt: it.extraAt,
      ms: 0,
      key: "",
      paused: false,
      done: true,
    };
    cur.ms += it.extraMs;
    if (it.extraDoneAt == null) cur.done = false;
    cur.endsAt = cur.startAt + cur.ms;
    cur.key = `${k}:${cur.ms}`;
    map.set(k, cur);
  }
  // ⏸ Pause: lief die Nachspielzeit beim Pausieren, steht ihre Zeit (Fenster wandert mit der Uhr mit)
  if (pAt != null) {
    for (const w of Array.from(map.values())) {
      if (w.startAt <= pAt && w.endsAt > pAt) {
        const d = Math.max(0, now - pAt);
        w.startAt += d;
        w.endsAt += d;
        w.paused = true;
      }
    }
  }
  return Array.from(map.values())
    .filter((w) => now <= w.endsAt + graceMs)
    .sort((a, b) => a.endsAt - b.endsAt);
}

/** Nachspielzeit eines Spielers (bevorstehend, läuft oder gerade vorbei inkl. Nachfrist) */
export function extraSlotFor(
  r: RotationRepairs,
  playerId: string,
  now: number,
  graceMs = EXTRA_GRACE_MS
): { slot: ExtraSlot; startAt: number; endsAt: number; leftMs: number; started: boolean; paused: boolean } | null {
  const w = extraWindows(r, now, graceMs).find((x) => x.playerId === String(playerId) && !x.done);
  if (!w) return null;
  return {
    slot: { playerId: w.playerId, matchId: w.matchId, machineName: w.machineName, ms: w.ms },
    startAt: w.startAt,
    endsAt: w.endsAt,
    leftMs: Math.max(0, Math.min(w.ms, w.endsAt - now)),
    started: now >= w.startAt,
    paused: w.paused,
  };
}

/** läuft gerade irgendeine Nachspielzeit (oder ist pausiert)? */
export function extraActive(r: RotationRepairs, now: number): boolean {
  return extraWindows(r, now, 0).some((w) => w.paused || (now >= w.startAt && now < w.endsAt));
}

/** ⏸ alle laufenden Nachspielzeiten anhalten */
export function pauseExtra(r: RotationRepairs, now: number): { ok: true; repairs: RotationRepairs } | { ok: false; error: string } {
  if (r.extraPausedAt != null) return { ok: false, error: "Die Nachspielzeit ist schon pausiert" };
  if (!extraWindows(r, now, 0).some((w) => now >= w.startAt && now < w.endsAt)) return { ok: false, error: "Gerade läuft keine Nachspielzeit" };
  return { ok: true, repairs: { ...r, extraPausedAt: now } };
}

/** ▶ weiter: Nachspielzeiten, die beim Pausieren liefen, verschieben sich um die Pausenlänge */
export function resumeExtra(r: RotationRepairs, now: number): RotationRepairs {
  const pAt = r.extraPausedAt;
  if (pAt == null) return r;
  const d = Math.max(0, now - pAt);
  // Fenster (je Spieler + Flipper + Beginn), die beim Pausieren liefen
  const running = new Set(
    extraWindows({ ...r, extraPausedAt: null }, pAt, 0)
      .filter((w) => w.startAt <= pAt && w.endsAt > pAt)
      .map((w) => `${w.playerId}:${w.matchId}:${w.startAt}`)
  );
  return {
    ...r,
    extraPausedAt: null,
    items: r.items.map((it) =>
      it.extraAt != null && running.has(`${it.playerId}:${it.matchId}:${it.extraAt}`) ? { ...it, extraAt: it.extraAt + d } : it
    ),
  };
}

/**
 * ⏹ Alle Scores des Durchgangs sind eingetragen → jede laufende oder noch bevorstehende Nachspielzeit endet jetzt
 * (Länge wird auf die schon gespielte Zeit gekürzt, bevorstehende/wartende entfallen).
 */
export function endExtraEarly(r: RotationRepairs, now: number): RotationRepairs {
  const base = resumeExtra(r, now);
  return {
    ...base,
    items: base.items.map((it) => {
      if (it.extraWait) return { ...it, extraWait: false, extraMs: 0 };
      if (it.extraAt == null || !it.extraMs) return it;
      if (it.extraAt + it.extraMs <= now) return it; // schon vorbei
      return { ...it, extraMs: Math.max(0, now - it.extraAt) };
    }),
  };
}

/**
 * ✅ Spieler speichert in der Nachspielzeit = fertig an diesem Flipper: seine Nachspielzeit dort endet jetzt
 * (bevorstehende/wartende entfallen, laufende wird auf die gespielte Zeit gekürzt) und gilt als erledigt.
 */
export function endMyExtra(r: RotationRepairs, playerId: string, matchId: string, now: number): RotationRepairs {
  const pAt = r.extraPausedAt;
  return {
    ...r,
    items: r.items.map((it) => {
      if (it.playerId !== String(playerId) || it.matchId !== String(matchId) || it.active) return it;
      if (it.extraWait) return { ...it, extraWait: false, extraMs: 0, extraDoneAt: now };
      if (it.extraAt == null || !it.extraMs || it.extraDoneAt != null) return it;
      const end = it.extraAt + it.extraMs;
      // pausiert, während sie lief → gespielt bis zur Pause
      const cut = pAt != null && it.extraAt <= pAt && end > pAt ? pAt : now;
      if (end <= cut) return { ...it, extraDoneAt: now }; // schon vorbei
      return { ...it, extraMs: Math.max(0, cut - it.extraAt), extraDoneAt: now };
    }),
  };
}

/** m:ss */
export function fmtRepairMs(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
