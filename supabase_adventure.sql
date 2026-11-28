-- 🗺️ Abenteuer-Modus (Etappe 1): Karten, Helden, Spielstand am Turnier.
-- Nur NEUE Tabellen und NEUE Spalten (leer/NULL) – bestehende Turniere bleiben unverändert.
-- Kann gefahrlos mehrfach ausgeführt werden. Im Supabase SQL-Editor ausführen.

-- Karten (Orte + Wege als JSON, im Admin bearbeitbar)
create table if not exists public.adventure_maps (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  chapter integer not null default 1,
  data jsonb not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Helden: einer je Spieler, behält Erfahrung über alle Karten
create table if not exists public.adventure_heroes (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references public.profiles(id) on delete cascade,
  name text not null,
  xp integer not null default 0,
  hardcore boolean not null default false,
  created_at timestamptz not null default now()
);

-- Nur die App (Server mit Service-Key) darf lesen/schreiben – kein Zugriff von außen
alter table public.adventure_maps enable row level security;
alter table public.adventure_heroes enable row level security;

-- Ein Abenteuer ist ein normales Turnier mit diesen Zusatzangaben
alter table public.tournaments
  add column if not exists adventure_map_id uuid references public.adventure_maps(id) on delete set null,
  add column if not exists adventure_hero_id uuid references public.adventure_heroes(id) on delete set null,
  add column if not exists adventure_state jsonb;

create index if not exists idx_tournaments_adventure_hero on public.tournaments(adventure_hero_id) where adventure_hero_id is not null;

-- Kontrolle:
-- select column_name from information_schema.columns where table_name = 'tournaments' and column_name like 'adventure%';
-- select count(*) from public.adventure_maps;
