// ⏭️ verpasste Durchgänge am Namen im Leaderboard (Round the Pinball) – Admin, Handy, TV
// Zahl = abgeschlossene Durchgänge ohne Score (lib/pauseCount.ts).

import { pauseTitle } from "@/lib/pauseCount";

export default function PauseBadge({ count, dark = false, className = "" }: { count?: number | null; dark?: boolean; className?: string }) {
  if (!count || count <= 0) return null;
  return (
    <span
      className={
        "inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 text-[10px] font-bold leading-4 tabular-nums " +
        (dark ? "bg-sky-900/60 text-sky-200" : "bg-sky-100 text-sky-800") +
        (className ? " " + className : "")
      }
      title={pauseTitle(count)}
    >
      ⏭️{count}
    </span>
  );
}
