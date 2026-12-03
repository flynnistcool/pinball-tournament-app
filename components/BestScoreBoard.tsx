"use client";

// 🏆 Best-Score: Spielfeld am iPad – je Flipper eine Kachel:
//   wer spielt gerade (Versuch x/y) · Score eintragen / abgebrochen · Warteschlange · anstellen / spielt jetzt ·
//   🔧 sperren · Top 5 · Protokoll mit Korrektur.
// Stand kommt von /api/best-score/state (alle 5 s), Aktionen gehen an /api/best-score/action.
// Regeln (wer darf starten/anstellen) aus lib/bestScore.ts – der Server prüft dieselben Regeln nochmal.

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  attemptsUsed,
  bestFromGames,
  bestScoreEnded,
  bestScoreRestText,
  canQueueReason,
  canStartReason,
  placesFromScores,
  playingAt,
  queueOf,
  type BsGame,
  type BsState,
} from "@/lib/bestScore";

type M = { id: string; machine_id: string | null };

function fmt(n: number | null | undefined): string {
  return n == null ? "–" : Number(n).toLocaleString("de-DE");
}
function timeOf(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) : "";
}

export default function BestScoreBoard({
  code,
  isAdmin,
  matches,
  machinesInfoById,
  players,
  settingsText,
  onChanged,
}: {
  code: string;
  isAdmin: boolean;
  matches: M[];
  machinesInfoById: Record<string, { name?: string | null; emoji?: string | null } | undefined>;
  /** aktive Spieler */
  players: { id: string; name: string }[];
  settingsText?: string;
  /** nach Score/Korrektur: Turnierdaten neu laden (Rangliste) */
  onChanged?: () => void;
}) {
  const [state, setState] = useState<BsState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [pick, setPick] = useState<Record<string, string>>({}); // matchId → gewählter Spieler
  const [scoreIn, setScoreIn] = useState<Record<string, string>>({}); // matchId → Score-Eingabe
  const [openLog, setOpenLog] = useState<string | null>(null);

  const nameOf = useMemo(() => new Map(players.map((p) => [String(p.id), p.name])), [players]);
  const pname = (pid: string) => nameOf.get(String(pid)) ?? "?";

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/best-score/state?code=${encodeURIComponent(code)}&ts=${Date.now()}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (j?.ok) {
        setState(j.state as BsState);
        setErr(null);
      } else setErr(j?.error ?? "Stand konnte nicht geladen werden");
    } catch {
      setErr("Netzwerkfehler");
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

  const [note, setNote] = useState<string | null>(null); // kurze Bestätigung (z. B. "verlängert bis …")
  async function act(key: string, body: Record<string, unknown>, after?: () => void, showMessage = false): Promise<boolean> {
    setBusy(key);
    try {
      const r = await fetch("/api/best-score/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, ...body }),
      });
      const j = await r.json().catch(() => ({}));
      if (!j.ok) {
        window.alert(j.error ?? "Fehler");
        await load();
        return false;
      }
      after?.();
      if (showMessage && j.message) {
        setNote(String(j.message));
        setTimeout(() => setNote(null), 6000);
      }
      await load();
      return true;
    } finally {
      setBusy(null);
    }
  }

  const list = (matches ?? [])
    .map((m) => ({ m, name: String(machinesInfoById?.[String(m.machine_id ?? "")]?.name ?? "Flipper") }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));

  const ended = state ? bestScoreEnded(state.settings, now) : false;
  const endMs = state?.settings.endAt ? new Date(state.settings.endAt).getTime() - now : null;
  const games: BsGame[] = state?.games ?? [];
  const runningCount = games.filter((g) => g.status === "playing").length;

  return (
    <div className="rounded-2xl border bg-white p-4 shadow-sm">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-lg font-semibold">🏆 Best-Score – Flipper</div>
        <div className="text-sm text-neutral-500">
          {games.length} Spiele · {runningCount} laufen gerade
        </div>
      </div>
      {settingsText ? <div className="text-sm text-neutral-500">{settingsText}</div> : null}
      {endMs != null ? (
        <div className={"mt-1 text-sm font-semibold " + (ended ? "text-red-600" : endMs < 10 * 60000 ? "text-amber-600" : "text-neutral-600")}>
          {ended
            ? "⏰ Endzeit erreicht – nur noch laufende Spiele zu Ende spielen"
            : `⏳ noch ${bestScoreRestText(endMs)}`}
        </div>
      ) : null}
      {/* ⏰ Endzeit verlängern / ändern (nur Admin) */}
      {isAdmin && state ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
          <span className="text-neutral-500">{state.settings.endAt ? "⏰ verlängern:" : "⏰"}</span>
          {state.settings.endAt
            ? [10, 15, 30].map((m) => (
                <button
                  key={m}
                  type="button"
                  className="rounded-full border bg-white px-2.5 py-1 hover:bg-neutral-50 disabled:opacity-40"
                  disabled={busy === "end"}
                  title={ended ? `ab jetzt ${m} Minuten` : `${m} Minuten länger`}
                  onClick={() => void act("end", { action: "extend", minutes: m }, () => onChanged?.(), true)}
                >
                  +{m} min
                </button>
              ))
            : null}
          <button
            type="button"
            className="rounded-full border bg-white px-2.5 py-1 hover:bg-neutral-50 disabled:opacity-40"
            disabled={busy === "end"}
            onClick={() => {
              const cur = state.settings.endAt
                ? new Date(state.settings.endAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })
                : "";
              const v = window.prompt("Neue Endzeit (z. B. 23:30):", cur);
              if (v == null) return;
              const m = /^(\d{1,2})[:.](\d{2})$/.exec(v.trim());
              if (!m) return void window.alert("Bitte als Uhrzeit eingeben, z. B. 23:30");
              const d = new Date();
              d.setHours(Number(m[1]), Number(m[2]), 0, 0);
              if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1); // schon vorbei → morgen
              void act("end", { action: "setEnd", endAt: d.toISOString() }, () => onChanged?.(), true);
            }}
          >
            {state.settings.endAt ? "🕐 Uhrzeit …" : "⏰ Endzeit festlegen"}
          </button>
          {state.settings.endAt ? (
            <button
              type="button"
              className="rounded-full border bg-white px-2.5 py-1 hover:bg-neutral-50 disabled:opacity-40"
              disabled={busy === "end"}
              onClick={() => {
                if (window.confirm("Zeitlimit aufheben? Dann läuft es, bis du „Turnier beenden“ drückst.")) {
                  void act("end", { action: "setEnd", endAt: null }, () => onChanged?.(), true);
                }
              }}
            >
              ∞ ohne Endzeit
            </button>
          ) : null}
          {note ? <span className="ml-1 font-semibold text-emerald-700">{note}</span> : null}
        </div>
      ) : null}
      {err ? <div className="mt-2 rounded-xl bg-red-50 p-2 text-sm text-red-700">{err}</div> : null}

      {!list.length ? (
        <div className="mt-3 text-sm text-neutral-500">Noch nicht gestartet – oben „Runde erzeugen“ tippen.</div>
      ) : (
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          {list.map(({ m, name }) => {
            const mid = String(m.id);
            const locked = state?.machines.find((x) => x.id === mid)?.locked === true;
            const playing = playingAt(games, mid);
            const q = state ? queueOf(state.queue, mid) : [];
            const best = bestFromGames(games, mid);
            const places = placesFromScores(Array.from(best.entries()).map(([player_id, score]) => ({ player_id, score })));
            const top = Array.from(best.entries())
              .sort((a, b) => b[1] - a[1])
              .slice(0, 5);
            const emoji = machinesInfoById?.[String(m.machine_id ?? "")]?.emoji;
            const here = games.filter((g) => String(g.match_id) === mid);
            const per = state?.settings.attemptsPerMachine ?? null;
            const sel = pick[mid] ?? "";
            const startWho = sel || (q[0] ? String(q[0].player_id) : "");
            const startWhy = state && startWho ? canStartReason(state, startWho, mid, now) : "Spieler wählen";
            const queueWhy = state && sel ? canQueueReason(state, sel, mid, now) : "Spieler wählen";
            const b = (k: string) => busy === `${mid}:${k}`;

            return (
              <div
                key={mid}
                className={
                  "rounded-2xl border-2 p-3 " +
                  (locked ? "border-neutral-300 bg-neutral-100" : playing ? "border-sky-400 bg-sky-50" : "border-neutral-200 bg-neutral-50")
                }
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="min-w-0 truncate text-base font-semibold">
                    {emoji ? `${emoji} ` : ""}
                    {name}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="text-xs text-neutral-400">{here.length} {here.length === 1 ? "Spiel" : "Spiele"}</span>
                    {isAdmin ? (
                      <button
                        type="button"
                        className="rounded-full border bg-white px-2 py-0.5 text-xs hover:bg-neutral-50 disabled:opacity-40"
                        disabled={b("lock")}
                        title={locked ? "Flipper wieder freigeben" : "Flipper sperren (z. B. defekt) – bisherige Scores zählen weiter"}
                        onClick={() => {
                          if (!locked && !window.confirm(`🔧 ${name} sperren?\n\nKein neuer Versuch mehr, Wartende werden ausgetragen. Ein laufendes Spiel darf zu Ende gespielt werden. Bisherige Scores zählen weiter.`)) return;
                          void act(`${mid}:lock`, { action: "lock", matchId: mid, locked: !locked });
                        }}
                      >
                        {locked ? "🔧 gesperrt · freigeben" : "🔧"}
                      </button>
                    ) : locked ? (
                      <span className="rounded-full bg-neutral-300 px-2 py-0.5 text-xs">🔧 gesperrt</span>
                    ) : null}
                  </div>
                </div>

                {/* ▶️ laufendes Spiel */}
                {playing ? (
                  <div className="mb-2 rounded-xl bg-white p-2">
                    <div className="text-sm font-semibold text-sky-800">
                      ▶️ {pname(playing.player_id)} spielt
                      <span className="font-normal text-neutral-500">
                        {" "}
                        · Versuch {attemptsUsed(games, playing.player_id, mid)}
                        {per ? `/${per}` : ""} · seit {timeOf(playing.started_at)}
                      </span>
                    </div>
                    {isAdmin ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <input
                          inputMode="numeric"
                          placeholder="Score"
                          className="w-40 rounded-xl border px-3 py-2 text-right tabular-nums"
                          value={scoreIn[mid] ?? ""}
                          onChange={(e) => {
                            const digits = e.target.value.replace(/\D/g, "");
                            setScoreIn((p) => ({ ...p, [mid]: digits ? Number(digits).toLocaleString("de-DE") : "" }));
                          }}
                        />
                        <button
                          type="button"
                          className="rounded-xl bg-sky-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40"
                          disabled={b("score") || !(scoreIn[mid] ?? "").replace(/\D/g, "")}
                          onClick={() =>
                            void act(`${mid}:score`, { action: "score", matchId: mid, score: (scoreIn[mid] ?? "").replace(/\D/g, "") }, () => {
                              setScoreIn((p) => ({ ...p, [mid]: "" }));
                              onChanged?.();
                            })
                          }
                        >
                          💾 Score
                        </button>
                        <button
                          type="button"
                          className="rounded-xl border bg-white px-3 py-2 text-sm text-neutral-600 disabled:opacity-40"
                          disabled={b("abort")}
                          onClick={() => {
                            if (!window.confirm(`Spiel von ${pname(playing.player_id)} abbrechen?\n\nZählt als Versuch (ohne Score).`)) return;
                            void act(`${mid}:abort`, { action: "abort", matchId: mid });
                          }}
                        >
                          ✖ abgebrochen
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="mb-2 text-sm text-neutral-600">
                    {locked ? "🔧 gesperrt" : q.length ? `⏭️ dran: ${pname(q[0].player_id)}` : ended ? "⏰ vorbei" : "✅ frei"}
                  </div>
                )}

                {/* 🙋 Warteschlange */}
                {q.length ? (
                  <div className="mb-2 flex flex-wrap items-center gap-1 text-xs">
                    <span className="text-neutral-500">Wartet:</span>
                    {q.map((e, i) => (
                      <span key={e.id} className="inline-flex items-center gap-1 rounded-full border bg-white px-2 py-0.5">
                        {i + 1}. {pname(e.player_id)}
                        {isAdmin ? (
                          <button
                            type="button"
                            className="text-neutral-400 hover:text-red-600"
                            title="austragen"
                            onClick={() => void act(`${mid}:unq`, { action: "unqueue", matchId: mid, playerId: e.player_id })}
                          >
                            ✕
                          </button>
                        ) : null}
                      </span>
                    ))}
                  </div>
                ) : null}

                {/* Spieler wählen → anstellen / spielt jetzt */}
                {isAdmin && !locked && !playing ? (
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <select
                      className="w-full rounded-xl border bg-white px-3 py-2 text-sm"
                      value={sel}
                      onChange={(e) => setPick((p) => ({ ...p, [mid]: e.target.value }))}
                    >
                      <option value="">{q[0] ? `— ${pname(q[0].player_id)} (ist dran) —` : "— Spieler wählen —"}</option>
                      {players.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {state ? ` (${attemptsUsed(games, p.id, mid)}${per ? `/${per}` : ""})` : ""}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="flex-1 rounded-xl bg-neutral-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-30"
                      disabled={!!startWhy || b("start")}
                      title={startWhy ?? "Spiel starten (zählt als Versuch)"}
                      onClick={() =>
                        void act(`${mid}:start`, { action: "start", matchId: mid, playerId: startWho }, () =>
                          setPick((p) => ({ ...p, [mid]: "" }))
                        )
                      }
                    >
                      ▶️ spielt jetzt
                    </button>
                    <button
                      type="button"
                      className="flex-1 rounded-xl border bg-white px-3 py-2 text-sm disabled:opacity-30"
                      disabled={!!queueWhy || b("queue")}
                      title={queueWhy ?? "hinten anstellen"}
                      onClick={() =>
                        void act(`${mid}:queue`, { action: "queue", matchId: mid, playerId: sel }, () => setPick((p) => ({ ...p, [mid]: "" })))
                      }
                    >
                      🙋 anstellen
                    </button>
                    {startWho && startWhy && startWhy !== "Spieler wählen" ? (
                      <div className="w-full text-xs text-amber-700">⚠️ {pname(startWho)}: {startWhy}</div>
                    ) : null}
                  </div>
                ) : null}
                {/* auch während ein Spiel läuft: hinten anstellen */}
                {isAdmin && !locked && playing ? (
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <select
                      className="min-w-[10rem] flex-1 rounded-xl border bg-white px-3 py-1.5 text-sm"
                      value={sel}
                      onChange={(e) => setPick((p) => ({ ...p, [mid]: e.target.value }))}
                    >
                      <option value="">— anstellen: Spieler wählen —</option>
                      {players.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="rounded-xl border bg-white px-3 py-1.5 text-sm disabled:opacity-30"
                      disabled={!!queueWhy || b("queue")}
                      title={queueWhy ?? "hinten anstellen"}
                      onClick={() =>
                        void act(`${mid}:queue`, { action: "queue", matchId: mid, playerId: sel }, () => setPick((p) => ({ ...p, [mid]: "" })))
                      }
                    >
                      🙋 anstellen
                    </button>
                  </div>
                ) : null}

                {/* 🏅 Top 5 */}
                {top.length ? (
                  <ol className="space-y-0.5 border-t pt-2 text-sm">
                    {top.map(([pid, s]) => (
                      <li key={pid} className="flex justify-between gap-2">
                        <span className="truncate">
                          {places.get(pid)}. {pname(pid)}
                        </span>
                        <span className="tabular-nums font-medium">{fmt(s)}</span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <div className="border-t pt-2 text-sm text-neutral-400">noch kein Score</div>
                )}

                {/* 📜 Protokoll */}
                {here.length ? (
                  <div className="mt-2">
                    <button type="button" className="text-xs text-neutral-500 underline" onClick={() => setOpenLog(openLog === mid ? null : mid)}>
                      📜 {openLog === mid ? "Protokoll ausblenden" : `Protokoll (${here.length})`}
                    </button>
                    {openLog === mid ? (
                      <ul className="mt-1 max-h-60 space-y-0.5 overflow-y-auto text-xs">
                        {here
                          .slice()
                          .reverse()
                          .map((g) => (
                            <li key={g.id} className="flex items-center justify-between gap-2 rounded px-1 hover:bg-white">
                              <span className="truncate">
                                {timeOf(g.started_at)} · {pname(g.player_id)}
                              </span>
                              <span className="flex shrink-0 items-center gap-1">
                                <span className="tabular-nums">
                                  {g.status === "playing" ? "▶️ läuft" : g.status === "aborted" ? "✖ abgebr." : fmt(g.score)}
                                </span>
                                {isAdmin && g.status !== "playing" ? (
                                  <>
                                    <button
                                      type="button"
                                      title="Score korrigieren"
                                      className="text-neutral-400 hover:text-neutral-800"
                                      onClick={() => {
                                        const v = window.prompt(`Score für ${pname(g.player_id)} korrigieren (leer = abgebrochen):`, g.score == null ? "" : String(g.score));
                                        if (v === null) return;
                                        const digits = v.replace(/\D/g, "");
                                        void act(`${mid}:fix`, { action: "fixGame", gameId: g.id, score: digits || null }, () => onChanged?.());
                                      }}
                                    >
                                      ✏️
                                    </button>
                                    <button
                                      type="button"
                                      title="Spiel löschen (zählt dann auch nicht als Versuch)"
                                      className="text-neutral-400 hover:text-red-600"
                                      onClick={() => {
                                        if (!window.confirm(`Spiel von ${pname(g.player_id)} (${timeOf(g.started_at)}) löschen?\n\nZählt dann auch nicht mehr als Versuch.`)) return;
                                        void act(`${mid}:del`, { action: "deleteGame", gameId: g.id }, () => onChanged?.());
                                      }}
                                    >
                                      🗑️
                                    </button>
                                  </>
                                ) : null}
                              </span>
                            </li>
                          ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
