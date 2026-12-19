"use client";

// 📱 Begrüßungskarte beim Turnierstart (Nutzer 2026-12-18): einmal je Turnier, sobald das Handy geöffnet wird und
// das Turnier läuft – bleibt bis „Los geht's!“. Rückkehrer sehen stattdessen „👋 Willkommen zurück“ (+20 XP).
// Zeilen nur, wenn zutreffend. Keine Ticker-Meldung, keine XP. Daten: /api/public/me/welcome (lib/welcomeCardServer.ts),
// 😈 Erzfeind aus den geteilten Duell-Daten (/api/public/rivalry). An/Aus: 🔔 Meldungen & Sounds → Handy.

import { useEffect, useState } from "react";
import { notifSetting } from "@/lib/notifications";
import { useNotificationSettings } from "@/components/useNotificationSettings";
import { useRivalryDataShared } from "@/components/RivalryBadge";
import { xpRank } from "@/lib/xpRanks";
import XpRankRing from "@/components/XpRankRing";
import { eloNextMark, type WelcomeCard } from "@/lib/welcomeCard";

const fmt = (n: number) => Number(n ?? 0).toLocaleString("de-DE");
const storeKey = (code: string, me: string) => `pb-welcome:${code}:${me}`;
const dateDe = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("de-DE", { day: "numeric", month: "numeric" }) : "";
};

type Data = {
  tournament?: { status?: string | null } | null;
  players?: { id: string; name?: string | null; profile_id?: string | null }[];
  profiles?: { id?: string; icon?: string | null; color?: string | null }[];
  tips_enabled?: boolean | null;
  xp_rank_theme?: string | null;
};

export default function PhoneWelcomeCard({ code, token, data, meId }: { code: string; token: string; data: Data; meId: string }) {
  const settings = useNotificationSettings();
  const cardOn = notifSetting(settings, "welcomeCard", "phone").enabled;
  const backOn = notifSetting(settings, "welcomeBack", "phone").enabled;
  const running = String(data?.tournament?.status ?? "") !== "finished";

  const [seen, setSeen] = useState<boolean>(true);
  const [card, setCard] = useState<WelcomeCard | null>(null);

  useEffect(() => {
    try {
      setSeen(window.localStorage.getItem(storeKey(code, meId)) === "1");
    } catch {
      setSeen(false);
    }
  }, [code, meId]);

  const want = running && !seen && (cardOn || backOn);
  useEffect(() => {
    if (!want || card) return;
    let alive = true;
    fetch(`/api/public/me/welcome?code=${encodeURIComponent(code)}&t=${encodeURIComponent(token)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!alive || !j?.ok) return;
        if (j.card) setCard(j.card as WelcomeCard);
        else close(); // keine Karte für dieses Turnier (z. B. Bot) → nicht noch einmal fragen
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want, code, token]);

  const rivalry = useRivalryDataShared(code, want && !!card);

  function close() {
    setSeen(true);
    try {
      window.localStorage.setItem(storeKey(code, meId), "1");
    } catch {
      /* privat-Modus */
    }
  }

  if (!want || !card) return null;
  const returner = card.returner && backOn ? card.returner : null;
  if (!returner && !cardOn) return null;

  // 😈 Erzfeind(e) heute da
  const nameOf = (id: string) => data.players?.find((p) => String(p.id) === id)?.name ?? "?";
  const nemeses: { name: string; me: number; them: number }[] = [];
  for (const st of Object.values(rivalry.pairs ?? {})) {
    if (st.x === meId && st.yIsXsNemesis) nemeses.push({ name: nameOf(st.y), me: st.xWins, them: st.yWins });
    if (st.y === meId && st.xIsYsNemesis) nemeses.push({ name: nameOf(st.x), me: st.yWins, them: st.xWins });
  }

  const theme = data.xp_rank_theme !== undefined ? data.xp_rank_theme : card.theme;
  const rank = card.xp != null ? xpRank(card.xp, theme) : null;
  const nextRank = rank && rank.next != null ? xpRank(rank.next, theme) : null;
  const tipsOn = data.tips_enabled === true;

  const lines: { icon: string; text: React.ReactNode }[] = [];
  if (card.jubilee) lines.push({ icon: "🎉", text: <>Heute spielst du dein <b>{card.jubilee}. Turnier</b> – Jubiläum!</> });
  if (!returner) {
    if (card.firstHere) lines.push({ icon: "🎉", text: "Dein erstes Turnier hier – viel Spaß!" });
    else if (card.streak >= 2) lines.push({ icon: "🔥", text: <><b>{card.streak}. Turnier in Folge</b> – stark!</> });
  }
  if (card.last)
    lines.push({
      icon: "🏁",
      text: (
        <>
          Letztes Mal{card.last.at ? ` (${dateDe(card.last.at)})` : ""}:{" "}
          {card.last.place ? <b>Platz {card.last.place} von {card.last.of}</b> : <b>dabei</b>}
          {card.last.highlight ? <> · {card.last.highlight}</> : null}
        </>
      ),
    });
  if (card.eloField) {
    // kurz (Nutzer 2026-12-18): „Mit deiner Elo von 1597 bist du heute auf Platz 2 gesetzt.“
    const ef = card.eloField;
    const near = eloNextMark(ef.elo); // „– nur noch 12 bis zur 1600!“
    lines.push({
      icon: "📈",
      text: (
        <>
          {ef.elo != null ? <>Mit deiner Elo von <b>{ef.elo}</b> bist du heute</> : <>Nach Elo bist du heute</>} auf <b>Platz {ef.rank}</b> gesetzt
          {ef.rank === 1 ? " – der Favorit!" : near ? "" : "."}
          {near ? (
            <>
              {ef.rank === 1 ? " Und" : " –"} nur noch <b>{near.gap} Elo</b> bis zur <b>{near.mark}</b>!
            </>
          ) : null}
        </>
      ),
    });
  }
  if (card.recordHunt)
    lines.push({
      icon: "🏆",
      text:
        card.recordHunt.kind === "holder" ? (
          <>
            Auf <b>{card.recordHunt.machines.join(" und ")}</b> hältst du den Allzeit-Highscore – verteidige ihn!
          </>
        ) : (
          <>
            <b>{card.recordHunt.machine}</b>:{" "}
            {Number(card.recordHunt.mine) > 0 ? (
              <>
                Dein persönlicher Highscore ist <b>{fmt(card.recordHunt.mine)}</b> – dir fehlen
              </>
            ) : (
              <>Dir fehlen</>
            )}{" "}
            nur noch <b>{fmt(card.recordHunt.gap)}</b> bis zum Allzeit-Highscore.
          </>
        ),
    });
  if (card.newMachines.length)
    lines.push({ icon: "🌟", text: <>Neu für dich heute: <b>{card.newMachines.join(", ")}</b></> });
  if (card.favorite)
    lines.push({
      icon: "❤️",
      text: (
        <>
          Dein Lieblingsflipper heute: <b>{card.favorite.name}</b>{" "}
          <span className="text-neutral-500">(Ø Platz {String(card.favorite.avgPlace).replace(".", ",")} bei {card.favorite.plays} Spielen)</span>
        </>
      ),
    });
  for (const n of nemeses.slice(0, 2))
    lines.push({ icon: "😈", text: <>Dein Erzfeind <b>{n.name}</b> ist da – Bilanz {n.me}:{n.them}. Heute drehst du das!</> });
  if (tipsOn)
    lines.push({
      icon: "🔮",
      text: card.tips ? (
        <>Letztes Mal <b>{card.tips.hits} von {card.tips.decided}</b> Tipps richtig – heute wieder tippen?</>
      ) : (
        <>Probier heute das <b>Tippspiel</b> – jeder Treffer bringt XP!</>
      ),
    });

  // 🙂 eigenes Spieler-Symbol mit ⭐ Rang-Stern – zwischen „Hallo“ und Namen
  const mePl = data.players?.find((p) => String(p.id) === String(meId));
  const mePr = mePl?.profile_id ? data.profiles?.find((x) => String(x.id) === String(mePl.profile_id)) : undefined;
  const meIcon = (mePr?.icon ?? "").trim();
  const meInitials = card.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";
  const meAvatar = (
    <XpRankRing playerId={meId} code={code} badge="sm">
      <span
        className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-xl ring-2 ring-white ${mePr?.color ? "" : "bg-neutral-200"}`}
        style={mePr?.color ? { background: mePr.color } : undefined}
      >
        {meIcon || <span className="text-xs font-bold text-neutral-600">{meInitials}</span>}
      </span>
    </XpRankRing>
  );

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-3 sm:items-center" onClick={close}>
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {returner ? (
          <>
            <div className="text-3xl">👋</div>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xl font-black"><span>Willkommen zurück,</span>{meAvatar}<span>{card.name}!</span></div>
            <div className="mt-1 text-sm text-neutral-700">
              Nach <b>{returner.days} Tagen</b> wieder dabei – seit deinem letzten Besuch wurden <b>{returner.missed} Turniere</b> ohne dich gespielt.
            </div>
            <div className="mt-2 inline-block rounded-full bg-amber-100 px-3 py-1 text-sm font-bold text-amber-800">⭐ +{returner.xp} XP</div>
          </>
        ) : (
          <>
            <div className="text-3xl">👋</div>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xl font-black"><span>Hallo</span>{meAvatar}<span>{card.name}!</span></div>
            <div className="mt-1 text-sm text-neutral-700">Schön, dass du heute dabei bist.</div>
          </>
        )}

        {lines.length ? (
          <div className="mt-3 space-y-1.5 text-sm">
            {lines.map((l, i) => (
              <div key={i} className="flex gap-2">
                <span className="w-5 shrink-0 text-center">{l.icon}</span>
                <span>{l.text}</span>
              </div>
            ))}
          </div>
        ) : null}

        {card.lastBoard ? (
          <div className="mt-3 rounded-2xl bg-neutral-50 p-2">
            <div className="mb-1 text-xs font-semibold text-neutral-500">📋 Letztes Mal – wer heute wieder da ist</div>
            <div className="space-y-0.5 text-sm">
              {card.lastBoard.rows.slice(0, 8).map((r, i) => (
                <div key={i} className={`flex gap-2 ${r.me ? "font-black" : ""}`}>
                  <span className="w-7 text-right tabular-nums text-neutral-500">{r.place}.</span>
                  <span>{r.name}</span>
                </div>
              ))}
              {card.lastBoard.rows.length > 8 ? <div className="pl-9 text-xs text-neutral-400">+ {card.lastBoard.rows.length - 8} weitere</div> : null}
            </div>
            <div className="mt-1 text-sm font-semibold">{card.lastBoard.line}</div>
          </div>
        ) : null}

        {rank ? (
          <div className="mt-3 rounded-2xl border p-2">
            <div className="flex items-baseline justify-between text-sm">
              <span>
                🎖️ <b>{rank.label}</b>
              </span>
              <span className="text-xs text-neutral-500">⭐ {fmt(card.xp as number)} XP</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-neutral-200">
              <div className="h-full rounded-full bg-amber-400" style={{ width: `${Math.round(rank.progress * 100)}%` }} />
            </div>
            {nextRank ? (
              <div className="mt-1 text-xs text-neutral-600">
                noch <b>{fmt((rank.next as number) - (card.xp as number))} XP</b> bis {nextRank.label}
              </div>
            ) : null}
          </div>
        ) : null}

        {card.sternAsk ? <SternNameAsk code={code} token={token} /> : null}

        {/* 📲 Profil noch mit keinem App-Login verknüpft → nur Hinweis; registrieren über die feste Leiste unten */}
        {card.appInvite ? <AppInvite /> : null}

        <button type="button" className="mt-4 w-full rounded-2xl bg-neutral-900 py-3 text-base font-bold text-white" onClick={close}>
          Los geht&apos;s! 🕹️
        </button>
      </div>
    </div>
  );
}

/** ⭐ Stern-Namen eintragen (nur wenn die Location Stern-Flipper hat und noch keiner hinterlegt ist).
 *  Speichern: /api/public/me/stern-name – danach ordnet der Stern-Abgleich die Scores zu (auch schon gespielte). */
function SternNameAsk({ code, token }: { code: string; token: string }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  async function save() {
    const name = value.trim();
    if (name.length < 2 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/public/me/stern-name", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, t: token, sternUsername: name }),
      });
      const j = await r.json().catch(() => null);
      if (j?.ok) setSaved(String(j.sternUsername ?? name));
      else setError(String(j?.error ?? `Fehler ${r.status}`));
    } catch {
      setError("Keine Verbindung – bitte noch einmal versuchen.");
    } finally {
      setBusy(false);
    }
  }

  if (saved)
    return (
      <div className="mt-3 rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-800 ring-1 ring-emerald-200">
        ✅ Stern-Name <b>{saved}</b> gespeichert – deine Scores von den Stern-Flippern werden jetzt automatisch übernommen, du musst sie nur noch bestätigen.
      </div>
    );

  return (
    <div className="mt-3 rounded-2xl bg-sky-50 p-3 ring-1 ring-sky-200">
      <div className="text-sm font-bold">⭐ Hast du ein Stern Insider Connected-Konto?</div>
      <div className="mt-0.5 text-xs text-neutral-600">
        Dann schreib deinen Stern-Namen hier rein. Deine Scores werden dann für das Turnier automatisch übernommen – du musst sie nur noch bestätigen.
      </div>
      <div className="mt-2 flex gap-2">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void save();
          }}
          placeholder="Stern-Name"
          maxLength={60}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-base"
        />
        <button
          type="button"
          disabled={busy || value.trim().length < 2}
          onClick={() => void save()}
          className="shrink-0 rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-40"
        >
          {busy ? "…" : "Speichern"}
        </button>
      </div>
      {error ? <div className="mt-1 text-xs font-semibold text-red-600">{error}</div> : null}
      <div className="mt-1 text-[11px] text-neutral-400">Kein Konto? Einfach leer lassen.</div>
    </div>
  );
}

/** 📲 Hinweis aufs App-Konto – ohne Knöpfe; registriert wird über die feste Leiste unten (components/PhoneAppInviteBar) */
function AppInvite() {
  return (
    <div className="mt-3 rounded-2xl bg-violet-50 p-3 text-xs text-neutral-700 ring-1 ring-violet-200">
      <div className="text-sm font-bold text-neutral-900">📲 Noch kein App-Konto?</div>
      Registriere dich in einer freien Minute im Turnier – den Link findest du ganz unten auf der Seite. Jetzt aber volle
      Konzentration auf deine erste Kugel!
    </div>
  );
}
