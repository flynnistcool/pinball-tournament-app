// 🎖️ Rang-Liste aller Spieler eines Abends (TV-Seite „🎖️ Ränge“ + Handy-Reiter Turnier) – reine Rechnung.
// Eingang: Spieler (Name/Symbol) + /api/public/xp-ranks (xp, index, up = Rang vor dem ersten ⬆️ Aufstieg heute).
import { XP_RANK_THRESHOLDS, xpRank } from "./xpRanks";

export type XpRankListPlayer = { id: string; name: string; icon?: string | null; color?: string | null };
export type XpRankListRow = XpRankListPlayer & {
  xp: number;
  /** 0…49 */
  index: number;
  label: string;
  /** 0…1 bis zum nächsten Rang */
  progress: number;
  /** XP bis zum nächsten Rang (null = höchster Rang) */
  toNext: number | null;
  nextLabel: string | null;
  /** ⬆️ heute aufgestiegen: Rang-Name vorher (sonst null) */
  upFrom: string | null;
  /** Anzahl Stufen, die es heute nach oben ging */
  upSteps: number;
};

export function xpRankListRows(
  players: readonly XpRankListPlayer[],
  ranks: Record<string, { xp: number; index: number; up?: number }> | null | undefined,
  themeId?: string | null
): XpRankListRow[] {
  const out: XpRankListRow[] = [];
  const seen = new Set<string>();
  for (const p of players) {
    const id = String(p.id);
    const r = ranks?.[id];
    if (!r || seen.has(id)) continue;
    seen.add(id);
    const idx = Math.max(0, Math.min(XP_RANK_THRESHOLDS.length - 1, Number(r.index) || 0));
    // ein gemeldeter Aufstieg kann vor der Buchung liegen → mindestens die Schwelle dieses Rangs
    const xp = Math.max(Number(r.xp) || 0, XP_RANK_THRESHOLDS[idx]);
    const info = xpRank(xp, themeId);
    const next = info.next != null ? xpRank(info.next, themeId) : null;
    const up = r.up != null && Number.isFinite(Number(r.up)) && Number(r.up) < info.index ? Number(r.up) : null;
    out.push({
      ...p,
      id,
      xp,
      index: info.index,
      label: info.label,
      progress: info.progress,
      toNext: info.next != null ? info.next - xp : null,
      nextLabel: next ? next.label : null,
      upFrom: up != null ? xpRank(XP_RANK_THRESHOLDS[up], themeId).label : null,
      upSteps: up != null ? info.index - up : 0,
    });
  }
  return out.sort((a, b) => b.index - a.index || b.xp - a.xp || a.name.localeCompare(b.name, "de"));
}
