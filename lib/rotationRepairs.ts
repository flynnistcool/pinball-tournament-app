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
};

export type RotationRepairs = {
  /** 👑 Spieler, der der Admin ist (repariert selbst → bekommt auch Zeit) */
  adminPlayerId: string | null;
  items: RepairItem[];
};

/** Timer-Stand wie in tournaments.rotation_timer */
export type TimerLike = { state?: string | null; endAt?: number | null } | null | undefined;

/** So lange nach Ende der Nachspielzeit darf noch eingetragen werden (Score abtippen) */
export const EXTRA_GRACE_MS = 3 * 60 * 1000;

export function emptyRepairs(): RotationRepairs {
  return { adminPlayerId: null, items: [] };
}

const num = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Gespeicherten Wert (jsonb) robust einlesen */
export function normalizeRepairs(raw: unknown): RotationRepairs {
  const r = (raw && typeof raw === "object" ? raw : {}) as { items?: unknown; adminPlayerId?: unknown };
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
        }))
    : [];
  return { adminPlayerId: r.adminPlayerId ? String(r.adminPlayerId) : null, items };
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
export function applyTimerChange(r: RotationRepairs, state: string, endAt: number | null, now: number): RotationRepairs {
  if (!r.items.some((it) => it.active || it.extraWait)) return r;
  return {
    ...r,
    items: r.items.map((it) => {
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
    };
    cur.ms += it.extraMs;
    cur.endsAt = cur.startAt + cur.ms;
    cur.key = `${k}:${cur.ms}`;
    map.set(k, cur);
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
): { slot: ExtraSlot; startAt: number; endsAt: number; leftMs: number; started: boolean } | null {
  const w = extraWindows(r, now, graceMs).find((x) => x.playerId === String(playerId));
  if (!w) return null;
  return {
    slot: { playerId: w.playerId, matchId: w.matchId, machineName: w.machineName, ms: w.ms },
    startAt: w.startAt,
    endsAt: w.endsAt,
    leftMs: Math.max(0, Math.min(w.ms, w.endsAt - now)),
    started: now >= w.startAt,
  };
}

/** m:ss */
export function fmtRepairMs(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
