-- 🗺️ Abenteuer – Ergänzung (nach supabase_adventure.sql ausführen):
-- Der Spielstand liegt jetzt in einer eigenen Tabelle, weil ein Abenteuer bis zu einem Turnier je Spielweise
-- hat (⚔️ Matchplay, 🔄 Round the Pinball je Spielzeit, ⏱️ Time-Attack) – so bleiben Statistik und Bots sauber.
-- Nur NEUE Tabelle/Spalte – bestehende Turniere bleiben unverändert. Kann gefahrlos mehrfach ausgeführt werden.
-- (Die Spalten adventure_map_id / adventure_hero_id / adventure_state aus supabase_adventure.sql werden nicht mehr
--  benutzt; sie schaden nicht und bleiben einfach leer.)

create table if not exists public.adventure_runs (
  id uuid primary key default gen_random_uuid(),
  map_id uuid references public.adventure_maps(id) on delete set null,
  hero_id uuid not null references public.adventure_heroes(id) on delete cascade,
  location_id uuid references public.locations(id) on delete set null,
  state jsonb not null,
  status text not null default 'active', -- 'active' | 'finished'
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.adventure_runs enable row level security;

create index if not exists idx_adventure_runs_hero on public.adventure_runs(hero_id);

-- Turnier gehört zu diesem Abenteuer (ein Turnier je Spielweise)
alter table public.tournaments
  add column if not exists adventure_run_id uuid references public.adventure_runs(id) on delete set null;

create index if not exists idx_tournaments_adventure_run on public.tournaments(adventure_run_id) where adventure_run_id is not null;

-- Kontrolle:
-- select column_name from information_schema.columns where table_name = 'tournaments' and column_name = 'adventure_run_id';
-- select count(*) from public.adventure_runs;
