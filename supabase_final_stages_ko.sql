-- ⚔️ Finale-Optionen: K.-o. 1 gegen 1 (nach supabase_final_stages.sql + supabase_final_stages_race.sql ausführen)
-- Nur Ergänzungen – bestehende Daten bleiben unverändert. Mehrfach ausführbar.
--
--   final_stages.best_of      = Best of 3 / 5 / 7 (kind = 'knockout')
--   final_stages.third_place  = Spiel um Platz 3 ja/nein
--   final_duels.slot          = Platz im Turnierbaum (Runde = round_no; Spiel um Platz 3 = letzte Runde, slot 1)
--   final_stage_games.duel_id = zu welchem K.-o.-Match ein Spiel gehört

alter table public.final_stages
  add column if not exists best_of integer,
  add column if not exists third_place boolean not null default false;

alter table public.final_duels
  add column if not exists slot integer;

alter table public.final_stage_games
  add column if not exists duel_id uuid references public.final_duels(id) on delete cascade;

create index if not exists idx_final_stage_games_duel on public.final_stage_games(duel_id);

-- Prüfen (optional):
-- select column_name from information_schema.columns
--  where table_name in ('final_stages','final_duels','final_stage_games') and column_name in ('best_of','third_place','slot','duel_id');
