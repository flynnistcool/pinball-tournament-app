-- 🎯 Stern-Anbindung Schritt 2: Stern-Daten in Supabase speichern
-- Drei NEUE Tabellen – bestehende Tabellen und Daten bleiben unverändert.
-- Kann gefahrlos mehrfach ausgeführt werden (if not exists).
-- Im Supabase SQL-Editor ausführen.

-- 1) Deine Stern-Heimgeräte: aktueller Stand (wird bei jedem Abgleich überschrieben)
create table if not exists public.stern_machines (
  stern_machine_id bigint primary key,      -- Geräte-Nummer bei Stern
  title text not null,                      -- z. B. 'Fallout'
  title_code text,                          -- Stern-Kürzel, z. B. 'NUK'
  model text,                               -- z. B. 'Premium'
  online boolean not null default false,
  last_played timestamptz,                  -- "zuletzt gespielt" laut Stern
  image text,                               -- Logo-Adresse bei Stern
  high_scores jsonb not null default '[]',  -- Grand Champion + Highscores [{rank, score, name, initials}]
  alerts jsonb not null default '[]',       -- Technik-Meldungen der letzten 7 Tage [{message, date}]
  updated_at timestamptz not null default now()
);

-- 2) Highscore-Verlauf: jeder Eintrag, der neu in einer Highscore-Tabelle auftaucht, eine Zeile.
--    Doppelte werden durch den eindeutigen Schlüssel automatisch ignoriert.
create table if not exists public.stern_high_score_log (
  id bigint generated always as identity primary key,
  stern_machine_id bigint not null,
  title text not null,
  score bigint not null,
  name text not null default '',            -- Stern-Name oder Initialen
  rank_when_seen int,                       -- Platz in der Tabelle beim ersten Sehen (1 = Grand Champion)
  first_seen_at timestamptz not null default now(),
  from_first_sync boolean not null default false, -- true = stand schon beim allerersten Abgleich da (Alter unbekannt)
  unique (stern_machine_id, score, name)
);
create index if not exists stern_high_score_log_seen on public.stern_high_score_log (first_seen_at desc);

-- 3) Interner Zustand der Stern-Anbindung (Anmelde-Token, letzter Abgleich, letzter Fehler)
--    Das Token erspart Neuanmeldungen bei Stern. Nur die App-Server dürfen es lesen.
create table if not exists public.stern_state (
  key text primary key,                     -- z. B. 'auth', 'home_sync'
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- 🔒 Zugriff nur über die App-Server (Service-Role umgeht RLS); keine Policies = kein direkter Zugriff
alter table public.stern_machines enable row level security;
alter table public.stern_high_score_log enable row level security;
alter table public.stern_state enable row level security;

-- Kontrolle: sollte 3 Zeilen liefern, alle mit rowsecurity = true
select tablename, rowsecurity from pg_tables
where schemaname = 'public' and tablename like 'stern_%' order by tablename;
