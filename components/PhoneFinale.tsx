"use client";

// 📱 Neues Finale am Handy – nur anzeigen (eingetragen wird am iPad).
//   PhoneFinale      = Reiter „🕹️ Mein Match“ während des Finales: mein Spiel, mein Platz, was gerade läuft
//   PhoneFinaleBoard = Reiter „📊 Turnier“: Finale-Stand über alle Felder (meine Zeile hervorgehoben)
// Daten: /api/public/final-stage (components/useFinalStageData.ts).

import { useEffect, useState, type ReactNode } from "react";
import { TvPodium } from "@/components/FinalStageTv";
import KoBracketDiagram from "@/components/KoBracketDiagram";
import KoPodium from "@/components/KoPodium";
import { FINAL_STAGE_RELOAD, type PublicFinalStage } from "@/components/useFinalStageData";
import { SternPhoneCheck, SternPhoneHint } from "@/components/stern/SternScoreHint"; // ⭐ Stern-Score vorausfüllen (nicht speichern)

type P = { id: string; name: string; qual_rank: number | null };
type Field = PublicFinalStage["stage"]["fields"][number];

function formatName(stage: PublicFinalStage["stage"]): string {
  switch (stage.kind) {
    case "round_robin":
      return stage.round_trip ? "Jeder gegen jeden (Hin + Rück)" : "Jeder gegen jeden";
    case "race":
      return `Super-Finale · Ziel ${stage.target_points ?? 4}`;
    case "knockout":
      return `K.-o. · Best of ${stage.best_of ?? 3}`;
    case "double_knockout":
      return `Doppel-K.-o. · Best of ${stage.best_of ?? 3}`;
    default:
      return "Finale";
  }
}

function fieldPlayers(f: Field): P[] {
  const out = new Map<string, P>();
  if (f.ko) {
    for (const m of f.ko.matches) for (const p of [m.a, m.b]) if (p) out.set(p.id, p);
    for (const p of f.ko.placed) out.set(p.id, p);
  }
  for (const s of f.standings as P[]) out.set(s.id, { id: s.id, name: s.name, qual_rank: s.qual_rank });
  for (const d of f.duels) for (const p of [d.a, d.b]) out.set(p.id, p);
  return Array.from(out.values());
}

/** ein laufendes Spiel (für „Gerade läuft“ und „Mein Spiel“) */
type LiveGame = {
  key: string;
  label: string;
  players: P[];
  /** Stand je Spieler (K.-o.: Spielsiege, Super-Finale: Punkte) */
  score: Record<string, number> | null;
  of: number | null;
  machine: string | null;
  chooser: string | null;
  first: string | null;
  played: string[];
  /** zum Eintragen: welche Admin-Route + Kennung (K.-o.: Match, Super-Finale: Block, Jeder gegen jeden: Duell) */
  kind: "ko" | "race" | "duel";
  ref: string;
  /** freie Flipper (Kennungen) für die Auswahl */
  free: string[];
  /** Großes Finale: erster Flipper wird ausgelost (am iPad) */
  drawn: boolean;
  /** ⏸️ pausierte Spieler (Super-Finale) – spielen dieses Spiel nicht mit */
  absent: string[];
};

function liveGames(stage: PublicFinalStage["stage"]): LiveGame[] {
  const multi = stage.fields.length > 1;
  const out: LiveGame[] = [];
  for (const f of stage.fields) {
    const ft = multi ? (stage.kind === "race" ? `Block ${f.field}` : `${f.field}-Feld`) : null;
    if (f.ko) {
      for (const m of f.ko.matches) {
        if (!m.a || !m.b || m.winner || !m.series_id || m.bye) continue;
        out.push({
          key: m.key,
          label: [ft, m.round_name, `Best of ${m.best_of}`, `Spiel ${m.open_game?.game_no ?? m.games.length + 1}`].filter(Boolean).join(" · "),
          players: [m.a, m.b],
          score: { [m.a.id]: m.wins_a, [m.b.id]: m.wins_b },
          of: m.need,
          machine: m.open_game?.machine_name ?? null,
          chooser: m.chooser ?? null,
          first: m.first_player ?? null,
          played: m.games.map((g) => `Spiel ${g.game_no}: ${g.winner_name ?? "?"}${g.machine_name ? ` (${g.machine_name})` : ""}`),
          kind: "ko",
          ref: m.series_id,
          free: m.free_machine_ids ?? [],
          drawn: !!m.drawn && !m.open_game?.machine_id,
          absent: [],
        });
      }
    } else if (f.race) {
      if (f.finished) continue;
      const rows = f.standings as (P & { points: number })[];
      out.push({
        key: `race|${f.field}`,
        label: [ft, `Finalspiel ${f.race.open_game?.game_no ?? f.race.next_game_no}`].filter(Boolean).join(" · "),
        players: rows,
        score: Object.fromEntries(rows.map((r) => [r.id, r.points])),
        of: stage.target_points ?? 4,
        machine: f.race.open_game?.machine_name ?? null,
        chooser: f.race.chooser ?? null,
        first: f.race.order[0]?.id ?? null,
        played: [],
        kind: "race",
        ref: f.field,
        free: f.race.free_machine_ids ?? [],
        drawn: false,
        absent: (stage.paused ?? []).map(String),
      });
    } else {
      const open = f.duels.filter((d) => !d.winner);
      if (!open.length) continue;
      const cur = open.slice().sort((x, y) => x.leg - y.leg || x.round_no - y.round_no)[0];
      for (const d of open.filter((x) => x.leg === cur.leg && x.round_no === cur.round_no)) {
        out.push({
          key: d.id,
          label: [ft, `${cur.leg === 2 ? "Rückrunde" : "Runde"} ${cur.round_no}`].filter(Boolean).join(" · "),
          players: [d.a, d.b],
          score: null,
          of: null,
          machine: d.machine_name ?? null,
          chooser: d.chooser ?? null,
          first: d.first ?? null,
          played: [],
          kind: "duel",
          ref: d.id,
          free: d.free_machine_ids ?? [],
          drawn: false,
          absent: [],
        });
      }
    }
  }
  return out;
}

export default function PhoneFinale({ data, meId, code, token }: { data: PublicFinalStage; meId: string; code: string; token: string }) {
  const { stage } = data;
  const me = String(meId);
  const myField = stage.fields.find((f) => fieldPlayers(f).some((p) => p.id === me)) ?? null;
  const live = liveGames(stage);
  const mine = live.find((g) => g.players.some((p) => p.id === me)) ?? null;
  const others = live.filter((g) => g !== mine);
  const nameOf = new Map<string, string>();
  for (const f of stage.fields) for (const p of fieldPlayers(f)) nameOf.set(p.id, p.name);
  const who = (id: string | null) => (id ? (id === me ? "Du" : nameOf.get(id) ?? "?") : null);
  const myEntry = data.overall.find((e) => e.players.some((p) => p.id === me)) ?? null;
  const elo = data.elo[me] ? Math.round(data.elo[me].now) : null;

  return (
    <div className="space-y-3">
      {/* Kopf: Format + mein Platz */}
      <div className="overflow-hidden rounded-2xl bg-gradient-to-br from-amber-400 via-orange-400 to-rose-500 p-4 text-white shadow-lg">
        <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/80">🏆 Finale · {formatName(stage)}</div>
        {myField ? (
          <div className="mt-1 flex items-end justify-between gap-3">
            <div className="text-2xl font-black">Mein Finale</div>
            <div className="text-right text-sm font-semibold">
              {myEntry
                ? myEntry.final && myEntry.place_from === myEntry.place_to
                  ? `Platz ${myEntry.place_from} ✓`
                  : myEntry.place_from === myEntry.place_to
                    ? `aktuell Platz ${myEntry.place_from}`
                    : `Platz ${myEntry.place_from}–${myEntry.place_to} möglich`
                : null}
              {elo != null ? <div className="text-xs font-medium text-white/80">Elo {elo}</div> : null}
            </div>
          </div>
        ) : (
          <div className="mt-1 text-lg font-bold">Du bist nicht im Finale – schau mit! 👀</div>
        )}
      </div>

      {/* mein aktuelles Spiel */}
      {myField ? (
        mine ? (
          <>
            <GameCard g={mine} me={me} who={who} elo={data.elo} big />
            <FinaleEntry g={mine} me={me} code={code} token={token} machines={stage.machines} />
          </>
        ) : (
          <div className="rounded-2xl bg-white p-4 text-center text-sm text-neutral-600 shadow-sm">
            {myEntry?.final ? (
              <>
                <div className="text-3xl">{myEntry.place_from <= 3 ? ["🥇", "🥈", "🥉"][myEntry.place_from - 1] : "🏁"}</div>
                <div className="mt-1 font-bold text-neutral-800">Dein Finale ist fertig – Platz {myEntry.place_from}</div>
              </>
            ) : stage.kind === "round_robin" ? (
              "Du setzt diese Runde aus – gleich geht's weiter."
            ) : (
              "Warte auf dein nächstes Spiel …"
            )}
          </div>
        )
      ) : null}

      {/* was sonst gerade läuft */}
      {others.length ? (
        <div className="rounded-2xl bg-white p-3 shadow-sm">
          <div className="mb-2 text-xs font-bold uppercase tracking-wide text-neutral-500">🔴 Gerade läuft</div>
          <div className="space-y-2">
            {others.map((g) => (
              <GameCard key={g.key} g={g} me={me} who={who} elo={data.elo} />
            ))}
          </div>
        </div>
      ) : null}

      {/* 🌳 K.-o.: Turnierbaum zum Aufklappen */}
      {stage.fields.some((f) => f.ko) ? (
        <details className="rounded-2xl bg-white p-3 shadow-sm">
          <summary className="cursor-pointer text-sm font-bold text-neutral-700">🌳 Turnierbaum</summary>
          <div className="mt-2">
            <PhoneKoTree data={data} podium={false} />
          </div>
        </details>
      ) : null}

      {stage.status === "finished" && !live.length ? (
        <div className="rounded-2xl bg-white p-4 text-center font-semibold text-neutral-700 shadow-sm">🏆 Das Finale ist entschieden</div>
      ) : null}
    </div>
  );
}

function GameCard({
  g,
  me,
  who,
  elo,
  big = false,
}: {
  g: LiveGame;
  me: string;
  who: (id: string | null) => string | null;
  elo: PublicFinalStage["elo"];
  big?: boolean;
}) {
  const chip = (text: ReactNode, tone: string) => <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{text}</span>;
  const chooser = who(g.chooser);
  const first = who(g.first);
  // ▶ wer zuerst spielt, steht oben (Duell 1 gegen 1)
  const players = g.players.length === 2 && g.first === g.players[1].id ? [g.players[1], g.players[0]] : g.players;
  return (
    <div
      className={
        big
          ? "rounded-2xl border-2 border-sky-300 bg-gradient-to-br from-sky-50 to-indigo-50 p-4 shadow-md"
          : "rounded-xl border border-neutral-200 bg-neutral-50 p-2.5"
      }
    >
      <div className={`font-semibold text-neutral-500 ${big ? "mb-2 text-xs uppercase tracking-wide" : "mb-1 text-[11px]"}`}>
        {big ? "🕹️ Dein Spiel · " : ""}
        {g.label}
      </div>
      <div className="space-y-1">
        {players.map((p) => {
          const isMe = p.id === me;
          const e = elo[p.id] ? Math.round(elo[p.id].now) : null;
          return (
            <div key={p.id} className="flex items-center gap-2">
              <span className={`min-w-0 flex-1 truncate ${big ? "text-lg" : "text-sm"} ${isMe ? "font-black text-sky-800" : "font-semibold text-neutral-800"}`}>
                {isMe ? "Du" : p.name}
                <span className="ml-1.5 text-[11px] font-normal text-neutral-400">
                  {p.qual_rank ? `V#${p.qual_rank}` : ""}
                  {e != null ? ` · Elo ${e}` : ""}
                </span>
              </span>
              {g.score ? (
                <span className={`shrink-0 font-black tabular-nums ${big ? "text-2xl" : "text-base"}`}>
                  {g.score[p.id] ?? 0}
                  {g.of ? <span className="text-xs font-semibold text-neutral-400"> / {g.of}</span> : null}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {g.machine
          ? chip(`🎰 ${g.machine}`, "bg-sky-100 text-sky-800")
          : chip(chooser ? (chooser === "Du" ? "🎰 Du wählst den Flipper" : `🎰 ${chooser} wählt den Flipper`) : "🎰 Flipper wird gewählt", "bg-neutral-200 text-neutral-600")}
        {first ? chip(first === "Du" ? "▶ Du spielst zuerst" : `▶ ${first} spielt zuerst`, "bg-white text-neutral-600 ring-1 ring-neutral-200") : null}
      </div>
      {big && g.played.length ? <div className="mt-2 text-xs text-neutral-500">{g.played.join(" · ")}</div> : null}
    </div>
  );
}

/** 📊 Finale-Stand (Reiter „Turnier“) */
export function PhoneFinaleBoard({ data, meId }: { data: PublicFinalStage; meId: string }) {
  const me = String(meId);
  const medal = (n: number) => (n === 1 ? "🥇" : n === 2 ? "🥈" : n === 3 ? "🥉" : null);
  return (
    <div className="mb-3 rounded-2xl bg-white p-3 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-sm font-black">🏅 Finale-Stand</div>
        <div className="text-[11px] text-neutral-400">{formatName(data.stage)}</div>
      </div>
      <div className="space-y-1">
        {data.overall.map((e) => {
          const place = e.place_from === e.place_to ? `${e.place_from}.` : `${e.place_from}.–${e.place_to}.`;
          const m = e.final && e.place_from === e.place_to ? medal(e.place_from) : null;
          const mine = e.players.some((p) => p.id === me);
          return (
            <div
              key={`${e.place_from}|${e.field}|${e.players.map((p) => p.id).join(",")}`}
              className={`flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm ${mine ? "bg-sky-50 ring-1 ring-sky-300" : m ? "bg-amber-50" : ""}`}
            >
              <span className="w-12 shrink-0 font-bold tabular-nums text-neutral-500">{m ?? place}</span>
              <span className="min-w-0 flex-1">
                {e.players.map((p) => (
                  <span key={p.id} className={`block truncate ${p.id === me ? "font-black text-sky-800" : "font-semibold"}`}>
                    {p.name}
                    {p.qual_rank ? <span className="ml-1 text-[11px] font-normal text-neutral-400">V#{p.qual_rank}</span> : null}
                  </span>
                ))}
                {!e.final ? <span className="text-[11px] text-neutral-400">spielt noch</span> : null}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 🌳 K.-o.-Turnierbaum (seitlich wischbar) – optional mit Podest; 🌙 TV-Look umschaltbar (je Gerät gemerkt) */
export function PhoneKoTree({ data, podium = true }: { data: PublicFinalStage; podium?: boolean }) {
  const { stage } = data;
  const [tvLook, setTvLook] = useState(false);
  useEffect(() => {
    try {
      setTvLook(window.localStorage.getItem("pb_finalTvLook") === "1");
    } catch {
      /* ignore */
    }
  }, []);
  const toggle = () =>
    setTvLook((v) => {
      try {
        window.localStorage.setItem("pb_finalTvLook", v ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !v;
    });
  const multi = stage.fields.length > 1;
  const eloOf = (id: string) => (data.elo[id] ? Math.round(data.elo[id].now) : null);
  let from = 1;
  const parts: ReactNode[] = [];
  for (const f of stage.fields) {
    const start = from;
    from += f.size;
    if (!f.ko) continue;
    const placed = (f.ko.placed.length ? f.ko.placed : f.ko.ranks) as (P & { rank: number })[];
    parts.push(
      tvLook ? (
        <div
          key={f.field}
          className="space-y-3 overflow-hidden rounded-2xl bg-slate-950 p-3 text-white"
          // 🌙 deutlicher Verlauf wie am TV: Lichtschein oben links (Indigo) + unten rechts (Violett) über dunklem Blau
          style={{
            backgroundImage:
              "radial-gradient(ellipse at top left, rgba(99,102,241,0.38) 0%, rgba(99,102,241,0) 60%)," +
              "radial-gradient(ellipse at bottom right, rgba(139,92,246,0.28) 0%, rgba(139,92,246,0) 55%)," +
              "linear-gradient(135deg, #0b1020 0%, #1e1b4b 55%, #0f172a 100%)",
          }}
        >
          {multi ? <div className="text-xs font-bold text-amber-200/80">{f.field}-Feld</div> : null}
          <div className="overflow-x-auto" style={{ zoom: 0.45 }}>
            <KoBracketDiagram rounds={f.ko.rounds} double={f.ko.double} matches={f.ko.matches} theme="tv" />
          </div>
          {podium ? (
            <div style={{ zoom: 0.62 }}>
              <TvPodium size={f.size} placed={placed} from={start} eloOf={eloOf} />
            </div>
          ) : null}
        </div>
      ) : (
        <div key={f.field} className="space-y-2">
          {multi ? <div className="text-xs font-bold text-neutral-500">{f.field}-Feld</div> : null}
          {/* hell: gleiche Größe wie der 🌙 TV-Look am Handy */}
          <div className="overflow-x-auto" style={{ zoom: 0.45 }}>
            <KoBracketDiagram rounds={f.ko.rounds} double={f.ko.double} matches={f.ko.matches} />
          </div>
          {podium ? <KoPodium size={f.size} placed={placed} from={start} scale={0.62} /> : null}
        </div>
      )
    );
  }
  if (!parts.length) return null;
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={toggle}
          className={
            "rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 " +
            (tvLook ? "bg-indigo-600 text-white ring-indigo-600" : "text-neutral-500 ring-neutral-300")
          }
        >
          🌙 TV-Look
        </button>
      </div>
      {parts}
    </div>
  );
}

const digitsOnly = (v: string) => v.replace(/\D/g, "");
const fmtDigits = (v: string) => (v ? Number(v).toLocaleString("de-DE") : "");

/** ✍️ Flipper wählen + Ergebnis eintragen (nur eigenes Spiel; ↩️ zurücknehmen bleibt am iPad) */
function FinaleEntry({
  g,
  me,
  code,
  token,
  machines,
}: {
  g: LiveGame;
  me: string;
  code: string;
  token: string;
  machines: readonly { id: string; name: string; icon: string | null }[];
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [check, setCheck] = useState<{ lines: string[]; body: Record<string, unknown> } | null>(null);
  const [pick, setPick] = useState(false);
  const [scores, setScores] = useState<Record<string, string>>({});
  const here = g.players.filter((p) => !g.absent.includes(p.id));
  const nameOf = (id: string) => (id === me ? "Du" : here.find((p) => p.id === id)?.name ?? "?");
  const freeMachines = machines.filter((m) => g.free.includes(m.id));

  async function send(body: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/public/me/final-stage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, t: token, kind: g.kind, ref: g.ref, ...body }),
      });
      const j = await r.json().catch(() => ({}));
      if (Array.isArray(j?.check) && j.check.length) {
        setCheck({ lines: j.check.map(String), body });
        return false;
      }
      if (!r.ok || !j?.ok) {
        setErr(String(j?.error ?? "Speichern fehlgeschlagen"));
        return false;
      }
      setCheck(null);
      window.dispatchEvent(new CustomEvent(FINAL_STAGE_RELOAD));
      return true;
    } catch {
      setErr("Keine Verbindung – bitte nochmal");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function chooseMachine(id: string, name: string) {
    if (!window.confirm(`Flipper „${name}“ für dieses Spiel wählen?`)) return;
    if (await send({ action: "machine", machineId: id })) setPick(false);
  }

  async function saveWin(winnerId: string | null) {
    const filled = Object.fromEntries(here.map((p) => [p.id, scores[p.id] ?? ""]).filter(([, v]) => v));
    const allScores = here.every((p) => scores[p.id]);
    let winner = winnerId;
    if (!winner && allScores) {
      const best = Math.max(...here.map((p) => Number(scores[p.id])));
      const top = here.filter((p) => Number(scores[p.id]) === best);
      if (top.length !== 1) return setErr("Gleicher Score – bitte den Sieger antippen.");
      winner = top[0].id;
    }
    if (!winner) return;
    const scoreTxt = Object.keys(filled).length
      ? "\n" + here.map((p) => `${nameOf(p.id)}: ${fmtDigits(scores[p.id] ?? "") || "–"}`).join("\n")
      : "";
    const who = winner === me ? "Du gewinnst" : `${nameOf(winner)} gewinnt`;
    if (!window.confirm(`${who} dieses Spiel – speichern?${scoreTxt}`)) return;
    const body: Record<string, unknown> = { action: "win", ...(winnerId ? { winnerId } : {}), ...(Object.keys(filled).length ? { scores: filled } : {}) };
    if (!winnerId) body.winnerId = winner;
    if (await send(body)) setScores({});
  }

  // 🎰 noch kein Flipper (oder ändern)
  if (!g.machine || pick) {
    return (
      <div className="rounded-2xl bg-white p-3 shadow-sm">
        <div className="mb-2 flex items-center justify-between">
          <div className="text-sm font-bold">🎰 Flipper wählen</div>
          {g.machine ? (
            <button type="button" onClick={() => setPick(false)} className="text-xs font-semibold text-neutral-500">
              abbrechen
            </button>
          ) : null}
        </div>
        {g.drawn ? (
          <div className="text-sm text-neutral-600">🎲 Der Flipper wird am iPad ausgelost.</div>
        ) : freeMachines.length ? (
          <div className="grid grid-cols-2 gap-2">
            {freeMachines.map((m) => (
              <button
                key={m.id}
                type="button"
                disabled={busy}
                onClick={() => chooseMachine(m.id, m.name)}
                className="truncate rounded-xl border border-sky-200 bg-sky-50 px-2 py-2.5 text-sm font-semibold text-sky-900 active:scale-[0.98] disabled:opacity-50"
              >
                {m.icon ? `${m.icon} ` : ""}
                {m.name}
              </button>
            ))}
          </div>
        ) : (
          <div className="text-sm text-neutral-600">Gerade ist kein Flipper frei – kurz warten.</div>
        )}
        {err ? <div className="mt-2 rounded-lg bg-red-50 px-2 py-1.5 text-sm text-red-700">{err}</div> : null}
      </div>
    );
  }

  // ✍️ Ergebnis
  const allScores = here.every((p) => scores[p.id]);
  const ordered = here.length === 2 && g.first === here[1].id ? [here[1], here[0]] : here;
  return (
    <div className="rounded-2xl bg-white p-3 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-sm font-bold">✍️ Ergebnis eintragen</div>
        <button type="button" onClick={() => setPick(true)} className="text-xs font-semibold text-sky-700">
          🎰 Flipper ändern
        </button>
      </div>
      {/* ⭐ ein Knopf fürs ganze Spiel – holt die Stern-Scores aller Spieler auf einmal */}
      <SternPhoneCheck code={code} matchId={`final:${g.kind}:${g.ref}`} playerIds={here.map((p) => p.id)} />
      {/* je Spieler untereinander: Name · Score · Sieger-Knopf (wer zuerst spielt, steht oben) */}
      <div className="space-y-3">
        {ordered.map((p) => (
          <div key={p.id} className="rounded-xl border border-neutral-200 bg-neutral-50 p-2.5">
            <div className="mb-1.5 truncate text-base font-bold">{nameOf(p.id)}</div>
            <input
              inputMode="numeric"
              placeholder="Score (freiwillig)"
              value={fmtDigits(scores[p.id] ?? "")}
              onChange={(e) => setScores((s) => ({ ...s, [p.id]: digitsOnly(e.target.value) }))}
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-right text-lg tabular-nums"
            />
            {/* ⭐ Stern-Score dieses Finale-Spiels: füllt das leere Feld vor – gespeichert wird erst mit dem Knopf */}
            <SternPhoneHint
              code={code}
              matchId={`final:${g.kind}:${g.ref}`}
              playerId={p.id}
              current={scores[p.id] ? Number(scores[p.id]) : null}
              autoFill
              noLook
              onUse={(v) => setScores((s) => ({ ...s, [p.id]: String(v) }))}
            />
            {!allScores ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => saveWin(p.id)}
                className="mt-2 w-full truncate rounded-xl bg-emerald-600 px-2 py-3 text-base font-bold text-white shadow active:scale-[0.98] disabled:opacity-50"
              >
                🏆 {p.id === me ? "Ich habe gewonnen" : `${p.name} hat gewonnen`}
              </button>
            ) : null}
          </div>
        ))}
      </div>
      {allScores ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => saveWin(null)}
          className="mt-3 w-full rounded-xl bg-emerald-600 py-3 text-base font-bold text-white shadow active:scale-[0.99] disabled:opacity-50"
        >
          💾 Speichern (Sieger nach Score)
        </button>
      ) : null}
      {check ? (
        <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-sm text-amber-900">
          <div className="font-bold">🔢 Bitte Score prüfen</div>
          {check.lines.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setCheck(null)} className="rounded-lg bg-white py-2 font-semibold ring-1 ring-amber-300">
              Korrigieren
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => send({ ...check.body, confirmed: true }).then((ok) => ok && setScores({}))}
              className="rounded-lg bg-amber-500 py-2 font-bold text-white"
            >
              Trotzdem speichern
            </button>
          </div>
        </div>
      ) : null}
      {err ? <div className="mt-2 rounded-lg bg-red-50 px-2 py-1.5 text-sm text-red-700">{err}</div> : null}
      <div className="mt-2 text-[11px] text-neutral-400">Falsch eingetragen? Zurücknehmen geht am iPad.</div>
    </div>
  );
}
