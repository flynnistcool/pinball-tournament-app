"use client";

// 📺 Stern → Unter-Reiter „TV“ (nur Admins): Links zu den Wand-Anzeigen und Einstellung „Kacheln je Bild“.
// Die TV-Seiten selbst gehen ohne Login (wie die Turnier-TV-Seite).

import { useEffect, useState } from "react";

type PerSlide = 2 | 4 | 6;

const OPTIONS: { n: PerSlide; title: string; text: string }[] = [
  { n: 2, title: "2 je Bild", text: "groß, gut lesbar aus der Entfernung" },
  { n: 4, title: "4 je Bild", text: "Logo links, Punkte rechts" },
  { n: 6, title: "6 je Bild", text: "kompakt, wenige Bilder" },
];

export default function SternTv() {
  const [perSlide, setPerSlide] = useState<PerSlide | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
    void (async () => {
      try {
        const j = (await (await fetch("/api/stern/tv-settings", { cache: "no-store" })).json()) as { ok?: boolean; settings?: { perSlide: PerSlide } };
        setPerSlide(j?.ok && j.settings ? j.settings.perSlide : 4);
      } catch {
        setPerSlide(4);
      }
    })();
  }, []);

  async function choose(n: PerSlide) {
    setBusy(true);
    setMsg(null);
    try {
      const j = (await (
        await fetch("/api/stern/tv-settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ perSlide: n }) })
      ).json()) as { ok?: boolean; error?: string; settings?: { perSlide: PerSlide } };
      if (j?.ok && j.settings) {
        setPerSlide(j.settings.perSlide);
        setMsg({ ok: true, text: "Gespeichert – der Fernseher übernimmt es innerhalb einer Minute." });
      } else setMsg({ ok: false, text: j?.error || "Hat nicht geklappt" });
    } catch {
      setMsg({ ok: false, text: "Server nicht erreichbar" });
    } finally {
      setBusy(false);
    }
  }

  const pages = [
    { path: "/s/stern/tv", title: "🏆 Highscores", text: "deine Flipper mit Grand Champion und Plätzen 1–4" },
    { path: "/s/stern/statistik", title: "📊 Meine Statistik", text: "Profil, Bestwerte, Erfolge je Spiel" },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold">📺 Stern im Fernseher</h2>
        <p className="text-sm text-neutral-500">
          Diese Seiten gehen ohne Anmeldung – einfach im Browser des Fernsehers öffnen. Die Ansichten wechseln von selbst; unten auf einen Punkt
          tippen = dort anhalten, den leuchtenden Punkt nochmal tippen = weiter.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {pages.map((p) => (
          <a key={p.path} href={p.path} target="_blank" rel="noreferrer" className="rounded-xl border bg-white p-3 shadow-sm hover:bg-neutral-50">
            <div className="font-semibold">{p.title} ↗</div>
            <div className="text-sm text-neutral-500">{p.text}</div>
            <div className="mt-1 break-all font-mono text-xs text-neutral-600">
              {origin}
              {p.path}
            </div>
          </a>
        ))}
      </div>

      <div className="rounded-xl border bg-white p-3 shadow-sm">
        <div className="mb-2 font-semibold">Highscores: Kacheln je Bild</div>
        {perSlide === null ? (
          <div className="text-sm text-neutral-500">Lade …</div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-3">
            {OPTIONS.map((o) => (
              <button
                key={o.n}
                type="button"
                disabled={busy}
                onClick={() => void choose(o.n)}
                className={
                  "rounded-xl border p-3 text-left disabled:opacity-60 " +
                  (perSlide === o.n ? "border-amber-400 bg-amber-50 ring-2 ring-amber-300" : "bg-white hover:bg-neutral-50")
                }
              >
                <div className="flex items-center gap-2 font-semibold">
                  <Tiles n={o.n} />
                  {o.title}
                </div>
                <div className="text-xs text-neutral-500">{o.text}</div>
              </button>
            ))}
          </div>
        )}
        {msg ? <div className={"mt-2 text-sm " + (msg.ok ? "text-emerald-700" : "text-red-700")}>{msg.text}</div> : null}
        <p className="mt-2 text-xs text-neutral-500">
          Zum Ausprobieren ohne Umstellen: an die Adresse <span className="font-mono">?n=2</span>, <span className="font-mono">?n=4</span> oder{" "}
          <span className="font-mono">?n=6</span> anhängen.
        </p>
      </div>
    </div>
  );
}

/** kleines Kachel-Symbol (2 = 2×1, 4 = 2×2, 6 = 3×2) */
function Tiles({ n }: { n: PerSlide }) {
  const cols = n === 6 ? 3 : 2;
  return (
    <span className="inline-grid gap-0.5" style={{ gridTemplateColumns: `repeat(${cols}, 8px)` }}>
      {Array.from({ length: n }).map((_, i) => (
        <span key={i} className={"rounded-[2px] bg-neutral-400 " + (n === 2 ? "h-4" : "h-2")} />
      ))}
    </span>
  );
}
