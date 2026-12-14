-- ⭐ Stern-Anbindung Teil 2: Stern-Rangliste je Turnier (für automatische Turnier-Scores)
-- Eine NEUE Tabelle – bestehende Tabellen und Daten bleiben unverändert.
-- Voraussetzung: supabase_stern.sql und supabase_stern_verknuepfung.sql wurden schon ausgeführt.
-- Kann gefahrlos mehrfach ausgeführt werden. Im Supabase SQL-Editor ausführen.

create table if not exists public.stern_tournament_boards (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  round_id uuid references public.rounds(id) on delete cascade, -- später: eigene Rangliste je Runde
  suite_id text not null unique,            -- Nummer der Rangliste bei Stern
  name text not null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  machines jsonb not null default '[]',     -- [{machine_id, name, stern_machine_id, title_code}]
  scores jsonb not null default '[]',       -- letzter Stand von Stern: [{title, scores:[{rank, score, userId, nickname, when, session, playerCount}]}]
  fetched_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists stern_tournament_boards_tournament on public.stern_tournament_boards (tournament_id);

-- 🔒 Zugriff nur über die App-Server (Service-Role umgeht RLS); keine Policies = kein direkter Zugriff
alter table public.stern_tournament_boards enable row level security;

-- Kontrolle: sollte 1 Zeile mit rowsecurity = true liefern
select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename = 'stern_tournament_boards';
