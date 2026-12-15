-- ⚔️ Finale-Optionen: eigenes „Best of“ je Match (z. B. Großes Finale während des Spiels auf Best of 5/7 umstellen)
-- Nur eine neue Spalte (leer = Best of des Finales). Bestehende Daten bleiben unverändert.
-- Im Supabase SQL-Editor ausführen.

alter table public.final_duels
  add column if not exists best_of integer;
