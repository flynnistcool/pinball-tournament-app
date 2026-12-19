"use client";

// 📱 Handy-Seite eines Spielers (/s/<CODE>/spieler/<token>), erreichbar per QR-Code aus der Spielerliste.
// Reiter 1 "Mein Match": aktuelles Match + Eintragen (Regeln siehe lib/myMatch.ts → entryMode)
// Reiter "Bilanz": meine Scores im Vergleich zu meinem Ø und Bestwert (components/PhoneScoreBalance.tsx)
// Reiter "Turnier-Infos": Abschnitte untereinander zum Scrollen – Leaderboard (gleiche Rechnung wie der
//   Infobildschirm), Spielerkarten zum Wischen, später weitere. Die Reiter-Leiste bleibt oben kleben.
// Aktualisiert sich alle paar Sekunden selbst (nur solange die Seite sichtbar ist).

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import ScoreInput from "@/components/ScoreInput";
import { SternPhoneHint } from "@/components/stern/SternScoreHint"; // ⭐ Stern-Score vorausfüllen (nicht speichern)
import { scoreCheckLine, scoreCheckQuestion } from "@/lib/scoreCheck"; // 🔢 Tippfehler-Prüfung
import { useTypicalScores } from "@/components/useTypicalScores";
import PhoneOcrButton from "@/components/PhoneOcrButton"; // 📷 Score per Foto
import ScorePhotosDialog from "@/components/ScorePhotosDialog"; // 🖼️ eigene Score-Fotos
import PhoneRotationTimer from "@/components/PhoneRotationTimer"; // ⏱️ Timer am Handy
import { PhoneExtraTime, PhoneRepairBox } from "@/components/PhoneRepairBox"; // 🔧 Reparatur + ⏱️ Nachspielzeit
import { extraSlotFor, normalizeRepairs } from "@/lib/rotationRepairs";
import StreakFire from "@/components/StreakFire";
import PlayerCardsSwipe from "@/components/PlayerCardsSwipe";
import PhoneTournamentInfo from "@/components/PhoneTournamentInfo";
import PhoneMatchInsights from "@/components/PhoneMatchInsights";
import RotationProgressBar from "@/components/RotationProgressBar";
import PinballScore from "@/components/PinballScore";
import PhonePodium from "@/components/PhonePodium";
import RecapLink from "@/components/RecapLink";
import PhoneStandingInfo from "@/components/PhoneStandingInfo"; // 📍 Wo stehe ich?
import { rotationBlocksFrom, rotationProgress } from "@/lib/rotationTurn";
import BestScorePhone from "@/components/BestScorePhone"; // 🏆 Best-Score
import { RoundPointsBars } from "@/components/charts";
import {
  entryMode,
  findMyMatch,
  myMatchInfoFor,
  positionsFromScores,
  liveLeaderboard,
  toScore,
  type MmData,
  type MyMatchInfo,
} from "@/lib/myMatch";
import { computeStreaks, streakMode } from "@/lib/winStreaks";
import BotEloBadge from "@/components/BotEloBadge";
import IfpaBadge from "@/components/IfpaBadge";
import { useBadgeOn } from "@/components/DisplayDevice";
import { botEloOf, botInfoOf } from "@/lib/myMatch";
import { rtpRefreshKey, useRivalryData } from "@/components/RivalryBadge";
import { liveMachineSigFromData } from "@/lib/titleDefender";
import { useFeedSync } from "@/components/useFeedSync";
import { setTournamentFinished } from "@/lib/pollSaver"; // 🏁 nach Turnierende ruhen Ticker + Nachrechnen (2 Min. Nachlauf)
import { RivalryEventPhone, useRivalryEvents } from "@/components/RivalryEvents";
import LiveTicker from "@/components/LiveTicker";
import PhoneFeedCards from "@/components/PhoneFeedCards";
import PhoneScoreBalance from "@/components/PhoneScoreBalance";
import BalanceTable from "@/components/BalanceTable";
import PhoneRoundsList from "@/components/PhoneRoundsList"; // 🎰 alle Runden mit Flipper + Plätzen
import PauseBadge from "@/components/PauseBadge"; // ⏭️ verpasste Durchgänge
import { computePauseCounts } from "@/lib/pauseCount";
import ArcadeTower, { arcadeViewOf } from "@/components/ArcadeTower";
import ArcadeOverlay, { ArcadeBar, useArcadeMoment } from "@/components/ArcadeOverlay";
import { arcadeModeDef } from "@/lib/arcade";
import { AdventurePhone } from "@/components/AdventurePublicView";
import { computeFinalMarks, FINAL_MARK_TITLES } from "@/lib/finalMark"; // 🏆 Super-Finale-Markierung (Top 4)
import { applyFinalMarkStyle, useFinalMarkStyle } from "@/components/useFinalMarkStyle";
import { rankChanges } from "@/lib/rankChange"; // ▲▼ Platz-Änderung
import RankChangeBadge from "@/components/RankChangeBadge";
import EloChangePopup from "@/components/EloChangePopup"; // 📈 eigene Elo-Änderung nach Runde / Finale-Spiel
import PhoneTips from "@/components/PhoneTips"; // 🔮 Tippspiel
import XpRankCard from "@/components/XpRankCard"; // ⭐ Rang + XP
import XpRankList from "@/components/XpRankList"; // 🎖️ Ränge aller Spieler (Reiter Turnier)
import XpRulesInfo from "@/components/XpRulesInfo"; // ℹ️ Wie bekomme ich XP?
import XpRankRing from "@/components/XpRankRing"; // 🎖️ Rang-Ring ums Spieler-Symbol
import PhoneWelcomeCard from "@/components/PhoneWelcomeCard"; // 📱 Begrüßung / 👋 Willkommen zurück
import PhoneAppInviteBar from "@/components/PhoneAppInviteBar"; // 📲 „App-Konto anlegen“ (fest unten, solange nicht verknüpft)
import PhoneTipNotices from "@/components/PhoneTipNotices"; // 🔮 Tippspiel-Einblendungen (Ergebnis, Erinnerung, Bilanz)
import PhoneFinale, { PhoneFinaleBoard, PhoneKoTree } from "@/components/PhoneFinale"; // 🏆 neues Finale (nur anzeigen)
import { useFinalStageData } from "@/components/useFinalStageData";
import { OddsChip, OddsModeBar, oddsExplain, placeDistText, shownPct, useOddsMode, useTournamentOdds } from "@/components/TournamentOdds"; // 🎯 Chancen

const POLL_MS = 6000;
/** nach dem Speichern so lange Pause (Admin-Seite aktualisiert alle 12 s) */
const SAVE_COOLDOWN_MS = 10_000;
const fmt = new Intl.NumberFormat("de-DE");

type Me = { playerId: string; name: string; photoRequired?: boolean };
type Draft = { score?: string; position?: number | null };
type Seen = { score: number | null; position: number | null };
type Conflict = { player_id: string; field: "score" | "position"; current: number | null };

export default function PlayerPhone({ code, token }: { code: string; token: string }) {
  const [me, setMe] = useState<Me | null>(null);
  const [meError, setMeError] = useState<string | null>(null);
  const [data, setData] = useState<MmData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTabState] = useState<"match" | "balance" | "board" | "tips">("match");
  // 🔧 Rückfrage "Flipper defekt?" – Knopf oben rechts neben "Hallo …", Kasten im Reiter "Mein Match"
  const [repairAsk, setRepairAsk] = useState(false);
  // Reiter wechseln → nach oben springen (falls man in den Turnier-Infos weit unten war)
  const setTab = (t: "match" | "balance" | "board" | "tips") => {
    setTabState(t);
    if (typeof window !== "undefined" && window.scrollY > 0) window.scrollTo({ top: 0 });
  };

  // Prüfen, wer ich bin
  useEffect(() => {
    let alive = true;
    fetch(`/api/public/me?code=${encodeURIComponent(code)}&t=${encodeURIComponent(token)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        if (j?.ok) setMe({ playerId: String(j.playerId), name: String(j.name ?? "?"), photoRequired: j.photoRequired === true });
        else setMeError(String(j?.error ?? "QR-Code ungültig"));
      })
      .catch(() => alive && setMeError("Keine Verbindung"));
    return () => {
      alive = false;
    };
  }, [code, token]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/public/tournament?code=${encodeURIComponent(code)}&_ts=${Date.now()}`, {
        cache: "no-store",
      });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.tournament) {
        setLoadError(String(j?.error ?? "Laden fehlgeschlagen"));
        return; // alte Daten behalten
      }
      setLoadError(null);
      setData(j as MmData);
      applyFinalMarkStyle(j.final_mark_style); // 🏆 Admin-Schalter sofort übernehmen
      // 📷 Foto-Pflicht kann der Admin jederzeit umschalten → bei jedem Laden übernehmen
      if (typeof j.photo_required === "boolean") {
        const req = j.photo_required as boolean;
        setMe((prev) => (prev && prev.photoRequired !== req ? { ...prev, photoRequired: req } : prev));
      }
      // 🏁 Turnier beendet → nichts ändert sich mehr, regelmäßige Abfragen stoppen (spart Server-Rechenzeit)
      finishedRef.current = String(j.tournament?.status ?? "") === "finished";
      setTournamentFinished(finishedRef.current);
    } catch {
      setLoadError("Keine Verbindung – versuche es gleich wieder");
    }
  }, [code]);
  const finishedRef = useRef(false);

  useEffect(() => {
    if (!me) return;
    load();
    const poll = () => !finishedRef.current && document.visibilityState === "visible";
    const id = window.setInterval(() => {
      if (poll()) load();
    }, POLL_MS);
    const onVis = () => poll() && load();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [me, load]);

  // 🎉 Gegner-Ereignisse nach Matches – nur wenn ich beteiligt bin (Karte oben)
  const phFormat = String(data?.tournament?.format ?? "");
  const phRivOn =
    !!data && !!me && String(data?.tournament?.status ?? "") !== "finished" && !["timeplay", "dyp_round_robin"].includes(phFormat);
  const phRivData = useRivalryData(
    code,
    `${phFormat === "rotation" ? rtpRefreshKey(data as any) : String(data?.rounds?.length ?? 0)}|${liveMachineSigFromData(data as any)}`,
    phRivOn
  );
  const phRivEvents = useRivalryEvents({
    matchPlayers: data?.match_players,
    pairs: phRivData.pairs,
    enabled: phRivOn,
    onlyFor: me?.playerId ?? null,
    rotation: phFormat === "rotation", // Round the Pinball: Duell je Flipper
  });
  // 📡 Ticker über den Server (falls eingeschaltet): auch Handys klopfen an (seltener)
  useFeedSync(code, { rotation: phFormat === "rotation", active: !!data, everyMs: 15_000 });
  // 🏆 neues Finale: Daten nur, wenn es eins gibt (Signal aus /api/public/tournament)
  const phFinStage = useFinalStageData(
    code,
    (data as { final_stage?: { id: string; kind: string; status: string } | null } | null)?.final_stage,
    12_000
  );

  // 🕹️ Arcade-Lauf: Leiste + Turm + Overlay (reine Anzeige)
  const phArcade = arcadeViewOf(data as any);
  const phArcadeDef = arcadeModeDef((data as any)?.tournament?.arcade_mode);
  const phArcadeProfiles: Record<string, { name?: string | null; rating?: number | null; bot_kind?: string | null }> = Object.fromEntries(
    (((data as any)?.tournament?.arcade_stage_profiles ?? []) as any[]).map((p) => [String(p.id), p])
  );
  const [phArcadeMoment, setPhArcadeMoment] = useArcadeMoment(phArcade?.state ?? null, {
    roundsCount: (data?.rounds ?? []).length,
    finished: String(data?.tournament?.status ?? "") === "finished",
  });
  const [phTowerOpen, setPhTowerOpen] = useState(false);

  if (meError) {
    return (
      <Shell>
        <div className="rounded-2xl bg-white p-6 text-center shadow-sm">
          <div className="text-4xl">🤔</div>
          <div className="mt-2 font-semibold">{meError}</div>
          <div className="mt-1 text-sm text-neutral-500">Bitte den QR-Code beim Turnier-Admin neu scannen.</div>
        </div>
      </Shell>
    );
  }
  if (!me || !data) {
    return (
      <Shell>
        <div className="py-16 text-center text-neutral-500">Lade …</div>
      </Shell>
    );
  }

  const finished = String(data.tournament?.status ?? "") === "finished";
  // 🔮 Tippspiel-Reiter: Admin-Schalter an (null = SQL fehlt → aus) – alle Formate (Stufe 2b),
  //    Best-Score nur mit Endzeit oder Finale (prüft schon /api/public/tournament)
  const tipsOn = (data as { tips_enabled?: boolean | null }).tips_enabled === true;

  return (
    <Shell>
      <RivalryEventPhone
        events={phRivEvents.events}
        dismiss={phRivEvents.dismiss}
        meId={String(me.playerId)}
        nameOf={(pid) => String(data.players.find((p) => String(p.id) === String(pid))?.name ?? "?")}
      />
      {/* 📱 persönliche Einblendungen aus dem Ticker (Highscores für alle, Meilenstein/On fire für mich) –
          warten, solange eine Gegner-Einblendung sichtbar ist */}
      {finished ? null : (
        <PhoneFeedCards code={code} meId={String(me.playerId)} paused={phRivEvents.events.length > 0} />
      )}
      {/* 📱 Begrüßung beim Turnierstart bzw. 👋 Willkommen zurück – einmal je Turnier, bleibt bis Wegdrücken */}
      {finished ? null : <PhoneWelcomeCard code={code} token={token} data={data as any} meId={String(me.playerId)} />}
      {/* 🔮 Tippspiel: eigener Tipp entschieden, Erinnerung, Bilanz am Ende (auch nach Turnierende) */}
      {tipsOn ? (
        <PhoneTipNotices
          code={code}
          token={token}
          data={data}
          meId={String(me.playerId)}
          tipsTabActive={tab === "tips"}
          onOpenTips={() => setTab("tips")}
          paused={phRivEvents.events.length > 0}
        />
      ) : null}
      <header className="mb-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
          {data.tournament?.name ?? "Turnier"}
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 truncate text-2xl font-black">Hallo {me.name} 👋</div>
          {(() => {
            // 🔧 Round the Pinball: nur wenn ich gerade an einem Flipper dran bin und nichts läuft
            if (finished || entryMode(data.tournament?.format) !== "own") return null;
            const rr = normalizeRepairs((data as { rotation_repairs?: unknown }).rotation_repairs ?? null);
            if (
              (() => {
                // ⏱️ nur ausblenden, solange meine Nachspielzeit läuft/pausiert ist – vorher (Timer läuft noch) darf ich wieder melden
                const xs = extraSlotFor(rr, me.playerId, Date.now());
                return !!xs && (xs.started || xs.paused);
              })() ||
              rr.items.some((it) => it.active && it.playerId === String(me.playerId))
            )
              return null;
            if (!findMyMatch(data, me.playerId).current) return null;
            const iAmAdmin = !!rr.adminPlayerId && rr.adminPlayerId === String(me.playerId);
            return (
              <button
                type="button"
                onClick={() => {
                  setTab("match");
                  setRepairAsk(true);
                }}
                className="shrink-0 rounded-full border border-neutral-200 bg-white px-2.5 py-1 text-xs font-semibold text-neutral-600 shadow-sm"
              >
                {iAmAdmin ? "🔧 Ich repariere" : "🔧 Flipper defekt?"}
              </button>
            );
          })()}
        </div>
      </header>

      <div
        className={
          "sticky top-[env(safe-area-inset-top,0px)] z-20 mb-3 grid gap-1 rounded-2xl bg-neutral-200/80 p-1 backdrop-blur " +
          (tipsOn ? "grid-cols-4" : "grid-cols-3")
        }
      >
        <TabBtn active={tab === "match"} onClick={() => setTab("match")}>
          🕹️ Mein Match
        </TabBtn>
        <TabBtn active={tab === "balance"} onClick={() => setTab("balance")}>
          📈 Bilanz
        </TabBtn>
        <TabBtn active={tab === "board"} onClick={() => setTab("board")}>
          📊 Turnier
        </TabBtn>
        {tipsOn ? (
          <TabBtn active={tab === "tips"} onClick={() => setTab("tips")}>
            🔮 Tippen
          </TabBtn>
        ) : null}
      </div>

      {loadError ? (
        <div className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">{loadError}</div>
      ) : null}

      {/* 📈 Elo-Popup: nur die eigene Änderung nach jeder fertigen Runde (RtP: Durchgang) bzw. jedem Finale-Spiel */}
      <EloChangePopup
        code={code}
        eloLast={(data as { elo_last?: Record<string, number> | null }).elo_last}
        names={{}}
        variant="phone"
        ratings={Object.fromEntries(
          ((data as { profiles?: { id?: string; rating?: number | null }[] }).profiles ?? [])
            .filter((p) => p.id && typeof p.rating === "number")
            .map((p) => [String(p.id), Number(p.rating)])
        )}
        onlyProfileId={data.players.find((p) => String(p.id) === String(me.playerId))?.profile_id ?? null}
      />

      {/* 🗺️ Abenteuer: mein Held, Karte, Tasche, Kampf – nur anschauen (gesteuert am iPad) */}
      {(data.tournament as { adventure?: boolean } | null | undefined)?.adventure && tab === "match" ? (
        <AdventurePhone code={code} meProfileId={data.players.find((p) => String(p.id) === String(me.playerId))?.profile_id ?? null} />
      ) : null}

      {/* 🕹️ Arcade: Stand + Turm zum Aufklappen + Overlay */}
      {phArcade && phArcadeDef ? (
        <>
          <ArcadeBar
            def={phArcadeDef}
            state={phArcade.state}
            stages={phArcade.stages}
            profilesById={phArcadeProfiles}
            onTower={() => setPhTowerOpen((v) => !v)}
          />
          {phTowerOpen ? <ArcadeTower data={data as any} profilesById={phArcadeProfiles} /> : null}
          {phArcadeMoment ? (
            <ArcadeOverlay
              displayOnly
              moment={phArcadeMoment}
              def={phArcadeDef}
              state={phArcade.state}
              stages={phArcade.stages}
              profilesById={phArcadeProfiles}
              onClose={() => setPhArcadeMoment(null)}
            />
          ) : null}
        </>
      ) : null}

      {tab === "match" ? (
        finished ? (
          // 🏆 Turnier beendet: Siegerpodest statt "Mein Match"
          <>
            <PhonePodium data={data} meId={me.playerId} />
            <div className="mt-3 text-center">
              <RecapLink code={code} className="w-full py-3 text-base" />
            </div>
          </>
        ) : phFinStage ? (
          // 🏆 Finale läuft: Vorrunde ist gesperrt → mein Finale-Spiel + was gerade läuft
          <PhoneFinale data={phFinStage} meId={String(me.playerId)} code={code} token={token} />
        ) : phFormat === "best_score" ? (
          // 🏆 Best-Score: Flipper wählen, anstellen, eigenen Score eintragen
          <BestScorePhone
            code={code}
            token={token}
            meId={String(me.playerId)}
            machines={(data.matches ?? []).map((m) => ({
              matchId: String(m.id),
              name: String(data.machines.find((x) => String(x.id) === String(m.machine_id ?? ""))?.name ?? "Flipper"),
            }))}
            playerName={(pid) => String(data.players.find((p) => String(p.id) === String(pid))?.name ?? "?")}
            onChanged={load}
          />
        ) : (
          <>
            <PhoneStandingInfo code={code} data={data} meId={String(me.playerId)} />
            <MatchTab code={code} token={token} me={me} data={data} reload={load} repairAsk={repairAsk} setRepairAsk={setRepairAsk} />
          </>
        )
      ) : tab === "tips" && tipsOn ? (
        <PhoneTips code={code} token={token} data={data} meId={String(me.playerId)} />
      ) : tab === "balance" ? (
        <>
          {/* ⭐ eigener Rang (🎭 globales Thema kommt mit den Turnier-Daten → sofort umgeschaltet) */}
          <XpRankCard
            className="mb-3"
            theme={(data as { xp_rank_theme?: string | null }).xp_rank_theme ?? null}
            profileId={data.players.find((p) => String(p.id) === String(me.playerId))?.profile_id ?? null} />
          <PhoneScoreBalance code={code} data={data} meId={me.playerId} />
        </>
      ) : (
        <>
          {phFinStage ? <PhoneFinaleBoard data={phFinStage} meId={String(me.playerId)} /> : null}
          {phFinStage && phFinStage.stage.fields.some((f) => f.ko) ? (
            <div className="mb-3 rounded-2xl bg-white p-3 shadow-sm">
              <div className="mb-2 text-sm font-black">🌳 Turnierbaum</div>
              <PhoneKoTree data={phFinStage} />
            </div>
          ) : null}
          <InfoTab code={code} data={data} meId={me.playerId} />
        </>
      )}

      <PhoneAppInviteBar code={code} token={token} />

      <div className="mt-6 text-center text-[11px] text-neutral-400">aktualisiert sich automatisch</div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-neutral-100 text-neutral-900">
      <div className="mx-auto max-w-md px-4 pb-10 pt-4">{children}</div>
    </div>
  );
}

function TabBtn({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        "rounded-xl px-1.5 py-2 text-sm font-bold transition " +
        (active ? "bg-white text-neutral-900 shadow" : "text-neutral-600")
      }
    >
      {children}
    </button>
  );
}

// ───────────────────────── Reiter "Mein Match" ─────────────────────────

/** 🖼️ eigene Score-Fotos (lädt erst beim Öffnen) */
function MyScorePhotosButton({ code, token }: { code: string; token: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full rounded-xl bg-white/70 px-3 py-2 text-sm text-neutral-600 shadow-sm"
      >
        🖼️ Meine Score-Fotos
      </button>
      {open ? (
        <ScorePhotosDialog
          url={`/api/public/me/photos?code=${encodeURIComponent(code)}&t=${encodeURIComponent(token)}`}
          title="🖼️ Meine Score-Fotos"
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function MatchTab(props: {
  code: string;
  token: string;
  me: Me;
  data: MmData;
  reload: () => Promise<void>;
  repairAsk: boolean;
  setRepairAsk: (v: boolean) => void;
}) {
  const ownRunning =
    entryMode(props.data.tournament?.format) === "own" && String(props.data.tournament?.status ?? "") !== "finished";
  // 🔧 "Flipper defekt" nur, wenn ich gerade an einem Flipper dran bin
  const canReport = useMemo(
    () => ownRunning && !!findMyMatch(props.data, props.me.playerId).current,
    [ownRunning, props.data, props.me.playerId]
  );
  // ⏰ "Zeit abgelaufen" gilt für mein aktuelles Match (weg, sobald ich gespeichert habe und weiter bin)
  const curMatchKey = useMemo(() => {
    const c = findMyMatch(props.data, props.me.playerId).current;
    return c ? String(c.match.id) : null;
  }, [props.data, props.me.playerId]);
  // ⏱️ eigene Nachspielzeit → die hat ihre eigene Anzeige
  const hasExtra = useMemo(() => {
    const sn = Number((props.data as { server_now?: number }).server_now);
    return !!extraSlotFor(
      normalizeRepairs((props.data as { rotation_repairs?: unknown }).rotation_repairs ?? null),
      props.me.playerId,
      Number.isFinite(sn) ? sn : Date.now()
    );
  }, [props.data, props.me.playerId]);
  return (
    <div className="space-y-3">
      {/* ⏱️ Round the Pinball: Timer (nur solange das Turnier läuft) */}
      {entryMode(props.data.tournament?.format) === "own" && String(props.data.tournament?.status ?? "") !== "finished" ? (
        <PhoneRotationTimer
          timer={(props.data as { rotation_timer?: { state?: string; endAt?: number | null } | null }).rotation_timer}
          serverNow={(props.data as { server_now?: number }).server_now}
          matchKey={curMatchKey}
          hideExpired={hasExtra}
        />
      ) : null}
      {ownRunning ? (
        <PhoneRepairBox
          code={props.code}
          token={props.token}
          meId={props.me.playerId}
          raw={(props.data as { rotation_repairs?: unknown }).rotation_repairs ?? null}
          serverNow={(props.data as { server_now?: number }).server_now}
          canReport={canReport}
          ask={props.repairAsk}
          onAskChange={props.setRepairAsk}
          onChanged={props.reload}
          nameOf={(pid) => nameOf(props.data, pid)}
        />
      ) : null}
      <MatchTabInner code={props.code} token={props.token} me={props.me} data={props.data} reload={props.reload} />
      <MyScorePhotosButton code={props.code} token={props.token} />
    </div>
  );
}

function MatchTabInner({
  code,
  token,
  me,
  data,
  reload,
}: {
  code: string;
  token: string;
  me: Me;
  data: MmData;
  reload: () => Promise<void>;
}) {
  const mode = entryMode(data.tournament?.format);
  const { current, last, waiting, alsoActive } = useMemo(() => findMyMatch(data, me.playerId), [data, me.playerId]);
  // 🔵 Round the Pinball: Durchgang X von Y
  const rotProgress = useMemo(
    () =>
      mode === "own" && String(data.tournament?.status ?? "") !== "finished"
        ? rotationProgress(
            data.matches.map((m) => String(m.id)),
            data.match_players,
            undefined,
            rotationBlocksFrom(data.rounds, data.matches) // 🧱 nachgelegte Runden: weiterzählen
          )
        : null,
    [data, mode]
  );
  const progressBar = rotProgress ? <RotationProgressBar progress={rotProgress} /> : null;

  // ⏱️ Nachspielzeit (Reparatur-Gutschrift): an "meinem" Flipper nochmal eintragen
  const extraInfo = useMemo(() => {
    if (mode !== "own" || String(data.tournament?.status ?? "") === "finished") return null;
    const raw = (data as { rotation_repairs?: unknown }).rotation_repairs;
    if (!raw) return null;
    const sn = Number((data as { server_now?: number }).server_now);
    const slot = extraSlotFor(normalizeRepairs(raw), me.playerId, Number.isFinite(sn) ? sn : Date.now());
    return slot ? myMatchInfoFor(data, me.playerId, slot.slot.matchId) : null;
  }, [data, mode, me.playerId]);
  if (extraInfo) {
    return (
      <div className="space-y-3">
        <PhoneExtraTime
          meId={me.playerId}
          raw={(data as { rotation_repairs?: unknown }).rotation_repairs ?? null}
          serverNow={(data as { server_now?: number }).server_now}
        />
        <EntryCard
          key={"extra-" + extraInfo.match.id}
          code={code}
          token={token}
          me={me}
          data={data}
          info={extraInfo}
          mode={mode}
          reload={reload}
          extraTime
        />
      </div>
    );
  }

  // Round the Pinball: gerade an keinem Flipper dran → warten
  if (!current && waiting) {
    return (
      <div className="space-y-3">
        {progressBar}
        <div className="rounded-2xl bg-white p-6 text-center shadow-sm">
          <div className="text-4xl">⏳</div>
          <div className="mt-2 text-lg font-bold">Gleich bist du dran</div>
          <div className="mt-1 text-sm text-neutral-500">
            Als Nächstes an <b>{waiting.info.machine?.name ?? "deinem nächsten Flipper"}</b>
            {waiting.ahead > 0
              ? ` – noch ${waiting.ahead} Spieler vor dir.`
              : " – sobald alle an den anderen Flippern ihr Spiel eingetragen haben."}
          </div>
          <div className="mt-1 text-xs text-neutral-400">Die Seite springt von selbst um, sobald du dran bist.</div>
        </div>
        <MatchCard info={waiting.info} data={data} meId={me.playerId} title="Dein nächster Flipper" />
        <PhoneMatchInsights code={code} data={data} info={waiting.info} meId={me.playerId} />
      </div>
    );
  }

  if (!current) {
    // Elimination: Letzter (Platz 2) im letzten Match = ausgeschieden
    const out =
      mode === "score" &&
      !!last &&
      Number(last.players.find((x) => String(x.player_id) === String(me.playerId))?.position) === 2;
    if (out) {
      return (
        <div className="space-y-3">
          <div className="rounded-2xl bg-white p-6 text-center shadow-sm">
            <div className="text-4xl">😢</div>
            <div className="mt-2 text-lg font-bold">Du bist ausgeschieden</div>
            <div className="mt-1 text-sm text-neutral-500">Gut gespielt! Unter „Turnier“ kannst du weiter mitfiebern.</div>
          </div>
          {last ? <MatchCard info={last} data={data} meId={me.playerId} title="Dein letztes Match" /> : null}
        </div>
      );
    }
    return (
      <div className="space-y-3">
        {progressBar}
        <div className="rounded-2xl bg-white p-6 text-center shadow-sm">
          <div className="text-4xl">{last ? "✅" : "⏳"}</div>
          <div className="mt-2 text-lg font-bold">
            {mode === "own" && last ? "Alle Flipper gespielt!" : last ? "Erledigt!" : "Noch kein Match für dich"}
          </div>
          <div className="mt-1 text-sm text-neutral-500">
            {mode === "own" && last
              ? "Du hast an allen Flippern deinen Score eingetragen. Den Stand siehst du unter „Turnier“."
              : "Warte auf die nächste Runde – die Seite springt dann von selbst weiter."}
          </div>
        </div>
        {/* "Alle Flipper gespielt" (Round the Pinball): letztes Match ausblenden */}
        {last && !(mode === "own") ? <MatchCard info={last} data={data} meId={me.playerId} title="Dein letztes Match" /> : null}
        {/* 📊 Infos zum letzten Match (Rekorde, Winrates, Gegner-Bilanz – aktueller Stand nach dem Spiel) */}
        {last && !(mode === "own") ? <PhoneMatchInsights code={code} data={data} info={last} meId={me.playerId} /> : null}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {progressBar}
      <EntryCard
        key={current.match.id}
        code={code}
        token={token}
        me={me}
        data={data}
        info={current}
        mode={mode}
        reload={reload}
      />
      {alsoActive.length ? (
        <div className="rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-800">
          ℹ️ Danach bist du auch an <b>{alsoActive.map((x) => x.machine?.name ?? "?").join(", ")}</b> dran.
        </div>
      ) : null}
      <PhoneMatchInsights code={code} data={data} info={current} meId={me.playerId} />
    </div>
  );
}

function nameOf(data: MmData, pid: string): string {
  return String(data.players.find((p) => String(p.id) === String(pid))?.name ?? "?");
}

// Round the Pinball: keine "Runde X" (dort zählt der Durchgang oben), dafür wie im Admin der
// Highscore an diesem Flipper im Turnier (höchster eingetragener Score + Name)
function MatchHead({
  info,
  data,
  title,
  showRound = true,
}: {
  info: MyMatchInfo;
  data: MmData;
  title?: string;
  showRound?: boolean;
}) {
  let best: number | null = null;
  for (const mp of info.players) {
    const s = toScore(mp.score);
    if (s != null && (best == null || s > best)) best = s;
  }
  const holders =
    !showRound && best != null
      ? info.players.filter((mp) => toScore(mp.score) === best).map((mp) => nameOf(data, mp.player_id))
      : [];
  return (
    <div className="rounded-t-2xl border-b bg-[#f8ecdc] px-4 py-3">
      {title ? <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">{title}</div> : null}
      {/* mit Highscore (eigene Eingabe): Flippername mittig ÜBER dem Highscore, sonst links */}
      <div className={showRound ? "flex flex-wrap items-center justify-between gap-2" : "flex flex-col items-center gap-1.5"}>
        <div className={showRound ? "min-w-0 flex-1" : "w-full min-w-0"}>
          <div className={`flex items-center gap-2 text-lg font-black ${showRound ? "" : "justify-center"}`}>
            <span>{info.machine?.icon_emoji || "🎰"}</span>
            <span className="truncate">{info.machine?.name ?? "Flipper noch offen"}</span>
          </div>
          {showRound ? <div className="text-xs text-neutral-600">Runde {info.round?.number ?? "?"}</div> : null}
        </div>
        {!showRound ? (
          // Stil wie im Admin-Bereich (Round the Pinball → "Highscore" mit Ziffern-Kästchen)
          <div className="flex shrink-0 flex-col items-center gap-1 px-1 text-center">
            <div className="text-[12px] font-semibold text-neutral-500">Highscore</div>
            <PinballScore value={best ?? 0} minDigits={7} />
            {best != null ? (
              <div className="max-w-[200px] truncate text-sm font-semibold text-neutral-700">🏆 {holders.join(" + ")}</div>
            ) : (
              <div className="text-xs font-semibold text-neutral-500">Setz deinen Highscore!</div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** nur anzeigen (letztes Match) */
function MatchCard({ info, data, meId, title }: { info: MyMatchInfo; data: MmData; meId: string; title?: string }) {
  return (
    <div className="overflow-hidden rounded-2xl bg-white shadow-sm">
      <MatchHead info={info} data={data} title={title} showRound={entryMode(data.tournament?.format) !== "own"} />
      <div className="divide-y">
        {info.players.map((mp, i) => {
          const s = toScore(mp.score);
          const isMe = String(mp.player_id) === String(meId);
          return (
            <div key={mp.player_id} className={"flex items-center gap-3 px-4 py-2.5 " + (isMe ? "bg-indigo-50" : "")}>
              <span className="w-5 text-xs text-neutral-400">{i + 1}.</span>
              <span className="min-w-0 flex-1 truncate font-semibold">
                {nameOf(data, mp.player_id)}
                {botEloOf(data, mp.player_id) !== undefined ? (
                  <BotEloBadge
                    elo={botEloOf(data, mp.player_id)}
                    kind={botInfoOf(data, mp.player_id).kind}
                    owner={botInfoOf(data, mp.player_id).owner}
                    className="ml-1.5 align-middle text-[10px]"
                  />
                ) : null}
                {isMe ? <span className="ml-1 text-xs font-normal text-indigo-600">(du)</span> : null}
              </span>
              {s != null ? <span className="tabular-nums text-sm text-neutral-600">{fmt.format(s)}</span> : null}
              {mp.position ? <PosBadge pos={Number(mp.position)} /> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PosBadge({ pos }: { pos: number }) {
  const cls =
    pos === 1
      ? "bg-amber-400 text-amber-950"
      : pos === 2
      ? "bg-neutral-300 text-neutral-800"
      : pos === 3
      ? "bg-orange-300 text-orange-950"
      : "bg-neutral-100 text-neutral-600";
  return <span className={"rounded-full px-2 py-0.5 text-xs font-black tabular-nums " + cls}>{pos}.</span>;
}

function EntryCard({
  code,
  token,
  me,
  data,
  info,
  mode,
  reload,
  extraTime = false,
}: {
  code: string;
  token: string;
  me: Me;
  data: MmData;
  info: MyMatchInfo;
  mode: ReturnType<typeof entryMode>;
  reload: () => Promise<void>;
  /** ⏱️ Nachspielzeit: nur ein höherer Score zählt, kein "Durchgang beenden" */
  extraTime?: boolean;
}) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const seenRef = useRef<Record<string, Seen>>({});
  // 🔢 Tippfehler-Prüfung: üblicher Score je Flipper (einmal je Turnier geladen)
  const typicalScores = useTypicalScores(code);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  // 📷 Score-Foto (Beweis) für dieses Match – wird beim Speichern mitgeschickt
  const [photoId, setPhotoId] = useState<string | null>(null);
  useEffect(() => setPhotoId(null), [info.match.id]);
  // Sperrzeit nach dem Speichern (mit Fortschrittsbalken im Knopf)
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (cooldownUntil == null) return;
    const id = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= cooldownUntil) setCooldownUntil(null);
    }, 200);
    return () => window.clearInterval(id);
  }, [cooldownUntil]);
  const cooling = cooldownUntil != null && now < cooldownUntil;
  const coolLeftMs = cooling ? cooldownUntil - now : 0;
  const coolPct = cooling ? Math.min(100, Math.max(0, 100 - (coolLeftMs / SAVE_COOLDOWN_MS) * 100)) : 100;

  const n = info.players.length;
  const canEditRow = (pid: string) =>
    mode === "full" || mode === "score" || (mode === "own" && String(pid) === String(me.playerId));
  const canPositions = mode === "full";
  // 🤖 Match mit Bot: Platz ergibt sich nur aus den Scores (keine Platz-Knöpfe, Plätze kommen automatisch)
  const matchHasBot = info.players.some((x) => botEloOf(data, String(x.player_id)) !== undefined);

  const savedOf = (pid: string): Seen => {
    const mp = info.players.find((x) => String(x.player_id) === String(pid));
    return { score: toScore(mp?.score), position: mp?.position != null && Number(mp.position) > 0 ? Number(mp.position) : null };
  };

  /** aktuell gewählter Platz (Entwurf, sonst gespeichert) */
  const posOf = (pid: string): number | null => {
    const d = drafts[pid];
    return d?.position !== undefined ? d.position ?? null : savedOf(pid).position;
  };

  /**
   * Automatische Plätze: alle Score-Felder gefüllt (eingetippt oder gespeichert), noch KEIN Platz
   * gespeichert oder angetippt, kein Gleichstand → Plätze nach Score vormarkieren.
   */
  const autoPos: Record<string, number> | null = (() => {
    if (!canPositions) return null;
    const touched = info.players.some((x) => {
      const pid = String(x.player_id);
      return drafts[pid]?.position !== undefined || savedOf(pid).position != null;
    });
    if (touched) return null;
    const rows = info.players.map((x) => {
      const pid = String(x.player_id);
      const d = drafts[pid];
      const sc = d?.score !== undefined ? (d.score === "" ? null : Number(d.score)) : savedOf(pid).score;
      return { player_id: pid, score: sc };
    });
    const r = positionsFromScores(rows, false);
    return r && r !== "tie" ? r : null;
  })();

  /** Entwürfe inkl. automatisch vormarkierter Plätze (die werden mitgespeichert) */
  const effDrafts: Record<string, Draft> = autoPos
    ? Object.fromEntries(
        info.players.map((x) => {
          const pid = String(x.player_id);
          return [pid, { ...drafts[pid], position: autoPos[pid] ?? null }];
        })
      )
    : drafts;

  /** Platz antippen; bei 2 Spielern bekommt der andere automatisch den übrigen Platz */
  function pickPosition(pid: string, p: number) {
    // waren die Plätze nur automatisch vormarkiert → erst übernehmen, dann ändern
    if (autoPos) for (const [q, v] of Object.entries(autoPos)) edit(q, { position: v });
    const current = posOf(pid) ?? autoPos?.[pid] ?? null;
    const next = current === p ? null : p;
    edit(pid, { position: next });
    if (n === 2 && next != null) {
      const other = info.players.find((x) => String(x.player_id) !== String(pid));
      if (other) edit(String(other.player_id), { position: next === 1 ? 2 : 1 });
    }
  }

  function edit(pid: string, patch: Draft) {
    if (!seenRef.current[pid]) seenRef.current[pid] = savedOf(pid); // Stand beim Losschreiben merken
    setDrafts((prev) => ({ ...prev, [pid]: { ...prev[pid], ...patch } }));
    setMsg(null);
    setConflicts(null);
  }

  const changed = Object.entries(effDrafts).filter(([pid, d]) => {
    const saved = savedOf(pid);
    const scoreChanged = d.score !== undefined && (d.score === "" ? null : Number(d.score)) !== saved.score;
    const posChanged = d.position !== undefined && d.position !== saved.position;
    return scoreChanged || posChanged;
  });

  /** Gleichstand: zwei Spieler mit demselben Score (eingetippt oder gespeichert) → nicht speichern */
  const tieNames: string[] = (() => {
    if (mode !== "full" && mode !== "score") return [];
    const byScore = new Map<number, string[]>();
    for (const x of info.players) {
      const pid = String(x.player_id);
      const d = drafts[pid];
      const sc = d?.score !== undefined ? (d.score === "" ? null : Number(d.score)) : savedOf(pid).score;
      if (sc == null) continue;
      byScore.set(sc, [...(byScore.get(sc) ?? []), nameOf(data, pid)]);
    }
    return Array.from(byScore.values()).filter((l) => l.length > 1).flat();
  })();
  const blockedByTie = tieNames.length > 0;

  /** Platz passt nicht zum Score: mehr Punkte, aber schlechterer Platz → nicht speichern */
  const mismatch: { better: string; worse: string } | null = (() => {
    if (!canPositions) return null;
    const rows = info.players
      .map((x) => {
        const pid = String(x.player_id);
        const d = drafts[pid];
        const sc = d?.score !== undefined ? (d.score === "" ? null : Number(d.score)) : savedOf(pid).score;
        const pos = posOf(pid) ?? autoPos?.[pid] ?? null;
        return { name: nameOf(data, pid), sc, pos };
      })
      .filter((r): r is { name: string; sc: number; pos: number } => r.sc != null && r.pos != null);
    for (const a of rows)
      for (const b of rows) if (a.sc > b.sc && a.pos > b.pos) return { better: a.name, worse: b.name };
    return null;
  })();

  /** 📷 Foto-Pflicht: neuer Score ohne Foto → Speichern gesperrt */
  const needPhoto =
    !!me.photoRequired && !photoId && changed.some(([, d]) => d.score !== undefined && d.score !== "");

  async function save(force = false) {
    if (!changed.length || saving || cooling || blockedByTie || mismatch || needPhoto) return;
    const entries = changed.map(([pid, d]) => {
      const saved = savedOf(pid);
      const e: { player_id: string; score?: number | null; position?: number | null } = { player_id: pid };
      if (d.score !== undefined && (d.score === "" ? null : Number(d.score)) !== saved.score)
        e.score = d.score === "" ? null : Number(d.score);
      if (d.position !== undefined && d.position !== saved.position) e.position = d.position;
      return e;
    });
    const expected: Record<string, Seen> = {};
    for (const e of entries) expected[e.player_id] = seenRef.current[e.player_id] ?? savedOf(e.player_id);

    // 🔢 Tippfehler-Prüfung – nur für Felder, die vorher LEER waren und jetzt eingetippt wurden
    if (!force) {
      const mid = info.machine?.id ? String(info.machine.id) : "";
      const lines = entries
        .filter((e) => e.score != null && e.score > 0 && savedOf(e.player_id).score == null)
        .map((e) => scoreCheckLine(nameOf(data, e.player_id), Number(e.score), typicalScores[mid], info.machine?.name ?? null))
        .filter((x): x is string => !!x);
      if (lines.length && !window.confirm(scoreCheckQuestion(lines))) return;
    }

    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/public/me/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, t: token, match_id: info.match.id, entries, expected, force, photo_id: photoId }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.status === 409 && Array.isArray(j?.conflicts)) {
        setConflicts(j.conflicts as Conflict[]);
        return;
      }
      if (!res.ok || !j?.ok) {
        setMsg({ kind: "err", text: String(j?.error ?? "Speichern fehlgeschlagen") });
        return;
      }
      setDrafts({});
      seenRef.current = {};
      setConflicts(null);
      setPhotoId(null);
      const t0 = Date.now();
      setNow(t0);
      setCooldownUntil(t0 + SAVE_COOLDOWN_MS);
      if (j.auto === "tie") {
        setMsg({
          kind: "warn",
          text: canPositions
            ? "Gespeichert ✅ – Gleichstand! Bitte die Plätze unten antippen."
            : "Gespeichert ✅ – Gleichstand! Der Admin vergibt die Plätze.",
        });
      } else {
        setMsg({ kind: "ok", text: "Gespeichert ✅" });
      }
      // ⏱️ Speichern in der Nachspielzeit = fertig an diesem Flipper → eigene Nachspielzeit beenden
      if (extraTime) {
        await fetch("/api/public/me/repair", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, t: token, action: "extra_done", match_id: info.match.id }),
        }).catch(() => undefined);
      }
      await reload();
    } catch {
      setMsg({ kind: "err", text: "Keine Verbindung – bitte nochmal speichern" });
    } finally {
      setSaving(false);
    }
  }

  // ⏱️ Round the Pinball: läuft (oder pausiert) der Timer → vor dem Speichern fragen
  //    "Durchgang beenden oder noch ein Versuch?" (ohne Timer: direkt speichern)
  const [askEnd, setAskEnd] = useState(false);
  // 🖼️ Foto-Galerie für diesen Flipper (Zeile, in die "übernehmen" schreibt)
  const [photosFor, setPhotosFor] = useState<string | null>(null);
  // Anzahl meiner Fotos an diesem Flipper (einmal laden, nach jedem neuen Foto +1)
  const [photoCount, setPhotoCount] = useState(0);
  useEffect(() => {
    let alive = true;
    fetch(
      `/api/public/me/photos?code=${encodeURIComponent(code)}&t=${encodeURIComponent(token)}&match_id=${encodeURIComponent(
        String(info.match.id)
      )}&count=1&ts=${Date.now()}`,
      { cache: "no-store" }
    )
      .then((r) => r.json())
      .then((j) => alive && j?.ok && setPhotoCount(Number(j.count) || 0))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [code, token, info.match.id]);
  const timerActive = (() => {
    if (mode !== "own") return false;
    if (extraTime) {
      // ⏱️ Nachspielzeit läuft noch (oder beginnt erst / ist pausiert) → nachfragen
      const sn = Number((data as { server_now?: number }).server_now);
      const off = Number.isFinite(sn) ? sn - Date.now() : 0;
      const xs = extraSlotFor(
        normalizeRepairs((data as { rotation_repairs?: unknown }).rotation_repairs ?? null),
        me.playerId,
        Date.now() + off
      );
      return !!xs && (xs.paused || xs.leftMs > 0);
    }
    const rt = (data as { rotation_timer?: { state?: string; endAt?: number | null } | null }).rotation_timer;
    if (!rt) return false;
    if (rt.state === "paused") return true;
    if (rt.state !== "running" || typeof rt.endAt !== "number") return false;
    const serverNow = Number((data as { server_now?: number }).server_now);
    const offset = Number.isFinite(serverNow) ? serverNow - Date.now() : 0; // Uhr-Abgleich (grob)
    return rt.endAt > Date.now() + offset;
  })();
  function onSaveClick() {
    if (timerActive) setAskEnd(true);
    else void save(false);
  }

  function discard() {
    setPhotoId(null);
    setDrafts({});
    seenRef.current = {};
    setConflicts(null);
    setMsg(null);
    reload();
  }

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-2xl bg-white shadow-sm">
        <MatchHead info={info} data={data} showRound={entryMode(data.tournament?.format) !== "own"} />
        <div className="divide-y">
          {info.players.map((mp, i) => {
            const pid = String(mp.player_id);
            const isMe = pid === String(me.playerId);
            const saved = savedOf(pid);
            const d = drafts[pid] ?? {};
            const digits = d.score !== undefined ? d.score : saved.score != null ? String(saved.score) : "";
            const pos = d.position !== undefined ? d.position : saved.position ?? autoPos?.[pid] ?? null;
            const editable = canEditRow(pid);
            return (
              <div key={pid} className={"px-4 py-3 " + (isMe ? "bg-indigo-50" : "")}>
                <div className="flex items-center gap-2">
                  <span className="w-5 text-xs text-neutral-400">{i + 1}.</span>
                  <span className="min-w-0 flex-1 truncate text-base font-bold">
                    {nameOf(data, pid)}
                    {botEloOf(data, pid) !== undefined ? (
                      <BotEloBadge
                        elo={botEloOf(data, pid)}
                        kind={botInfoOf(data, pid).kind}
                        owner={botInfoOf(data, pid).owner}
                        className="ml-1.5 align-middle text-[10px]"
                      />
                    ) : null}
                    {isMe ? <span className="ml-1 text-xs font-normal text-indigo-600">(du)</span> : null}
                  </span>
                  {!editable && saved.score != null ? (
                    <span className="tabular-nums text-sm text-neutral-600">{fmt.format(saved.score)}</span>
                  ) : null}
                  {!canPositions && saved.position ? <PosBadge pos={saved.position} /> : null}
                </div>

                {editable ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2 pl-7">
                    <div className="min-w-0 flex-1">
                      <ScoreInput
                        digits={digits}
                        onDigitsChange={(v) => edit(pid, { score: v })}
                        placeholder="Score"
                        className="bg-white text-lg font-semibold"
                      />
                    </div>
                    {/* 📷 Score per Foto (OCR) */}
                    <PhoneOcrButton
                      code={code}
                      token={token}
                      matchId={String(info.match.id)}
                      onScore={(v) => edit(pid, { score: v })}
                      onPhoto={(id) => {
                        setPhotoId(id);
                        setPhotoCount((c) => c + 1);
                      }}
                      disabled={saving}
                    />
                    {/* 🖼️ Fotos von diesem Flipper (alle Versuche) */}
                    <button
                      type="button"
                      onClick={() => setPhotosFor(pid)}
                      title="Meine Fotos von diesem Flipper"
                      aria-label="Meine Fotos von diesem Flipper"
                      className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-neutral-200 bg-white text-xl shadow-sm"
                    >
                      🖼️
                      {photoCount > 0 ? (
                        <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-indigo-600 px-1 text-[11px] font-black leading-none text-white">
                          {photoCount}
                        </span>
                      ) : null}
                    </button>
                  </div>
                ) : null}

                {/* ⭐ Stern-Score: nach dem Durchgang (bzw. ohne Timer) ins leere Feld vorausfüllen – gespeichert wird erst per Knopf */}
                {editable ? (
                  <div className="pl-7">
                    <SternPhoneHint
                      code={code}
                      matchId={String(info.match.id)}
                      playerId={pid}
                      current={digits ? Number(digits) : null}
                      autoFill={mode !== "own" || !timerActive}
                      onUse={(v) => edit(pid, { score: String(v) })}
                    />
                  </div>
                ) : null}

                {canPositions && !matchHasBot ? (
                  <div className="mt-2 flex items-center gap-1.5 pl-7">
                    <span className="mr-1 text-xs text-neutral-500">Platz</span>
                    {Array.from({ length: n }, (_, k) => k + 1).map((p) => {
                      // schon an einen anderen Spieler vergeben → blass anzeigen (antippen geht trotzdem, z. B. Gleichstand)
                      const taken =
                        pos !== p &&
                        info.players.some(
                          (x) =>
                            String(x.player_id) !== pid &&
                            (posOf(String(x.player_id)) ?? autoPos?.[String(x.player_id)] ?? null) === p
                        );
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => pickPosition(pid, p)}
                          title={taken ? "schon vergeben" : undefined}
                          className={
                            "h-9 w-9 rounded-full text-sm font-black tabular-nums transition " +
                            (pos === p
                              ? p === 1
                                ? "bg-amber-400 text-amber-950 shadow"
                                : "bg-neutral-800 text-white shadow"
                              : taken
                              ? "border border-dashed border-neutral-300 bg-transparent text-neutral-300 line-through"
                              : "bg-neutral-100 text-neutral-600")
                          }
                        >
                          {p}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {/* 📷 Foto-Status / Foto-Pflicht */}
      {mode !== "none" && (photoId || me.photoRequired) ? (
        <div
          className={
            "rounded-xl px-3 py-2 text-xs " +
            (photoId ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900")
          }
        >
          {photoId
            ? "📷 Foto gespeichert ✓ – wird mit deinem Score als Beweis abgelegt."
            : "📷 Foto-Pflicht: Fotografiere das Display mit 📷 – erst dann kannst du speichern."}
        </div>
      ) : null}

      {mode === "none" ? (
        <div className="rounded-xl bg-neutral-200/70 px-3 py-2 text-sm text-neutral-600">
          In diesem Modus trägt (noch) der Admin die Ergebnisse ein.
        </div>
      ) : (
        <div className="rounded-xl bg-white/70 px-3 py-2 text-xs text-neutral-500">
          {matchHasBot && mode === "full"
            ? "🤖 Mit Bot: Bitte deinen Score eintragen – die Plätze ergeben sich automatisch aus den Scores (der Bot spielt über den Admin)."
            : mode === "own"
            ? "💡 Trag nach deinem Spiel deinen Score ein."
            : mode === "score"
            ? "💡 Tipp: Der Gewinner trägt die Scores aller Spieler ein. Die Plätze kommen automatisch."
            : "💡 Tipp: Der Gewinner trägt das Ergebnis ein – Scores und/oder Plätze. Sind alle Scores da, kommen die Plätze automatisch."}
        </div>
      )}

      {conflicts ? (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm">
          <div className="font-bold text-amber-900">⚠️ Inzwischen wurde schon eingetragen:</div>
          <ul className="mt-1 list-inside list-disc text-amber-900">
            {conflicts.map((c) => (
              <li key={c.player_id + c.field}>
                {nameOf(data, c.player_id)}: {c.field === "score" ? "Score" : "Platz"}{" "}
                <b>{c.current == null ? "leer" : c.field === "score" ? fmt.format(c.current) : `${c.current}.`}</b>
              </li>
            ))}
          </ul>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={discard} className="rounded-xl bg-white px-3 py-2 font-semibold shadow-sm">
              Behalten
            </button>
            <button
              type="button"
              onClick={() => save(true)}
              className="rounded-xl bg-amber-500 px-3 py-2 font-bold text-white shadow-sm"
            >
              Überschreiben
            </button>
          </div>
        </div>
      ) : null}

      {blockedByTie ? (
        <div className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
          ⚠️ Gleicher Score bei {tieNames.join(" und ")} – bitte die Scores prüfen. Speichern geht erst danach.
        </div>
      ) : null}

      {mismatch ? (
        <div className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
          ⚠️ Passt nicht zusammen: {mismatch.better} hat mehr Punkte als {mismatch.worse}, aber einen schlechteren
          Platz. Bitte Scores oder Plätze korrigieren.
        </div>
      ) : null}

      {msg ? (
        <div
          className={
            "rounded-xl px-3 py-2 text-sm font-semibold " +
            (msg.kind === "ok"
              ? "bg-emerald-50 text-emerald-800"
              : msg.kind === "warn"
              ? "bg-amber-50 text-amber-800"
              : "bg-red-50 text-red-700")
          }
        >
          {msg.text}
        </div>
      ) : null}

      {mode !== "none" ? (
        <div className="sticky bottom-[calc(env(safe-area-inset-bottom,0px)+12px)] z-20 flex gap-2">
          {changed.length ? (
            <button
              type="button"
              onClick={discard}
              disabled={saving}
              className="rounded-2xl bg-white px-4 py-3 font-semibold text-neutral-600 shadow"
            >
              ✕
            </button>
          ) : null}
          <button
            type="button"
            onClick={onSaveClick}
            disabled={!changed.length || saving || !!conflicts || cooling || blockedByTie || !!mismatch || needPhoto}
            className={
              "relative flex-1 overflow-hidden rounded-2xl px-4 py-3 text-lg font-black shadow transition " +
              (changed.length && !conflicts && !cooling && !blockedByTie && !mismatch && !needPhoto
                ? "bg-emerald-600 text-white"
                : "bg-neutral-300 text-neutral-500")
            }
          >
            {cooling ? (
              <span
                className="absolute inset-y-0 left-0 bg-emerald-500/35 transition-[width] duration-200 ease-linear"
                style={{ width: `${coolPct}%` }}
                aria-hidden="true"
              />
            ) : null}
            <span className="relative">
              {saving
                ? "Speichere …"
                : cooling
                ? `✅ Gespeichert – wieder in ${Math.ceil(coolLeftMs / 1000)} s`
                : needPhoto
                ? "📷 Erst Foto machen"
                : extraTime
                ? "💾 Speichern / Nachspielzeit beenden"
                : mode === "own"
                ? "💾 Speichern / Durchgang beenden"
                : "💾 Speichern"}
            </span>
          </button>
        </div>
      ) : null}

      {photosFor ? (
        <ScorePhotosDialog
          url={`/api/public/me/photos?code=${encodeURIComponent(code)}&t=${encodeURIComponent(token)}&match_id=${encodeURIComponent(String(info.match.id))}`}
          title={`🖼️ ${info.machine?.name ?? "Dieser Flipper"}`}
          onClose={() => setPhotosFor(null)}
          onPick={(v) => edit(photosFor, { score: v })}
          // ➕ Foto aus der Mediathek (wie 📷: zählt für die Foto-Pflicht)
          upload={{
            code,
            token,
            matchId: String(info.match.id),
            onPhoto: (id) => {
              setPhotoId(id);
              setPhotoCount((c) => c + 1);
            },
          }}
        />
      ) : null}

      {/* ⏱️ Timer läuft: wirklich beenden oder weiterspielen? */}
      {askEnd ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center" onClick={() => setAskEnd(false)}>
          <div className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="text-lg font-black">{extraTime ? "Nachspielzeit wirklich beenden?" : "Durchgang wirklich beenden?"}</div>
            <div className="text-sm text-neutral-600">
              {extraTime
                ? "Deine Nachspielzeit läuft noch. Danach ist sie vorbei und du kannst an diesem Flipper nichts mehr eintragen."
                : "Der Timer läuft noch. Danach kannst du an diesem Flipper nichts mehr eintragen."}
            </div>
            <button
              type="button"
              onClick={() => {
                setAskEnd(false);
                void save(false);
              }}
              className="w-full rounded-xl bg-emerald-600 px-4 py-3 text-base font-black text-white"
            >
              ✅ Ja, beenden
            </button>
            <button
              type="button"
              onClick={() => setAskEnd(false)}
              className="w-full rounded-xl bg-indigo-50 px-4 py-3 text-base font-bold text-indigo-900"
            >
              🎱 Noch ein Versuch
            </button>
            <div className="text-center text-[11px] text-neutral-400">
              Bei „Noch ein Versuch“ wird nichts gespeichert – dein Score bleibt im Feld stehen.
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ───────────────────────── Reiter "Leaderboard" ─────────────────────────

function initials(name: string): string {
  const parts = name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

const MEDAL: Record<number, { badge: string; row: string; bar: string }> = {
  1: { badge: "bg-gradient-to-br from-amber-300 to-amber-500 text-amber-950 shadow", row: "from-amber-50", bar: "bg-amber-400" },
  2: { badge: "bg-gradient-to-br from-slate-200 to-slate-400 text-slate-800 shadow", row: "from-slate-100", bar: "bg-slate-400" },
  3: { badge: "bg-gradient-to-br from-orange-300 to-orange-600 text-orange-950 shadow", row: "from-orange-50", bar: "bg-orange-400" }, // Bronze wie TV
};

function Avatar({ name, icon, color }: { name: string; icon: string | null; color: string | null }) {
  return (
    <span
      className={
        "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg ring-2 ring-white " +
        (color ? "" : "bg-neutral-200")
      }
      style={color ? { background: color } : undefined}
    >
      {icon ? icon : <span className="text-[11px] font-bold text-neutral-600">{initials(name)}</span>}
    </span>
  );
}

function EloText({ start, now, eloOn }: { start: number | null; now: number | null; eloOn: boolean }) {
  const s = start != null ? Math.round(start) : null;
  const n = now != null ? Math.round(now) : null;
  const base = s ?? n;
  if (base == null) return null;
  const delta = eloOn && s != null && n != null ? n - s : 0;
  return (
    <div className="text-[11px] font-medium tabular-nums text-neutral-400">
      Elo {base}
      {delta !== 0 ? (
        <>
          <span className="mx-1 text-neutral-300">→</span>
          <span className="text-neutral-600">{n}</span>
          <span className={"ml-1 font-bold " + (delta > 0 ? "text-emerald-600" : "text-rose-500")}>
            ({delta > 0 ? "+" : ""}
            {delta})
          </span>
        </>
      ) : null}
    </div>
  );
}

// ───────────────────────── Reiter "Turnier-Infos" ─────────────────────────
// Neue Abschnitte einfach unten als weitere <InfoSection> anhängen.

function InfoSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-5">
      <h2 className="mb-2 px-1 text-sm font-black uppercase tracking-wide text-neutral-500">{title}</h2>
      {children}
    </section>
  );
}

function InfoTab({ code, data, meId }: { code: string; data: MmData; meId: string }) {
  const order = useMemo(() => liveLeaderboard(data).rows.map((r) => r.id), [data]);
  // 🎖️ Ränge: echte Spieler (ohne 🤖 Bots / 🚫 ausgeschlossene)
  const rankPlayers = useMemo(() => {
    const profs = new Map(
      (((data as { profiles?: { id?: string; icon?: string | null; color?: string | null; is_bot?: boolean | null; exclude_from_stats?: boolean | null }[] }).profiles) ?? []).map((pr) => [String(pr.id), pr])
    );
    return data.players
      .map((p) => ({ p, pr: p.profile_id ? profs.get(String(p.profile_id)) : undefined }))
      .filter(({ pr }) => !pr?.is_bot && !pr?.exclude_from_stats)
      .map(({ p, pr }) => ({ id: String(p.id), name: String(p.name ?? "?"), icon: (pr?.icon ?? "").trim() || null, color: pr?.color ?? null }));
  }, [data]);
  return (
    <div>
      <InfoSection title="🏆 Leaderboard">
        <BoardTab code={code} data={data} meId={meId} />
      </InfoSection>
      {/* 📈 Bilanz aller Spieler: im Mittel über/unter dem eigenen Ø */}
      <BalanceTable
        code={code}
        data={data}
        frame={(t) => (
          <InfoSection title="📈 Bilanz">
            <div className="rounded-2xl bg-white p-3 shadow-sm">{t}</div>
          </InfoSection>
        )}
      />
      <InfoSection title="🎰 Runden">
        <PhoneRoundsList data={data} meId={meId} />
      </InfoSection>
      <InfoSection title="📣 Live-Ticker">
        <LiveTicker code={code} variant="phone" maxItems={10} refreshMs={15_000} title={false} />
      </InfoSection>
      <XpRankList
        code={code}
        players={rankPlayers}
        variant="phone"
        meId={meId}
        theme={(data as { xp_rank_theme?: string | null }).xp_rank_theme}
        frame={(t) => (
          <InfoSection title="🎖️ Ränge">
            {t}
            <XpRulesInfo />
          </InfoSection>
        )}
      />
      <InfoSection title="🃏 Spielerkarten">
        <PlayerCardsSwipe code={code} meId={meId} order={order} />
      </InfoSection>
      <InfoSection title="ℹ️ Turnier-Info">
        <PhoneTournamentInfo data={data} />
      </InfoSection>
    </div>
  );
}

function BoardTab({ code, data, meId }: { code: string; data: MmData; meId: string }) {
  const { rows, roundPointsMax, eloOn } = useMemo(() => liveLeaderboard(data), [data]);
  const sMode = streakMode(data.tournament?.format);
  const finished = String(data.tournament?.status ?? "") === "finished";
  const streaks = useMemo(
    () => (finished ? {} : computeStreaks(data, sMode)),
    [data, sMode, finished]
  );
  const isRotation = String(data.tournament?.format ?? "").toLowerCase() === "rotation";
  // ▲▼ Platz-Änderung seit der letzten fertigen Runde / dem letzten fertigen Durchgang
  const rankDelta = useMemo(
    () =>
      rankChanges(
        { rotation: isRotation, rounds: data.rounds, matches: data.matches, match_players: data.match_players },
        rows.filter((r) => !r.placeholder && r.place > 0).map((r) => ({ id: r.id, place: r.place }))
      ),
    [data, rows, isRotation]
  );
  const ifpaOn = useBadgeOn("player:ifpa"); // 🌍 IFPA-Weltrang am Namen
  // 🎯 Chancen (Round the Pinball): Automatik nach Spielerzahl, eigene Wahl gilt nur auf diesem Handy
  const oddsMode = useOddsMode(code, rows.filter((r) => !r.placeholder).length);
  const odds = useTournamentOdds({
    code,
    data,
    rows: rows.map((r) => ({ id: r.id, placeholder: r.placeholder, isBot: r.isBot, elo: r.eloStart ?? r.eloNow })),
    mode: oddsMode.mode,
    rotation: isRotation,
    finished,
  });
  const [oddsOpen, setOddsOpen] = useState<string | null>(null);
  const myOdds = odds.applicable ? odds.info[String(meId)] : undefined;
  const myOddsState = odds.applicable ? odds.chances[String(meId)] : null;
  // 🏆 Super-Finale (Top 4) – gleiche Logik wie Admin + TV, Darstellung per Admin-Schalter
  const finalStyle = useFinalMarkStyle();
  const fmRes = useMemo(
    () =>
      computeFinalMarks(
        rows.map((r) => ({ place: r.place, value: r.total, placeholder: !!r.placeholder, isBot: !!r.isBot })),
        { finished }
      ),
    [rows, finished]
  );
  const fmShow = fmRes.show && finalStyle !== "off";
  // ⏭️ verpasste Durchgänge (nur Round the Pinball)
  const pauses = useMemo(
    () =>
      isRotation
        ? computePauseCounts(data.matches.map((m) => String(m.id)), data.match_players, rotationBlocksFrom(data.rounds, data.matches))
        : {},
    [data, isRotation]
  );

  return (
    <div className="overflow-hidden rounded-2xl bg-white shadow-sm">
      <div className="flex items-center justify-between px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-widest text-neutral-400">
        <span>Leaderboard</span>
        <span>Pkt</span>
      </div>
      <div>
        {rows.map((r, idx) => {
          const isMe = r.id === String(meId);
          const medal = r.total > 0 ? MEDAL[r.place] : undefined;
          const fm = fmShow ? fmRes.marks[idx] : null;
          return (
            <Fragment key={r.id}>
            {/* 🏆 Linie "Super-Finale" über Platz 1 */}
            {fmShow && finalStyle === "line" && idx === 0 ? (
              <div className="flex items-center gap-2 border-t border-neutral-100 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-amber-600" title={FINAL_MARK_TITLES.in}>
                <span className="h-px flex-1 bg-amber-300" />
                🏆 Super-Finale
                <span className="h-px flex-1 bg-amber-300" />
              </div>
            ) : null}
            <div
              className={
                "relative flex items-center gap-2.5 border-t border-neutral-100 px-3 py-2 " +
                (r.placeholder ? "opacity-40 " : "") + // 🚫 Platzhalter / Ghost: blass, ohne Platz
                (fm && finalStyle === "bg" ? (fm === "in" ? "bg-amber-50 ring-1 ring-inset ring-amber-200 " : "bg-amber-50/50 outline-dashed outline-1 -outline-offset-2 outline-amber-400 ") : "") +
                (medal ? `bg-gradient-to-r ${medal.row} to-transparent` : "")
              }
              title={fm ? FINAL_MARK_TITLES[fm] : undefined}
            >
              {medal ? <span className={"absolute inset-y-1 left-0 w-1 rounded-r " + medal.bar} /> : null}
              <span
                className={
                  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold tabular-nums " +
                  (medal ? medal.badge : "bg-neutral-100 text-neutral-500")
                }
              >
                {r.place > 0 ? r.place : "–"}
              </span>
              {/* 🎖️ Rang-Nummer im Eckplättchen; Antippen zeigt den Rang */}
              <XpRankRing playerId={r.id} tap>
                <Avatar name={r.name} icon={r.icon} color={r.color} />
              </XpRankRing>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className={"truncate leading-tight " + (isMe ? "font-black" : "font-bold")}>{r.name}</span>
                  {isMe ? (
                    <span className="shrink-0 rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                      du
                    </span>
                  ) : null}
                  {!r.placeholder ? (
                    <OddsChip odds={odds} id={r.id} name={r.name} provPoints={r.total} onClick={() => setOddsOpen((o) => (o === r.id ? null : r.id))} />
                  ) : null}
                  <RankChangeBadge delta={r.placeholder ? null : rankDelta[r.id]} />
                  {fm === "tie" ? <span className="shrink-0 text-xs">⚖️</span> : null}
                  <StreakFire n={streaks[r.id]} mode={sMode} />
                  <PauseBadge count={pauses[r.id]} />
                </div>
                {r.isBot ? (
                  <BotEloBadge elo={r.eloNow ?? r.eloStart} className="text-[10px]" />
                ) : (
                  <EloText start={r.eloStart} now={r.eloNow} eloOn={eloOn} />
                )}
                {ifpaOn && !r.isBot && r.ifpaData ? <IfpaBadge data={r.ifpaData} className="mt-0.5 text-[10px]" /> : null}
              </div>
              <div className="shrink-0" title="Punkte pro Runde">
                <RoundPointsBars items={r.history} scaleMax={roundPointsMax} width={64} height={22} />
              </div>
              <span className="w-9 shrink-0 text-right">
                <span className="text-xl font-black tabular-nums">{r.total}</span>
                {isRotation && r.extra > 0 ? (
                  <span className="block text-[9px] leading-none text-neutral-400">{r.extra} vorl.</span>
                ) : null}
              </span>
            </div>
            {/* 🎯 Chance angetippt → Erklärung darunter */}
            {oddsOpen === r.id && odds.info[r.id] ? (
              <div className="whitespace-pre-line border-t border-neutral-100 bg-neutral-50 px-4 py-2 text-[11px] leading-snug text-neutral-600">
                {oddsExplain(r.name, odds.info[r.id], odds.what, r.total)}
              </div>
            ) : null}
            {/* 🏆 schlichte Linie unter dem letzten Finalplatz */}
            {fmShow && finalStyle === "line" && idx === fmRes.cutAfter ? <div className="mx-3 h-px bg-amber-300" title="Bis hier: Super-Finale (Top 4)" /> : null}
            </Fragment>
          );
        })}
        {rows.length === 0 ? <div className="px-4 py-6 text-center text-neutral-500">Noch keine Spieler.</div> : null}
      </div>
      {/* 🎯 Deine Chance + Knöpfe (nur Round the Pinball, laufend) */}
      {isRotation && !finished && rows.length > 0 ? (
        <div className="border-t border-neutral-100 px-3 py-2.5">
          {myOddsState === "safe" ? (
            <div className="mb-2 text-sm font-semibold text-emerald-700">🔒 {odds.what}: rechnerisch sicher!</div>
          ) : myOddsState === "out" ? (
            <div className="mb-2 text-sm text-neutral-500">❌ {odds.what}: rechnerisch nicht mehr möglich</div>
          ) : myOdds ? (
            <div className="mb-2 text-sm">
              <span className="font-semibold">🎯 Deine Chance auf {odds.what}: </span>
              <span className="font-black tabular-nums">{shownPct(myOdds.p) < 1 ? "<1" : shownPct(myOdds.p)} %</span>
              <div className="text-[11px] text-neutral-500">🎲 Platz am Ende: {placeDistText(myOdds)}</div>
              <div className="text-[11px] text-neutral-400">📐 Normalfall (jeder spielt seinen Ø): Platz {myOdds.projPlace}</div>
            </div>
          ) : null}
          <OddsModeBar mode={oddsMode.mode} onPick={oddsMode.choose} />
          {!odds.applicable && oddsMode.mode !== "off" ? (
            <div className="mt-1 text-[10px] text-neutral-400">
              {rows.some((r) => r.isBot) ? "Mit Bots wird nicht gerechnet." : "Bei dieser Spielerzahl steht das schon fest – wähle eine andere Frage."}
            </div>
          ) : null}
          <div className="mt-1 text-[10px] text-neutral-400">Prozent antippen = Erklärung · gilt nur auf deinem Handy</div>
        </div>
      ) : null}
    </div>
  );
}
