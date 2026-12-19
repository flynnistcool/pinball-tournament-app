"use client";

// 🔮 Tippspiel-Einblendungen am Handy (Nutzer 2026-12-17) – laufen auch, wenn der Reiter 🔮 nicht offen ist:
//   ✅/❌ tipResult   eigener Tipp entschieden (mehrere auf einmal → eine Zusammenfassung)
//   ⏰    tipReminder neue Tipp-Frage offen, noch nicht getippt (Knopf „zum Tippen“)
//   🔮    tipSummary  eigene Bilanz, sobald alles gewertet ist
// Abruf von /api/public/tips nur, wenn sich am Turnier etwas ändert (Scores, neue Runde, Turnierende) –
// im Finale zusätzlich alle 45 s (Finale-Spiele stecken nicht in den Turnierdaten).
// Schon Gezeigtes merkt sich das Gerät (localStorage). Beim allerersten Laden lösen alte Ergebnisse nichts aus.
// An/Aus: 🔔 Meldungen & Sounds (Spalte Handy).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { liveLeaderboard, type MmData } from "@/lib/myMatch";
import { notifSetting } from "@/lib/notifications";
import { useNotificationSettings } from "@/components/useNotificationSettings";
import { FINALE_CLOCK_FULL_SEC, tipLastTurn, type TipRow } from "@/lib/tips";
import {
  myTipKeys,
  tipActualText,
  tipClaimText,
  tipFeedStandings,
  tipResultKey,
  tipsAllDone,
  tipSummaryOf,
} from "@/lib/tipsFeed";
import type { FinaleTipState } from "@/lib/tipsFinaleServer";
import type { MatchTipState } from "@/lib/tipsMatchServer";

type St = {
  finished: boolean;
  current: number;
  total: number;
  placesOpen: boolean;
  rounds: { match_id: string; winner: string | null; open: boolean }[];
  finale?: FinaleTipState | null;
  matchTips?: MatchTipState | null;
  bestScore?: unknown;
};
type Resp = { ok: boolean; enabled?: boolean; state?: St; tips?: TipRow[]; server_now?: number };

type Notice = {
  key: string;
  kind: "tipResult" | "tipReminder" | "tipSummary";
  icon: string;
  title: string;
  text: string;
  tone: string;
  action?: boolean;
  /** ⏰ Erinnerung: die einzelnen offenen Fragen – fällt eine weg (Runde vorbei / getippt), verschwindet ihr Teil */
  rem?: { key: string; text: string }[];
};

const FINALE_POLL_MS = 45_000;
const storeKey = (code: string, me: string) => `pb-tipnotice:${code}:${me}`;

function readSeen(code: string, me: string): { init: boolean; seen: Set<string> } {
  try {
    const raw = window.localStorage.getItem(storeKey(code, me));
    if (!raw) return { init: false, seen: new Set() };
    const j = JSON.parse(raw) as { seen?: string[] };
    return { init: true, seen: new Set(Array.isArray(j.seen) ? j.seen.map(String) : []) };
  } catch {
    return { init: false, seen: new Set() };
  }
}
function writeSeen(code: string, me: string, seen: Set<string>) {
  try {
    window.localStorage.setItem(storeKey(code, me), JSON.stringify({ seen: Array.from(seen).slice(-400) }));
  } catch {
    /* privat-Modus o. Ä. */
  }
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export default function PhoneTipNotices({
  code,
  token,
  data,
  meId,
  tipsTabActive,
  onOpenTips,
  paused,
}: {
  code: string;
  token: string;
  data: MmData;
  meId: string;
  tipsTabActive: boolean;
  onOpenTips: () => void;
  paused?: boolean;
}) {
  const ns = useNotificationSettings();
  const nsRef = useRef(ns);
  nsRef.current = ns;
  const [queue, setQueue] = useState<Notice[]>([]);
  const activeRef = useRef(tipsTabActive);
  activeRef.current = tipsTabActive;
  const dataRef = useRef(data);
  dataRef.current = data;

  const tFinished = String(data.tournament?.status ?? "") === "finished";
  const finaleRunning = (() => {
    const fs = (data as { final_stage?: { status?: string | null } | null }).final_stage;
    return !!fs && fs.status !== "finished";
  })();
  // Änderungen am Turnier: Scores/Plätze, neue Runden/Matches, fertige Flipper (Best-Score), Turnierende, Finale
  const sig = useMemo(() => {
    const done = (data.match_players ?? []).filter((x) => x.score != null || x.position != null || (x as { absent?: boolean | null }).absent).length;
    const fin = (data.matches ?? []).filter((m) => String((m as { status?: string | null }).status ?? "") === "finished").length;
    const fs = (data as { final_stage?: { id?: string; status?: string | null } | null }).final_stage;
    return `${done}|${data.matches.length}|${fin}|${data.tournament?.status ?? ""}|${fs?.id ?? ""}:${fs?.status ?? ""}`;
  }, [data]);

  const handle = useCallback(
    (j: Resp) => {
      if (!j?.ok || !j.enabled || !j.state) return;
      const st = j.state;
      const d = dataRef.current;
      const me = String(meId);
      const now = typeof j.server_now === "number" ? j.server_now : Date.now();
      const { rows } = liveLeaderboard(d);
      const humanOrder = rows.filter((r) => !r.placeholder && !r.isBot).map((r) => r.id);
      const nameOf = (id: string) => String(d.players.find((p) => String(p.id) === String(id))?.name ?? "?");
      const machineOfMatch = (mid: string) => {
        const m = d.matches.find((x) => String(x.id) === String(mid));
        return String(d.machines.find((x) => String(x.id) === String(m?.machine_id ?? ""))?.name ?? "") || null;
      };
      const ctx = { nameOf, machineOfMatch, st };
      const tips = j.tips ?? [];
      const standings = tipFeedStandings(tips, st, humanOrder);
      const mine = standings.find((s) => s.player_id === me) ?? null;
      const { init, seen } = readSeen(code, me);
      const out: Notice[] = [];
      const on = (kind: Notice["kind"]) => notifSetting(nsRef.current, kind, "phone").enabled;

      // ✅/❌ entschiedene eigene Tipps
      const decided = (mine?.tips ?? []).filter((t) => t.hit != null && !seen.has(`r|${tipResultKey(t)}`));
      decided.forEach((t) => seen.add(`r|${tipResultKey(t)}`));
      if (init && decided.length && on("tipResult")) {
        if (decided.length >= 3) {
          const hits = decided.filter((t) => t.hit);
          const pts = hits.reduce((a, t) => a + t.points, 0);
          out.push({
            key: `res|${Date.now()}`,
            kind: "tipResult",
            icon: "🔮",
            title: `${decided.length} Tipps entschieden`,
            text: `${hits.length} ✅ · ${decided.length - hits.length} ❌${pts > 0 ? ` · +${pts} Pkt` : ""}`,
            tone: "border-violet-200 bg-violet-50 text-violet-900",
          });
        } else {
          for (const t of decided) {
            const claim = tipClaimText(t, ctx);
            if (t.hit) {
              out.push({
                key: `res|${tipResultKey(t)}`,
                kind: "tipResult",
                icon: "✅",
                title: `Tipp richtig! +${t.points} Pkt`,
                text: claim,
                tone: "border-emerald-200 bg-emerald-50 text-emerald-900",
              });
            } else {
              const actual = tipActualText(t, ctx, humanOrder);
              out.push({
                key: `res|${tipResultKey(t)}`,
                kind: "tipResult",
                icon: "❌",
                title: "Tipp daneben",
                text: `Dein Tipp: ${claim}.${actual ? ` Stattdessen: ${actual}.` : ""}`,
                tone: "border-rose-200 bg-rose-50 text-rose-900",
              });
            }
          }
        }
      }

      // ⏰ Erinnerungen: offene Fragen ohne eigenen Tipp (im Reiter 🔮 nicht nötig → nur merken)
      const myKeys = myTipKeys(tips, me);
      const reminders: { key: string; text: string }[] = [];
      const mt = st.matchTips;
      if (mt) {
        const byRound = new Map<number, { n: number; clockAt: number | null }>();
        for (const q of mt.questions) {
          if (!q.open || myKeys.has(tipResultKey({ kind: "match_winner", match_id: q.match_id }))) continue;
          const r = byRound.get(q.roundNo) ?? { n: 0, clockAt: q.clockAt };
          r.n++;
          byRound.set(q.roundNo, r);
        }
        byRound.forEach((r, no) => {
          const full = r.clockAt != null ? r.clockAt + FINALE_CLOCK_FULL_SEC * 1000 - now : 0;
          reminders.push({
            key: `m|${no}`,
            text: `⚔️ Runde ${no}: Wer gewinnt ${r.n === 1 ? "das Match" : `die ${r.n} Matches`}?${full > 0 ? ` Volle Punkte noch ${mmss(full)}.` : ""}`,
          });
        });
        const hasPlace = ["place1", "place2", "place3"].some((k) => myKeys.has(`${k}:`));
        if (st.placesOpen && !hasPlace && mt.roundsDone >= 1) reminders.push({ key: "pl|last", text: "🏆 Letzte Gelegenheit für die Plätze 1–3 – zu, sobald Runde 2 fertig ist." });
      } else if (st.rounds.length) {
        // 🎰 Round the Pinball / ⏳ Best-Score
        const anyRoundTip = st.rounds.some((r) => myKeys.has(tipResultKey({ kind: "round_winner", match_id: r.match_id })));
        const hasPlace = ["place1", "place2", "place3"].some((k) => myKeys.has(`${k}:`));
        if (st.rounds.some((r) => r.open) && !anyRoundTip && !hasPlace) {
          reminders.push({ key: "start", text: "🎰 Tippe die Rundensieger und Plätze 1–3 – je früher, desto mehr Punkte." });
        }
        if (!st.bestScore && st.placesOpen && !hasPlace && st.total > 0 && st.current === tipLastTurn("place1", st.total)) {
          reminders.push({ key: "pl|last", text: "🏆 Letzte Gelegenheit für die Plätze 1–3 – danach sind sie zu." });
        }
      }
      const fin = st.finale;
      if (fin && !fin.finished) {
        const hasFinalPlace = fin.places.some((p) => myKeys.has(`${p.kind}:`));
        if (fin.places.some((p) => p.open) && !hasFinalPlace) reminders.push({ key: `fp|${fin.stageId}`, text: "🏆 Finale: Wer wird 1., 2. und 3.?" });
        for (const q of fin.questions) {
          if (!q.open || myKeys.has(tipResultKey({ kind: q.kind, ref: q.ref }))) continue;
          const full = q.clockAt != null ? q.clockAt + FINALE_CLOCK_FULL_SEC * 1000 - now : 0;
          reminders.push({
            key: `f|${q.ref}`,
            text: `🏆 Finale ${q.label}: ${q.players.map(nameOf).join(" vs ")} – wer gewinnt?${full > 0 ? ` Volle Punkte noch ${mmss(full)}.` : ""}`,
          });
        }
      }
      // ⏰ schon angezeigte Erinnerungen: Fragen, die nicht mehr offen sind (Runde vorbei, inzwischen getippt), weg –
      // ist keine mehr übrig, verschwindet die ganze Mitteilung (Nutzer 2026-12-19)
      const stillOpen = new Map(reminders.map((r) => [r.key, r]));
      setQueue((q) =>
        q.flatMap((n) => {
          if (n.kind !== "tipReminder" || !n.rem) return [n];
          const rest = n.rem.filter((r) => stillOpen.has(r.key)).map((r) => stillOpen.get(r.key)!);
          if (!rest.length) return [];
          return [{ ...n, rem: rest, text: rest.map((r) => r.text).join(" ") }];
        })
      );
      const newRem = reminders.filter((r) => !seen.has(`rem|${r.key}`));
      newRem.forEach((r) => seen.add(`rem|${r.key}`));
      if (newRem.length && !activeRef.current && on("tipReminder")) {
        out.push({
          key: `rem|${newRem.map((r) => r.key).join(",")}`,
          kind: "tipReminder",
          icon: "⏰",
          title: "Jetzt tippen!",
          text: newRem.map((r) => r.text).join(" "),
          tone: "border-violet-200 bg-gradient-to-r from-violet-50 to-fuchsia-50 text-violet-900",
          action: true,
          rem: newRem,
        });
      }

      // 🔮 Bilanz am Ende
      if (tipsAllDone(st, String(d.tournament?.status ?? "") === "finished") && !seen.has("end")) {
        const sum = tipSummaryOf(standings, me);
        if (sum) {
          seen.add("end");
          if (on("tipSummary")) {
            const line = `${sum.hits} von ${sum.tips} richtig · ${sum.points} Pkt – Platz ${sum.rank} von ${sum.of}`;
            out.push({
              key: "end",
              kind: "tipSummary",
              icon: "🔮",
              title: sum.rank === 1 && sum.points > 0 ? "Du bist das Orakel des Abends!" : "Dein Tippspiel",
              text: line,
              tone: "border-violet-300 bg-gradient-to-r from-violet-100 via-fuchsia-50 to-violet-100 text-violet-900",
            });
          }
        }
      }

      writeSeen(code, me, seen);
      if (out.length) setQueue((q) => [...q, ...out.filter((x) => !q.some((y) => y.key === x.key))]);
    },
    [code, meId]
  );

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/public/tips?code=${encodeURIComponent(code)}&t=${encodeURIComponent(token)}&_ts=${Date.now()}`, {
        cache: "no-store",
      });
      const j = (await r.json().catch(() => null)) as Resp | null;
      if (j) handle(j);
    } catch {
      /* nur Zusatz */
    }
  }, [code, token, handle]);

  // bei jeder Änderung am Turnier (kurz verzögert, damit mehrere Änderungen zusammen kommen)
  useEffect(() => {
    const id = window.setTimeout(() => void load(), 1500);
    return () => window.clearTimeout(id);
  }, [load, sig]);
  // 🏆 Finale läuft: Spiele/Flipperwahl stehen nicht in den Turnierdaten → alle 45 s (nur sichtbar)
  useEffect(() => {
    if (!finaleRunning || tFinished) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, FINALE_POLL_MS);
    return () => window.clearInterval(id);
  }, [finaleRunning, tFinished, load]);

  const x = queue[0];
  if (!x || paused) return null;
  const close = () => setQueue((q) => q.slice(1));
  return (
    <div className="fixed inset-x-3 top-[calc(env(safe-area-inset-top,0px)+12px)] z-[68] mx-auto max-w-md">
      <div className={"flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left shadow-xl " + x.tone}>
        <button type="button" onClick={close} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <span className="text-4xl leading-none">{x.icon}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-black">{x.title}</span>
            <span className="block text-sm">{x.text}</span>
            <span className="mt-0.5 block text-[10px] opacity-60">
              Antippen zum Schließen{queue.length > 1 ? ` · noch ${queue.length - 1} weitere` : ""}
            </span>
          </span>
        </button>
        {x.action ? (
          <button
            type="button"
            onClick={() => {
              close();
              onOpenTips();
            }}
            className="shrink-0 rounded-xl bg-violet-600 px-3 py-2 text-xs font-black text-white shadow"
          >
            🔮 Tippen
          </button>
        ) : null}
      </div>
    </div>
  );
}
