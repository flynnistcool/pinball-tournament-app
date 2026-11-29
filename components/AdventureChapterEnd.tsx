"use client";

// 🐉 Kapitel-Ende im Abenteuer (Nutzer 2026-11-29):
// - Endboss besiegt → Glückwunsch + Frage "🏁 Kapitel abschließen" oder "🗺️ noch umherlaufen" (einmal je Sitzung)
// - solange nicht abgeschlossen: Leiste mit "🏁 Kapitel abschließen"
// - nach dem Abschließen: 🏁 Abspann mit Bilanz (entdeckte Orte, verpasst, Siege, Gold, Erfahrung)

import { useEffect, useState } from "react";
// @ts-ignore -- @types/react-dom ist im Projekt nicht installiert (createPortal funktioniert trotzdem)
import { createPortal } from "react-dom";
import { advItem, chapterSummary, type AdvMapData, type AdvState } from "@/lib/adventure";

const askKey = (runId: string) => `pb_advBossAsk:${runId}`;

/** Glückwunsch-Fenster + Leiste "Kapitel abschließen" (nur zwischen Endboss-Sieg und Abschluss) */
export function BossBeatenPrompt({
  runId,
  heroName,
  bossName,
  busy,
  onFinish,
}: {
  runId: string;
  heroName: string;
  bossName: string;
  busy?: boolean;
  onFinish: () => void;
}) {
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    try {
      setAsk(window.sessionStorage.getItem(askKey(runId)) !== "1");
    } catch {
      setAsk(true);
    }
  }, [runId]);
  const later = () => {
    setAsk(false);
    try {
      window.sessionStorage.setItem(askKey(runId), "1");
    } catch {
      /* ignore */
    }
  };
  const finish = () => {
    if (!confirm("🏁 Kapitel jetzt abschließen?\n\nAlle Turniere des Abenteuers werden beendet – danach kann man auf der Karte nichts mehr machen. Dann kommt die Bilanz.")) return;
    later();
    onFinish();
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-amber-300 bg-gradient-to-br from-amber-50 via-white to-white px-3 py-2">
        <span className="min-w-0 flex-1 text-sm text-amber-900">
          🎉 <b>Endboss besiegt!</b> Du kannst dich noch in Ruhe umsehen – oder das Kapitel abschließen.
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={finish}
          className="rounded-xl bg-amber-500 px-3 py-2 text-sm font-bold text-white shadow hover:bg-amber-600 disabled:opacity-40"
        >
          🏁 Kapitel abschließen
        </button>
      </div>
      {ask
        ? createPortal(
            <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4" onClick={later}>
              <div
                className="w-full max-w-md space-y-3 rounded-2xl border-2 border-amber-300 bg-gradient-to-br from-amber-50 via-white to-white p-5 text-center shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="text-5xl">🎉</div>
                <div className="text-xl font-black text-amber-900">{bossName} ist besiegt!</div>
                <div className="text-sm text-neutral-700">
                  Herzlichen Glückwunsch, <b>{heroName}</b>! Der Endboss liegt am Boden.
                  <br />
                  Soll das Kapitel beendet werden – oder willst du noch etwas umherlaufen?
                </div>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={finish}
                    className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-white shadow hover:bg-amber-600 disabled:opacity-40"
                  >
                    🏁 Kapitel abschließen
                  </button>
                  <button
                    type="button"
                    onClick={later}
                    className="rounded-xl border bg-white px-4 py-2 text-sm font-semibold text-neutral-800 hover:bg-neutral-50"
                  >
                    🗺️ Noch etwas umherlaufen
                  </button>
                </div>
                <div className="text-[11px] text-neutral-500">Abschließen geht später jederzeit über die Leiste über der Karte.</div>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}

/** 🏁 Abspann mit Bilanz (nach dem Abschließen) */
export function ChapterSummaryCard({ map, state, heroName, mapName }: { map: AdvMapData; state: AdvState; heroName: string; mapName: string }) {
  const s = chapterSummary(map, state);
  const pct = s.total ? Math.round((s.visited / s.total) * 100) : 0;
  const list = (xs: { id: string; icon: string; name: string; boss: boolean }[]) =>
    xs.map((p) => (
      <span key={p.id} className="inline-flex items-center gap-1 rounded-full border bg-white px-2 py-0.5 text-xs">
        {p.icon} {p.name}
        {p.boss ? <span className="text-amber-700">👑</span> : null}
      </span>
    ));
  return (
    <div className="space-y-3 rounded-2xl border-2 border-amber-300 bg-gradient-to-br from-amber-50 via-white to-white p-4">
      <div className="text-center">
        <div className="text-3xl">🏁</div>
        <div className="text-lg font-black text-amber-900">Kapitel geschafft!</div>
        <div className="text-sm text-neutral-700">
          {heroName} hat {mapName} bezwungen.
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
        <div className="rounded-xl bg-white p-2 shadow-sm">
          <div className="text-lg font-bold tabular-nums">
            {s.visited} / {s.total}
          </div>
          <div className="text-xs text-neutral-500">🗺️ Orte entdeckt ({pct} %)</div>
        </div>
        <div className="rounded-xl bg-white p-2 shadow-sm">
          <div className="text-lg font-bold tabular-nums">{s.wins}</div>
          <div className="text-xs text-neutral-500">🏆 Siege</div>
        </div>
        <div className="rounded-xl bg-white p-2 shadow-sm">
          <div className="text-lg font-bold tabular-nums">{s.gold}</div>
          <div className="text-xs text-neutral-500">💰 Gold am Ende</div>
        </div>
        <div className="rounded-xl bg-white p-2 shadow-sm">
          <div className="text-lg font-bold tabular-nums">+{s.xp}</div>
          <div className="text-xs text-neutral-500">⭐ Erfahrung</div>
        </div>
      </div>
      {s.missed.length ? (
        <div className="space-y-1">
          <div className="text-sm font-semibold text-neutral-700">🌫️ Nicht entdeckt ({s.missed.length})</div>
          <div className="flex flex-wrap gap-1">{list(s.missed)}</div>
        </div>
      ) : (
        <div className="text-sm font-semibold text-emerald-700">🌟 Alle Orte entdeckt!</div>
      )}
      {s.unbeaten.length ? (
        <div className="space-y-1">
          <div className="text-sm font-semibold text-neutral-700">⚔️ Besucht, aber nicht bezwungen ({s.unbeaten.length})</div>
          <div className="flex flex-wrap gap-1">{list(s.unbeaten)}</div>
        </div>
      ) : null}
      {s.items.length ? (
        <div className="text-xs text-neutral-600">
          🎒 Gefunden:{" "}
          {s.items
            .map((k) => advItem(k))
            .filter(Boolean)
            .map((it) => `${it!.icon} ${it!.name}`)
            .join(" · ")}
        </div>
      ) : null}
      <div className="text-center text-[11px] text-neutral-500">Die Karte oben ist jetzt ganz aufgedeckt. Stufe und Fähigkeiten nimmt der Held ins nächste Abenteuer mit.</div>
    </div>
  );
}
