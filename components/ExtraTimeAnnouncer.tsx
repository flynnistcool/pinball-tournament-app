"use client";

// 🔊 Sprachansagen für die ⏱️ Nachspielzeit nach Reparaturen (Round the Pinball, nur am Admin-Gerät).
// Wie beim normalen Timer – aber immer MIT Namen (es können mehrere Nachspielzeiten gleichzeitig laufen):
// - Start:            "Nachspielzeit für Max an Godzilla: eine Minute dreißig."  (mehrere zugleich: "für Max und Tom")
// - noch 1 Minute:    "Max, noch eine Minute."            (nur bei Nachspielzeit > 90 s)
// - noch 10 Sekunden: "Max, noch zehn Sekunden." + 5 … 1 (Runterzählen nur, wenn keine andere gleichzeitig endet)
// - Ende:             "Max, Nachspielzeit vorbei – bitte Score eintragen."
// Schalter wie beim Timer (Ton-Einstellungen): Start = getReady, 1 Minute = oneMinute, Countdown = countdown, Ende = timesUp.
// Zeichnet nichts.

import { useEffect, useRef } from "react";
import { extraWindows, normalizeRepairs, type ExtraWindow } from "@/lib/rotationRepairs";

type Lang = "en" | "de";
type Announce = { getReady?: boolean; oneMinute?: boolean; countdown?: boolean; timesUp?: boolean };

// über Neu-Einhängen hinweg (Fenster ↔ Spalte): jede Ansage nur einmal
const said = new Set<string>();

function durText(ms: number, lang: Lang): string {
  const s = Math.max(1, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (lang === "de") {
    const mt = m ? (m === 1 ? "eine Minute" : `${m} Minuten`) : "";
    const st = r ? (m ? `${r}` : r === 1 ? "eine Sekunde" : `${r} Sekunden`) : "";
    return [mt, st].filter(Boolean).join(" ");
  }
  const mt = m ? (m === 1 ? "one minute" : `${m} minutes`) : "";
  const st = r ? `${r} seconds` : "";
  return [mt, st].filter(Boolean).join(" ");
}

function joinNames(names: string[], lang: Lang): string {
  if (names.length <= 1) return names[0] ?? "";
  const and = lang === "de" ? " und " : " and ";
  return names.slice(0, -1).join(", ") + and + names[names.length - 1];
}

export default function ExtraTimeAnnouncer({
  raw,
  serverNow,
  players,
  speak,
  getSettings,
}: {
  raw: unknown;
  serverNow?: number | null;
  players: { id: string; name: string | null }[];
  speak: (text: string) => void;
  /** aktuelle Ton-Einstellungen (Schalter + Sprache) */
  getSettings: () => { announce: Announce; lang: Lang };
}) {
  const offsetRef = useRef(0);
  useEffect(() => {
    if (Number.isFinite(Number(serverNow))) offsetRef.current = Number(serverNow) - Date.now();
  }, [serverNow]);
  const dataRef = useRef({ raw, players, speak, getSettings });
  const lastPauseRef = useRef<number | null>(null);
  dataRef.current = { raw, players, speak, getSettings };

  const hasWindows = extraWindows(normalizeRepairs(raw), Date.now() + offsetRef.current, 10_000).length > 0;

  useEffect(() => {
    if (!hasWindows) return;
    const tick = () => {
      const { raw: r, players: ps, speak: say, getSettings: gs } = dataRef.current;
      const { announce, lang } = gs();
      const now = Date.now() + offsetRef.current;
      const nameOf = (id: string) => ps.find((p) => String(p.id) === String(id))?.name ?? "?";
      const rep = normalizeRepairs(r);
      const ws: ExtraWindow[] = extraWindows(rep, now, 10_000);
      const once = (k: string) => {
        if (said.has(k)) return false;
        said.add(k);
        return true;
      };

      // ⏸ Pause / ▶ weiter (für alle)
      const pAt = rep.extraPausedAt;
      if (pAt != null) {
        if (once(`pause|${pAt}`) && lastPauseRef.current !== pAt) {
          lastPauseRef.current = pAt;
          say(lang === "de" ? "Nachspielzeit angehalten." : "Extra time paused.");
        }
        lastPauseRef.current = pAt;
        return;
      }
      if (lastPauseRef.current != null) {
        const was = lastPauseRef.current;
        lastPauseRef.current = null;
        if (once(`resume|${was}`)) {
          say(lang === "de" ? "Nachspielzeit läuft weiter." : "Extra time continues.");
          return;
        }
      }

      // ▶ Start (gleichzeitig beginnende zusammen ansagen)
      // 2,5 s später, damit "Time's up" des Timers (nahtloser Übergang) nicht abgeschnitten wird
      const starting = ws.filter((w) => !w.done && now >= w.startAt + 2500 && now < w.startAt + 8000 && once(`${w.key}|start`));
      if (starting.length && announce.getReady !== false) {
        if (starting.length === 1) {
          const w = starting[0];
          const where = w.machineName ? (lang === "de" ? ` an ${w.machineName}` : ` on ${w.machineName}`) : "";
          say(lang === "de" ? `Nachspielzeit für ${nameOf(w.playerId)}${where}: ${durText(w.ms, lang)}.` : `Extra time for ${nameOf(w.playerId)}${where}: ${durText(w.ms, lang)}.`);
        } else {
          const names = joinNames(starting.map((w) => nameOf(w.playerId)), lang);
          say(lang === "de" ? `Nachspielzeit für ${names}.` : `Extra time for ${names}.`);
        }
        return;
      }

      for (const w of ws) {
        if (now < w.startAt || w.done) continue; // ✅ Spieler hat selbst beendet → keine Ansagen mehr
        const left = w.endsAt - now;
        const name = nameOf(w.playerId);
        // ⏰ Ende
        if (left <= 0) {
          if (left > -5000 && once(`${w.key}|end`) && announce.timesUp !== false) {
            say(lang === "de" ? `${name}, Nachspielzeit vorbei – bitte Score eintragen.` : `${name}, extra time is over – please enter your score.`);
            return;
          }
          continue;
        }
        // 🔴 noch 1 Minute (nur bei längerer Nachspielzeit)
        if (w.ms > 90_000 && left <= 60_000 && left > 50_000 && once(`${w.key}|1min`)) {
          if (announce.oneMinute !== false) {
            say(lang === "de" ? `${name}, noch eine Minute.` : `${name}, one minute left.`);
            return;
          }
        }
        // 🔊 noch 10 Sekunden + 5 … 1 (Runterzählen nur, wenn keine andere gleichzeitig endet)
        if (left <= 10_000 && left > 7_000 && once(`${w.key}|10s`)) {
          if (announce.countdown !== false) {
            say(lang === "de" ? `${name}, noch zehn Sekunden.` : `${name}, ten seconds left.`);
            return;
          }
        }
        const alone = !ws.some((o) => o !== w && now >= o.startAt && Math.abs(o.endsAt - w.endsAt) < 12_000);
        const sec = Math.ceil(left / 1000);
        if (alone && sec >= 1 && sec <= 5 && once(`${w.key}|cd${sec}`) && announce.countdown !== false) {
          say(String(sec));
          return;
        }
      }
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [hasWindows]);

  return null;
}
