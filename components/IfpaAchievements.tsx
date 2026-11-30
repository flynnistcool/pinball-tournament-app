"use client";
// 🏅 IFPA-Erfolge (aus den zwischengespeicherten IFPA-Werten) – im Kasten "Auszeichnungen" und auf der öffentlichen Profilseite.

import { useEffect, useState } from "react";
import { ifpaAchievements } from "@/lib/ifpaShared";
import { countryDe } from "@/components/IfpaBadge";

const TIER: Record<string, string> = {
  gold: "border-amber-300 bg-gradient-to-br from-amber-50 to-yellow-100 text-amber-950",
  silver: "border-slate-300 bg-gradient-to-br from-slate-50 to-slate-100 text-slate-800",
  bronze: "border-orange-200 bg-gradient-to-br from-orange-50 to-orange-100 text-orange-900",
};

/** Anzeige aus vorhandenen Daten */
export function IfpaAchievementList({ data }: { data: unknown }) {
  const cc = (data as { countryCode?: string | null; country?: string | null } | null) ?? null;
  const land = countryDe(cc?.countryCode, cc?.country);
  const list = ifpaAchievements(data, land ? `in ${land}` : "im Land");
  if (!list.length) return null;
  return (
    <div>
      <div className="mb-1 text-xs font-semibold text-neutral-600">🌍 IFPA-Erfolge</div>
      <div className="flex flex-wrap gap-2">
        {list.map((a) => (
          <div key={a.title} className={"rounded-xl border px-2.5 py-1.5 " + TIER[a.tier]}>
            <div className="text-sm font-bold">
              {a.icon} {a.title}
            </div>
            <div className="text-[11px] opacity-70">{a.detail}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Lädt die IFPA-Werte selbst (eingeloggt) */
export default function IfpaAchievements({ profileId }: { profileId: string }) {
  const [data, setData] = useState<unknown>(null);
  useEffect(() => {
    let off = false;
    fetch(`/api/ifpa/profile?id=${encodeURIComponent(profileId)}&ts=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => !off && setData(j?.ok ? j.data ?? null : null))
      .catch(() => !off && setData(null));
    return () => {
      off = true;
    };
  }, [profileId]);
  if (!data) return null;
  return (
    <div className="mt-3 border-t pt-3">
      <IfpaAchievementList data={data} />
    </div>
  );
}
