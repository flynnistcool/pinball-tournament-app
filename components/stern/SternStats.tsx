"use client";

// ⭐ Stern → Unter-Reiter „Meine Statistiken“ (nur Admins)
// Profil, XP, Serien, Abzeichen, seltenste Erfolge, nächste Ziele und je Spiel: Bestwert, Durchschnitt,
// letzter Score, Rang weltweit, Achievements und Bestwerte je Ausführung. Daten aus Supabase;
// „Aktualisieren“ gleicht in Etappen mit Stern ab (Übersicht höchstens stündlich).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui";
import type { Badge, MyStats, TitleScoreStats } from "@/lib/stern/stats";
import type { EditionBest, HighlightLevel, TrophyGame, TrophyHighlights, TrophyProfile } from "@/lib/stern/trophy";
import { fmtDate, fmtDateTime, fmtNum, fmtPercent, RarityTag, Segmented } from "./format";
import SternTrophyDetail from "./SternTrophyDetail";

type StatsResponse =
  | {
      ok: true;
      stats: MyStats | null;
      trophies: { profile: TrophyProfile; games: TrophyGame[]; editionBests: EditionBest[]; fetchedAt: string } | null;
      highlights: TrophyHighlights | null;
      job: { done: number; total: number } | null;
    }
  | { ok: false; error: string; tablesMissing?: boolean };

export type StatsGame = {
  id: string;
  name: string;
  wideLogo?: string | null;
  squareLogo?: string | null;
  gradientStart?: string | null;
  gradientStop?: string | null;
  machineCount: number;
  homeEditions: string[];
  stats?: TitleScoreStats | null;
  statsError?: string;
  trophy?: { earned: number | null; total: number | null; xp: number | null };
  editions?: EditionBest[];
};

const AUTO_SYNC_AFTER_MS = 60 * 60 * 1000;
const share = (g: StatsGame) => (g.trophy?.total ? (g.trophy.earned || 0) / g.trophy.total : -1);
const SORTS: Record<string, { label: string; fn: (a: StatsGame, b: StatsGame) => number }> = {
  best: { label: "Bester Score", fn: (a, b) => (b.stats?.max_score ?? -1) - (a.stats?.max_score ?? -1) },
  recent: { label: "Zuletzt gespielt", fn: (a, b) => Date.parse(b.stats?.most_recent_date || "1970") - Date.parse(a.stats?.most_recent_date || "1970") },
  achievements: { label: "Achievements (%)", fn: (a, b) => share(b) - share(a) },
  xp: { label: "XP", fn: (a, b) => (b.trophy?.xp ?? -1) - (a.trophy?.xp ?? -1) },
  rank: { label: "Rang", fn: (a, b) => (b.stats?.score_percentile ?? -1) - (a.stats?.score_percentile ?? -1) },
  name: { label: "Name", fn: (a, b) => a.name.localeCompare(b.name, "de") },
};

/** Score-Statistik (je Titel) und Trophy Room (je Titel) zu einer Liste zusammenführen */
function mergeGames(stats: MyStats | null, trophies: { games: TrophyGame[]; editionBests: EditionBest[] } | null): StatsGame[] {
  const map = new Map<string, StatsGame>();
  for (const t of stats?.titles || []) {
    map.set(t.id, { ...t, statsError: t.error });
  }
  for (const g of trophies?.games || []) {
    const e = map.get(g.titleId) || { id: g.titleId, name: g.name, machineCount: 0, homeEditions: [] };
    e.wideLogo = e.wideLogo || g.logo;
    e.trophy = { earned: g.earned, total: g.total, xp: g.xp };
    map.set(g.titleId, e);
  }
  for (const b of trophies?.editionBests || []) {
    const e = map.get(b.titleId) || { id: b.titleId, name: b.name, machineCount: 0, homeEditions: [] };
    e.wideLogo = e.wideLogo || b.info?.wideLogo;
    e.squareLogo = e.squareLogo || b.info?.squareLogo;
    e.gradientStart = e.gradientStart || b.info?.gradientStart;
    e.gradientStop = e.gradientStop || b.info?.gradientStop;
    e.editions = [...(e.editions || []), b].sort((x, y) => (y.score ?? 0) - (x.score ?? 0));
    map.set(b.titleId, e);
  }
  return [...map.values()];
}

function GameCard({ game, onOpen }: { game: StatsGame; onOpen: (g: StatsGame) => void }) {
  const { stats, trophy } = game;
  const isRecord = stats && stats.most_recent_score !== null && stats.most_recent_score === stats.max_score;
  const percent = trophy?.total ? Math.round(((trophy.earned || 0) / trophy.total) * 100) : 0;
  const logo = game.wideLogo || game.squareLogo;
  return (
    <article
      className={"overflow-hidden rounded-2xl border bg-white shadow-sm " + (trophy ? "cursor-pointer transition hover:shadow-md" : "")}
      onClick={trophy ? () => onOpen(game) : undefined}
    >
      <header
        className="flex min-h-[72px] items-center gap-3 px-4 py-3 text-white"
        style={{ background: `linear-gradient(135deg, ${game.gradientStart || "#333"}, ${game.gradientStop || "#111"})` }}
      >
        {logo ? <img src={logo} alt={game.name} className="h-10 max-w-[60%] object-contain" /> : <h3 className="text-lg font-semibold">{game.name}</h3>}
        <div className="flex-1" />
        {stats?.score_percentile !== null && stats?.score_percentile !== undefined ? (
          <div className="text-right leading-tight" title={`Besser als ${stats.score_percentile} % aller Spieler`}>
            <div className="text-sm font-bold">Top {Math.max(1, 100 - stats.score_percentile)} %</div>
            <div className="text-[11px] opacity-80">weltweit</div>
          </div>
        ) : null}
      </header>
      <div className="space-y-3 p-4 text-sm">
        {stats ? (
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
            <div className="col-span-2">
              <dt className="text-xs text-neutral-500">Bester Score</dt>
              <dd className="text-xl font-bold tabular-nums">{fmtNum(stats.max_score)}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-500">Durchschnitt</dt>
              <dd className="tabular-nums">{fmtNum(stats.avg_score)}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-500">Letzter Score</dt>
              <dd className="tabular-nums">
                {fmtNum(stats.most_recent_score)}
                {isRecord ? <span className="ml-1 rounded bg-amber-400 px-1 text-[11px] font-bold text-amber-950">Rekord!</span> : null}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-neutral-500">Zuletzt gespielt</dt>
              <dd>{fmtDate(stats.most_recent_date)}</dd>
            </div>
          </dl>
        ) : (
          <p className="text-neutral-500">{game.statsError || "Keine Score-Statistik vorhanden."}</p>
        )}

        {trophy ? (
          <div className="border-t pt-3">
            <div className="flex items-center justify-between">
              <span>
                <strong>
                  {fmtNum(trophy.earned)} / {fmtNum(trophy.total)}
                </strong>{" "}
                Achievements
              </span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold">{fmtNum(trophy.xp)} XP</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-neutral-100">
              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${percent}%` }} />
            </div>
            <div className="mt-1 text-xs text-sky-700">Alle Achievements ansehen →</div>
          </div>
        ) : null}

        {game.editions?.length ? (
          <div className="border-t pt-3">
            <div className="mb-1 text-xs font-semibold text-neutral-500">Bestwerte je Ausführung</div>
            <table className="w-full text-xs">
              <tbody>
                {game.editions.map((e) => {
                  const home = game.homeEditions.includes(e.edition || "");
                  return (
                    <tr key={`${e.edition}-${e.date}`} className="align-top">
                      <td className="py-0.5 pr-2 font-medium">{e.edition}</td>
                      <td className="py-0.5 pr-2 text-right tabular-nums">{fmtNum(e.score)}</td>
                      <td className="py-0.5 pr-2 text-neutral-500">{e.rank}</td>
                      <td className="py-0.5 pr-2 text-neutral-500">{fmtDate(e.date)}</td>
                      <td className="py-0.5">
                        <span
                          className={"rounded px-1 " + (home ? "bg-emerald-50 text-emerald-700" : "bg-sky-50 text-sky-700")}
                          title={home ? "Du hast diese Ausführung zu Hause – wahrscheinlich dort gespielt (Stern liefert keinen Ort)." : "Diese Ausführung steht nicht bei dir zu Hause."}
                        >
                          {home ? "wohl zu Hause" : "unterwegs"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
        <p className="text-xs text-neutral-400">
          {game.machineCount > 1 ? `${game.machineCount} Heim-Geräte mit diesem Titel` : game.machineCount === 1 ? "Heim-Gerät" : "Kein Heim-Gerät"}
        </p>
      </div>
    </article>
  );
}

function HighlightList({ title, subtitle, items, meta }: { title: string; subtitle: string; items: HighlightLevel[]; meta: (l: HighlightLevel) => React.ReactNode }) {
  return (
    <section className="rounded-2xl border bg-white p-4 shadow-sm">
      <h3 className="font-semibold">{title}</h3>
      <p className="mb-3 text-xs text-neutral-500">{subtitle}</p>
      {!items.length ? (
        <p className="text-sm text-neutral-500">Wird gerade geladen …</p>
      ) : (
        <ol className="space-y-2.5">
          {items.map((l) => (
            <li key={`${l.titleId}-${l.group}-${l.name}`} className="flex gap-2.5">
              {l.icon ? <img src={l.icon} alt="" loading="lazy" className="h-9 w-9 shrink-0 rounded" /> : <span className="h-9 w-9 shrink-0 rounded bg-neutral-100" />}
              <div className="min-w-0 text-sm">
                <div className="font-medium">
                  {l.name} <span className="font-normal text-neutral-500">· {l.game}</span>
                </div>
                {l.description ? <div className="text-xs text-neutral-600">{l.description}</div> : null}
                <div className="mt-0.5 text-xs text-neutral-500">{meta(l)}</div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function SummaryItem({ value, label }: { value: React.ReactNode; label: string }) {
  return (
    <div className="rounded-2xl border bg-white p-3 shadow-sm">
      <div className="truncate text-xl font-bold">{value}</div>
      <div className="text-xs text-neutral-500">{label}</div>
    </div>
  );
}

export default function SternStats() {
  const [data, setData] = useState<StatsResponse | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState("best");
  const [show, setShow] = useState<"all" | "home">("all");
  const [openGame, setOpenGame] = useState<StatsGame | null>(null);
  const started = useRef(false);

  const load = useCallback(async (): Promise<StatsResponse> => {
    try {
      const json = (await (await fetch("/api/stern/stats", { cache: "no-store" })).json()) as StatsResponse;
      setData(json);
      return json;
    } catch {
      const json: StatsResponse = { ok: false, error: "Server nicht erreichbar" };
      setData(json);
      return json;
    }
  }, []);

  const sync = useCallback(
    async (force: boolean) => {
      setSyncing(true);
      setSyncError(null);
      setProgress("Frage Stern …");
      try {
        for (let step = 0; step < 15; step++) {
          const res = await fetch("/api/stern/stats/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ force: force && step === 0 }),
          });
          const json = (await res.json()) as { ok: boolean; error?: string; sync?: { remaining: number } };
          if (!json.ok) {
            setSyncError(json.error || "Abgleich fehlgeschlagen");
            break;
          }
          await load();
          const left = json.sync?.remaining ?? 0;
          if (!left) break;
          setProgress(`Lade von Stern … noch ${left} Spiel${left === 1 ? "" : "e"}`);
        }
      } catch {
        setSyncError("Server nicht erreichbar");
      } finally {
        setSyncing(false);
        setProgress(null);
      }
    },
    [load]
  );

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const first = await load();
      if (!first.ok) return;
      const at = first.stats?.fetchedAt || first.trophies?.fetchedAt;
      if (!at || Date.now() - Date.parse(at) > AUTO_SYNC_AFTER_MS || first.job) await sync(false);
    })();
  }, [load, sync]);

  const stats = data?.ok ? data.stats : null;
  const trophies = data?.ok ? data.trophies : null;
  const games = useMemo(
    () => mergeGames(stats, trophies).filter((g) => show === "all" || g.machineCount > 0).sort(SORTS[sortKey].fn),
    [stats, trophies, sortKey, show]
  );
  const lastPlayed = useMemo(() => mergeGames(stats, null).filter((g) => g.stats).sort(SORTS.recent.fn)[0], [stats]);

  if (!data) return <div className="text-neutral-500">Lade Statistiken …</div>;
  if (!data.ok) {
    return <div className={"rounded-xl p-3 text-sm " + (data.tablesMissing ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-800")}>{data.error}</div>;
  }

  const user = stats?.user;
  const p = trophies?.profile;
  const h = data.highlights;
  const badges: Badge[] = [...(stats?.badges || [])].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "de"));
  const fetchedAt = stats?.fetchedAt || trophies?.fetchedAt;

  return (
    <div className="space-y-4">
      <section className="flex flex-wrap items-center gap-3">
        {user?.avatarUrl ? (
          <img src={user.avatarUrl} alt="" className="h-14 w-14 rounded-full" style={{ background: user.backgroundColorHex || "#333" }} />
        ) : (
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-neutral-800 font-bold text-white">{user?.initials || "?"}</div>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">Meine Statistiken</h2>
          <p className="text-sm text-neutral-500">
            {user?.username || "–"}
            {user?.joinedDate ? ` · dabei seit ${fmtDate(user.joinedDate)}` : ""}
          </p>
        </div>
        {p ? (
          <div className="rounded-2xl bg-black px-4 py-2 text-right text-white" title="Erfahrungspunkte aus allen Achievements">
            <div className="text-2xl font-bold leading-none">{fmtNum(p.xp)}</div>
            <div className="text-xs opacity-70">XP</div>
          </div>
        ) : null}
      </section>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {p ? (
          <>
            <SummaryItem value={fmtNum(p.achievements)} label={`Achievements (${fmtNum(p.verifiedAchievements)} verifiziert)`} />
            <SummaryItem
              value={`${fmtNum(p.weekStreak)} Wo. / ${fmtNum(p.dayStreak)} Tg.`}
              label={`aktuelle Serie (beste: ${fmtNum(p.bestDayStreak)} Tage)`}
            />
          </>
        ) : null}
        <SummaryItem value={fmtNum(badges.length)} label={`Abzeichen (${fmtNum(stats?.badgeTotal)} inkl. Stufen)`} />
        <SummaryItem
          value={lastPlayed?.name || "–"}
          label={`zuletzt gespielt${lastPlayed?.stats ? ` am ${fmtDate(lastPlayed.stats.most_recent_date)}` : ""}`}
        />
      </section>

      <div className="flex flex-wrap items-center justify-end gap-3">
        <span className="text-xs text-neutral-500">Stand {fmtDateTime(fetchedAt)}</span>
        <Button disabled={syncing} onClick={() => sync(true)}>
          {syncing ? "Lädt …" : "🔄 Aktualisieren"}
        </Button>
      </div>
      {progress ? <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">⏳ {progress} – die Seite aktualisiert sich von selbst.</div> : null}
      {syncError ? <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{syncError}</div> : null}

      {h ? (
        <div className="grid gap-3 lg:grid-cols-3">
          <HighlightList
            title="Deine seltensten Erfolge"
            subtitle="Das haben die wenigsten geschafft – du schon."
            items={h.rarest}
            meta={(l) => (
              <>
                <RarityTag percent={l.rarity} /> Nur {fmtPercent(l.rarity)} aller Spieler · {fmtDate(l.date)}
              </>
            )}
          />
          <HighlightList
            title="Nächste Ziele"
            subtitle="Offene Achievements, die viele andere schon haben."
            items={h.nextGoals}
            meta={(l) => (
              <>
                <RarityTag percent={l.rarity} /> {fmtPercent(l.rarity)} der Spieler haben es schon
                {l.points !== null ? ` · ${l.points} Punkte` : ""}
              </>
            )}
          />
          <HighlightList
            title="Zuletzt freigeschaltet"
            subtitle="Deine neuesten Erfolge."
            items={h.recent}
            meta={(l) => (
              <>
                {fmtDate(l.date)} · <RarityTag percent={l.rarity} /> {fmtPercent(l.rarity)} der Spieler
              </>
            )}
          />
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 pt-2">
        <h3 className="flex-1 text-base font-semibold">Spiele</h3>
        <Segmented value={show} onChange={setShow} options={[["all", "Alle Spiele"], ["home", "Nur Heim-Geräte"]]} />
        <label className="text-sm text-neutral-600">
          Sortieren nach{" "}
          <select value={sortKey} onChange={(e) => setSortKey(e.target.value)} className="rounded-lg border px-2 py-1">
            {Object.entries(SORTS).map(([key, s]) => (
              <option key={key} value={key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {games.map((g) => (
          <GameCard key={g.id} game={g} onOpen={setOpenGame} />
        ))}
      </section>

      {badges.length ? (
        <section className="rounded-2xl border bg-white p-4 shadow-sm">
          <h3 className="font-semibold">Abzeichen</h3>
          <p className="mb-3 text-xs text-neutral-500">
            {badges.length} verschiedene Abzeichen. Die Zahl zeigt, wie viele Stufen davon du erreicht hast (zusammen {stats?.badgeTotal}).
          </p>
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-8">
            {badges.map((b) => (
              <li key={b.name} className="text-center" title={b.name}>
                <div className="relative mx-auto h-14 w-14">
                  <img src={b.url} alt="" loading="lazy" className="h-14 w-14 object-contain" />
                  {b.count > 1 ? (
                    <span className="absolute -right-1 -top-1 rounded-full bg-black px-1.5 text-[11px] font-bold text-white">{b.count}</span>
                  ) : null}
                </div>
                <div className="mt-1 text-[11px] leading-tight text-neutral-600">{b.name.replace(/-/g, " ")}</div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {openGame ? <SternTrophyDetail game={openGame} onClose={() => setOpenGame(null)} /> : null}
    </div>
  );
}
