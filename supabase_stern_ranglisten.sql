-- ⭐ Stern-Anbindung: Ranglisten (Insider Connected Leaderboards an deinen Orten)
-- Drei NEUE Tabellen – bestehende Tabellen und Daten bleiben unverändert.
-- Voraussetzung: supabase_stern.sql wurde schon ausgeführt.
-- Kann gefahrlos mehrfach ausgeführt werden (if not exists). Im Supabase SQL-Editor ausführen.

-- 1) Orte, deren Ranglisten verfolgt werden (automatisch gefunden oder per Link hinzugefügt)
create table if not exists public.stern_locations (
  id text primary key,                      -- Orts-Nummer bei Stern, z. B. '24395'
  name text,                                -- z. B. 'Pinball Garage @ Cafe Q Coburg'
  city text,                                -- z. B. 'Coburg, Bayern'
  source text not null default 'auto',      -- 'auto' oder 'manual'
  added_at timestamptz not null default now(),
  last_fetched timestamptz
);

-- 2) Ranglisten (Events) an diesen Orten – laufend, kommend und beendet, mit kompletter Liste je Spiel
create table if not exists public.stern_events (
  code text primary key,                    -- Stern-Code, z. B. 'wwqw-JSsN-fiJ'
  name text not null,
  location_id text,
  city text,
  start_at timestamptz,
  stop_at timestamptz,                      -- leer = Dauer-Rangliste
  running boolean not null default false,
  past boolean not null default false,
  stern_event boolean not null default false,
  event_type text,                          -- z. B. 'operator'
  games jsonb not null default '[]',        -- [{name, entries:[{rank, username, score, avatar, color, me}]}]
  with_me boolean not null default false,   -- stehst du in mindestens einem Spiel?
  scores_fetched_at timestamptz,            -- beendete Ranglisten werden nur einmal geladen
  updated_at timestamptz not null default now()
);
create index if not exists stern_events_location on public.stern_events (location_id);

-- 3) Dein Platz-Verlauf: neue Zeile, wenn sich dein Platz oder Score in einer Rangliste ändert
create table if not exists public.stern_my_ranks (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  code text not null,
  game text not null,
  rank int not null,
  score bigint not null
);
create index if not exists stern_my_ranks_code on public.stern_my_ranks (code, game, at);

-- 🔒 Zugriff nur über die App-Server (Service-Role umgeht RLS); keine Policies = kein direkter Zugriff
alter table public.stern_locations enable row level security;
alter table public.stern_events enable row level security;
alter table public.stern_my_ranks enable row level security;

-- Kontrolle: sollte 3 Zeilen liefern, alle mit rowsecurity = true
select tablename, rowsecurity from pg_tables
where schemaname = 'public' and tablename in ('stern_locations', 'stern_events', 'stern_my_ranks') order by tablename;
