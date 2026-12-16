"use client";
// 🔄 Finale „Jeder gegen jeden“ / 👑 Super-Finale in 4er-Blöcken / ⚔️ K.-o. – Admin-Ansicht
// Lädt /api/final-stage/state; Aktionen über /api/final-stage/duel, /race, /ko bzw. /delete.
// Zeigt nichts an, solange kein solches Finale existiert (onExistsChange meldet das nach oben).

import { createContext, useCallback, useContext, useEffect, useState } from "react";
// @ts-ignore -- @types/react-dom ist im Projekt nicht installiert (createPortal funktioniert trotzdem)
import { createPortal } from "react-dom";
import KoBracketDiagram from "@/components/KoBracketDiagram";
import { TvPodium } from "@/components/FinalStageTv"; // 🌙 TV-Look (Vorschau im Admin)
import KoPodium from "@/components/KoPodium";
import ScoreInput from "@/components/ScoreInput";
import { SternFinaleCheck, SternFinaleCode, SternFinaleHint } from "@/components/stern/SternScoreHint"; // ⭐ Stern-Score je Finale-Spiel
import { scoreCheckQuestion } from "@/lib/scoreCheck";
import { FINAL_STAGE_EVENT } from "@/components/FinalLeaderboard";
import { isKoKind } from "@/lib/finalStage";

type P = { id: string; name: string; qual_rank: number | null };
type Duel = {
  id: string;
  leg: number;
  round_no: number;
  a: P;
  b: P;
  machine_id: string | null;
  machine_name: string | null;
  score_a: number | null;
  score_b: number | null;
  winner: string | null;
  chooser: string | null;
  first: string | null;
  roles_reason: "zufall" | "vorrunde" | "hinspiel" | "offen";
  free_machine_ids: string[];
  paired_machine_name: string | null;
  /** ⏸️ kampflos (Gegner pausiert) */
  walkover?: boolean;
};
type Standing = {
  id: string;
  name: string;
  qual_rank: number | null;
  wins: number;
  played: number;
  open: number;
  rank: number;
  points?: number;
  start?: number;
  /** Jeder gegen jeden: Startbonus + Punkte (Siege + Bonus) */
  bonus?: number;
  score?: number;
};
type Race = {
  champion: string | null;
  chooser: string | null;
  order: { id: string; name: string }[];
  open_game: { id: string; game_no: number; machine_id: string | null; machine_name: string | null } | null;
  next_game_no: number;
  games: { id: string; game_no: number; machine_name: string | null; winner: string | null; winner_name: string | null; scores?: Record<string, number> | null }[];
  free_machine_ids: string[];
};
type KoGame = { id: string; game_no: number; machine_name: string | null; winner: string | null; winner_name: string | null; scores?: Record<string, number> | null };
type KoMatch = {
  round: number;
  slot: number;
  key: string;
  leg: number;
  is_third: boolean;
  is_grand: boolean;
  /** 🏁 Endspiel im einfachen K.-o. – Format umstellbar */
  is_final?: boolean;
  head_start: string | null;
  first_player?: string | null;
  drawn?: boolean;
  best_of: number;
  need: number;
  round_name: string;
  a: P | null;
  b: P | null;
  bye: boolean;
  series_id: string | null;
  wins_a: number;
  wins_b: number;
  winner: string | null;
  chooser: string | null;
  order_picker: string | null;
  open_game: { id: string; game_no: number; machine_id: string | null; machine_name: string | null } | null;
  games: KoGame[];
  free_machine_ids: string[];
  /** ⏸️ kampflos (Gegner pausiert) */
  walkover?: boolean;
};
type Ko = { size: number; rounds: number; need: number; double: boolean; lb_rounds: number; placed?: (P & { rank: number })[]; ranks: (P & { rank: number })[]; matches: KoMatch[] };
type Field = {
  field: string;
  size: number;
  byes: { round_no: number; name: string | null }[];
  finished: boolean;
  standings: Standing[];
  duels: Duel[];
  race?: Race | null;
  ko?: Ko | null;
};
type Stage = {
  id: string;
  kind: string;
  split: "top4" | "top8" | "blocks4" | "half";
  round_trip: boolean;
  status: "open" | "finished";
  target_points?: number | null;
  best_of?: number | null;
  third_place?: boolean | null;
  machines: { id: string; name: string; icon: string | null }[];
  /** alle Turnier-Flipper mit Schalter „im Finale gesperrt“ */
  all_machines?: { id: string; name: string; icon: string | null; blocked: boolean }[];
  fields: Field[];
  /** ⏸️ pausierte Finalisten */
  paused?: string[];
  /** ⚖️ Vorteil aus der Vorrunde (Kurztext) */
  advantage_text?: string;
  /** 📈 Elo im Finale an (Standard) / aus */
  elo_enabled?: boolean;
};

const SPLIT_TXT: Record<Stage["split"], string> = {
  top4: "nur die Besten",
  top8: "Top 8",
  blocks4: "4er-Blöcke",
  half: "Feld halbieren",
};
/** ⏸️ pausierte Finalisten (Spieler „inaktiv“) – für die Markierung an den Namen */
const PausedCtx = createContext<ReadonlySet<string>>(new Set());
function PauseMark({ id }: { id: string | null | undefined }) {
  const paused = useContext(PausedCtx);
  if (!id || !paused.has(id)) return null;
  return <span className="ml-1 rounded bg-neutral-200 px-1 py-0.5 text-[10px] font-semibold text-neutral-600">⏸️ pausiert</span>;
}

/** 📈 Elo je Finalist (players.id): jetzt + Änderung im ganzen Turnier (Vorrunde + Finale) – aus /api/final-stage/state */
type EloMap = Record<string, { now: number; delta: number }>;
const EloCtx = createContext<EloMap>({});
function EloMark({ id }: { id: string | null | undefined }) {
  const elo = useContext(EloCtx);
  const e = id ? elo[id] : undefined;
  if (!e) return null;
  return (
    <span className="ml-1 whitespace-nowrap text-[11px] font-normal tabular-nums text-neutral-400" title="Elo jetzt">
      Elo {Math.round(e.now)}
    </span>
  );
}

const fmt = (n: number | null) => (n == null ? "" : n.toLocaleString("de-DE"));
const fmtPts = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 2 });

export default function FinalStageCard({
  code,
  locked,
  reloadKey,
  onExistsChange,
}: {
  code: string;
  locked?: boolean;
  /** hochzählen → neu laden (z. B. nach dem Start) */
  reloadKey?: number;
  onExistsChange?: (exists: boolean) => void;
}) {
  const [stage, setStage] = useState<Stage | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [elo, setElo] = useState<EloMap>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showMachines, setShowMachines] = useState(false);
  // Platz im Kopf der Finale-Karte (erscheint, sobald page.tsx weiß, dass ein Finale existiert)
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setSlot(stage ? document.getElementById("pb-final-stage-actions") : null);
  }, [stage]);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/final-stage/state?code=${encodeURIComponent(code)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) {
        setErr(j.error ?? "Finale konnte nicht geladen werden");
        return;
      }
      setErr(null);
      setStage(j.exists ? (j.stage as Stage) : null);
      setElo(j.elo && typeof j.elo === "object" ? (j.elo as EloMap) : {});
      // 🏆 Leaderboard Finale (rechte Spalte) gleich mit aktualisieren
      window.dispatchEvent(new CustomEvent(FINAL_STAGE_EVENT, { detail: { code, json: j } }));
      onExistsChange?.(!!j.exists);
    } catch {
      setErr("Finale konnte nicht geladen werden");
    }
  }, [code, onExistsChange]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  // ⏸️ Spieler pausiert / wieder aktiv (Spielerliste) → Finale sofort neu laden
  useEffect(() => {
    const h = () => void load();
    window.addEventListener("pb:finalStageReload", h);
    return () => window.removeEventListener("pb:finalStageReload", h);
  }, [load]);

  // laufendes Finale: alle 15 s auffrischen (nur sichtbarer Tab) – falls ein zweites Gerät einträgt
  useEffect(() => {
    if (!stage || stage.status !== "open") return;
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 15000);
    return () => window.clearInterval(t);
  }, [stage, load]);

  async function act(duelId: string, payload: Record<string, unknown>) {
    if (locked) return;
    setBusyId(duelId);
    setErr(null);
    try {
      const r = await fetch("/api/final-stage/duel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, duelId, ...payload }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) setErr(j.error ?? "Speichern fehlgeschlagen");
      else if (j.eloError) window.alert(`⚠️ Gespeichert – aber die Elo konnte nicht neu berechnet werden: ${j.eloError}`);
      await load();
    } finally {
      setBusyId(null);
    }
  }

  async function raceAct(field: string, payload: Record<string, unknown>) {
    if (locked) return;
    setBusyId(`race|${field}`);
    setErr(null);
    try {
      const send = (extra: Record<string, unknown> = {}) =>
        fetch("/api/final-stage/race", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...{ code, field, ...payload }, ...extra }),
        });
      let r = await send();
      let j = await r.json().catch(() => ({}));
      // 🔢 Tippfehler-Verdacht → nachfragen, dann ggf. trotzdem speichern
      if (!j.ok && Array.isArray(j.check) && j.check.length) {
        if (!confirmScoreCheck(j.check)) {
          await load();
          return;
        }
        r = await send({ confirmed: true });
        j = await r.json().catch(() => ({}));
      }
      if (!r.ok || !j.ok) setErr(j.error ?? "Speichern fehlgeschlagen");
      else if (j.eloError) window.alert(`⚠️ Gespeichert – aber die Elo konnte nicht neu berechnet werden: ${j.eloError}`);
      await load();
    } finally {
      setBusyId(null);
    }
  }

  async function koAct(seriesId: string, payload: Record<string, unknown>) {
    if (locked) return;
    setBusyId(`ko|${seriesId}`);
    setErr(null);
    try {
      const send = (extra: Record<string, unknown> = {}) =>
        fetch("/api/final-stage/ko", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...{ code, seriesId, ...payload }, ...extra }),
        });
      let r = await send();
      let j = await r.json().catch(() => ({}));
      // 🔢 Tippfehler-Verdacht → nachfragen, dann ggf. trotzdem speichern
      if (!j.ok && Array.isArray(j.check) && j.check.length) {
        if (!confirmScoreCheck(j.check)) {
          await load();
          return;
        }
        r = await send({ confirmed: true });
        j = await r.json().catch(() => ({}));
      }
      if (!r.ok || !j.ok) setErr(j.error ?? "Speichern fehlgeschlagen");
      else if (j.eloError) window.alert(`⚠️ Gespeichert – aber die Elo konnte nicht neu berechnet werden: ${j.eloError}`);
      await load();
    } finally {
      setBusyId(null);
    }
  }

  // 🎰 Flipper fürs Finale sperren/freigeben
  async function toggleMachine(machineId: string, blocked: boolean) {
    if (locked) return;
    setBusyId(`m|${machineId}`);
    setErr(null);
    try {
      const r = await fetch("/api/final-stage/machines", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, machineId, blocked }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) setErr(j.error ?? "Speichern fehlgeschlagen");
      else if (j.eloError) window.alert(`⚠️ Gespeichert – aber die Elo konnte nicht neu berechnet werden: ${j.eloError}`);
      await load();
    } finally {
      setBusyId(null);
    }
  }

  // 📈 Elo im Finale an/aus – rechnet die Elo des Turniers sofort neu
  async function toggleElo() {
    if (locked || !stage) return;
    const next = stage.elo_enabled === false;
    if (
      !window.confirm(
        next
          ? "📈 Elo im Finale EINschalten? Alle Finale-Spiele zählen dann für die Elo (wie Vorrunden-Duelle)."
          : "📈 Elo im Finale AUSschalten? Die Finale-Spiele zählen dann nicht für die Elo – schon gebuchte Finale-Elo wird zurückgerechnet."
      )
    )
      return;
    setBusyId("elo");
    setErr(null);
    try {
      const r = await fetch("/api/final-stage/elo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, enabled: next }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) window.alert(j.error ?? "Speichern fehlgeschlagen");
      else if (j.eloError) window.alert(`⚠️ Gespeichert – aber die Elo konnte nicht neu berechnet werden: ${j.eloError}`);
      await load();
    } finally {
      setBusyId(null);
    }
  }

  async function cancelStage() {
    if (locked) return;
    if (!window.confirm("Finale wirklich abbrechen? Alle Spiele und Ergebnisse des Finales werden gelöscht.")) return;
    const r = await fetch("/api/final-stage/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) setErr(j.error ?? "Abbrechen fehlgeschlagen");
    else if (j.eloError) window.alert(`⚠️ Finale abgebrochen – aber die Elo konnte nicht neu berechnet werden: ${j.eloError}`);
    await load();
  }

  if (!stage) return err ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</div> : null;

  let placeFrom = 1;
  const isRace = stage.kind === "race";
  const isKo = isKoKind(stage.kind);

  // Status + Knöpfe: oben rechts im Kopf der Karte „Finale“ (page.tsx, #pb-final-stage-actions), sonst hier
  // 🎰 Wie viele Flipper braucht das Finale gleichzeitig? now = spielbare Spiele jetzt, max = im ganzen Finale
  const need = (() => {
    let now = 0;
    let max = 0;
    for (const f of stage.fields) {
      if (isRace) {
        max += 1;
        if (!f.finished) now += 1;
      } else if (isKo && f.ko) {
        now += f.ko.matches.filter((m) => !!m.a && !!m.b && !m.bye && !!m.series_id && !m.winner).length;
        // höchstens: echte Matches der 1. Runde (die größte gleichzeitige „Welle“)
        max += f.ko.matches.filter((m) => m.leg === 1 && m.round === 1 && !m.bye).length;
      } else {
        max += Math.floor(f.size / 2);
        const open = f.duels.filter((d) => !d.winner);
        if (open.length) {
          const first = open.reduce((a, d) => (d.leg < a.leg || (d.leg === a.leg && d.round_no < a.round_no) ? d : a));
          now += open.filter((d) => d.leg === first.leg && d.round_no === first.round_no).length;
        }
      }
    }
    return { now, max: Math.max(max, now) };
  })();

  const actions = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {stage.status === "finished" ? (
        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
          {isRace ? "✅ alle Blöcke entschieden" : isKo ? "✅ alle Matches entschieden" : "✅ alle Duelle gespielt"}
        </span>
      ) : (
        <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800">läuft …</span>
      )}
      <button
        type="button"
        onClick={() => setShowMachines((v) => !v)}
        className={
          "rounded-lg border px-2 py-1 text-xs " +
          (showMachines ? "border-sky-400 bg-sky-50 text-sky-800" : "bg-white text-neutral-700")
        }
        title="Welche Flipper werden im Finale gespielt?"
      >
        🎰 Flipper fürs Finale
        {stage.all_machines?.some((m) => m.blocked) ? ` (${stage.all_machines.filter((m) => !m.blocked).length}/${stage.all_machines.length})` : ""}
      </button>
      <button
        type="button"
        disabled={locked || busyId === "elo"}
        onClick={toggleElo}
        className={
          "rounded-lg border px-2 py-1 text-xs disabled:opacity-40 " +
          (stage.elo_enabled === false ? "bg-white text-neutral-500" : "border-emerald-300 bg-emerald-50 text-emerald-800")
        }
        title="Zählen die Finale-Spiele für die Elo? (jedes Spiel = Duell wie in der Vorrunde; kampflos zählt nie)"
      >
        📈 Elo im Finale: {stage.elo_enabled === false ? "aus" : "an"}
      </button>
      <button
        type="button"
        disabled={locked}
        onClick={cancelStage}
        className="rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-700 disabled:opacity-40"
      >
        Finale abbrechen
      </button>
    </div>
  );

  const pausedNames = (stage.paused ?? [])
    .map((id) => stage.fields.flatMap((f) => f.standings).find((s) => s.id === id)?.name ?? null)
    .filter(Boolean);
  return (
    <SternFinaleCode.Provider value={code}>
    <PausedCtx.Provider value={new Set(stage.paused ?? [])}>
    <EloCtx.Provider value={elo}>
    <div className="space-y-4">
      {slot ? createPortal(actions, slot) : null}
      {pausedNames.length && stage.status === "open" ? (
        <div className="rounded-xl bg-neutral-100 px-3 py-2 text-sm text-neutral-700">
          ⏸️ Pausiert: <b>{pausedNames.join(", ")}</b> – Matches gehen kampflos an den Gegner (ohne Elo). Zurück: in der
          Spielerliste wieder auf „aktiv“ bzw. „▶️ weiter“.
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-base font-black">
            {isRace
              ? `👑 Super-Finale in 4er-Blöcken · Race to ${stage.target_points ?? 4}`
              : isKo
              ? `⚔️ Finale · K.-o. · Best of ${stage.best_of ?? 3}`
              : "🔄 Finale · Jeder gegen jeden"}
          </div>
          <div className="text-xs text-neutral-500">
            {isRace
              ? "ab dem 2. Spiel wählt, wer die wenigsten Punkte hat"
              : isKo
              ? `${SPLIT_TXT[stage.split]}${stage.kind === "double_knockout" ? " · mit Verliererrunde (raus nach 2 Niederlagen)" : stage.third_place ? " · mit Spiel um Platz 3" : ""} · Verlierer des letzten Spiels wählt den Flipper`
              : `${SPLIT_TXT[stage.split]}${stage.round_trip ? " · Hin- und Rückrunde" : ""} · Punkte = Siege + Startbonus · Gleichstand → Vorrunden-Platz`}
          </div>
          {stage.advantage_text ? <div className="text-xs text-violet-700">⚖️ {stage.advantage_text}</div> : null}
          <div className="text-xs font-semibold text-neutral-600">🚫 Im Finale wird immer ohne Extraball gespielt</div>
        </div>
        {slot ? null : actions}
      </div>

      {showMachines && stage.all_machines ? (
        <div className="rounded-xl border bg-neutral-50 p-3">
          <div className="mb-2 text-xs text-neutral-600">
            Antippen = im Finale <b>an</b> / <b>aus</b>. Ausgeschaltete Flipper werden im Finale nicht angeboten oder
            zugelost – dort können Ausgeschiedene frei spielen. Läuft gerade ein Finale-Spiel auf einem Flipper, kann er
            erst danach ausgeschaltet werden.
          </div>
          {(() => {
            const on = stage.all_machines.filter((m) => !m.blocked).length;
            const short = on < need.max;
            return (
              <div
                className={
                  "mb-2 rounded-lg px-3 py-2 text-sm " +
                  (on < need.now ? "bg-red-50 text-red-800" : short ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-900")
                }
              >
                🎰 <b>{on}</b> Flipper an · jetzt gleichzeitig nötig: <b>{need.now}</b> · im Finale höchstens: <b>{need.max}</b>
                {on < need.now
                  ? " – ⚠️ zu wenige, ein Spiel muss warten!"
                  : short
                  ? " – reicht jetzt, später kann es eng werden"
                  : " – reicht, keiner muss warten ✅"}
              </div>
            );
          })()}
          <div className="flex flex-wrap gap-2">
            {stage.all_machines.map((m) => (
              <button
                key={m.id}
                type="button"
                disabled={locked || busyId === `m|${m.id}`}
                onClick={() => toggleMachine(m.id, !m.blocked)}
                className={
                  "rounded-full border px-3 py-1 text-sm disabled:opacity-40 " +
                  (m.blocked ? "bg-white text-neutral-400 line-through" : "border-emerald-500 bg-emerald-50 font-semibold text-emerald-900")
                }
              >
                {m.blocked ? "⛔ " : "✅ "}
                {m.icon ? `${m.icon} ` : ""}
                {m.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {err ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</div> : null}

      {stage.fields.map((f) => {
        const from = placeFrom;
        placeFrom += f.size;
        if (isRace && f.race) {
          return (
            <RaceBlock
              key={f.field}
              f={f}
              race={f.race}
              from={from}
              target={stage.target_points ?? 4}
              machines={stage.machines}
              busy={busyId === `race|${f.field}`}
              locked={!!locked}
              onAct={(p) => raceAct(f.field, p)}
            />
          );
        }
        if (isKo && f.ko) {
          return (
            <KoBlock
              key={f.field}
              f={f}
              ko={f.ko}
              bestOf={stage.best_of ?? 3}
              from={from}
              machines={stage.machines}
              busyId={busyId}
              locked={!!locked}
              onAct={koAct}
            />
          );
        }
        // Duelle nach Hin-/Rückrunde + Runde gruppieren
        const groups = new Map<string, Duel[]>();
        for (const d of f.duels) {
          const k = `${d.leg}|${d.round_no}`;
          groups.set(k, [...(groups.get(k) ?? []), d]);
        }
        const firstOpenKey = Array.from(groups.entries()).find(([, list]) => list.some((d) => !d.winner))?.[0] ?? null;

        return (
          <div key={f.field} className="rounded-2xl border bg-white p-3">
            <div className="mb-2 flex items-baseline justify-between">
              <div className="text-lg font-black">
                {f.field}-Feld <span className="text-sm font-normal text-neutral-500">· Plätze {from}–{from + f.size - 1}</span>
              </div>
              {f.finished ? <span className="text-xs font-semibold text-emerald-700">✅ fertig</span> : null}
            </div>

            {/* Tabelle */}
            <div className="mb-3 overflow-hidden rounded-xl border">
              <div className="grid grid-cols-12 gap-1 bg-neutral-50 px-3 py-1 text-[11px] font-semibold text-neutral-500">
                <div className="col-span-1">Pl.</div>
                <div className="col-span-5">Spieler</div>
                <div className="col-span-1 text-right">Siege</div>
                <div className="col-span-2 text-right" title="Startbonus nach Vorrunden-Platz">Bonus</div>
                <div className="col-span-2 text-right">Punkte</div>
                <div className="col-span-1 text-right">offen</div>
              </div>
              {f.standings.map((s) => (
                <div key={s.id} className={"grid grid-cols-12 gap-1 px-3 py-1 text-sm " + (s.rank === 1 ? "bg-amber-50 font-semibold" : "")}>
                  <div className="col-span-1 tabular-nums">{from + s.rank - 1}.</div>
                  <div className="col-span-5 truncate">
                    {s.name} <span className="text-[11px] font-normal text-neutral-400">V#{s.qual_rank}</span>
                <PauseMark id={s.id} />
                <EloMark id={s.id} />
                  </div>
                  <div className="col-span-1 text-right tabular-nums">{s.wins}</div>
                  <div className="col-span-2 text-right tabular-nums text-amber-700">{s.bonus ? `+${fmtPts(s.bonus)}` : "–"}</div>
                  <div className="col-span-2 text-right font-bold tabular-nums">{fmtPts(s.score ?? s.wins)}</div>
                  <div className="col-span-1 text-right tabular-nums text-neutral-400">{s.open}</div>
                </div>
              ))}
            </div>

            {/* Runden */}
            <div className="space-y-3">
              {Array.from(groups.entries()).map(([k, list]) => {
                const [leg, rno] = k.split("|").map(Number);
                const bye = f.byes.find((b) => b.round_no === rno)?.name ?? null;
                const allDone = list.every((d) => d.winner);
                const isCurrent = k === firstOpenKey;
                const upcoming = !isCurrent && !allDone; // spätere Runde: nur blass anzeigen, nichts wählbar
                return (
                  <div
                    key={k}
                    className={
                      "rounded-xl p-2 " +
                      (isCurrent ? "bg-sky-50 ring-1 ring-sky-300" : upcoming ? "bg-neutral-50 opacity-50" : "bg-neutral-50")
                    }
                  >
                    <div className="mb-1 flex items-center justify-between text-xs font-semibold text-neutral-600">
                      <span>
                        {stage.round_trip ? (leg === 1 ? "Hinrunde · " : "Rückrunde · ") : ""}Runde {rno}
                        {isCurrent ? " · jetzt" : allDone ? " · ✅" : " · später"}
                      </span>
                      {bye ? <span className="font-normal text-neutral-500">💤 {bye} setzt aus</span> : null}
                    </div>
                    <div className="space-y-2">
                      {list.map((d) => (
                        <DuelBox
                          key={d.id}
                          d={d}
                          machines={stage.machines}
                          busy={busyId === d.id}
                          locked={!!locked}
                          upcoming={upcoming}
                          onAct={(p) => act(d.id, p)}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      <div className="text-[11px] text-neutral-500">
        🏆 Beim „Turnier beenden“ zählt die Finale-Tabelle als Endstand (Turnierpunkte danach) – wer kein Finale spielt,
        behält seinen Vorrunden-Platz. Läuft das Finale beim Beenden noch, wird es gelöscht und die Vorrunde zählt.
      </div>
    </div>
    </EloCtx.Provider>
    </PausedCtx.Provider>
    </SternFinaleCode.Provider>
  );
}

function DuelBox({
  d,
  machines,
  busy,
  locked,
  upcoming,
  onAct,
}: {
  d: Duel;
  machines: Stage["machines"];
  busy: boolean;
  locked: boolean;
  /** spätere Runde → nur Namen, keine Auswahl/Knöpfe */
  upcoming: boolean;
  onAct: (p: Record<string, unknown>) => void;
}) {
  const [sa, setSa] = useState(d.score_a != null ? fmt(d.score_a) : "");
  const [sb, setSb] = useState(d.score_b != null ? fmt(d.score_b) : "");
  useEffect(() => {
    setSa(d.score_a != null ? fmt(d.score_a) : "");
    setSb(d.score_b != null ? fmt(d.score_b) : "");
  }, [d.score_a, d.score_b]);

  const nameOf = (id: string | null) => (id === d.a.id ? d.a.name : id === d.b.id ? d.b.name : "?");
  const disabled = busy || locked;
  // Wer zuerst spielt, steht links (Nutzer 2026-12-15) – zuerst spielt immer b (der Vorrunden-Schlechtere)
  const L = { p: d.b, score: d.score_b, val: sb, set: setSb };
  const R = { p: d.a, score: d.score_a, val: sa, set: setSa };

  // 💤 spätere Runde: nur anzeigen
  if (upcoming && !d.winner) {
    return (
      <div className="rounded-lg bg-white px-3 py-1.5 text-sm text-neutral-600">
        {L.p.name} <span className="text-[11px] text-neutral-400">V#{L.p.qual_rank}</span>
        <span className="mx-1 text-neutral-400">gegen</span>
        {R.p.name} <span className="text-[11px] text-neutral-400">V#{R.p.qual_rank}</span>
      </div>
    );
  }

  // ✅ entschieden
  if (d.winner) {
    const lWon = d.winner === L.p.id;
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-sm">
        <div className="min-w-0">
          <span className={lWon ? "font-bold" : "text-neutral-500"}>{lWon ? "🏆 " : ""}{L.p.name}</span>
          <span className="mx-1 text-neutral-400">gegen</span>
          <span className={!lWon ? "font-bold" : "text-neutral-500"}>{!lWon ? "🏆 " : ""}{R.p.name}</span>
          {L.score != null && R.score != null ? (
            <span className="ml-2 text-xs tabular-nums text-neutral-500">
              {fmt(L.score)} : {fmt(R.score)}
            </span>
          ) : null}
          {d.machine_name && !d.walkover ? <span className="ml-2 text-xs text-neutral-500">🎰 {d.machine_name}</span> : null}
          {d.walkover ? <span className="ml-2 text-xs text-neutral-500">⏸️ kampflos (Gegner pausiert)</span> : null}
        </div>
        <button
            type="button"
            disabled={disabled}
            onClick={() => {
              if (window.confirm(`Ergebnis ${L.p.name} gegen ${R.p.name} zurücknehmen?`)) onAct({ action: "undo" });
            }}
            className="rounded-lg border px-2 py-0.5 text-xs text-neutral-600 disabled:opacity-40"
          >
            ↩️ zurücknehmen
          </button>
      </div>
    );
  }

  // ⏳ offen
  const chooseText =
    d.roles_reason === "zufall"
      ? d.machine_id
        ? "🎲 Flipper zugelost"
        : "🎲 Flipper wird zugelost, sobald einer frei ist (oder selbst wählen)"
      : d.roles_reason === "vorrunde"
      ? `🎰 ${nameOf(d.chooser)} (Vorrunden-Besserer) wählt den Flipper`
      : d.roles_reason === "offen"
      ? "🎰 Flipper wählt, wer das Hinspiel verliert (noch offen)"
      : `🎰 ${nameOf(d.chooser)} wählt den Flipper (Hinspiel verloren)`;
  const roleText =
    `${chooseText} · ${nameOf(d.first)} spielt zuerst` +
    (d.paired_machine_name ? ` · nicht ${d.paired_machine_name} (${d.leg === 2 ? "Hinspiel" : "Rückspiel"})` : "");

  const options = machines.filter((m) => d.free_machine_ids.includes(m.id) || m.id === d.machine_id);

  /** Ergebnis nur mit gewähltem Flipper (Nutzer 2026-12-15) */
  const saveResult = (payload: Record<string, unknown>) => {
    if (!d.machine_id) {
      window.alert("Bitte zuerst den Flipper auswählen, auf dem das Duell gespielt wurde.");
      return;
    }
    onAct({ action: "result", ...payload });
  };

  return (
    <div className="space-y-2 rounded-lg bg-white px-3 py-2 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <div className="text-base font-bold">
          {L.p.name} <span className="text-[11px] font-normal text-neutral-400">V#{L.p.qual_rank}</span>
          <PauseMark id={L.p.id} />
          <EloMark id={L.p.id} />
          <span className="mx-1 font-normal text-neutral-400">gegen</span>
          {R.p.name} <span className="text-[11px] font-normal text-neutral-400">V#{R.p.qual_rank}</span>
          <PauseMark id={R.p.id} />
          <EloMark id={R.p.id} />
        </div>
      </div>
      <div className="text-xs text-sky-800">{roleText}</div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={d.machine_id ?? ""}
          disabled={disabled}
          onChange={(e) => onAct({ action: "machine", machineId: e.target.value || null })}
          className={"rounded-lg border px-2 py-1 text-sm " + (!d.machine_id ? "border-sky-400 bg-sky-50" : "")}
        >
          <option value="">🎰 Flipper wählen …</option>
          {options.map((m) => (
            <option key={m.id} value={m.id}>
              {m.icon ? `${m.icon} ` : ""}
              {m.name}
            </option>
          ))}
        </select>
        <SternFinaleCheck slotKey={`final:duel:${d.id}`} />
      </div>

      <div className="grid grid-cols-2 gap-2">
        {[L, R].map((x) => (
          <div key={x.p.id} className="flex min-w-0 items-center gap-1">
            <input
              inputMode="numeric"
              placeholder={`Score ${x.p.name}`}
              value={x.val}
              disabled={disabled}
              onChange={(e) => x.set(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border px-2 py-1 text-sm tabular-nums"
            />
            <SternFinaleHint
              slotKey={`final:duel:${d.id}`}
              playerId={x.p.id}
              current={Number(x.val.replace(/\D/g, "")) || null}
              onUse={(v) => x.set(fmt(v))}
            />
          </div>
        ))}
      </div>

      {/* Knöpfe in derselben 2-Spalten-Aufteilung wie die Score-Felder (Nutzer 2026-12-15) */}
      <div className="grid grid-cols-2 gap-2">
        {sa.trim() && sb.trim() ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => saveResult({ scoreA: sa, scoreB: sb })}
            className="col-span-2 rounded-lg bg-sky-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
          >
            💾 Scores speichern (Sieger automatisch)
          </button>
        ) : (
          <>
            {[L, R].map((x) => (
              <button
                key={x.p.id}
                type="button"
                disabled={disabled}
                onClick={() => saveResult({ winnerId: x.p.id })}
                className="truncate rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-left text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40"
              >
                🏆 {x.p.name} gewinnt
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

/** 👑 Ein Block im Super-Finale: Punkteleiste, laufendes Spiel (Flipper + Sieger), gespielte Spiele. */
function RaceBlock({
  f,
  race,
  from,
  target,
  machines,
  busy,
  locked,
  onAct,
}: {
  f: Field;
  race: Race;
  from: number;
  target: number;
  machines: Stage["machines"];
  busy: boolean;
  locked: boolean;
  onAct: (p: Record<string, unknown>) => void;
}) {
  const disabled = busy || locked;
  const pausedIds = useContext(PausedCtx); // ⏸️ pausierte können nicht gewinnen, brauchen keinen Score
  const nameOf = (id: string | null) => f.standings.find((s) => s.id === id)?.name ?? "?";
  const og = race.open_game;
  const options = machines.filter((m) => race.free_machine_ids.includes(m.id) || m.id === og?.machine_id);
  const chooserReason = race.games.length === 0 ? "Vorrunden-Bester" : "wenigste Punkte";

  return (
    <div className="rounded-2xl border bg-white p-3">
      <div className="mb-2 flex items-baseline justify-between">
        <div className="text-lg font-black">
          Block {f.field} <span className="text-sm font-normal text-neutral-500">· Plätze {from}–{from + f.size - 1}</span>
        </div>
        {f.finished ? <span className="text-xs font-semibold text-emerald-700">✅ entschieden</span> : null}
      </div>

      {/* Punkteleiste */}
      <div className="mb-3 space-y-1.5">
        {f.standings.map((s) => {
          const pts = s.points ?? 0;
          const champ = race.champion === s.id;
          return (
            <div key={s.id} className="flex items-center gap-2 text-sm">
              <div className="w-6 tabular-nums text-neutral-500">{f.finished ? `${from + s.rank - 1}.` : ""}</div>
              <div className={"w-36 truncate " + (champ ? "font-black" : "font-semibold")}>
                {champ ? "👑 " : ""}
                {s.name} <span className="text-[11px] font-normal text-neutral-400">V#{s.qual_rank}</span>
                <PauseMark id={s.id} />
                <EloMark id={s.id} />
              </div>
              <div className="flex flex-1 gap-1">
                {Array.from({ length: target }, (_, i) => (
                  <div
                    key={i}
                    className={
                      "h-3 flex-1 rounded-full " +
                      (i < pts ? (i < (s.start ?? 0) ? "bg-amber-300" : champ ? "bg-emerald-500" : "bg-amber-500") : "bg-neutral-200")
                    }
                  />
                ))}
              </div>
              <div className="w-10 text-right tabular-nums text-neutral-600">
                {pts}/{target}
              </div>
            </div>
          );
        })}
      </div>

      {/* laufendes Spiel */}
      {!f.finished ? (
        <div className="space-y-2 rounded-xl bg-sky-50 p-2 ring-1 ring-sky-300">
          <div className="text-xs font-semibold text-neutral-600">Spiel {og?.game_no ?? race.next_game_no} · jetzt</div>
          <div className="text-xs text-sky-800">
            {race.chooser ? `🎰 ${nameOf(race.chooser)} wählt den Flipper (${chooserReason})` : "🎲 1. Flipper wird ausgelost"} · Reihenfolge:{" "}
            {race.order.map((o) => o.name).join(" → ")}
          </div>
          <select
            value={og?.machine_id ?? ""}
            disabled={disabled}
            onChange={(e) => onAct({ action: "machine", machineId: e.target.value || null })}
            className={"rounded-lg border px-2 py-1 text-sm " + (!og?.machine_id ? "border-sky-400 bg-white" : "bg-white")}
          >
            <option value="">🎰 Flipper wählen …</option>
            {options.map((m) => (
              <option key={m.id} value={m.id}>
                {m.icon ? `${m.icon} ` : ""}
                {m.name}
              </option>
            ))}
          </select>
          <div className={"grid gap-2 " + (race.order.length >= 4 ? "grid-cols-2 sm:grid-cols-4" : race.order.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
            {race.order.map((o) => (
              <button
                key={o.id}
                type="button"
                disabled={disabled || pausedIds.has(o.id)}
                title={pausedIds.has(o.id) ? "⏸️ pausiert" : undefined}
                onClick={() => {
                  if (!og?.machine_id) {
                    window.alert("Bitte zuerst den Flipper auswählen, auf dem gespielt wurde.");
                    return;
                  }
                  onAct({ action: "win", winnerId: o.id });
                }}
                className="truncate rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-left text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40"
              >
                🏆 {o.name} gewinnt
              </button>
            ))}
          </div>
          <ScoreEntry
            key={og?.id ?? `n${race.next_game_no}`}
            players={race.order.filter((o) => !pausedIds.has(o.id))}
            disabled={disabled}
            hasMachine={!!og?.machine_id}
            onSave={(scores) => onAct({ action: "win", scores })}
            sternKey={`final:race:${f.field}`}
          />
        </div>
      ) : null}

      {/* gespielte Spiele */}
      {race.games.length ? (
        <div className="mt-3 space-y-1">
          {[...race.games].reverse().map((g, i) => (
            <div key={g.id} className="flex items-center justify-between gap-2 rounded-lg bg-neutral-50 px-3 py-1 text-sm">
              <div className="min-w-0 truncate">
                <span className="text-neutral-500">Spiel {g.game_no}:</span> 🏆 <b>{g.winner_name}</b>
                {g.machine_name ? <span className="ml-2 text-xs text-neutral-500">🎰 {g.machine_name}</span> : null}
                {scoreText(g.scores, f.standings) ? (
                  <div className="text-xs tabular-nums text-neutral-500">{scoreText(g.scores, f.standings)}</div>
                ) : null}
              </div>
              {i === 0 ? (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    if (window.confirm(`Spiel ${g.game_no} (${g.winner_name}) zurücknehmen?`)) onAct({ action: "undo" });
                  }}
                  className="rounded-lg border px-2 py-0.5 text-xs text-neutral-600 disabled:opacity-40"
                >
                  ↩️ zurücknehmen
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ⚔️ K.-o.: Turnierbaum eines Feldes – Runden untereinander, je Match Stand + laufendes Spiel
function KoBlock({
  f,
  ko,
  bestOf,
  from,
  machines,
  busyId,
  locked,
  onAct,
}: {
  f: Field;
  ko: Ko;
  bestOf: number;
  from: number;
  machines: Stage["machines"];
  busyId: string | null;
  locked: boolean;
  onAct: (seriesId: string, p: Record<string, unknown>) => void;
}) {
  // 🌙 TV-Look zum Vergleichen (je Gerät gemerkt)
  const [tvLook, setTvLook] = useState(false);
  useEffect(() => {
    try {
      setTvLook(window.localStorage.getItem("pb_finalTvLook") === "1");
    } catch {
      /* ignore */
    }
  }, []);
  const toggleTvLook = () =>
    setTvLook((v) => {
      try {
        window.localStorage.setItem("pb_finalTvLook", v ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !v;
    });
  const elo = useContext(EloCtx);
  // nach Seite + Runde gruppieren, Reihenfolge wie geliefert (Gewinner-Seite, Verliererrunde, Großes Finale);
  // Spiel um Platz 3 vor dem Endspiel zeigen
  const groups: string[] = [];
  for (const m of ko.matches) {
    const g = `${m.leg}|${m.round}`;
    if (!groups.includes(g)) groups.push(g);
  }
  return (
    <div className="rounded-2xl border bg-white p-3">
      <div className="mb-2 flex items-baseline justify-between">
        <div className="text-lg font-black">
          {f.field}-Feld <span className="text-sm font-normal text-neutral-500">· Plätze {from}–{from + f.size - 1}</span>
        </div>
        <span className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTvLook}
            className={
              "rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 " +
              (tvLook ? "bg-indigo-600 text-white ring-indigo-600" : "text-neutral-500 ring-neutral-300")
            }
          >
            🌙 TV-Look
          </button>
          {f.finished ? <span className="text-xs font-semibold text-emerald-700">✅ entschieden</span> : null}
        </span>
      </div>

      {/* 🌙 TV-Look: dunkler Baum + leuchtendes Podest (verkleinert) */}
      {tvLook ? (
        <div className="mb-3 overflow-hidden rounded-2xl bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 p-4 text-white">
          <div style={{ zoom: 0.55 }}>
            {/* Baum oben, Platzierungen darunter (wie in der hellen Ansicht) */}
            <div className="flex flex-col gap-6">
              <div className="overflow-x-auto rounded-3xl bg-[radial-gradient(ellipse_at_top_left,rgba(99,102,241,0.25)_0%,rgba(15,23,42,0.6)_55%,rgba(0,0,0,0)_100%)] p-8 ring-1 ring-white/10">
                <KoBracketDiagram rounds={ko.rounds} double={ko.double} matches={ko.matches} theme="tv" />
              </div>
              <div className="mx-auto w-full max-w-[640px]">
                <TvPodium
                  size={f.size}
                  placed={(ko.placed?.length ? ko.placed : ko.ranks) as { id: string; name: string; qual_rank: number | null; rank: number }[]}
                  from={from}
                  eloOf={(id) => (elo[id] ? Math.round(elo[id].now) : null)}
                  frameless
                />
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Turnierbaum als Diagramm */}
      {/* hell: gleiche Größen + Anordnung wie der 🌙 TV-Look (Baum im Kasten, Platzierungen darunter, zoom 0.55) */}
      <div className={"mb-3 overflow-hidden rounded-2xl border bg-gradient-to-br from-white via-indigo-50/40 to-neutral-50 p-4" + (tvLook ? " hidden" : "")}>
        <div style={{ zoom: 0.55 }}>
          <div className="flex flex-col gap-6">
            <div className="overflow-x-auto rounded-3xl bg-[radial-gradient(ellipse_at_top_left,rgba(99,102,241,0.10)_0%,rgba(255,255,255,0.7)_55%,rgba(255,255,255,0)_100%)] p-8 ring-1 ring-neutral-200">
              <KoBracketDiagram rounds={ko.rounds} double={ko.double} matches={ko.matches} />
            </div>
            {/* Platzierungen: Podest + weitere Plätze (was schon feststeht) */}
            <KoPodium size={f.size} placed={ko.placed ?? ko.ranks} from={from} scale={1} frameless />
          </div>
        </div>
      </div>

      {/* Runden mit nur 1 Match stehen nebeneinander (laufen oft gleichzeitig, z. B. Gewinner-Finale + Verliererrunde) */}
      <div className="grid items-start gap-3 sm:grid-cols-2">
        {groups.map((gk) => {
          const list = ko.matches
            .filter((m) => `${m.leg}|${m.round}` === gk)
            .sort((x, y) => Number(y.is_third) - Number(x.is_third) || x.slot - y.slot);
          const live = list.some((m) => m.series_id && !m.winner);
          const done = list.every((m) => m.winner || (m.is_third && (!m.a || !m.b) && f.finished));
          return (
            <div
              key={gk}
              className={
                "rounded-xl p-2 " +
                (list.length > 1 ? "sm:col-span-2 " : "") +
                (live ? "bg-sky-50 ring-1 ring-sky-300" : "bg-neutral-50")
              }
            >
              <div className="mb-1 text-xs font-semibold text-neutral-600">
                {list.find((m) => !m.is_third)?.round_name ?? list[0]?.round_name}
                {` · Best of ${list[0]?.best_of ?? bestOf}`}
                {live ? " · jetzt" : done ? " · ✅" : " · später"}
              </div>
              <div className={"grid gap-2 " + (list.length > 1 ? "sm:grid-cols-2" : "")}>
                {list.map((m) => (
                  <KoMatchBox
                    key={m.key}
                    m={m}
                    need={m.need}
                    machines={machines}
                    busy={!!m.series_id && busyId === `ko|${m.series_id}`}
                    locked={locked}
                    onAct={(p) => m.series_id && onAct(m.series_id, p)}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function KoMatchBox({
  m,
  need,
  machines,
  busy,
  locked,
  onAct,
}: {
  m: KoMatch;
  need: number;
  machines: Stage["machines"];
  busy: boolean;
  locked: boolean;
  onAct: (p: Record<string, unknown>) => void;
}) {
  const disabled = busy || locked;
  const nameOf = (id: string | null) => (id === m.a?.id ? m.a?.name : id === m.b?.id ? m.b?.name : null) ?? "?";
  const headName = m.head_start ? nameOf(m.head_start) : null;
  const title = m.is_third ? (
    <div className="mb-1 text-[11px] font-semibold text-neutral-500">🥉 Spiel um Platz 3</div>
  ) : m.is_grand && headName && m.a && m.b ? (
    <div className="mb-1 text-[11px] font-semibold text-amber-700">👑 {headName} (Gewinner-Seite) startet mit 1 Spiel Vorsprung</div>
  ) : headName && m.a && m.b ? (
    <div className="mb-1 text-[11px] font-semibold text-violet-700">⚖️ {headName} startet mit 1:0 (Vorrunden-Vorteil)</div>
  ) : null;

  if (m.bye) {
    return (
      <div className="rounded-lg border bg-white px-3 py-2 text-sm text-neutral-500">
        {title}
        <b className="text-neutral-700">{m.a?.name}</b> <span className="text-[11px] text-neutral-400">V#{m.a?.qual_rank}</span> · Freilos →
        weiter
      </div>
    );
  }
  if (!m.a || !m.b) {
    return (
      <div className="rounded-lg border border-dashed bg-white px-3 py-2 text-sm text-neutral-400 opacity-70">
        {title}
        {m.a ? <b>{m.a.name}</b> : "wartet …"} – {m.b ? <b>{m.b.name}</b> : "wartet …"}
      </div>
    );
  }

  const og = m.open_game;
  const active = !!m.series_id && !m.winner;
  const options = machines.filter((x) => m.free_machine_ids.includes(x.id) || x.id === og?.machine_id);
  const gameNo = og?.game_no ?? m.games.length + 1;
  // Vorrunden-Besserer spielt immer als Zweiter → steht unten (Nutzer 2026-12-15);
  // Großes Finale: der Sieger der Gewinner-Seite (mit Vorsprung) spielt als Zweiter
  // wer im nächsten Spiel zuerst spielt, steht oben (Server: first_player; sonst Vorrunden-Schlechterer bzw. nicht der Gewinner-Seiten-Sieger)
  const aSecond = m.first_player
    ? m.first_player === m.b.id
    : m.head_start
    ? m.head_start === m.a.id
    : (m.a.qual_rank ?? 0) < (m.b.qual_rank ?? 0);
  const [top, bottom] = aSecond ? [m.b, m.a] : [m.a, m.b];
  const winsOf = (p: P) => (p.id === m.a?.id ? m.wins_a : m.wins_b);
  const row = (p: P, wins: number) => {
    const won = m.winner === p.id;
    const lost = !!m.winner && !won;
    return (
      <div className={"flex items-center gap-2 text-sm " + (won ? "font-black" : lost ? "text-neutral-400" : "font-semibold")}>
        <div className="min-w-0 flex-1 truncate">
          {won ? "🏆 " : ""}
          {p.name} <span className="text-[11px] font-normal text-neutral-400">V#{p.qual_rank}</span>
          <PauseMark id={p.id} />
          <EloMark id={p.id} />
        </div>
        <div className="flex gap-0.5">
          {Array.from({ length: need }, (_, i) => (
            <div key={i} className={"h-3 w-3 rounded-full " + (i < wins ? (won ? "bg-emerald-500" : "bg-rose-500") : "bg-neutral-200")} />
          ))}
        </div>
        <div className="w-4 text-right tabular-nums">{wins}</div>
      </div>
    );
  };

  return (
    <div className={"space-y-2 rounded-lg border bg-white px-3 py-2 " + (active ? "border-sky-300" : "")}>
      {title}
      <div className="space-y-1">
        {row(top, winsOf(top))}
        {row(bottom, winsOf(bottom))}
      </div>

      {active ? (
        <div className="space-y-2 border-t pt-2">
          <div className="text-xs text-sky-800">
            Spiel {gameNo}:{" "}
            {m.drawn
              ? `🎲 ausgelost: ${og?.machine_name ? `Flipper ${og.machine_name} · ` : ""}${top.name} spielt zuerst`
              : m.games.length === 0 && !m.head_start
              ? `🎰 ${nameOf(m.chooser)} (Vorrunden-Besserer) wählt den Flipper · ${top.name} spielt zuerst`
              : `🎰 ${nameOf(m.chooser)} wählt den Flipper · ${top.name} spielt zuerst`}
          </div>
          {m.is_grand || m.is_final ? (
            <div className="flex flex-wrap items-center gap-1 text-xs">
              <span className="text-neutral-500">Format:</span>
              {[3, 5, 7].map((bo) => {
                const cur = m.best_of === bo;
                const possible = Math.max(m.wins_a, m.wins_b) < Math.floor(bo / 2) + 1;
                return (
                  <button
                    key={bo}
                    type="button"
                    disabled={disabled || cur || !possible}
                    title={possible ? "" : "rechnerisch nicht mehr möglich"}
                    onClick={() => {
                      if (window.confirm(`${m.is_grand ? "Großes Finale" : "Endspiel"} auf Best of ${bo} umstellen?`)) onAct({ action: "bestof", bestOf: bo });
                    }}
                    className={
                      "rounded-full border px-2 py-0.5 " +
                      (cur ? "border-sky-600 bg-sky-600 font-semibold text-white" : possible ? "bg-white text-sky-800" : "bg-neutral-50 text-neutral-300 line-through")
                    }
                  >
                    Best of {bo}
                  </button>
                );
              })}
            </div>
          ) : null}
          {m.drawn && !og?.machine_id ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onAct({ action: "draw" })}
              className="w-full rounded-lg border border-sky-400 bg-sky-50 px-3 py-1.5 text-sm font-semibold text-sky-900 disabled:opacity-40"
            >
              🎲 Flipper auslosen
            </button>
          ) : null}
          <select
            value={og?.machine_id ?? ""}
            disabled={disabled}
            onChange={(e) => onAct({ action: "machine", machineId: e.target.value || null })}
            className={"w-full rounded-lg border px-2 py-1 text-sm " + (!og?.machine_id ? "border-sky-400 bg-white" : "bg-white")}
          >
            <option value="">🎰 Flipper wählen …</option>
            {options.map((x) => (
              <option key={x.id} value={x.id}>
                {x.icon ? `${x.icon} ` : ""}
                {x.name}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            {[top, bottom].map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={disabled}
                onClick={() => {
                  if (!og?.machine_id) {
                    window.alert("Bitte zuerst den Flipper auswählen, auf dem gespielt wurde.");
                    return;
                  }
                  onAct({ action: "win", winnerId: p.id });
                }}
                className="truncate rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-left text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40"
              >
                🏆 {p.name}
              </button>
            ))}
          </div>
          <ScoreEntry
            key={og?.id ?? `n${gameNo}`}
            players={[top, bottom]}
            disabled={disabled}
            hasMachine={!!og?.machine_id}
            onSave={(scores) => onAct({ action: "win", scores })}
            sternKey={m.series_id ? `final:ko:${m.series_id}` : undefined}
          />
        </div>
      ) : null}

      {m.games.length ? (
        <div className="space-y-1 border-t pt-2">
          {m.games.map((g, i) => (
            <div key={g.id} className="flex items-center justify-between gap-2 text-xs text-neutral-600">
              <div className="min-w-0 truncate">
                Spiel {g.game_no}: 🏆 <b>{g.winner_name}</b>
                {g.machine_name ? <span className="ml-1 text-neutral-400">🎰 {g.machine_name}</span> : null}
                {scoreText(g.scores, [top, bottom]) ? (
                  <span className="ml-1 tabular-nums text-neutral-500">· {scoreText(g.scores, [top, bottom])}</span>
                ) : null}
              </div>
              {i === m.games.length - 1 && !m.walkover ? (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    if (window.confirm(`Spiel ${g.game_no} (${g.winner_name}) zurücknehmen?`)) onAct({ action: "undo" });
                  }}
                  className="rounded border px-1.5 py-0.5 text-[11px] text-neutral-600 disabled:opacity-40"
                >
                  ↩️
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {m.walkover && m.winner ? (
        <div className="flex items-center justify-between gap-2 border-t pt-2 text-xs text-neutral-600">
          <div>
            ⏸️ kampflos an <b>{nameOf(m.winner)}</b> (Gegner pausiert)
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              if (window.confirm("Kampflos zurücknehmen? Das Match ist dann wieder offen.")) onAct({ action: "undo" });
            }}
            className="rounded border px-1.5 py-0.5 text-[11px] text-neutral-600 disabled:opacity-40"
          >
            ↩️
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Scores eines Spiels als Text, höchster zuerst: „Andre 45.230.110 – Flo2 31.002.440“ (leer ohne Scores). */
function scoreText(scores: Record<string, number> | null | undefined, players: readonly { id: string; name: string }[]): string {
  if (!scores) return "";
  return players
    .filter((p) => Number.isFinite(scores[p.id]))
    .sort((x, y) => scores[y.id] - scores[x.id])
    .map((p) => `${p.name} ${scores[p.id].toLocaleString("de-DE")}`)
    .join(" – ");
}

/** 🔢 Freiwillige Scores eintragen → „Scores speichern“: höchster Score gewinnt (Server prüft). */
function ScoreEntry({
  players,
  disabled,
  hasMachine,
  onSave,
  sternKey,
}: {
  players: readonly { id: string; name: string }[];
  disabled: boolean;
  hasMachine: boolean;
  onSave: (scores: Record<string, string>) => void;
  /** ⭐ Platz dieses Spiels bei Stern ("final:race:<Block>" / "final:ko:<Serie>") */
  sternKey?: string;
}) {
  // nur Ziffern; ScoreInput zeigt Tausenderpunkte + große Vorschau-Blase (wie in der Vorrunde)
  const [vals, setVals] = useState<Record<string, string>>({});
  const filled = players.filter((p) => !!vals[p.id]).length;
  const cols = players.length >= 4 ? "grid-cols-2 sm:grid-cols-4" : players.length === 3 ? "grid-cols-3" : "grid-cols-2";
  return (
    <div className="space-y-1.5">
      <div className={"grid gap-2 " + cols}>
        {players.map((p) => (
          <div key={p.id} className="flex min-w-0 items-center gap-1">
            <div className="min-w-0 flex-1">
              <ScoreInput
                digits={vals[p.id] ?? ""}
                placeholder={`Score ${p.name}`}
                disabled={disabled}
                onDigitsChange={(d) => setVals((v) => ({ ...v, [p.id]: d }))}
                className="w-full rounded-lg border px-2 py-1 text-sm tabular-nums"
              />
            </div>
            {sternKey ? (
              <SternFinaleHint
                slotKey={sternKey}
                playerId={p.id}
                current={vals[p.id] ? Number(vals[p.id]) : null}
                onUse={(v) => setVals((x) => ({ ...x, [p.id]: String(v) }))}
              />
            ) : null}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={disabled || filled < players.length}
        onClick={() => {
          if (!hasMachine) {
            window.alert("Bitte zuerst den Flipper auswählen, auf dem gespielt wurde.");
            return;
          }
          onSave(vals);
        }}
        className="min-w-0 flex-1 rounded-lg border px-3 py-1.5 text-sm font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-40"
        title={filled < players.length ? "Erst alle Scores eintragen – oder oben direkt den Sieger antippen" : ""}
      >
        🔢 Scores speichern (höchster Score gewinnt)
      </button>
      {sternKey ? <SternFinaleCheck slotKey={sternKey} /> : null}
      </div>
    </div>
  );
}

/** 🔢 Rückfrage bei ungewöhnlichem Score (Server: lib/finalStageServer.scoreWarnings). true = trotzdem speichern. */
function confirmScoreCheck(lines: string[]): boolean {
  return window.confirm(scoreCheckQuestion(lines));
}
