"use client";

// 🏆 Best-Score am Handy (Reiter "Mein Match"):
//   oben "Jetzt": ich spiele → Score eintragen · ich stehe an → Platz / "Du bist dran!" · sonst Hinweis
//   darunter alle Flipper: frei/belegt/gesperrt, Wartende, mein Bestwert + Versuche, ▶️ spielen / 🙋 anstellen
// Stand + Aktionen über /api/public/best-score (nur für den eigenen Spieler, Regeln aus lib/bestScore.ts).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  attemptsUsed,
  bestFromGames,
  bestScoreEnded,
  bestScoreRestText,
  canQueueReason,
  canStartReason,
  placesFromScores,
  playingAt,
  playingOf,
  queueOf,
  type BsState,
} from "@/lib/bestScore";
import { playerMachineStat, shortScore } from "@/lib/bestScoreStats";

function fmt(n: number | null | undefined): string {
  return n == null ? "–" : Number(n).toLocaleString("de-DE");
}

export default function BestScorePhone({
  code,
  token,
  meId,
  machines,
  playerName,
  onChanged,
}: {
  code: string;
  token: string;
  meId: string;
  /** matchId → Flippername */
  machines: { matchId: string; name: string }[];
  playerName: (playerId: string) => string;
  onChanged?: () => void;
}) {
  const [state, setState] = useState<BsState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [scoreIn, setScoreIn] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const wasMyTurn = useRef(false);
  const [showStats, setShowStats] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/public/best-score?code=${encodeURIComponent(code)}&ts=${Date.now()}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (j?.ok) {
        setState(j.state as BsState);
        setErr(null);
      } else setErr(j?.error ?? "Stand konnte nicht geladen werden");
    } catch {
      setErr("Keine Verbindung");
    }
  }, [code]);

  useEffect(() => {
    void load();
    const t = setInterval(() => {
      setNow(Date.now());
      void load();
    }, 5000);
    return () => clearInterval(t);
  }, [load]);

  // ⏳ Restzeit jede Sekunde neu (in der letzten Minute in Sekunden)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  async function act(action: string, matchId: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/public/best-score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, t: token, action, matchId, ...extra }),
      });
      const j = await r.json().catch(() => ({}));
      if (!j.ok) setMsg(`⚠️ ${j.error ?? "Fehler"}`);
      else {
        setMsg(j.message ? `✅ ${j.message}` : null);
        if (action === "score") {
          setScoreIn("");
          onChanged?.();
        }
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  const nameOfMatch = useMemo(() => new Map(machines.map((m) => [m.matchId, m.name])), [machines]);
  const games = state?.games ?? [];
  const mine = state ? playingOf(games, meId) : null;
  const myQueue = state?.queue.find((q) => String(q.player_id) === String(meId)) ?? null;
  const myQueuePos = state && myQueue ? queueOf(state.queue, myQueue.match_id).findIndex((q) => q.id === myQueue.id) + 1 : 0;
  const myTurn = !!(state && myQueue && myQueuePos === 1 && !canStartReason(state, meId, myQueue.match_id, now));
  const ended = state ? bestScoreEnded(state.settings, now) : false;
  const total = state?.settings.attemptsTotal ?? null;
  const per = state?.settings.attemptsPerMachine ?? null;
  const usedTotal = attemptsUsed(games, meId);

  // 📳 "Du bist dran" → kurz vibrieren (einmal beim Wechsel)
  useEffect(() => {
    if (myTurn && !wasMyTurn.current && typeof navigator !== "undefined" && "vibrate" in navigator) {
      try {
        navigator.vibrate([200, 100, 200]);
      } catch {
        /* egal */
      }
    }
    wasMyTurn.current = myTurn;
  }, [myTurn]);

  if (!state) {
    return <div className="rounded-2xl bg-white p-6 text-center text-neutral-500 shadow-sm">{err ?? "Lade …"}</div>;
  }
  if (!machines.length) {
    return <div className="rounded-2xl bg-white p-6 text-center text-neutral-500 shadow-sm">🏆 Das Turnier ist noch nicht gestartet.</div>;
  }

  const endMs = state.settings.endAt ? new Date(state.settings.endAt).getTime() - now : null;
  const list = machines.slice().sort((a, b) => a.name.localeCompare(b.name, "de"));

  return (
    <div className="space-y-3">
      {/* ⏳ Zeit + Versuche */}
      <div className="flex flex-wrap gap-2 text-sm">
        {endMs != null ? (
          <span className={"rounded-full px-3 py-1 font-semibold " + (ended ? "bg-red-100 text-red-700" : endMs < 600000 ? "bg-amber-100 text-amber-800" : "bg-white text-neutral-700")}>
            {ended ? "⏰ Endzeit erreicht" : `⏳ noch ${bestScoreRestText(endMs)}`}
          </span>
        ) : null}
        <span className="rounded-full bg-white px-3 py-1 text-neutral-700">
          🎮 {usedTotal} Spiel{usedTotal === 1 ? "" : "e"}
          {total ? ` · noch ${Math.max(0, total - usedTotal)} von ${total}` : ""}
        </span>
      </div>

      {/* ▶️ Jetzt */}
      {mine ? (
        <div className="rounded-2xl border-2 border-sky-400 bg-sky-50 p-4 shadow-sm">
          <div className="text-lg font-black text-sky-900">▶️ Du spielst: {nameOfMatch.get(String(mine.match_id)) ?? "Flipper"}</div>
          <div className="text-sm text-sky-800">
            Versuch {attemptsUsed(games, meId, mine.match_id)}
            {per ? ` von ${per}` : ""} · dein Bestwert hier: {fmt(bestFromGames(games, mine.match_id).get(meId))}
          </div>
          <div className="mt-3 flex gap-2">
            <input
              inputMode="numeric"
              placeholder="Score"
              className="min-w-0 flex-1 rounded-xl border px-3 py-3 text-right text-lg tabular-nums"
              value={scoreIn}
              onChange={(e) => {
                const d = e.target.value.replace(/\D/g, "");
                setScoreIn(d ? Number(d).toLocaleString("de-DE") : "");
              }}
            />
            <button
              type="button"
              className="rounded-xl bg-sky-600 px-4 py-3 font-bold text-white disabled:opacity-40"
              disabled={busy || !scoreIn.replace(/\D/g, "")}
              onClick={() => void act("score", mine.match_id, { score: scoreIn.replace(/\D/g, "") })}
            >
              💾
            </button>
          </div>
          <button
            type="button"
            className="mt-2 text-sm text-neutral-500 underline disabled:opacity-40"
            disabled={busy}
            onClick={() => {
              if (window.confirm("Spiel abbrechen? Zählt als Versuch (ohne Score).")) void act("abort", mine.match_id);
            }}
          >
            ✖ Spiel abgebrochen
          </button>
        </div>
      ) : myQueue ? (
        <div className={"rounded-2xl border-2 p-4 shadow-sm " + (myTurn ? "border-emerald-500 bg-emerald-50" : "border-amber-300 bg-amber-50")}>
          <div className={"text-lg font-black " + (myTurn ? "text-emerald-900" : "text-amber-900")}>
            {myTurn ? "✅ Du bist dran!" : `🙋 Du stehst an – Platz ${myQueuePos}`}
          </div>
          <div className="text-sm">{nameOfMatch.get(String(myQueue.match_id)) ?? "Flipper"}</div>
          {!myTurn && myQueuePos > 1 ? <div className="text-sm text-neutral-600">noch {myQueuePos - 1} vor dir</div> : null}
          {!myTurn && myQueuePos === 1 ? (
            <div className="text-sm text-neutral-600">
              {playingAt(games, myQueue.match_id) ? `gerade spielt ${playerName(String(playingAt(games, myQueue.match_id)?.player_id))}` : "gleich geht's los"}
            </div>
          ) : null}
          <div className="mt-3 flex gap-2">
            {myTurn ? (
              <button
                type="button"
                className="flex-1 rounded-xl bg-emerald-600 px-4 py-3 font-bold text-white disabled:opacity-40"
                disabled={busy}
                onClick={() => void act("start", myQueue.match_id)}
              >
                ▶️ Los geht&apos;s
              </button>
            ) : null}
            <button
              type="button"
              className="rounded-xl border bg-white px-4 py-3 text-sm disabled:opacity-40"
              disabled={busy}
              onClick={() => void act("unqueue", myQueue.match_id)}
            >
              austragen
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-white p-4 text-sm text-neutral-600 shadow-sm">
          {ended ? "⏰ Die Endzeit ist vorbei – kein neuer Versuch mehr." : "👇 Such dir einen Flipper aus: ▶️ spielen, wenn er frei ist, sonst 🙋 anstellen."}
        </div>
      )}

      {msg ? <div className="rounded-xl bg-white px-3 py-2 text-sm shadow-sm">{msg}</div> : null}

      {/* 🎰 alle Flipper */}
      <div className="space-y-2">
        {list.map(({ matchId, name }) => {
          const locked = state.machines.find((x) => x.id === matchId)?.locked === true;
          const p = playingAt(games, matchId);
          const q = queueOf(state.queue, matchId);
          const best = bestFromGames(games, matchId);
          const myBest = best.get(meId);
          const place = placesFromScores(Array.from(best.entries()).map(([player_id, score]) => ({ player_id, score }))).get(meId);
          const tries = attemptsUsed(games, meId, matchId);
          const startWhy = canStartReason(state, meId, matchId, now);
          const queueWhy = canQueueReason(state, meId, matchId, now);
          const iAmQueued = q.some((x) => String(x.player_id) === String(meId));
          return (
            <div key={matchId} className={"rounded-2xl p-3 shadow-sm " + (locked ? "bg-neutral-200" : "bg-white")}>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-semibold">{name}</div>
                  <div className="text-xs text-neutral-500">
                    {locked
                      ? "🔧 gesperrt"
                      : p
                      ? `▶️ ${String(p.player_id) === meId ? "du" : playerName(String(p.player_id))} spielt`
                      : "✅ frei"}
                    {q.length ? ` · ${q.length} wartet` : ""}
                  </div>
                </div>
                <div className="shrink-0 text-right text-xs text-neutral-600">
                  <div className="text-sm font-semibold tabular-nums text-neutral-900">{fmt(myBest)}</div>
                  <div>
                    {place ? `${place}. Platz · ` : ""}
                    {tries}
                    {per ? `/${per}` : ""} Versuch{tries === 1 && !per ? "" : "e"}
                  </div>
                </div>
              </div>
              {!mine && !locked && !iAmQueued ? (
                <div className="mt-2 flex gap-2">
                  {!startWhy ? (
                    <button
                      type="button"
                      className="flex-1 rounded-xl bg-neutral-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40"
                      disabled={busy}
                      onClick={() => void act("start", matchId)}
                    >
                      ▶️ spielen
                    </button>
                  ) : !queueWhy ? (
                    <button
                      type="button"
                      className="flex-1 rounded-xl border bg-white px-3 py-2 text-sm font-semibold disabled:opacity-40"
                      disabled={busy}
                      onClick={() => void act("queue", matchId)}
                    >
                      🙋 anstellen{myQueue ? " (wechseln)" : ""}
                    </button>
                  ) : (
                    <div className="text-xs text-neutral-400">{queueWhy}</div>
                  )}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {/* 📊 Meine Statistik (lib/bestScoreStats.ts) */}
      {usedTotal > 0 ? (
        <div className="rounded-2xl bg-white p-3 shadow-sm">
          <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setShowStats((v) => !v)}>
            <span className="font-semibold">📊 Meine Statistik</span>
            <span className="text-xs text-neutral-500">{showStats ? "▲" : "▼"}</span>
          </button>
          {showStats ? (
            <div className="mt-2 space-y-1.5 text-sm">
              {(() => {
                const mine = list
                  .map(({ matchId, name }) => ({ name, s: playerMachineStat(games.filter((g) => g.status !== "playing"), meId, matchId) }))
                  .filter((x) => x.s.attempts > 0);
                const firstTry = mine.filter((x) => x.s.bestAttempt === 1).length;
                return (
                  <>
                    <div className="text-xs text-neutral-500">
                      {mine.length} von {list.length} Flippern gespielt · {usedTotal} Spiele
                      {firstTry ? ` · 🎯 ${firstTry}× Bestwert gleich im 1. Versuch` : ""}
                    </div>
                    {mine.map(({ name, s }) => (
                      <div key={s.matchId} className="rounded-xl bg-neutral-50 px-2 py-1.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate font-medium">{name}</span>
                          <span className="shrink-0 tabular-nums">{s.best != null ? s.best.toLocaleString("de-DE") : "–"}</span>
                        </div>
                        <div className="text-xs text-neutral-500">
                          {s.attempts} Versuch{s.attempts === 1 ? "" : "e"}
                          {s.bestAttempt != null ? ` · Bestwert im ${s.bestAttempt}.` : ""}
                          {s.avg != null && s.scores.length > 1 ? ` · Ø ${shortScore(s.avg)}` : ""}
                        </div>
                        {s.scores.length > 1 ? (
                          <div className="text-xs text-neutral-400">
                            📈 {s.scores.map((x) => (x === s.best ? `⭐${shortScore(x)}` : shortScore(x))).join(" → ")}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </>
                );
              })()}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
