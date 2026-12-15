-- ⏸️ Finale: Spieler pausieren (Nutzer 2026-12-15)
-- Pausiert = Spieler "inaktiv" (bzw. bei Round the Pinball ⏸️ pausieren während des Finales).
--   final_duels.walkover          → Match/Duell kampflos entschieden (Gegner pausiert) – zählt nie für Elo/Statistik
--   final_stage_games.absent_ids  → Super-Finale: wer bei diesem Spiel pausiert war (zählt nicht für Elo)
-- Nur Ergänzungen mit Standardwert – die laufende App funktioniert vorher und nachher.

alter table public.final_duels
  add column if not exists walkover boolean not null default false;

alter table public.final_stage_games
  add column if not exists absent_ids jsonb not null default '[]'::jsonb;
