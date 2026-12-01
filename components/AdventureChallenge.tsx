"use client";

// 🎸 Herausforderung (Figur mit Angebot) + 📋 Anschlagbrett – im Abenteuer am aktuellen Ort (Schritt 12).

import { useState } from "react";
import { advItem, boardOffers, challengeModeText, challengeOpen, questTagPlaces, type AdvMapData, type AdvPlace, type AdvWorld } from "@/lib/adventure";
import { gearDef, heroSpellDef, potionDef } from "@/lib/adventureItems";

const KIND_TEXT = {
  score: "🎯 Score-Ziel: du spielst allein an einem passenden Flipper. Ziel = dein Ø an diesem Flipper + Aufschlag (bei zu wenigen Scores ein fester Wert) – die genaue Zahl siehst du nach dem Annehmen. Boni zählen hier nicht – nur dein echter Score.",
  task: "📋 Aufgabe: eine Timeplay-Aufgabe am Flipper in der Zeit schaffen.",
  duel: "⚔️ Duell gegen die Figur.",
};

export function ChallengeCard({
  place,
  world,
  disabled,
  onAccept,
}: {
  place: AdvPlace;
  world: AdvWorld;
  disabled?: boolean;
  onAccept: (bet: boolean) => void;
}) {
  const [bet, setBet] = useState(false);
  const c = place.challenge;
  if (!c) return null;
  const open = challengeOpen(place, world);
  const rewards = [
    c.rewardGold ? `💰 ${c.rewardGold}` : "",
    c.rewardItem ? `${gearDef(c.rewardItem)?.icon ?? potionDef(c.rewardItem)?.icon ?? advItem(c.rewardItem)?.icon ?? "🎁"} ${gearDef(c.rewardItem)?.name ?? potionDef(c.rewardItem)?.name ?? advItem(c.rewardItem)?.name ?? c.rewardItem}` : "",
    c.rewardSpell ? `📜 ${heroSpellDef(c.rewardSpell)?.icon} ${heroSpellDef(c.rewardSpell)?.name}` : "",
    c.reveal ? "🧭 ein Hinweis" : "",
  ].filter(Boolean);
  return (
    <div className="space-y-1.5 rounded-lg border border-fuchsia-200 bg-fuchsia-50 p-2">
      <div className="font-semibold text-fuchsia-900">
        {c.npcIcon} {c.npc}
      </div>
      {c.offer ? <div className="text-sm italic text-fuchsia-950">„{c.offer}“</div> : null}
      <div className="text-xs text-neutral-700">{KIND_TEXT[c.kind]}</div>
      <div className="text-[11px] text-neutral-500">
        {c.repeat === "once"
          ? "🔁 So oft versuchen, wie du willst – bis du es schaffst (Belohnung einmal)."
          : c.repeat === "visitOnce"
            ? "🔁 Ein Versuch pro Besuch – bis du es schaffst (Belohnung einmal)."
            : "🔁 Ein Versuch pro Besuch – Belohnung jedes Mal."}
      </div>
      {c.kind === "score" ? (
        <div className="text-xs font-semibold text-fuchsia-900">
          🎯 Ziel: dein Ø am ausgelosten Flipper + {c.scorePct} % · ohne Ø: {Math.round(c.fallbackScore).toLocaleString("de-DE")}
          {(c.fallbackByMachine ?? []).length
            ? ` (${(c.fallbackByMachine ?? []).map((x) => `${x.machine}: ${Math.round(x.score).toLocaleString("de-DE")}`).join(", ")})`
            : ""}
        </div>
      ) : null}
      <div className="text-xs font-semibold text-fuchsia-900">{challengeModeText(place)}</div>
      {rewards.length ? <div className="text-xs text-amber-800">Belohnung: {rewards.join(" · ")}</div> : null}
      {!open ? (
        <div className="text-xs font-semibold text-emerald-700">
          {world.challengesDone.includes(place.id) && c.repeat !== "visit"
            ? "✅ Schon geschafft."
            : "⏳ Bei diesem Besuch schon versucht – komm wieder (weggehen und zurückkommen)."}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {c.stake ? (
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={bet} onChange={(e) => setBet(e.target.checked)} disabled={world.gold < c.stake} />
              💰 {c.stake} Gold setzen (gewonnen: doppelt zurück, verloren: weg – kein ❤️)
            </label>
          ) : null}
          <button
            type="button"
            disabled={disabled}
            onClick={() => onAccept(bet && world.gold >= c.stake)}
            className="rounded-xl bg-fuchsia-600 px-3 py-2 text-sm font-bold text-white shadow disabled:opacity-40"
          >
            {c.npcIcon} Annehmen
          </button>
        </div>
      )}
    </div>
  );
}

export function QuestBoard({
  map,
  world,
  disabled,
  onQuest,
  locationTags,
}: {
  map: AdvMapData;
  world: AdvWorld;
  disabled?: boolean;
  onQuest: (target: string) => void;
  /** 🏷️ Tags der Flipper an der Location (nur machbare Aufträge) */
  locationTags?: string[];
}) {
  const offers = boardOffers(map, world, new Date(), locationTags);
  const q = world.quest;
  // 💡 Tipp: wo gibt es Flipper mit diesem Tag am ehesten? (nur Orte, die man schon kennt, sonst "weiter draußen")
  const tipFor = (tag: string | null | undefined) => {
    const ps = questTagPlaces(map, tag);
    if (!ps.length) return "💡 Solche Flipper kommen nur zufällig – an jedem Ort möglich.";
    const known = ps.filter((p) => world.visited.includes(p.id));
    const rest = ps.length - known.length;
    return `💡 Am ehesten ${known.length ? `in ${known.map((p) => p.name).join(", ")}` : ""}${known.length && rest ? " und " : ""}${
      rest ? `${rest === 1 ? "an einem Ort" : `an ${rest} Orten`}, die du noch nicht kennst` : ""
    } – sonst nur zufällig.`;
  };
  return (
    <div className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2">
      <div className="font-semibold text-amber-900">📋 Anschlagbrett</div>
      {q ? (
        <div className="space-y-1 rounded-lg bg-white p-2 text-sm">
          <div>
            Dein Auftrag: <b>{q.text}</b>{" "}
            <span className="tabular-nums text-amber-800">
              {q.have}/{q.need}
            </span>{" "}
            {q.done ? "✅" : ""}
          </div>
          <div className="text-xs text-neutral-500">
            Belohnung: 💰 {q.rewardGold} · ⭐ {q.rewardXp}
            {q.rewardEpic ? " · 🟣 epischer Gegenstand" : ""}
          </div>
          {q.kind === "winTag" && !q.done ? <div className="text-xs text-amber-800">{tipFor(q.tag)}</div> : null}
          <div className="flex gap-2">
            {q.done ? (
              <button type="button" disabled={disabled} onClick={() => onQuest("claim")} className="rounded-lg bg-emerald-600 px-2 py-1 text-xs font-bold text-white disabled:opacity-40">
                🎁 Belohnung abholen
              </button>
            ) : (
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  if (confirm("Auftrag wirklich aufgeben?")) onQuest("drop");
                }}
                className="rounded-lg bg-neutral-200 px-2 py-1 text-xs disabled:opacity-40"
              >
                aufgeben
              </button>
            )}
          </div>
        </div>
      ) : null}
      {!q || q.done ? (
        offers.length ? (
          offers.map((o) => (
            <div key={o.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">
                {o.text}{" "}
                <span className="text-xs text-neutral-500">
                  (💰 {o.rewardGold} · ⭐ {o.rewardXp}
                  {o.rewardEpic ? " · 🟣 episch" : ""})
                </span>
                {o.kind === "winTag" ? <span className="block text-[11px] text-amber-800">{tipFor(o.tag)}</span> : null}
              </span>
              <button
                type="button"
                disabled={disabled || (!!q && !q.done)}
                onClick={() => onQuest("take:" + o.id)}
                className="rounded-lg bg-amber-500 px-2 py-0.5 text-xs font-bold text-white disabled:opacity-40"
              >
                annehmen
              </button>
            </div>
          ))
        ) : (
          <div className="text-xs text-neutral-500">Für heute keine Aufträge mehr – morgen hängen neue.</div>
        )
      ) : (
        <div className="text-xs text-neutral-500">Erst den aktuellen Auftrag erfüllen.</div>
      )}
    </div>
  );
}
