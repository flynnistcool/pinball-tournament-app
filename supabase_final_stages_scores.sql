-- 🔢 Finale-Optionen: freiwillige Scores je Spiel (K.-o. und Super-Finale in Blöcken)
-- scores = { "<player_id>": <score>, … } – leer, wenn nur der Sieger eingetragen wurde.
-- Nur eine neue Spalte, bestehende Daten bleiben unverändert. Im Supabase SQL-Editor ausführen.

alter table public.final_stage_games
  add column if not exists scores jsonb;
