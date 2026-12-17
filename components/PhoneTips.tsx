"use client";

// 🔮 Tippspiel am Handy – Reiter "Tippen".
//   Stufe 1 (Round the Pinball): 🎰 Rundensieger je Flipper · 🏆 Leaderboard Plätze 1–3
//   Stufe 2 (🏆 Finale, alle Formate): Plätze 1–3 im Finale · Finale-Duelle/-Matches · Super-Finale-Blöcke
//     → components/PhoneFinaleTips.tsx (Chancen + Tippschluss vom Server)
//   Stufe 2b (⚔️ Matchplay, Swiss, Jeder gegen jeden, Elimination, Timeplay, DYP): Match-Sieger je Match
//     → components/PhoneMatchTips.tsx · Plätze 1–3 bis 2 Runden fertig sind (Chance: lib/tipsRoundOdds)
//   ⏳ Best-Score: wie RtP (Rundensieger je Flipper + Plätze 1–3), Schluss nach der Endzeit (Minuten statt Durchgänge)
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
import PhoneMatchTips from "@/components/PhoneMatchTips";
import type { FinaleTipState } from "@/lib/tipsFinaleServer";
import type { MatchTipState } from "@/lib/tipsMatchServer";
import type { BestScoreTipState } from "@/lib/tipsBestScoreServer";
import { roundPlaceChances } from "@/lib/tipsRoundOdds";
import {
  bestScoreTipClock,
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
    matchTips?: MatchTipState | null;
    bestScore?: BestScoreTipState | null;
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
  // Bilanz + Duell-Daten für die Siegchancen (RtP-Runden, ⚔️ Matches, ⏳ Best-Score mit Endzeit) – Finale-Chancen kommen vom Server
  const needRefs = !finishedT && (fmt !== "best_score" || !!resp?.state?.bestScore);
  const { ref, error: refErr } = useBalanceRefs(code, needRefs);
  const riv = useRivalryDataShared(code, needRefs);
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
    if (fmt !== "rotation" && fmt !== "best_score") {
      // ⚔️ Matchplay & Co.: Rest der Vorrunde auswürfeln (Elo + bisherige Punkte)
      const sizeRaw = Number((data.tournament as { match_size?: number | null }).match_size);
      const perMatch = Math.max(2, ...data.matches.map((m) => data.match_players.filter((mp) => String(mp.match_id) === String(m.id)).length));
      place = roundPlaceChances({
        format: fmt,
        matchSize: Number.isFinite(sizeRaw) && sizeRaw >= 2 ? sizeRaw : perMatch,
        players: rows.map((r) => ({ id: r.id, placeholder: !!r.placeholder, isBot: !!r.isBot, elo: r.eloStart ?? r.eloNow })),
        rounds: data.rounds.map((r) => ({ id: String(r.id), number: Number(r.number) || 0 })),
        matches: data.matches.map((m) => ({ id: String(m.id), round_id: String(m.round_id) })),
        match_players: data.match_players.map((mp) => ({
          match_id: String(mp.match_id),
          player_id: String(mp.player_id),
          position: mp.position == null ? null : Number(mp.position),
        })),
        points: Object.fromEntries(rows.map((r) => [r.id, r.total])),
      });
    } else if (lbOdds.applicable && Object.keys(lbOdds.info).length) {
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
      // Best-Score: keine Durchgänge (jeder spielt, wann er will) → ohne Reihenfolge
      const order: Record<string, number> = {};
      if (fmt === "rotation") {
        const waves = rotationWaveMap(
          data.matches.map((m) => String(m.id)),
          data.match_players as never,
          undefined,
          rotationBlocksFrom(data.rounds as never, data.matches as never)
        );
        waves.forEach((w: number, k: string) => (order[k] = w));
      }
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

  // ⚔️ Match-Sieger (Matchplay & Co.): wie der Rundensieger (Siegchance je Match, Anteil unter den Menschen);
  //    DYP: je Team eine Chance (Elo-Schnitt der beiden, ohne Ø/Bilanz – DYP zählt in keiner Statistik)
  const st0 = resp?.state;
  const matchChances = useMemo(() => {
    const out: Record<string, Record<string, number>> = {};
    const mt = st0?.matchTips;
    if (!mt) return out;
    const profOf = new Map(data.players.map((pl) => [String(pl.id), pl.profile_id ? String(pl.profile_id) : null]));
    const eloOf = (pid: string) => {
      const pr = (data.profiles ?? []).find((x) => String(x.id) === profOf.get(pid));
      return pr?.rating != null && Number.isFinite(Number(pr.rating)) ? Number(pr.rating) : null;
    };
    for (const q of mt.questions) {
      const teams = q.sides.some((sd) => sd.length > 1);
      if (!teams) {
        out[q.match_id] = chances.round[q.match_id] ?? {};
        continue;
      }
      const cands = q.sides.map((side, i) => {
        const elos = side.map(eloOf).filter((x): x is number => x != null);
        return {
          key: q.pick[i] ?? side[0],
          pid: q.pick[i] ?? side[0],
          name: side.map(nameOf).join(" & "),
          t: null,
          m: null,
          elo: elos.length ? elos.reduce((a, b) => a + b, 0) / elos.length : null,
          placeholder: false,
          isBot: false,
        };
      });
      const bd = favoriteBreakdown(cands);
      const sum = bd.rows.reduce((a, r) => a + r.chance, 0);
      const m: Record<string, number> = {};
      q.sides.forEach((side, i) => {
        const r = bd.rows.find((x) => String(x.cand.key) === String(q.pick[i] ?? side[0]));
        const share = r && sum > 0 ? r.chance / sum : 1 / q.sides.length;
        for (const id of side) m[id] = share;
      });
      out[q.match_id] = m;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st0?.matchTips, chances.round, data]);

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
    const withMatch = { ...chances, match: matchChances };
    if (!fin) return withMatch;
    const final: Record<string, Record<string, number>> = {};
    for (const p of fin.places) final[finalChanceKey(p)] = p.chances;
    for (const q of fin.questions) final[q.ref] = q.chances;
    return { ...withMatch, final };
  }, [chances, matchChances, st]);

  const standings = useMemo(() => {
    if (!st) return [];
    const roundWinner: Record<string, string> = {};
    for (const r of st.rounds) if (r.winner) roundWinner[r.match_id] = r.winner;
    const finalWinner: Record<string, string> = {};
    for (const q of st.finale?.questions ?? []) if (q.winner && !q.void) finalWinner[q.ref] = q.winner;
    const matchWinners: Record<string, string[]> = {};
    const matchSides: Record<string, number> = {};
    for (const q of st.matchTips?.questions ?? []) {
      if (q.winners?.length) matchWinners[q.match_id] = q.winners;
      matchSides[q.match_id] = q.sides.length;
    }
    return tipStandings(tips, allChances, {
      humanOrder,
      finished: st.finished,
      roundWinner,
      finalOrder: st.finale?.order ?? null,
      finalWinner,
      matchWinners,
      matchSides,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tips, allChances, st, humanOrder.join(",")]);
  const myStanding = standings.find((s) => s.player_id === String(meId));

  async function send(kind: TipKind, target: string, matchId?: string, ref?: string) {
    const fin = isFinalKind(kind);
    if (!fin && !chancesReady) return;
    setBusy(true);
    // Finale: Chance bestimmt der Server – nichts mitschicken
    const chance = fin ? null : tipChance(allChances, { kind, target_player_id: target, match_id: matchId ?? null }, humanOrder.length);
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

  // ⏳ Best-Score: Tipp-Wert läuft sekündlich mit (Minute seit Start, Server-Zeit), Schluss 25 % / 35 % vor der Endzeit
  const bs = st.bestScore ?? null;
  const nowSrv = now + clockSkew;
  const bsClock = bs ? bestScoreTipClock(bs.startAt, bs.endAt, nowSrv) : null;
  const bsRunning = !!bs && !st.finished && nowSrv < bs.endAt;
  const bsRoundOpen = !!bs && bsRunning && nowSrv < bs.roundCloseAt;
  const bsPlacesOpen = !!bs && bsRunning && nowSrv < bs.placesCloseAt;
  const restText = (ms: number) => {
    const sec = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const ss = String(sec % 60).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
  };
  const clockOf = (ms: number) => new Date(ms).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
  const bsStatus = (closeAt: number): { text: string; cls: string } => {
    if (st.finished) return { text: "ausgewertet", cls: "text-neutral-400" };
    if (nowSrv >= closeAt) return { text: "🔒 Tipps geschlossen – Wertung nach der Endzeit", cls: "font-semibold text-neutral-500" };
    const left = closeAt - nowSrv;
    return left <= 2 * 60000
      ? { text: `⚠️ Letzte Gelegenheit – noch ${restText(left)}`, cls: "font-bold text-amber-600" }
      : { text: `Tippen möglich bis ${clockOf(closeAt)} Uhr (noch ${restText(left)})`, cls: "text-neutral-500" };
  };
  // gilt jetzt: Rundensieger/Plätze offen? + "in Minute X von Y" (RtP: Server-Stand je Durchgang)
  const roundOpenNow = (r: RoundState) => r.open && (!bs || bsRoundOpen);
  const roundTurn = (r: RoundState) => (bsClock ? { before: bsClock.beforeTurn, total: bsClock.total } : { before: r.beforeTurn, total: r.total });
  const placesOpenNow = st.placesOpen && (!bs || bsPlacesOpen);
  const placesTurn = bsClock ? { before: bsClock.beforeTurn, total: bsClock.total } : { before: st.current, total: st.total };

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
    if (bs) return st.rounds.length ? bsStatus(bs.roundCloseAt) : null;
    const open = st.rounds.filter((r) => r.done < r.total);
    if (!open.length) return null;
    const texts = open.map((r) => tipStatus("round_winner", r.beforeTurn, r.total));
    const counts = new Map<string, number>();
    for (const x of texts) counts.set(x.text, (counts.get(x.text) ?? 0) + 1);
    const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0];
    return texts.find((x) => x.text === top) ?? null;
  })();

  const isRtp = fmt === "rotation";
  // 🎰 Rundensieger + Plätze nach RtP-Art: Round the Pinball und ⏳ Best-Score mit Endzeit
  const isRound = isRtp || !!bs;
  const fin = st.finale ?? null;
  const mt = st.matchTips ?? null;
  // ⚔️ Matchplay & Co.: fester Schluss (2 Runden fertig = vor Runde 3) · RtP: nach Durchgängen
  const placesStatus = (): { text: string; cls: string } => {
    if (bs) return bsStatus(bs.placesCloseAt);
    if (!mt) return tipStatus("place1", st.current, st.total);
    if (st.finished) return { text: "wird gewertet – Vorrunde vorbei", cls: "text-neutral-400" };
    if (!st.placesOpen) return { text: "🔒 Tipps geschlossen – Wertung am Ende der Vorrunde", cls: "font-semibold text-neutral-500" };
    return mt.roundsDone === 0
      ? { text: "Tippen möglich, bis Runde 2 fertig ist", cls: "text-neutral-500" }
      : { text: "⚠️ Letzte Gelegenheit – zu, sobald Runde 2 fertig ist", cls: "font-bold text-amber-600" };
  };
  // 🏆 Kopf fürs Finale, sobald es läuft (bzw. immer, wenn es keine RtP-Vorrunde gibt)
  const finaleHead = !!fin && (!isRound || st.finished);
  const bannerOpen = bs ? bsRoundOpen || bsPlacesOpen : st.windowOpen;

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
            : bannerOpen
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
              ? mt
                ? "🏁 Vorrunde vorbei – Tipps ausgewertet"
                : bs
                ? "🏁 Best-Score vorbei – Tipps ausgewertet"
                : "🏁 Turnier vorbei – Tipps ausgewertet"
              : mt
              ? "⚔️ Tippe, wer die Matches gewinnt und wer aufs Podest kommt"
              : bs
              ? bannerOpen
                ? "⏳ Jetzt tippen – je früher, desto mehr Punkte"
                : "🔒 Tipps geschlossen – Wertung nach der Endzeit"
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
            <div>
              🔮 Tippe, wer {mt ? "ein Match" : bs ? "an einem Flipper den höchsten Score holt" : "eine Runde (einen Flipper)"} gewinnt, wer im Leaderboard aufs Podest kommt und wie das Finale
              ausgeht.
            </div>
            {bs ? (
              <div>
                ⏳ Best-Score: Rundensieger tippbar bis 25 % vor der Endzeit, Plätze 1–3 bis 35 % vor der Endzeit. Gewertet wird
                nach der Endzeit mit den Bestwerten.
              </div>
            ) : null}
            {mt ? (
              <div>
                ⏱️ Matches: ab dem Anlegen der Runde 3 Minuten volle Punkte, dann weniger, nach 13 Minuten zu – und sofort zu,
                sobald ein Ergebnis eingetragen ist. Plätze 1–3: tippbar, bis Runde 2 fertig ist.
              </div>
            ) : null}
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
      {(isRound || mt) && fin ? (
        <SectionHead onClick={() => setVorOpen(!(vorOpen ?? !st.finished))}>
          🎰 Vorrunde{st.finished ? " · ausgewertet" : ""} {(vorOpen ?? !st.finished) ? "▲" : "▼ anzeigen"}
        </SectionHead>
      ) : null}
      {!fin || (vorOpen ?? !st.finished) ? (
        <>
      {/* 📊 Fortschritt + 💎 Tipp-Wert jetzt (Früh-Bonus) */}
      {isRound && st.total > 0 ? (
        (() => {
          const total = bsClock ? bsClock.total : st.total;
          const played = st.finished ? total : Math.min(total, Math.max(0, (bsClock ? bsClock.beforeTurn : st.current) - 1));
          const pct = Math.round((played / total) * 100);
          // Rundensieger: bester Wert unter den offenen Runden (laufen bei RtP im Gleichschritt)
          const roundVal = st.finished
            ? 0
            : Math.max(0, ...st.rounds.filter(roundOpenNow).map((r) => tipBonus("round_winner", roundTurn(r).before, roundTurn(r).total)));
          const placeVal = placesOpenNow ? tipBonus("place1", placesTurn.before, placesTurn.total) : 0;
          const bar = (label: string, v: number, open: boolean, closeAt?: number) => (
            <div className="mt-1.5">
              <div className="flex justify-between text-[11px] font-semibold text-neutral-600">
                <span>
                  {label}
                  {open && closeAt ? <span className="ml-1 font-normal text-neutral-400">· noch {restText(closeAt - nowSrv)}</span> : null}
                </span>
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
                  {bs
                    ? `${played} von ${total} Minuten gespielt · Ende ${clockOf(bs.endAt)} Uhr`
                    : `${played} von ${st.total} Durchgängen gespielt`}
                </span>
                <span className="tabular-nums">{pct} %</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-neutral-100">
                <div className="h-full rounded-full bg-neutral-400 transition-all" style={{ width: `${pct}%` }} />
              </div>
              {!st.finished ? (
                <>
                  <div className="mt-3 text-xs font-black text-violet-700">💎 Tipp-Wert jetzt</div>
                  {bar("🎰 Rundensieger", roundVal, roundVal > 0, bs?.roundCloseAt)}
                  {bar("🏆 Plätze 1–3", placeVal, placesOpenNow, bs?.placesCloseAt)}
                  <div className="mt-1.5 text-[11px] text-violet-700">⏳ Je früher du tippst, umso mehr Punkte gibt's.</div>
                </>
              ) : null}
            </Card>
          );
        })()
      ) : null}

      {isRound ? (
        <>
      {/* 🎰 Rundensieger je Flipper */}
      <Card>
        <div className="text-sm font-black">🎰 Rundensieger – wer holt am Flipper den höchsten Score?</div>
        {roundHead ? <div className={"mb-1 mt-0.5 text-xs " + roundHead.cls}>{roundHead.text}</div> : <div className="mb-1" />}
        {st.rounds.length === 0 ? <div className="text-sm text-neutral-400">Noch keine Runden.</div> : null}
        {st.rounds.map((r) => {
          const mine = myTipFor("round_winner", r.match_id);
          const res = myStanding?.tips.find((x) => x.kind === "round_winner" && String(x.match_id) === r.match_id);
          const roundDone = bs ? st.finished : r.done >= r.total;
          const rOpen = roundOpenNow(r);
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
                        const rs = bs ? bsStatus(bs.roundCloseAt) : tipStatus("round_winner", r.beforeTurn, r.total);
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
                {rOpen ? (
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
              {pick?.matchId === r.match_id && rOpen && chancesReady
                ? pickList("round_winner", roundTurn(r).before, roundTurn(r).total, r.match_id)
                : null}
            </div>
          );
        })}
      </Card>

        </>
      ) : null}

      {/* ⚔️ Matchplay & Co.: Match-Sieger je Match */}
      {mt ? (
        <PhoneMatchTips
          mt={mt}
          chances={matchChances}
          myTips={myTips}
          myResults={myStanding?.tips ?? []}
          meId={String(meId)}
          busy={busy}
          ready={chancesReady}
          skew={clockSkew}
          nameOf={nameOf}
          machineNameOf={(id) => (id ? String(data.machines.find((m) => String(m.id) === String(id))?.name ?? "") || null : null)}
          onSend={(target, matchId) => send("match_winner", target, matchId)}
        />
      ) : null}

      {/* 🏆 Leaderboard Plätze 1–3 */}
      {isRound || mt ? (
      <Card>
        <div className="mb-1 flex items-baseline justify-between">
          <div className="text-sm font-black">🏆 {bs ? "Leaderboard" : "Vorrunden-Leaderboard"} – Plätze 1–3</div>
          {st.total
            ? (() => {
                const ps = placesStatus();
                return <div className={"text-right text-[11px] " + ps.cls}>{ps.text}</div>;
              })()
            : null}
        </div>
        {PLACE_KINDS.map((p) => {
          const mine = myTipFor(p.kind);
          const res = myStanding?.tips.find((x) => x.kind === p.kind);
          const canTip = placesOpenNow;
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
              {pick?.kind === p.kind && canTip && chancesReady ? pickList(p.kind, placesTurn.before, placesTurn.total) : null}
            </div>
          );
        })}
        {mt && st.placesOpen ? (
          <div className="mt-1 border-t border-neutral-100 pt-1">
            <div className="flex justify-between text-[11px] font-semibold text-neutral-600">
              <span>💎 Tipp-Wert jetzt</span>
              <span className="tabular-nums">{Math.round(tipBonus("place1", st.current, st.total) * 100)} %</span>
            </div>
            <div className="mt-0.5 h-2 overflow-hidden rounded-full bg-neutral-100">
              <div
                className="h-full rounded-full bg-violet-500 transition-all"
                style={{ width: `${Math.round(tipBonus("place1", st.current, st.total) * 100)}%` }}
              />
            </div>
          </div>
        ) : null}
      </Card>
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
        {((isRound || mt) && !st.finished) || (fin && !fin.finished) ? (
          <div className="mt-1 text-[11px] text-neutral-400">
            {bs
              ? "Punkte gibt es nach der Endzeit, sobald der Best-Score abgeschlossen ist (bzw. im Finale, sobald ein Spiel entschieden ist)."
              : `Punkte gibt es, sobald ${mt ? "ein Match" : "eine Runde"} bzw. ein Spiel entschieden ist (Plätze 1–3 erst am Ende der Vorrunde).`}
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
