-- 👑 Finale-Optionen: Super-Finale in 4er-Blöcken (nach supabase_final_stages.sql ausführen)
-- Nur Ergänzungen – bestehende Daten bleiben unverändert. Mehrfach ausführbar.
--
--   final_stages.target_points = Ziel (Race to 4 / 5 / 7) bei kind = 'race'
--   final_stage_games          = die Spiele je Block: Flipper + Sieger
--                                (ein Spiel ohne Sieger = das gerade laufende, Flipper schon gewählt)

alter table public.final_stages
  add column if not exists target_points integer;

create table if not exists public.final_stage_games (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references public.final_stages(id) on delete cascade,
  field text not null,
  game_no integer not null,
  machine_id uuid references public.machines(id) on delete set null,
  winner_player_id uuid references public.players(id) on delete set null,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_final_stage_games_stage on public.final_stage_games(stage_id);

alter table public.final_stage_games enable row level security;

-- Prüfen (optional):
-- select column_name from information_schema.columns where table_name = 'final_stages' and column_name = 'target_points';
-- select count(*) from public.final_stage_games;
