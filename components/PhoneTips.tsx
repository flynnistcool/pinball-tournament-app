"use client";

// 🔮 Tippspiel am Handy – Reiter "Tippen".
//   Stufe 1 (Round the Pinball): 🎰 Rundensieger je Flipper · 🏆 Leaderboard Plätze 1–3
//   Stufe 2 (🏆 Finale, alle Formate): Plätze 1–3 im Finale · Finale-Duelle/-Matches · Super-Finale-Blöcke
//     → components/PhoneFinaleTips.tsx (Chancen + Tippschluss vom Server)
// Der Spieler sieht "jetzt X Punkte" je Name – Quote, Früh-Bonus und Änderungs-Abzug stecken schon drin.
// Regeln + Rechnung: lib/tips.ts · Server (Stand, Tippschluss, Speichern): /api/public/tips.
// RtP-Chancen rechnet das Gerät JETZT (wie Admin: Siegchance je Flipper, 🎲 Platz-Verteilung mit Scores).

import { useCallback, useEffect, useMemo, useState } from "react";
import { liveLeaderboard, type MmData } from "@/lib/myMatch";
import { machineKey, personalKey } from "@/lib/recordWatch";
import { useBalanceRefs } from "@/components/useBalanceRefs";
import { useTournamentOdds } from "@/components/TournamentOdds";
import { useRivalryDataShared } from "@/components/RivalryBadge";
import { favoriteBreakdown, h2hFromPairMachine } from "@/lib/favorite";
import { favScoreFields, todayFormByPlayer } from "@/lib/scoreWeight";
import { formatLabel } from "@/lib/formatLabel";
import { rotationBlocksFrom, rotationWaveMap } from "@/lib/rotationTurn";
import PhoneFinaleTips from "@/components/PhoneFinaleTips";
import type { FinaleTipState } from "@/lib/tipsFinaleServer";
import {
  effectiveTips,
  finalChanceKey,
  isFinalKind,
  tipAfterChanges,
  TIP_CHANGE_PENALTY,
  tipBonus,
  tipLastTurn,
  tipPoints,
  tipStandings,
  tipPlaceChances,
  tipRoundShares,
  tipChance,
  type TipChances,
  type TipKind,
  type TipRow,
} from "@/lib/tips";

type RoundState = { match_id: string; total: number; done: number; beforeTurn: number; open: boolean; winner: string | null };
type TipsResp = {
  ok: boolean;
  enabled?: boolean;
  reason?: string | null;
  error?: string;
  me?: string;
  state?: {
    enabled: boolean;
    finished: boolean;
    current: number;
    total: number;
    windowOpen: boolean;
    closesAt: number | null;
    placesOpen: boolean;
    rounds: RoundState[];
    humans: string[];
    finale?: FinaleTipState | null;
  };
  tips?: (TipRow & { id: string; match_id: string | null; ref?: string | null; created_at: string })[];
  server_now?: number;
};

const REFRESH_MS = 20_000;
const PLACE_KINDS: { kind: TipKind; label: string; medal: string }[] = [
  { kind: "place1", label: "Platz 1", medal: "🥇" },
  { kind: "place2", label: "Platz 2", medal: "🥈" },
  { kind: "place3", label: "Platz 3", medal: "🥉" },
];

export default function PhoneTips({ code, token, data, meId }: { code: string; token: string; data: MmData; meId: string }) {
  const [resp, setResp] = useState<TipsResp | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<{ kind: TipKind; matchId?: string } | null>(null);
  const [help, setHelp] = useState(false);
  // 🎰 Vorrunde auf-/zuklappen (nur wenn es auch ein Finale gibt; null = automatisch: fertig → zu)
  const [vorOpen, setVorOpen] = useState<boolean | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [clockSkew, setClockSkew] = useState(0);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/public/tips?code=${encodeURIComponent(code)}&t=${encodeURIComponent(token)}&_ts=${Date.now()}`, {
        cache: "no-store",
      });
      const j = (await r.json().catch(() => null)) as TipsResp | null;
      if (!j?.ok) {
        setErr(String(j?.error ?? "Laden fehlgeschlagen"));
        return;
      }
      setErr(null);
      setResp(j);
      if (typeof j.server_now === "number") setClockSkew(j.server_now - Date.now());
    } catch {
      setErr("Keine Verbindung – versuche es gleich wieder");
    }
  }, [code, token]);

  // Laden: beim Öffnen, alle 20 s (nur sichtbar, nicht nach Turnierende) und wenn sich der Turnier-Stand ändert
  const progressSig = useMemo(
    () => (data.match_players ?? []).filter((x) => x.score != null || (x as { absent?: boolean | null }).absent).length,
    [data.match_players]
  );
  const finishedT = String(data.tournament?.status ?? "") === "finished";
  useEffect(() => {
    load();
  }, [load, progressSig]);
  useEffect(() => {
    if (finishedT) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [load, finishedT]);
  // Sekunden-Uhr für "noch bis Halbzeit"
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Leaderboard (für Namen, Elo zu Turnierbeginn und die Reihenfolge der Menschen)
  const { rows } = useMemo(() => liveLeaderboard(data), [data]);
  const nameOf = useCallback((id: string) => rows.find((r) => r.id === String(id))?.name ?? "?", [rows]);
  const humanRows = rows.filter((r) => !r.placeholder && !r.isBot);
  const humanOrder = humanRows.map((r) => r.id);

  // Chancen JETZT (Nutzer 2026-12-16) – werden beim Tippen mit dem Tipp gespeichert:
  //   Rundensieger = Admin-Siegchance an diesem Flipper (lib/favorite, gleiche Bausteine wie Admin/Handy-Match),
  //                  auf 100 % umgerechnet · Plätze 1–3 = aktuelle 🎲 Platz-Verteilung
  const fmt = String(data.tournament?.format ?? "");
  // nur Round the Pinball braucht Bilanz + Duell-Daten (Finale-Chancen kommen vom Server)
  const { ref, error: refErr } = useBalanceRefs(code, !finishedT && fmt === "rotation");
  const riv = useRivalryDataShared(code, !finishedT && fmt === "rotation");
  // 🏆 Plätze 1–3: GENAU dieselbe Rechnung wie die %-Zahl im Leaderboard ("Sieg"), dort die 🎲 Platz-Verteilung
  const lbOdds = useTournamentOdds({
    code,
    data: data as never,
    rows: rows.map((r) => ({ id: r.id, placeholder: r.placeholder, isBot: r.isBot, elo: r.eloStart ?? r.eloNow })),
    mode: "win",
    rotation: fmt === "rotation",
    finished: finishedT,
  });
  const chances: TipChances = useMemo(() => {
    const profOf = new Map(data.players.map((pl) => [String(pl.id), pl.profile_id ? String(pl.profile_id) : null]));
    const nameOfM = new Map(data.machines.map((m) => [String(m.id), String(m.name ?? "").trim()]));
    const machOf = new Map(data.matches.map((m) => [String(m.id), String(m.machine_id ?? "")]));
    const machineNameOfMatch = (mid: string) => nameOfM.get(machOf.get(mid) ?? "") ?? null;
    const humanSet = new Set(humanOrder);

    // 🎰 Rundensieger
    const todayForm = todayFormByPlayer(data.match_players ?? []);
    const ready = ref != null || refErr;
    const round: Record<string, Record<string, number>> = {};
    for (const m of data.matches) {
      const mid = String(m.id);
      const machineName = machineNameOfMatch(mid);
      const cands = data.match_players
        .filter((mp) => String(mp.match_id) === mid && profOf.get(String(mp.player_id)))
        .map((mp) => {
          const pid = String(mp.player_id);
          const pr = (data.profiles ?? []).find((x) => String(x.id) === profOf.get(pid));
          return {
            key: pid,
            pid,
            name: nameOf(pid),
            t: null,
            m: null,
            elo: pr?.rating != null && Number.isFinite(Number(pr.rating)) ? Number(pr.rating) : null,
            placeholder: pr?.exclude_from_stats === true,
            isBot: pr?.is_bot === true,
            ...(favScoreFields({
              refs: ref,
              ready: !!ready,
              profileId: profOf.get(pid),
              machineName,
              today: todayForm[pid],
              machineNameOf: machineNameOfMatch,
            }) ?? {}),
          };
        });
      if (cands.length < 2) continue;
      const bd = favoriteBreakdown(cands, { h2h: h2hFromPairMachine(riv.pairMachine, machineName ?? "", fmt, formatLabel(fmt)) });
      round[mid] = tipRoundShares(Object.fromEntries(bd.rows.map((r) => [String(r.cand.key), r.chance])), humanSet);
    }

    // 🏆 Plätze 1–3: aus dem Leaderboard-Hook; nur wenn der nicht rechnet (z. B. mit Bots) eigene Rechnung ohne Bots
    let place: Record<string, number[]> = {};
    if (lbOdds.applicable && Object.keys(lbOdds.info).length) {
      for (const [id, x] of Object.entries(lbOdds.info)) place[id] = x.placeDist;
    } else {
      const avgScore: Record<string, number> = {};
      const avgCount: Record<string, number> = {};
      if (ref?.enabled) {
        for (const mp of data.match_players) {
          const prof = profOf.get(String(mp.player_id));
          const name = machineNameOfMatch(String(mp.match_id));
          if (!prof || !name) continue;
          const a = ref.personalAvg[personalKey(prof, machineKey(name))];
          if (a && a.n > 0 && a.avg > 0) {
            avgScore[`${mp.player_id}|${mp.match_id}`] = a.avg;
            avgCount[`${mp.player_id}|${mp.match_id}`] = a.n;
          }
        }
      }
      const waves = rotationWaveMap(
        data.matches.map((m) => String(m.id)),
        data.match_players as never,
        undefined,
        rotationBlocksFrom(data.rounds as never, data.matches as never)
      );
      const order: Record<string, number> = {};
      waves.forEach((w: number, k: string) => (order[k] = w));
      place = tipPlaceChances({
        players: rows.map((r) => ({ id: r.id, placeholder: !!r.placeholder, isBot: !!r.isBot, elo: r.eloStart ?? r.eloNow })),
        matches: data.matches.map((m) => ({ id: String(m.id) })),
        match_players: data.match_players as never,
        avgScore,
        avgCount,
        order,
      });
    }
    return { place, round };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, ref, refErr, riv.pairMachine, humanOrder.join(","), lbOdds.info, lbOdds.applicable]);

  // ⏳ Tippen erst, wenn Bilanz (Ø am Flipper) + Duell-Bilanz geladen sind – sonst würde nur mit Elo gerechnet
  //    und eine andere Chance gespeichert als die, die der Admin sieht (Nutzer 2026-12-17)
  const chancesReady = (ref != null || refErr) && riv.loaded === true;

  const st = resp?.state;
  const tips = resp?.tips ?? [];
  const myTips = useMemo(() => tips.filter((x) => String(x.player_id) === String(meId)), [tips, meId]);
  // neuester eigener Tipp je Frage
  const myTipFor = (kind: TipKind, matchId?: string | null) => {
    const list = myTips.filter((x) => x.kind === kind && (kind !== "round_winner" || String(x.match_id) === String(matchId)));
    return list.length ? list[list.length - 1] : null;
  };

  // 🏆 Finale-Chancen kommen vom Server (Anteil an den Vorrunden-Punkten)
  const allChances: TipChances = useMemo(() => {
    const fin = st?.finale;
    if (!fin) return chances;
    const final: Record<string, Record<string, number>> = {};
    for (const p of fin.places) final[finalChanceKey(p)] = p.chances;
    for (const q of fin.questions) final[q.ref] = q.chances;
    return { ...chances, final };
  }, [chances, st]);

  const standings = useMemo(() => {
    if (!st) return [];
    const roundWinner: Record<string, string> = {};
    for (const r of st.rounds) if (r.winner) roundWinner[r.match_id] = r.winner;
    const finalWinner: Record<string, string> = {};
    for (const q of st.finale?.questions ?? []) if (q.winner && !q.void) finalWinner[q.ref] = q.winner;
    return tipStandings(tips, allChances, {
      humanOrder,
      finished: st.finished,
      roundWinner,
      finalOrder: st.finale?.order ?? null,
      finalWinner,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tips, allChances, st, humanOrder.join(",")]);
  const myStanding = standings.find((s) => s.player_id === String(meId));

  async function send(kind: TipKind, target: string, matchId?: string, ref?: string) {
    const fin = isFinalKind(kind);
    if (!fin && !chancesReady) return;
    setBusy(true);
    // Finale: Chance bestimmt der Server – nichts mitschicken
    const chance = fin ? null : tipChance(chances, { kind, target_player_id: target, match_id: matchId ?? null }, humanOrder.length);
    try {
      const r = await fetch("/api/public/tips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ code, t: token, kind, target, matchId, ref, chance }),
      });
      const j = await r.json().catch(() => null);
      if (!j?.ok) alert(String(j?.error ?? "Tipp konnte nicht gespeichert werden"));
      setPick(null);
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (err && !resp) return <Card><div className="text-sm text-neutral-500">{err}</div></Card>;
  if (!resp) return <Card><div className="py-6 text-center text-sm text-neutral-500">Lade Tippspiel …</div></Card>;
  if (!resp.enabled || !st) {
    return (
      <Card>
        <div className="text-center text-sm text-neutral-500">🔮 {resp.reason ?? "Tippspiel gerade nicht verfügbar"}</div>
      </Card>
    );
  }

  const humans = humanOrder.length;
  const machineName = (matchId: string) => {
    const m = data.matches.find((x) => String(x.id) === matchId);
    return String(data.machines.find((x) => String(x.id) === String(m?.machine_id ?? ""))?.name ?? "Flipper");
  };
  const secsLeft = st.closesAt ? Math.max(0, Math.round((st.closesAt - (now + clockSkew)) / 1000)) : null;

  // ── Auswahl-Liste: alle Menschen mit "jetzt X Punkte" ──
  const pickList = (kind: TipKind, beforeTurn: number, totalTurns: number, matchId?: string) => {
    const current = myTipFor(kind, matchId);
    // schon getippt → ein anderer Name in einem SPÄTEREN Durchgang ist eine (weitere) Änderung: je −5
    // (im selben Tipp-Fenster umentscheiden ist frei)
    const prevChanges = current
      ? effectiveTips(myTips).find((x) => x.kind === kind && (kind !== "round_winner" || String(x.match_id) === String(matchId)))?.changes ?? 0
      : 0;
    // mein gespeicherter Tipp: Wert wie oben angezeigt (gespeicherte Chance, Zeitpunkt des Tipps, Abzüge)
    const saved = current
      ? myStanding?.tips.find((x) => x.kind === kind && (kind !== "round_winner" || String(x.match_id) === String(matchId)))
      : undefined;
    const list = humanRows
      .map((r) => {
        const same = !!current && String(current.target_player_id) === r.id;
        const base = tipPoints({ kind, player_id: String(meId), target_player_id: r.id, match_id: matchId ?? null, before_turn: beforeTurn, total_turns: totalTurns }, chances, humans);
        const savedHere = same && saved && String(saved.target_player_id) === r.id ? saved : null;
        const nChanges = same ? prevChanges : current ? prevChanges + (Number(current.before_turn) !== beforeTurn ? 1 : 0) : 0;
        return {
          id: r.id,
          name: r.name,
          pct: Math.round((savedHere ? savedHere.chance : tipChance(chances, { kind, target_player_id: r.id, match_id: matchId ?? null }, humans)) * 100),
          same,
          change: !!current && !same && Number(current.before_turn) !== beforeTurn,
          // Rechnung sichtbar machen: Grundwert − Abzug, und was der jetzige Tipp wert ist
          base,
          ded: !savedHere && current && !same ? TIP_CHANGE_PENALTY * nChanges : 0,
          replaces: !savedHere && current && !same && saved ? saved.points : null,
          pts: savedHere ? savedHere.points : tipAfterChanges(base, nChanges),
        };
      })
      .sort((a, b) => a.pts - b.pts);
    return (
      <div className="mt-2 divide-y divide-neutral-100 overflow-hidden rounded-xl border border-neutral-200">
        {list.map((x) => (
          <button
            key={x.id}
            type="button"
            disabled={busy || x.same}
            onClick={() => send(kind, x.id, matchId)}
            className={
              "flex w-full items-center justify-between px-3 py-2.5 text-left text-sm active:bg-violet-50 " +
              (current && String(current.target_player_id) === x.id ? "bg-violet-50 font-bold" : "bg-white")
            }
          >
            <span className="truncate">
              {x.name}
              {x.id === String(meId) ? <span className="ml-1 text-xs text-neutral-400">(du)</span> : null}
            </span>
            <span className="shrink-0 text-right font-black tabular-nums text-violet-700">
              {x.pts} Pkt
              <span className="block text-[10px] font-semibold text-neutral-400">{x.pct} % Chance</span>
              {x.same ? <span className="block text-[10px] font-semibold text-neutral-400">dein Tipp</span> : null}
              {x.ded > 0 ? (
                <span className="block text-[10px] font-semibold text-rose-500">
                  {x.base} Pkt − {x.ded} für Änderung
                </span>
              ) : null}
              {x.replaces != null ? (
                <span className="block text-[10px] font-semibold text-amber-600">⚠️ statt deiner {x.replaces} Pkt jetzt</span>
              ) : null}
            </span>
          </button>
        ))}
        <button type="button" onClick={() => setPick(null)} className="w-full bg-neutral-50 py-2 text-xs text-neutral-500">
          Abbrechen
        </button>
      </div>
    );
  };

  const hitIcon = (hit: boolean | null | undefined) => (hit === true ? "✅" : hit === false ? "❌" : "");

  // ⏳ Wie lange kann noch getippt werden? (beforeTurn = "vor Durchgang X", der jetzt gelten würde)
  const tipStatus = (kind: TipKind, beforeTurn: number, total: number): { text: string; cls: string } => {
    if (st.finished) return { text: "ausgewertet", cls: "text-neutral-400" };
    const last = tipLastTurn(kind, total);
    // Fenster gerade zu (Timer über der Hälfte) → nächste Gelegenheit erst vor dem nächsten Durchgang
    const next = st.windowOpen ? beforeTurn : beforeTurn + 1;
    if (last < 1 || next > last) return { text: "🔒 Tipps geschlossen", cls: "font-semibold text-neutral-500" };
    if (!st.windowOpen) {
      return next === last
        ? { text: `🔒 Gerade zu – letzte Gelegenheit vor Durchgang ${next}`, cls: "font-semibold text-amber-600" }
        : { text: `🔒 Gerade zu – wieder vor Durchgang ${next}`, cls: "text-neutral-500" };
    }
    if (next === last) return { text: "⚠️ Letzte Gelegenheit – danach kein Tipp mehr", cls: "font-bold text-amber-600" };
    return { text: `Tippen möglich bis vor Durchgang ${last}`, cls: "text-neutral-500" };
  };
  // Kopf der Rundensieger: Hinweis der noch nicht fertigen Runden (bei RtP meist überall gleich)
  const roundHead = (() => {
    const open = st.rounds.filter((r) => r.done < r.total);
    if (!open.length) return null;
    const texts = open.map((r) => tipStatus("round_winner", r.beforeTurn, r.total));
    const counts = new Map<string, number>();
    for (const x of texts) counts.set(x.text, (counts.get(x.text) ?? 0) + 1);
    const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0];
    return texts.find((x) => x.text === top) ?? null;
  })();

  const isRtp = fmt === "rotation";
  const fin = st.finale ?? null;
  // 🏆 Kopf fürs Finale, sobald es läuft (bzw. immer, wenn es keine RtP-Vorrunde gibt)
  const finaleHead = !!fin && (!isRtp || st.finished);

  return (
    <div className="space-y-3">
      {/* Status */}
      <div
        className={
          "rounded-2xl px-4 py-3 text-sm font-semibold shadow-sm " +
          (finaleHead
            ? fin!.finished
              ? "bg-neutral-800 text-white"
              : "bg-violet-600 text-white"
            : st.finished
            ? "bg-neutral-800 text-white"
            : st.windowOpen
            ? "bg-violet-600 text-white"
            : "bg-neutral-200 text-neutral-700")
        }
      >
        <div className="flex items-center justify-between gap-2">
          <span>
            {finaleHead
              ? fin!.finished
                ? "🏁 Finale vorbei – Tipps ausgewertet"
                : "🏆 Finale läuft – tippe auf Plätze und Spiele"
              : st.finished
              ? "🏁 Turnier vorbei – Tipps ausgewertet"
              : st.windowOpen
              ? secsLeft != null
                ? `🔓 Jetzt tippen – noch ${Math.floor(secsLeft / 60)}:${String(secsLeft % 60).padStart(2, "0")} (bis Halbzeit)`
                : "🔓 Jetzt tippen – bis zur Halbzeit des nächsten Durchgangs"
              : "🔒 Tippen gerade zu – wieder nach diesem Durchgang"}
          </span>
          <button type="button" onClick={() => setHelp((v) => !v)} className="shrink-0 rounded-full bg-white/20 px-2 py-0.5 text-xs">
            ❓
          </button>
        </div>
      </div>
      {help ? (
        <Card>
          <div className="space-y-1.5 text-sm text-neutral-700">
            <div>🔮 Tippe, wer eine Runde (einen Flipper) gewinnt, wer im Leaderboard aufs Podest kommt und wie das Finale ausgeht.</div>
            <div>💡 Neben jedem Namen steht, wie viele Punkte du bekommst, wenn es stimmt: Außenseiter bringen mehr, früh tippen bringt mehr. Auf dich selbst tippen ist erlaubt.</div>
            <div>✏️ Ändern geht, solange offen – dann gilt der spätere (meist kleinere) Wert, und jede Änderung in einem späteren Durchgang kostet 5 Punkte (nie unter 0). Im selben Durchgang umentscheiden ist frei.</div>
          </div>
        </Card>
      ) : null}

      {/* 🏆 Finale-Tipps (Stufe 2) – Chancen vom Server */}
      {fin ? <SectionHead>🏆 Finale</SectionHead> : null}
      {fin ? (
        <PhoneFinaleTips
          finale={fin}
          myTips={myTips}
          myResults={myStanding?.tips ?? []}
          meId={String(meId)}
          busy={busy}
          nameOf={nameOf}
          machineNameOf={(id) => (id ? String(data.machines.find((m) => String(m.id) === String(id))?.name ?? "") || null : null)}
          onSend={(kind, target, ref) => send(kind, target, undefined, ref)}
        />
      ) : null}

      {/* 🎰 Vorrunde – mit Finale als eigener Abschnitt, nach der Vorrunde zugeklappt */}
      {isRtp && fin ? (
        <SectionHead onClick={() => setVorOpen(!(vorOpen ?? !st.finished))}>
          🎰 Vorrunde{st.finished ? " · ausgewertet" : ""} {(vorOpen ?? !st.finished) ? "▲" : "▼ anzeigen"}
        </SectionHead>
      ) : null}
      {!fin || (vorOpen ?? !st.finished) ? (
        <>
      {/* 📊 Fortschritt + 💎 Tipp-Wert jetzt (Früh-Bonus) */}
      {isRtp && st.total > 0 ? (
        (() => {
          const played = st.finished ? st.total : Math.max(0, st.current - 1);
          const pct = Math.round((played / st.total) * 100);
          // Rundensieger: bester Wert unter den offenen Runden (laufen bei RtP im Gleichschritt)
          const roundVal = st.finished
            ? 0
            : Math.max(0, ...st.rounds.filter((r) => r.open).map((r) => tipBonus("round_winner", r.beforeTurn, r.total)));
          const placeVal = st.placesOpen ? tipBonus("place1", st.current, st.total) : 0;
          const bar = (label: string, v: number, open: boolean) => (
            <div className="mt-1.5">
              <div className="flex justify-between text-[11px] font-semibold text-neutral-600">
                <span>{label}</span>
                <span className="tabular-nums">{open ? `${Math.round(v * 100)} %` : "🔒"}</span>
              </div>
              <div className="mt-0.5 h-2 overflow-hidden rounded-full bg-neutral-100">
                <div className="h-full rounded-full bg-violet-500 transition-all" style={{ width: `${open ? Math.round(v * 100) : 0}%` }} />
              </div>
            </div>
          );
          return (
            <Card>
              <div className="flex justify-between text-[11px] font-semibold text-neutral-500">
                <span>
                  {played} von {st.total} Durchgängen gespielt
                </span>
                <span className="tabular-nums">{pct} %</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-neutral-100">
                <div className="h-full rounded-full bg-neutral-400 transition-all" style={{ width: `${pct}%` }} />
              </div>
              {!st.finished ? (
                <>
                  <div className="mt-3 text-xs font-black text-violet-700">💎 Tipp-Wert jetzt</div>
                  {bar("🎰 Rundensieger", roundVal, roundVal > 0)}
                  {bar("🏆 Plätze 1–3", placeVal, st.placesOpen)}
                  <div className="mt-1.5 text-[11px] text-violet-700">⏳ Je früher du tippst, umso mehr Punkte gibt's.</div>
                </>
              ) : null}
            </Card>
          );
        })()
      ) : null}

      {isRtp ? (
        <>
      {/* 🎰 Rundensieger je Flipper */}
      <Card>
        <div className="text-sm font-black">🎰 Rundensieger – wer holt am Flipper den höchsten Score?</div>
        {roundHead ? <div className={"mb-1 mt-0.5 text-xs " + roundHead.cls}>{roundHead.text}</div> : <div className="mb-1" />}
        {st.rounds.length === 0 ? <div className="text-sm text-neutral-400">Noch keine Runden.</div> : null}
        {st.rounds.map((r) => {
          const mine = myTipFor("round_winner", r.match_id);
          const res = myStanding?.tips.find((x) => x.kind === "round_winner" && String(x.match_id) === r.match_id);
          const roundDone = r.done >= r.total;
          return (
            <div key={r.match_id} className="border-t border-neutral-100 py-2 first:border-t-0">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 text-sm">
                  <div className="truncate font-semibold">{machineName(r.match_id)}</div>
                  <div className="text-xs text-neutral-500">
                    {roundDone ? (
                      `Sieger: ${r.winner ? nameOf(r.winner) : "–"}`
                    ) : (
                      (() => {
                        const rs = tipStatus("round_winner", r.beforeTurn, r.total);
                        // steht schon oben im Kopf → hier nur, wenn es an diesem Flipper anders ist
                        return roundHead && rs.text === roundHead.text ? null : <div className={rs.cls}>{rs.text}</div>;
                      })()
                    )}
                    {mine ? (
                      <>
                        {roundDone ? " · " : ""}
                        {"Dein Tipp: "}
                        <span className="font-bold text-neutral-700">{nameOf(mine.target_player_id)}</span> ({res?.points ?? 0} Pkt) {hitIcon(res?.hit)}
                      </>
                    ) : null}
                  </div>
                </div>
                {r.open ? (
                  <button
                    type="button"
                    onClick={() => setPick(pick?.matchId === r.match_id ? null : { kind: "round_winner", matchId: r.match_id })}
                    disabled={!chancesReady}
                    className={"shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold " + (chancesReady ? "bg-violet-100 text-violet-700" : "bg-neutral-100 text-neutral-400")}
                  >
                    {!chancesReady ? "Lade …" : mine ? "ändern" : "tippen"}
                  </button>
                ) : null}
              </div>
              {pick?.matchId === r.match_id && r.open && chancesReady ? pickList("round_winner", r.beforeTurn, r.total, r.match_id) : null}
            </div>
          );
        })}
      </Card>

      {/* 🏆 Leaderboard Plätze 1–3 */}
      <Card>
        <div className="mb-1 flex items-baseline justify-between">
          <div className="text-sm font-black">🏆 Vorrunden-Leaderboard – Plätze 1–3</div>
          {st.total
            ? (() => {
                const ps = tipStatus("place1", st.current, st.total);
                return <div className={"text-right text-[11px] " + ps.cls}>{ps.text}</div>;
              })()
            : null}
        </div>
        {PLACE_KINDS.map((p) => {
          const mine = myTipFor(p.kind);
          const res = myStanding?.tips.find((x) => x.kind === p.kind);
          const canTip = st.placesOpen;
          return (
            <div key={p.kind} className="border-t border-neutral-100 py-2 first:border-t-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm">
                  {p.medal} <span className="font-semibold">{p.label}:</span>{" "}
                  {mine ? (
                    <>
                      <span className="font-bold">{nameOf(mine.target_player_id)}</span>{" "}
                      <span className="text-xs text-neutral-500">({res?.points ?? 0} Pkt)</span> {hitIcon(res?.hit)}
                    </>
                  ) : (
                    <span className="text-neutral-400">noch kein Tipp</span>
                  )}
                </span>
                {canTip ? (
                  <button
                    type="button"
                    onClick={() => setPick(pick?.kind === p.kind ? null : { kind: p.kind })}
                    disabled={!chancesReady}
                    className={"shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold " + (chancesReady ? "bg-violet-100 text-violet-700" : "bg-neutral-100 text-neutral-400")}
                  >
                    {!chancesReady ? "Lade …" : mine ? "ändern" : "tippen"}
                  </button>
                ) : null}
              </div>
              {pick?.kind === p.kind && canTip && chancesReady ? pickList(p.kind, st.current, st.total) : null}
            </div>
          );
        })}
      </Card>

        </>
      ) : null}
        </>
      ) : null}

      {/* 🔮 Tipp-Rangliste */}
      {fin ? <SectionHead>🔮 Gesamt</SectionHead> : null}
      <Card>
        <div className="mb-1 text-sm font-black">🔮 Tipp-Rangliste</div>
        {standings.length === 0 ? (
          <div className="text-sm text-neutral-400">Noch keine Tipps.</div>
        ) : (
          standings.map((s, i) => (
            <div
              key={s.player_id}
              className={
                "flex items-center justify-between border-t border-neutral-100 py-1.5 text-sm first:border-t-0 " +
                (s.player_id === String(meId) ? "font-bold" : "")
              }
            >
              <span className="truncate">
                {i + 1}. {nameOf(s.player_id)}
              </span>
              <span className="shrink-0 tabular-nums">
                {s.points} Pkt <span className="text-xs font-normal text-neutral-400">· {s.hits} richtig</span>
              </span>
            </div>
          ))
        )}
        {(isRtp && !st.finished) || (fin && !fin.finished) ? (
          <div className="mt-1 text-[11px] text-neutral-400">
            Punkte gibt es, sobald eine Runde bzw. ein Spiel entschieden ist (Plätze 1–3 erst am Ende).
          </div>
        ) : null}
      </Card>
      {err ? <div className="text-center text-xs text-amber-700">{err}</div> : null}
    </div>
  );
}

/** Abschnitts-Überschrift (🏆 Finale / 🎰 Vorrunde / 🔮 Gesamt) – mit onClick zum Auf-/Zuklappen */
function SectionHead({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) {
  const inner = (
    <>
      <span className="shrink-0">{children}</span>
      <span className="h-px flex-1 bg-neutral-300" />
    </>
  );
  const cls = "flex w-full items-center gap-2 px-1 pt-2 text-left text-xs font-black uppercase tracking-wide text-neutral-500";
  return onClick ? (
    <button type="button" onClick={onClick} className={cls}>
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl bg-white p-3 shadow-sm">{children}</div>;
}
