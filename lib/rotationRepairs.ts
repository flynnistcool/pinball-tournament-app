// 🔧 Round the Pinball: Flipper-Reparaturen mit Zeit-Gutschrift + ⏱️ Nachspielzeit (reine Logik, testbar).
//
// Ablauf:
// - Ein Spieler meldet am Handy "🔧 Flipper defekt" (status "pending") oder der Admin startet die
//   Reparatur selbst (status "confirmed"). Ab dann sammelt der Spieler Zeit – aber NUR, solange der
//   gemeinsame Durchgangs-Timer läuft (pausiert/aus = Uhr steht) und höchstens bis zu dessen Ende.
// - "▶ Flipper läuft wieder" beendet die Reparatur. Endet der Durchgang (Timer aus/neuer Countdown),
//   endet sie automatisch – der Spieler wechselt ja zum nächsten Flipper.
// - Der Admin bestätigt (✅) oder lehnt ab (❌). Nur bestätigte Zeit zählt.
// - Nachspielzeit: Alle bestätigten Gutschriften (je Spieler + Flipper zusammengezählt) werden am Ende
//   gleichzeitig gestartet – jeder mit eigenem Countdown, nur an "seinem" Flipper.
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
};

export type ExtraSlot = { playerId: string; matchId: string; machineName: string | null; ms: number };

export type RotationRepairs = {
  /** 👑 Spieler, der der Admin ist (repariert selbst → bekommt auch Zeit) */
  adminPlayerId: string | null;
  items: RepairItem[];
  /** ⏱️ Nachspielzeit (gestartet) – jeder Slot endet bei startedAt + ms */
  extra: { startedAt: number; slots: ExtraSlot[] } | null;
};

/** Timer-Stand wie in tournaments.rotation_timer */
export type TimerLike = { state?: string | null; endAt?: number | null } | null | undefined;

/** So lange nach Ende der Nachspielzeit darf noch eingetragen werden (Score abtippen) */
export const EXTRA_GRACE_MS = 3 * 60 * 1000;

export function emptyRepairs(): RotationRepairs {
  return { adminPlayerId: null, items: [], extra: null };
}

const num = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Gespeicherten Wert (jsonb) robust einlesen */
export function normalizeRepairs(raw: unknown): RotationRepairs {
  const r = (raw && typeof raw === "object" ? raw : {}) as { items?: unknown; extra?: unknown; adminPlayerId?: unknown };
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
        }))
    : [];
  let extra: RotationRepairs["extra"] = null;
  const e = r.extra as { startedAt?: unknown; slots?: unknown } | null | undefined;
  if (e && typeof e === "object" && numOrNull(e.startedAt) != null && Array.isArray(e.slots)) {
    extra = {
      startedAt: num(e.startedAt),
      slots: (e.slots as Record<string, unknown>[])
        .filter((s) => s && s.playerId && s.matchId)
        .map((s) => ({
          playerId: String(s.playerId),
          matchId: String(s.matchId),
          machineName: s.machineName == null ? null : String(s.machineName),
          ms: Math.max(0, num(s.ms)),
        })),
    };
  }
  return { adminPlayerId: r.adminPlayerId ? String(r.adminPlayerId) : null, items, extra };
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

function newId(now: number): string {
  return `r${now.toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/**
 * Der gemeinsame Timer hat sich geändert (rotation-timer-Route):
 * - running → aktive Reparaturen zählen ab jetzt (bis zum Timer-Ende)
 * - paused  → Uhr steht, Reparatur bleibt aktiv
 * - off / prestart → Durchgang vorbei → aktive Reparaturen enden
 */
export function applyTimerChange(r: RotationRepairs, state: string, endAt: number | null, now: number): RotationRepairs {
  if (!r.items.some((it) => it.active)) return r;
  return {
    ...r,
    items: r.items.map((it) => {
      if (!it.active) return it;
      const f = freeze(it, now);
      // der Timer, in dem die Uhr lief, ist schon abgelaufen → dieser Durchgang ist vorbei
      if (it.since != null && it.capAt != null && it.capAt <= now) return { ...f, active: false, endedAt: it.capAt };
      if (state === "running" && endAt != null && endAt > now) return { ...f, since: now, capAt: endAt };
      if (state === "paused") return f;
      return { ...f, active: false, endedAt: now };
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
    /** Vorsprung (z. B. 10 s Weg vom PC) – nur wenn der Timer läuft */
    bonusMs?: number;
    /** "läuft schon seit …" (Admin am PC) – Flipper steht schon so lange; zählt immer */
    headStartMs?: number;
    linkedTo?: string | null;
  }
): { ok: true; repairs: RotationRepairs; item: RepairItem } | { ok: false; error: string } {
  if (r.extra) return { ok: false, error: "Die Nachspielzeit läuft schon – keine neuen Reparaturen mehr" };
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
  };
  return { ok: true, repairs: { ...r, items: [...r.items, item] }, item };
}

/**
 * ✏️ Zeit von Hand korrigieren (+/−). Die Uhr läuft (falls sie läuft) einfach weiter.
 * Abziehen: erst von der gesammelten Zeit, der Rest verschiebt den Startpunkt der laufenden Uhr – nie unter 0.
 */
export function adjustRepair(r: RotationRepairs, id: string, deltaMs: number, now: number): RotationRepairs {
  return {
    ...r,
    items: r.items.map((it) => {
      if (it.id !== id) return it;
      if (deltaMs >= 0) return { ...it, accMs: it.accMs + deltaMs };
      let take = -deltaMs;
      const fromAcc = Math.min(it.accMs, take);
      take -= fromAcc;
      let since = it.since;
      if (take > 0 && since != null) {
        const lim = it.capAt != null ? Math.min(now, it.capAt) : now;
        since = Math.min(lim, since + take);
      }
      return { ...it, accMs: it.accMs - fromAcc, since };
    }),
  };
}

/** "▶ Flipper läuft wieder" – beendet auch die verknüpfte Reparatur (Spieler ↔ 👑 Admin) */
export function stopRepair(r: RotationRepairs, id: string, now: number): RotationRepairs {
  const target = r.items.find((it) => it.id === id);
  const ids = new Set<string>([id]);
  if (target?.linkedTo) ids.add(target.linkedTo);
  for (const it of r.items) if (it.linkedTo === id) ids.add(it.id);
  return {
    ...r,
    items: r.items.map((it) => (ids.has(it.id) && it.active ? { ...freeze(it, now), active: false, endedAt: now } : it)),
  };
}

export function setAdminPlayer(r: RotationRepairs, playerId: string | null): RotationRepairs {
  return { ...r, adminPlayerId: playerId ? String(playerId) : null };
}

/** ✅ bestätigen / ❌ ablehnen (ablehnen beendet die Uhr) */
export function setRepairStatus(r: RotationRepairs, id: string, status: RepairStatus, now: number): RotationRepairs {
  return {
    ...r,
    items: r.items.map((it) => {
      if (it.id !== id) return it;
      const next = { ...it, status };
      return status === "rejected" && it.active ? { ...freeze(next, now), active: false, endedAt: now } : next;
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

/** ⏱️ Nachspielzeit starten: laufende Reparaturen enden, bestätigte Zeit wird verteilt */
export function startExtraTime(r: RotationRepairs, now: number): { ok: true; repairs: RotationRepairs } | { ok: false; error: string } {
  if (r.extra) return { ok: false, error: "Die Nachspielzeit läuft schon" };
  const stopped: RotationRepairs = {
    ...r,
    items: r.items.map((it) => (it.active ? { ...freeze(it, now), active: false, endedAt: now } : it)),
  };
  const slots = creditTotals(stopped, now);
  if (!slots.length) return { ok: false, error: "Keine bestätigte Gutschrift – Nachspielzeit nicht nötig" };
  return { ok: true, repairs: { ...stopped, extra: { startedAt: now, slots } } };
}

export function endExtraTime(r: RotationRepairs): RotationRepairs {
  return { ...r, extra: null };
}

/** Nachspielzeit eines Spielers (läuft oder gerade vorbei, inkl. Nachfrist zum Eintragen) */
export function extraSlotFor(
  r: RotationRepairs,
  playerId: string,
  now: number,
  graceMs = EXTRA_GRACE_MS
): { slot: ExtraSlot; endsAt: number; leftMs: number } | null {
  if (!r.extra) return null;
  const slot = r.extra.slots.find((s) => s.playerId === String(playerId));
  if (!slot) return null;
  const endsAt = r.extra.startedAt + slot.ms;
  if (now > endsAt + graceMs) return null;
  return { slot, endsAt, leftMs: Math.max(0, endsAt - now) };
}

/** m:ss */
export function fmtRepairMs(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
