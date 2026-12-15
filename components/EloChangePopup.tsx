"use client";

// 📈 Elo-Popup: zeigt nach jeder fertigen Runde (RtP: Durchgang) bzw. jedem Finale-Spiel kurz,
//    wer wie viel Elo gewonnen/verloren hat. Quelle: elo_last vom Server (tournament_ratings.last_delta).
//    Auslöser = elo_last hat sich geändert. Pro Gerät + Turnier gemerkt (localStorage) → Neuladen zeigt nichts doppelt;
//    beim allerersten Öffnen wird nur gemerkt, nicht gezeigt (kein altes Popup).
//    TV: kompakt oben ohne Abdunkeln (verdeckt keine anderen Meldungen). Admin: mittig. Handy: Karte oben.
import { useEffect, useRef, useState } from "react";
import { notifSetting } from "@/lib/notifications";
import { playSoundById } from "@/lib/playSound";
import { useNotificationSettings } from "@/components/useNotificationSettings";

type Variant = "admin" | "tv" | "phone";

type Entry = { id: string; name: string; delta: number };

/** Standard-Anzeigedauer (falls in 🔔 Meldungen & Sounds nichts steht); Handy: null = bleibt bis Antippen */
const SHOW_MS: Record<Variant, number | null> = { admin: 15000, tv: 18000, phone: null };

const KEYFRAMES = `
@keyframes pbEloIn { from { opacity: 0; transform: translateY(-14px) scale(.97); } to { opacity: 1; transform: none; } }
@keyframes pbEloFade { from { opacity: 0; } to { opacity: 1; } }
@keyframes pbEloBar { from { transform: scaleX(1); } to { transform: scaleX(0); } }
@keyframes pbEloRow { from { opacity: 0; transform: translateX(-8px); } to { opacity: 1; transform: none; } }
`;

function signatureOf(m: Record<string, number>): string {
  return Object.keys(m)
    .sort()
    .map((k) => `${k}:${Number(m[k]).toFixed(3)}`)
    .join("|");
}

function fmt(d: number): string {
  const r = Math.round(d);
  if (r === 0) return "±0";
  return r > 0 ? `+${r}` : `−${Math.abs(r)}`;
}

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* privater Modus o. Ä. – dann eben ohne Merken */
  }
}

/** Restzeit-Balken unten in der Karte */
function TimeBar({ ms }: { ms: number }) {
  return (
    <div className="absolute inset-x-0 bottom-0 h-1 overflow-hidden bg-white/10">
      <div
        className="h-full origin-left bg-gradient-to-r from-sky-400 via-violet-400 to-fuchsia-400"
        style={{ animation: `pbEloBar ${ms}ms linear forwards` }}
      />
    </div>
  );
}

function DeltaPill({ delta, size }: { delta: number; size: "sm" | "md" }) {
  const r = Math.round(delta);
  const tone =
    r > 0
      ? "bg-emerald-400/15 text-emerald-300 ring-emerald-400/30"
      : r < 0
        ? "bg-rose-400/15 text-rose-300 ring-rose-400/30"
        : "bg-white/10 text-slate-300 ring-white/15";
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full font-extrabold tabular-nums ring-1 ${tone} ${
        size === "md" ? "px-3 py-0.5 text-xl" : "px-2.5 py-0.5 text-base"
      }`}
    >
      <span className={size === "md" ? "text-sm" : "text-[11px]"}>{r > 0 ? "▲" : r < 0 ? "▼" : "•"}</span>
      {fmt(delta)}
    </span>
  );
}

export default function EloChangePopup({
  code,
  eloLast,
  names,
  variant,
  onlyProfileId,
  ratings,
  soundOn = true,
}: {
  code: string;
  /** Profil → letzte Änderung (≠ 0); null/undefined = nicht verfügbar → nie zeigen */
  eloLast: Record<string, number> | null | undefined;
  /** Profil → Name */
  names: Record<string, string>;
  variant: Variant;
  /** Handy: nur die eigene Änderung zeigen */
  onlyProfileId?: string | null;
  /** Profil → aktuelle Elo (klein daneben); wird beim Anzeigen frisch gelesen */
  ratings?: Record<string, number>;
  /** TV: Ton erst nach „🔊 Ton aktivieren“ */
  soundOn?: boolean;
}) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [ms, setMs] = useState<number | null>(SHOW_MS[variant]);
  // 🔔 Meldungen & Sounds: an/aus, Dauer, Ton je Gerät (Art "eloChange")
  const ns = useNotificationSettings();
  const nsRef = useRef(ns);
  nsRef.current = ns;
  const soundRef = useRef(soundOn);
  soundRef.current = soundOn;
  const [showId, setShowId] = useState(0); // neu starten der Animationen je Popup
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const namesRef = useRef(names);
  namesRef.current = names;

  const sig = eloLast && typeof eloLast === "object" ? signatureOf(eloLast) : null;

  useEffect(() => {
    if (sig == null || !eloLast || !code) return;
    const key = `pb_elo_popup:${String(code).toUpperCase()}:${variant}`;
    const stored = readStored(key);
    writeStored(key, sig);
    if (stored === null || stored === sig) return; // erstes Öffnen bzw. schon gezeigt
    if (Object.keys(eloLast).length === 0) return;

    let list: Entry[] = Object.entries(eloLast).map(([id, delta]) => ({
      id,
      name: namesRef.current[id] ?? "?",
      delta: Number(delta),
    }));
    if (variant === "phone") {
      if (!onlyProfileId) return;
      list = list.filter((e) => e.id === String(onlyProfileId));
      if (list.length === 0) return; // eigener Wert unverändert → nichts zeigen
    }
    list.sort((a, b) => b.delta - a.delta || a.name.localeCompare(b.name, "de"));
    const st = notifSetting(nsRef.current, "eloChange", variant);
    if (!st.enabled) return; // in 🔔 ausgeschaltet
    const showMs = variant === "phone" ? null : st.ms ?? SHOW_MS[variant];
    setMs(showMs);
    if (st.sound !== "none" && soundRef.current) playSoundById(st.sound, st.volume);
    setEntries(list);
    setShowId((n) => n + 1);
    if (timerRef.current) clearTimeout(timerRef.current);
    if (showMs != null) timerRef.current = setTimeout(() => setEntries(null), showMs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, code, variant, onlyProfileId]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  if (!entries || entries.length === 0) return null;
  const close = () => setEntries(null);
  const eloOf = (id: string): number | null => {
    const v = ratings?.[id];
    return typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null;
  };

  // 📱 Handy: nur die eigene Änderung, als Karte oben
  if (variant === "phone") {
    const e = entries[0];
    const r = Math.round(e.delta);
    const bg =
      r > 0
        ? "from-emerald-500 via-teal-500 to-cyan-600"
        : r < 0
          ? "from-rose-500 via-red-500 to-orange-500"
          : "from-slate-600 via-slate-700 to-slate-800";
    return (
      <div key={showId} className="fixed inset-x-0 top-3 z-[9999] flex justify-center px-3" onClick={close}>
        <style>{KEYFRAMES}</style>
        <div
          className={`relative w-full max-w-sm overflow-hidden rounded-3xl bg-gradient-to-br ${bg} px-5 py-4 text-white shadow-2xl shadow-black/30 ring-1 ring-white/20`}
          style={{ animation: "pbEloIn .45s cubic-bezier(.2,.9,.3,1.2) both" }}
        >
          <div className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full bg-white/15 blur-2xl" />
          <div className="relative flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/75">Deine Elo</div>
              <div className="mt-0.5 text-sm font-medium text-white/90">
                {r > 0 ? "Stark gespielt!" : r < 0 ? "Nächstes Mal holst du's zurück" : "Unverändert"}
              </div>
            </div>
            <div className="flex items-baseline gap-1 text-5xl font-black tabular-nums drop-shadow">
              <span className="text-2xl">{r > 0 ? "▲" : r < 0 ? "▼" : ""}</span>
              {fmt(e.delta)}
            </div>
          </div>
          {eloOf(e.id) != null && (
            <div className="relative mt-1 text-right text-xs font-semibold tabular-nums text-white/80">Elo jetzt: {eloOf(e.id)}</div>
          )}
          <div className="relative mt-2 text-center text-[11px] font-medium text-white/70">Antippen zum Schließen</div>
        </div>
      </div>
    );
  }

  const tv = variant === "tv";
  const n = entries.length;
  const cols = tv ? (n > 14 ? 3 : n > 6 ? 2 : 1) : n > 8 ? 2 : 1;
  const rows = Math.ceil(n / cols);
  const ups = entries.filter((e) => Math.round(e.delta) > 0).length;
  const downs = entries.filter((e) => Math.round(e.delta) < 0).length;

  const card = (
    <div
      className={`relative w-full overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-indigo-950 to-violet-900 text-white shadow-2xl shadow-black/40 ring-1 ring-white/10 ${
        tv ? (cols === 3 ? "max-w-5xl" : cols === 2 ? "max-w-3xl" : "max-w-md") + " px-6 pb-6 pt-4" : (cols === 2 ? "max-w-2xl" : "max-w-md") + " px-5 pb-6 pt-4"
      }`}
      style={{ animation: "pbEloIn .5s cubic-bezier(.2,.9,.3,1.2) both" }}
      onClick={tv ? undefined : (ev) => ev.stopPropagation()}
    >
      {/* weiche Lichtflecken im Hintergrund */}
      <div className="pointer-events-none absolute -left-16 -top-20 h-56 w-56 rounded-full bg-fuchsia-500/25 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -right-10 h-64 w-64 rounded-full bg-sky-500/20 blur-3xl" />

      <div className="relative flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className={`grid place-items-center rounded-xl bg-white/10 ring-1 ring-white/15 ${tv ? "h-10 w-10 text-2xl" : "h-9 w-9 text-xl"}`}>📈</span>
          <div>
            <div className={`font-black tracking-tight ${tv ? "text-2xl" : "text-xl"}`}>Elo-Änderungen</div>
            <div className="text-xs font-medium text-white/60">
              {ups > 0 ? `${ups} ▲` : ""}
              {ups > 0 && downs > 0 ? " · " : ""}
              {downs > 0 ? `${downs} ▼` : ""}
            </div>
          </div>
        </div>
        {!tv && (
          <button
            type="button"
            onClick={close}
            className="rounded-full bg-white/10 px-3 py-1 text-sm font-semibold text-white/80 ring-1 ring-white/15 hover:bg-white/20"
          >
            ✕
          </button>
        )}
      </div>

      <div
        className={`relative mt-3 grid gap-x-4 gap-y-1.5`}
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoFlow: "column", gridTemplateRows: `repeat(${rows}, auto)` }}
      >
        {entries.map((e, i) => (
          <div
            key={e.id}
            className={`flex items-center justify-between gap-2 rounded-2xl bg-white/[0.06] ring-1 ring-white/10 ${tv ? "px-3 py-1.5" : "px-3 py-1.5"}`}
            style={{ animation: `pbEloRow .35s ease-out ${Math.min(i, 20) * 35}ms both` }}
          >
            <span className={`min-w-0 flex-1 truncate font-semibold text-white/95 ${tv ? "text-xl" : "text-base"}`}>{e.name}</span>
            {eloOf(e.id) != null && (
              <span className={`shrink-0 tabular-nums text-white/45 ${tv ? "text-base" : "text-xs"}`}>{eloOf(e.id)}</span>
            )}
            <DeltaPill delta={e.delta} size={tv ? "md" : "sm"} />
          </div>
        ))}
      </div>

      {ms != null && <TimeBar ms={ms} />}
    </div>
  );

  // 📺 TV: oben, ohne Abdunkeln, klickt nichts weg
  if (tv) {
    return (
      <div key={showId} className="pointer-events-none fixed inset-x-0 top-4 z-[9990] flex justify-center px-6">
        <style>{KEYFRAMES}</style>
        {card}
      </div>
    );
  }

  // 🖥️ Admin: mittig mit weichem Hintergrund, Antippen außerhalb schließt
  return (
    <div
      key={showId}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]"
      style={{ animation: "pbEloFade .25s ease-out both" }}
      onClick={close}
    >
      <style>{KEYFRAMES}</style>
      {card}
    </div>
  );
}
