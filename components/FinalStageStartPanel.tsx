"use client";
// 🔄 Finale „Jeder gegen jeden“ bzw. 👑 Super-Finale in 4er-Blöcken starten – Teil von FinalStartDialog
// Jeder gegen jeden: Aufteilung + Hin- und Rückrunde; Super-Finale in Blöcken: Ziel (Race to 4/5/7);
// ⚔️ K.-o.: Aufteilung (auch Top 8) + Best of 3/5/7 + Spiel um Platz 3 oder Verliererrunde (Doppel-K.-o.).
// → Vorschau der Felder (/api/final-stage/start preview) → starten.

import { useEffect, useState } from "react";
import { ADV_PRESETS, advPresetOf, defaultAdvantage, koSeedOrder, type Advantage } from "@/lib/finalStage";

type Split = "top4" | "top8" | "blocks4" | "half";
type FieldPreview = { field: string; players: { id: string; name: string; qual_rank: number }[] };
type Tie = { slots: number; candidates: { id: string; name: string }[] };
type Preview = { fields: FieldPreview[] | null; duel_count: number; tie: Tie | null; notes: string[] };

const SPLITS: { id: Split; label: string; hint: string }[] = [
  { id: "top4", label: "Nur die Besten", hint: "Top 4 spielen, der Rest schaut zu" },
  { id: "top8", label: "Top 8", hint: "die besten 8 spielen, der Rest schaut zu" },
  { id: "blocks4", label: "4er-Blöcke", hint: "A 1–4, B 5–8 … – alle spielen" },
  { id: "half", label: "Feld halbieren", hint: "obere Hälfte A, untere Hälfte B" },
];

export default function FinalStageStartPanel({
  code,
  onStarted,
  kind = "round_robin",
}: {
  code: string;
  onStarted: (j: { notes?: string[] }) => void | Promise<void>;
  /** 'race' = 👑 Super-Finale in 4er-Blöcken (Aufteilung fest, Ziel wählbar); 'knockout' = ⚔️ K.-o. 1 gegen 1 */
  kind?: "round_robin" | "race" | "knockout";
}) {
  const isRace = kind === "race";
  const isKo = kind === "knockout";
  const [bestOf, setBestOf] = useState<3 | 5 | 7>(3);
  const [thirdPlace, setThirdPlace] = useState(false);
  const [doubleElim, setDoubleElim] = useState(false);
  const [splitPick, setSplit] = useState<Split>("blocks4");
  const split: Split = isRace ? "blocks4" : splitPick;
  const [roundTrip, setRoundTrip] = useState(false);
  const [target, setTarget] = useState<4 | 5 | 7>(4);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // ⚖️ Vorteil aus der Vorrunde – Standard = bisheriges Verhalten des Formats
  const [adv, setAdv] = useState<Advantage>(() => defaultAdvantage(kind));
  useEffect(() => setAdv(defaultAdvantage(kind)), [kind]);

  // Vorschau neu laden bei jeder Änderung (Gleichstand-Auswahl fließt mit ein)
  useEffect(() => {
    let alive = true;
    setErr(null);
    (async () => {
      try {
        const r = await fetch("/api/final-stage/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, preview: true, kind, split, roundTrip, chosenIds: picked }),
        });
        const j = await r.json().catch(() => ({}));
        if (!alive) return;
        if (!r.ok || !j.ok) setErr(j.error ?? "Vorschau konnte nicht geladen werden");
        else setPreview({ fields: j.fields ?? null, duel_count: j.duel_count ?? 0, tie: j.tie ?? null, notes: j.notes ?? [] });
      } catch {
        if (alive) setErr("Vorschau konnte nicht geladen werden");
      }
    })();
    return () => {
      alive = false;
    };
  }, [code, kind, split, roundTrip, picked]);

  // Bei anderer Aufteilung kann sich die Grenze (und damit der Gleichstand) ändern
  useEffect(() => setPicked([]), [split]);

  const tie = preview?.tie ?? null;
  const ready = !!preview && (!tie || picked.length === tie.slots);

  function toggle(id: string) {
    if (!tie) return;
    setPicked((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      if (tie.slots === 1) return [id];
      return cur.length < tie.slots ? [...cur, id] : cur;
    });
  }

  async function start() {
    if (!ready || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/final-stage/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, kind, split, roundTrip, targetPoints: target, bestOf, thirdPlace: thirdPlace && !doubleElim, doubleElim, chosenIds: picked, advantage: adv }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) {
        setErr(j.error ?? "Finale konnte nicht gestartet werden");
        setBusy(false);
        return;
      }
      await onStarted(j);
    } catch {
      setErr("Finale konnte nicht gestartet werden");
      setBusy(false);
    }
  }

  const perPlayer = (n: number) => (n - 1) * (roundTrip ? 2 : 1);
  let placeFrom = 1;

  return (
    <div className="space-y-4">
      {isRace ? (
        <div className="rounded-xl bg-neutral-50 p-3 text-xs text-neutral-600">
          Jeder <b>4er-Block</b> spielt sein eigenes Super-Finale – alle gleichzeitig an verschiedenen Flippern. Ab dem
          2. Spiel wählt, wer die wenigsten Punkte hat. Startpunkte, 1. Flipper und Reihenfolge: siehe ⚖️ unten.
        </div>
      ) : isKo ? (
        <div className="rounded-xl bg-neutral-50 p-3 text-xs text-neutral-600">
          <b>1 gegen 1 im Turnierbaum</b> – wer ein Match verliert, ist raus. Setzliste nach Vorrunde (1 gegen 8, 4 gegen 5,
          2 gegen 7, 3 gegen 6), bei krummer Zahl bekommen die Besten ein Freilos. Ab dem 2. Spiel wählt der Verlierer des
          letzten Spiels den Flipper. Niemand darf im selben Match denselben Flipper zweimal wählen (der Gegner darf ihn
          aber nehmen). 1. Flipper, Reihenfolge und Vorsprung: siehe ⚖️ unten.
        </div>
      ) : (
        <div className="rounded-xl bg-neutral-50 p-3 text-xs text-neutral-600">
          Jeder spielt <b>1 gegen 1</b> gegen jeden in seinem Feld – niemand fliegt raus. Gleichstand → der
          Vorrunden-Platz entscheidet. Startbonus, Hinspiel-Flipper und Reihenfolge: siehe ⚖️ unten.
        </div>
      )}

      {isRace ? (
        <div>
          <div className="mb-1 text-sm font-semibold text-neutral-700">Ziel</div>
          <div className="grid grid-cols-3 gap-2">
            {([4, 5, 7] as const).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setTarget(n)}
                className={
                  "rounded-xl border px-2 py-2 text-sm font-bold " +
                  (target === n ? "border-amber-600 bg-amber-50 ring-1 ring-amber-600" : "bg-white")
                }
              >
                🏁 Race to {n}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {isKo ? (
        <div className="space-y-2">
          <div>
            <div className="mb-1 text-sm font-semibold text-neutral-700">Wie viele Spiele je Match?</div>
            <div className="grid grid-cols-3 gap-2">
              {([3, 5, 7] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setBestOf(n)}
                  className={
                    "rounded-xl border px-2 py-2 text-left " +
                    (bestOf === n ? "border-rose-600 bg-rose-50 ring-1 ring-rose-600" : "bg-white")
                  }
                >
                  <div className="text-sm font-bold">Best of {n}</div>
                  <div className="text-[11px] leading-tight text-neutral-500">wer zuerst {Math.floor(n / 2) + 1} Spiele gewinnt</div>
                </button>
              ))}
            </div>
          </div>
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={doubleElim} onChange={(e) => setDoubleElim(e.target.checked)} />
            <span>
              <b>mit Verliererrunde (Doppel-K.-o.)</b>{" "}
              <span className="text-neutral-500">
                – wer verliert, spielt in der Verliererrunde weiter, raus erst nach der 2. Niederlage. Großes Finale: der Sieger
                der Gewinner-Seite startet mit 1 Spiel Vorsprung. Die Verliererrunde spielt immer Best of 3.
              </span>
            </span>
          </label>
          {!doubleElim ? (
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={thirdPlace} onChange={(e) => setThirdPlace(e.target.checked)} />
              <span>
                <b>Spiel um Platz 3</b> <span className="text-neutral-500">– die Halbfinal-Verlierer spielen noch gegeneinander</span>
              </span>
            </label>
          ) : null}
        </div>
      ) : null}

      {!isRace ? (
      <div>
        <div className="mb-1 text-sm font-semibold text-neutral-700">Wie wird aufgeteilt?</div>
        <div className={"grid gap-2 " + (isKo ? "grid-cols-2" : "grid-cols-3")}>
          {SPLITS.filter((s) => isKo || s.id !== "top8").map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSplit(s.id)}
              className={
                "rounded-xl border px-2 py-2 text-left " +
                (split === s.id ? "border-sky-600 bg-sky-50 ring-1 ring-sky-600" : "bg-white")
              }
            >
              <div className="text-sm font-bold">{s.label}</div>
              <div className="text-[11px] leading-tight text-neutral-500">{s.hint}</div>
            </button>
          ))}
        </div>
      </div>

      ) : null}

      {!isRace && !isKo ? (
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" checked={roundTrip} onChange={(e) => setRoundTrip(e.target.checked)} />
        <span>
          <b>Hin- und Rückrunde</b>{" "}
          <span className="text-neutral-500">– im Rückspiel wählt der Verlierer des Hinspiels einen anderen Flipper, Bonus doppelt</span>
        </span>
      </label>
      ) : null}

      <AdvantagePicker kind={kind} adv={adv} onChange={setAdv} roundTrip={roundTrip} />

      <div className="rounded-xl bg-neutral-100 px-3 py-2 text-xs text-neutral-700">
        🚫 Im Finale wird immer <b>ohne Extraball</b> gespielt. · 🏆 Beim „Turnier beenden“ zählt die Finale-Tabelle als
        Endstand (Turnierpunkte danach).
      </div>

      {err ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</div> : null}
      {!preview && !err ? <div className="text-sm text-neutral-500">Felder werden ermittelt …</div> : null}

      {preview?.notes.map((n) => (
        <div key={n} className="rounded-xl bg-sky-50 p-2 text-xs text-sky-900">
          ⚖️ {n}
        </div>
      ))}

      {tie ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3">
          <div className="text-sm font-semibold text-amber-900">⚠️ Gleichstand an der Grenze zum A-Feld</div>
          <div className="mb-2 text-xs text-amber-800">
            {tie.slots === 1 ? "Ein Platz" : `${tie.slots} Plätze`} – Tipp: Stechen spielen. Wer kommt ins A-Feld?
          </div>
          <div className="flex flex-wrap gap-2">
            {tie.candidates.map((c) => {
              const on = picked.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => toggle(c.id)}
                  className={
                    "rounded-full border px-3 py-1 text-sm " +
                    (on ? "border-amber-600 bg-amber-500 font-semibold text-white" : "bg-white text-neutral-700")
                  }
                >
                  {on ? "✓ " : ""}
                  {c.name}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {preview?.fields ? (
        <div className="space-y-2">
          {preview.fields.map((f) => {
            const from = placeFrom;
            placeFrom += f.players.length;
            return (
              <div key={f.field} className="rounded-xl border bg-white p-2">
                <div className="mb-1 flex items-baseline justify-between">
                  <div className="text-sm font-black">
                    {isRace ? `Block ${f.field}` : `${f.field}-Feld`}{" "}
                    <span className="font-normal text-neutral-500">
                      · Plätze {from}–{from + f.players.length - 1}
                    </span>
                  </div>
                  <div className="text-[11px] text-neutral-500">
                    {isRace
                      ? `Race to ${target}`
                      : isKo
                      ? `K.-o.${doubleElim ? " mit Verliererrunde" : ""} · Best of ${bestOf}`
                      : `${perPlayer(f.players.length)} Duelle je Spieler${f.players.length % 2 === 1 ? " · je Runde setzt einer aus" : ""}`}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {f.players.map((p, i) => (
                    <span key={p.id} className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                      <span className="text-neutral-400">#{p.qual_rank}</span> {p.name}
                      {isRace && adv.start ? <b className="ml-1 text-amber-700">Start {Math.max(0, f.players.length - 1 - i)}</b> : null}
                    </span>
                  ))}
                </div>
                {isKo ? <KoFirstRound names={f.players.map((p) => p.name)} /> : null}
              </div>
            );
          })}
          <div className="text-[11px] text-neutral-500">
            {isRace || isKo ? "" : `Insgesamt ${preview.duel_count} Duelle. `}Wer nicht in einem Feld ist, behält seinen Vorrunden-Platz.
          </div>
        </div>
      ) : null}

      <button
        type="button"
        disabled={!ready || busy}
        onClick={start}
        className={
          "w-full rounded-xl px-3 py-3 font-bold text-white disabled:opacity-40 " +
          (isRace ? "bg-amber-600" : isKo ? "bg-rose-700" : "bg-sky-700")
        }
      >
        {isRace
          ? `👑 Super-Finale in 4er-Blöcken starten (Race to ${target})`
          : isKo
          ? `⚔️ K.-o.-Finale starten (Best of ${bestOf}${doubleElim ? ", mit Verliererrunde" : ""})`
          : "🔄 Finale „Jeder gegen jeden“ starten"}
      </button>
      {tie && !ready ? <div className="text-[11px] text-neutral-500">Erst beim Gleichstand auswählen.</div> : null}
    </div>
  );
}

/** ⚔️ Vorschau: Paarungen der ersten K.-o.-Runde (names in Vorrunden-Reihenfolge). */
function KoFirstRound({ names }: { names: string[] }) {
  let size = 2;
  while (size < names.length) size *= 2;
  const order = koSeedOrder(size);
  const pairs: string[] = [];
  for (let j = 0; j < size / 2; j++) {
    const p = names[order[2 * j] - 1];
    const q = names[order[2 * j + 1] - 1];
    pairs.push(p && q ? `${p} – ${q}` : `${p ?? q} (Freilos)`);
  }
  return <div className="mt-1 text-[11px] text-neutral-500">1. Runde: {pairs.join(" · ")}</div>;
}

/** ⚖️ Vorteil aus der Vorrunde: Voreinstellungen + Einzelschalter (Setzliste gilt immer). */
function AdvantagePicker({
  kind,
  adv,
  onChange,
  roundTrip,
}: {
  kind: "round_robin" | "race" | "knockout";
  adv: Advantage;
  onChange: (a: Advantage) => void;
  roundTrip: boolean;
}) {
  const preset = advPresetOf(adv);
  const set = (patch: Partial<Advantage>) => onChange({ ...adv, ...patch });
  const startLabel =
    kind === "race"
      ? "Startpunkte nach Vorrunden-Platz (4er-Block: 3 / 2 / 1 / 0)"
      : kind === "round_robin"
      ? "Startbonus nach Vorrunden-Platz"
      : "Vorsprung 1:0 für den besser Gesetzten";
  const half = (n: number) => (roundTrip ? n : n / 2).toLocaleString("de-DE");
  const toggle = (on: boolean, label: string, onLabel: string, offLabel: string, patch: (v: boolean) => Partial<Advantage>) => (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="text-neutral-700">{label}</span>
      <div className="flex gap-1">
        {[true, false].map((v) => (
          <button
            key={String(v)}
            type="button"
            onClick={() => set(patch(v))}
            className={
              "rounded-full border px-2.5 py-0.5 text-xs " +
              (on === v ? "border-violet-600 bg-violet-600 font-semibold text-white" : "bg-white text-neutral-600")
            }
          >
            {v ? onLabel : offLabel}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/50 p-3">
      <div className="text-sm font-semibold text-neutral-800">⚖️ Wie zählt die Vorrunde im Finale?</div>
      <div className="text-[11px] text-neutral-500">Die Setzliste (Beste gegen Schlechteste) gilt immer.</div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ADV_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => set(p.v)}
            className={
              "rounded-xl border px-2 py-1.5 text-sm font-bold " +
              (preset === p.id ? "border-violet-600 bg-violet-100 ring-1 ring-violet-600" : "bg-white")
            }
          >
            {p.label}
          </button>
        ))}
      </div>
      {!preset ? <div className="text-[11px] text-violet-700">eigene Mischung</div> : null}
      <div className="space-y-1.5 border-t border-violet-100 pt-2">
        {toggle(adv.choose, kind === "round_robin" ? "Flipper im Hinspiel" : "Flipper im 1. Spiel", "Bessere wählt", "🎲 ausgelost", (v) => ({ choose: v }))}
        {toggle(adv.order, kind === "race" ? "Reihenfolge" : "Wer spielt als Zweiter", kind === "race" ? "Bester zuletzt" : "der Bessere", "🎲 ausgelost", (v) => ({ order: v }))}
        {toggle(adv.start, startLabel, "ja", "nein", (v) => ({ start: v }))}
        {adv.start && kind === "round_robin" ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-neutral-700">Bonus je Platz</span>
            <div className="flex gap-1">
              {([0.25, 0.5, 0.75] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => set({ rrStep: st })}
                  className={
                    "rounded-full border px-2.5 py-0.5 text-xs " +
                    (adv.rrStep === st ? "border-violet-600 bg-violet-600 font-semibold text-white" : "bg-white text-neutral-600")
                  }
                >
                  {st === 0.25 ? "leicht" : st === 0.5 ? "normal" : "stark"} {half(st)}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {adv.start && kind === "knockout" ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-neutral-700">Vorsprung gilt</span>
            <div className="flex gap-1">
              {(["all", "r1"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => set({ koLead: k })}
                  className={
                    "rounded-full border px-2.5 py-0.5 text-xs " +
                    (adv.koLead === k ? "border-violet-600 bg-violet-600 font-semibold text-white" : "bg-white text-neutral-600")
                  }
                >
                  {k === "all" ? "in jeder Serie" : "nur in Runde 1"}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
