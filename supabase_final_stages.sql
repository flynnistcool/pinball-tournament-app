-- 🏆 Finale-Optionen (Schritt 1: „Jeder gegen jeden“ im Finale)
-- Drei NEUE, leere Tabellen – bestehende Tabellen (auch das Super-Finale: finales/final_players/final_games)
-- bleiben unverändert. Mehrfach ausführbar.
--
--   final_stages         = ein Finale je Turnier (Art, Aufteilung, Hin- und Rückrunde, Status)
--   final_stage_players  = wer in welchem Feld (A, B, C …) spielt + Vorrunden-Platz
--   final_duels          = die 1-gegen-1-Duelle (Hin-/Rückrunde, Runde, Flipper, Scores, Sieger)
--
-- Wer den Flipper wählt / wer zuerst spielt, wird NICHT gespeichert, sondern aus den Daten berechnet
-- (lib/finalStage.ts) – so stimmt es auch nach einem „Zurücknehmen“ immer.

create table if not exists public.final_stages (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  kind text not null default 'round_robin',      -- 'round_robin' (später auch 'knockout', 'double_knockout')
  split text not null default 'top4',            -- 'top4' | 'blocks4' | 'half'
  round_trip boolean not null default false,     -- Hin- und Rückrunde
  status text not null default 'open',           -- 'open' | 'finished'
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table if not exists public.final_stage_players (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references public.final_stages(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  field text not null,                           -- 'A', 'B', 'C' …
  qual_rank integer not null,                    -- Platz in der Vorrunde (1 = bester, eindeutig)
  field_rank integer,                            -- Platz im Feld (wird beim Abschluss gesetzt)
  final_rank integer,                            -- Endplatz im Turnier (wird beim Abschluss gesetzt)
  created_at timestamptz not null default now()
);

create table if not exists public.final_duels (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references public.final_stages(id) on delete cascade,
  field text not null,
  leg smallint not null default 1,               -- 1 = Hinrunde, 2 = Rückrunde
  round_no integer not null,                     -- Runde innerhalb der Hin- bzw. Rückrunde
  player_a uuid not null references public.players(id) on delete cascade,  -- der in der Vorrunde besser Platzierte
  player_b uuid not null references public.players(id) on delete cascade,
  machine_id uuid references public.machines(id) on delete set null,
  score_a bigint,
  score_b bigint,
  winner_player_id uuid references public.players(id) on delete set null,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_final_stages_tournament on public.final_stages(tournament_id);
create index if not exists idx_final_stage_players_stage on public.final_stage_players(stage_id);
create index if not exists idx_final_duels_stage on public.final_duels(stage_id);

-- Zugriff nur über die App-Server (Service-Role) – wie bei den anderen neuen Tabellen
alter table public.final_stages enable row level security;
alter table public.final_stage_players enable row level security;
alter table public.final_duels enable row level security;

-- Prüfen (optional):
-- select table_name from information_schema.tables where table_name in ('final_stages','final_stage_players','final_duels');
