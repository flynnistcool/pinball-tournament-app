"use client";

// ▶ „Spielen“-Schalter im Stern-Reiter. Nur solange er an ist, fragt die App von selbst bei Stern nach
// (alle 5 Min. – solange diese Seite in einem Browser offen ist). Schaltet sich nach der gewählten Zeit ab.

import { useCallback, useEffect, useRef, useState } from "react";
import { fmtTime } from "./format";

type PlayInfo = {
  play: { until: string; active: boolean; away: { titleIds: string[]; location: string } | null } | null;
  titles: { id: string; name: string }[];
  status?: { fastMinutes: number; lastFastCheck?: string | null; lastError?: string | null };
  cron?: string | null; // ⏰ Supabase-Wecker läuft (Zeit des letzten Weckrufs)
};

const TICK_MS = 5 * 60 * 1000;

export default function SternPlay({ onChange }: { onChange?: () => void }) {
  const [info, setInfo] = useState<PlayInfo>({ play: null, titles: [] });
  const [open, setOpen] = useState(false);
  const [where, setWhere] = useState<"home" | "away">("home");
  const [titleId, setTitleId] = useState("");
  const [location, setLocation] = useState("");
  const [hours, setHours] = useState(3);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tickTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async (): Promise<PlayInfo | null> => {
    try {
      const j = (await (await fetch("/api/stern/history", { cache: "no-store" })).json()) as { ok: boolean; error?: string } & PlayInfo;
      if (!j.ok) return null;
      const next = { play: j.play, titles: j.titles, status: j.status, cron: j.cron };
      setInfo(next);
      return next;
    } catch {
      return null; // nächster Versuch beim nächsten Mal
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(load, 60 * 1000); // nur Datenbank, keine Stern-Anfrage
    return () => clearInterval(t);
  }, [load]);

  // Solange „Spielen“ eingeschaltet ist: alle 5 Min. eine Prüfung anstoßen (der Server bremst selbst).
  // Läuft der Supabase-Wecker, macht der das – die Seite muss dann nichts tun.
  const hasPlay = Boolean(info.play);
  const cronOn = Boolean(info.cron);
  useEffect(() => {
    if (!hasPlay || cronOn) return;
    const tick = async () => {
      await fetch("/api/stern/history/tick", { method: "POST" }).catch(() => undefined);
      await load();
      onChange?.();
    };
    tickTimer.current = setInterval(tick, TICK_MS);
    return () => {
      if (tickTimer.current) clearInterval(tickTimer.current);
    };
  }, [hasPlay, cronOn, load, onChange]);

  async function run(url: string, body?: unknown, expectRunning?: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const j = (await res.json().catch(() => ({ ok: false, error: `Server antwortet nicht richtig (${res.status})` }))) as { ok: boolean; error?: string };
      if (!j.ok) throw new Error(j.error || "Hat nicht geklappt");
      const now = await load();
      // Rückmeldung: wirklich eingeschaltet? Sonst nicht still auf „Spielen“ zurückfallen.
      if (expectRunning && !now?.play?.active) throw new Error("Spielen ließ sich nicht einschalten – bitte die Seite neu laden und noch einmal probieren.");
      setOpen(false);
      onChange?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const play = info.play?.active ? info.play : null;
  if (play) {
    const names = (play.away?.titleIds || []).map((id) => info.titles.find((t) => t.id === id)?.name || id);
    const label = play.away ? `unterwegs${names.length ? `: ${names.join(", ")}` : ""}${play.away.location ? ` (${play.away.location})` : ""}` : "zu Hause";
    const last = info.status?.lastFastCheck;
    return (
      <div className="flex flex-col items-end gap-1">
        <div className="flex items-center gap-2">
          <span
            className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-sm text-emerald-800"
            title="Die App fragt alle 5 Min. bei Stern nach, solange diese Seite offen ist"
          >
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" /> Läuft – {label} · bis {fmtTime(play.until)}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => run("/api/stern/play/stop")}
            className="rounded-full bg-red-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            {busy ? "Stoppt …" : "⏹ Stoppen"}
          </button>
        </div>
        <span className="text-xs text-neutral-500">
          Fragt alle 5 Min. bei Stern nach{last ? ` · zuletzt ${fmtTime(last)}` : ""}
          {cronOn ? " · ⏰ Wecker an – Seite darf zu" : " · Seite offen lassen"}
        </span>
        {error ? <p className="rounded-lg bg-red-50 px-2 py-1 text-xs text-red-800">{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(!open)} className="rounded-full bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700">
        ▶ Spielen
      </button>
      {open ? (
        <div className="absolute right-0 z-30 mt-2 w-80 space-y-3 rounded-2xl border bg-white p-4 text-sm shadow-xl">
          <p className="text-neutral-600">
            Solange „Spielen“ an ist, schaut die App alle 5 Minuten bei Stern nach und schreibt deine Spiele in den Spielverlauf. Danach schaltet sie sich
            von selbst ab.{" "}
            {cronOn ? <b>⏰ Der Wecker läuft – du kannst die Seite danach zumachen.</b> : <b>Diese Seite muss dafür in einem Browser offen bleiben.</b>}
          </p>
          <div className="flex rounded-full border p-0.5">
            {(["home", "away"] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setWhere(w)}
                className={"flex-1 rounded-full px-3 py-1 " + (where === w ? "bg-black text-white" : "text-neutral-600")}
              >
                {w === "home" ? "Zu Hause" : "Unterwegs"}
              </button>
            ))}
          </div>
          {where === "away" ? (
            <>
              <label className="block">
                Welches Spiel?
                <select value={titleId} onChange={(e) => setTitleId(e.target.value)} className="mt-1 w-full rounded-lg border px-2 py-1.5">
                  <option value="">– bitte wählen –</option>
                  {info.titles.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                Wo? (optional)
                <input
                  value={location}
                  maxLength={80}
                  placeholder="z. B. Spielhalle XY"
                  onChange={(e) => setLocation(e.target.value)}
                  className="mt-1 w-full rounded-lg border px-2 py-1.5"
                />
              </label>
            </>
          ) : null}
          <label className="block">
            Wie lange?
            <select value={hours} onChange={(e) => setHours(Number(e.target.value))} className="mt-1 w-full rounded-lg border px-2 py-1.5">
              {[1, 2, 3, 4, 6, 8].map((h) => (
                <option key={h} value={h}>
                  {h} Std.
                </option>
              ))}
            </select>
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-full px-3 py-1.5 hover:bg-neutral-100">
              Abbrechen
            </button>
            <button
              type="button"
              disabled={busy || (where === "away" && !titleId)}
              onClick={() => run("/api/stern/play", { hours, away: where === "away" ? { titleIds: [titleId], location } : null }, true)}
              className="rounded-full bg-emerald-600 px-4 py-1.5 font-semibold text-white disabled:opacity-50"
            >
              {busy ? "Startet …" : "Los geht’s"}
            </button>
          </div>
          {error ? <p className="rounded-lg bg-red-50 p-2 text-red-800">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
