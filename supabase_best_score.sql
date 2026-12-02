-- 🏆 Neuer Turniermodus "Best-Score" (Nutzer 2026-12-02)
-- Jeder spielt die Flipper so oft er will (oder begrenzt), pro Flipper zählt nur der beste Score.
-- Nach jedem Spiel: steht jemand an, ist der dran.
-- Rein additiv: neue Spalten (leer = unbegrenzt) + zwei neue Tabellen. Bestehende Daten bleiben unverändert.
-- Kann gefahrlos mehrfach ausgeführt werden. Im Supabase SQL-Editor ausführen.

-- 1) Falls das Turnierformat noch ein Aufzählungstyp ist: Wert "best_score" ergänzen
do $$
begin
  if exists (select 1 from pg_type where typname = 'match_format') then
    alter type public.match_format add value if not exists 'best_score';
  end if;
end $$;

-- 2) Einstellungen am Turnier (NULL = unbegrenzt / keine Endzeit)
alter table public.tournaments add column if not exists bs_attempts_per_machine integer;
alter table public.tournaments add column if not exists bs_attempts_total integer;
alter table public.tournaments add column if not exists bs_end_at timestamptz;

-- 3) Flipper im Turnier sperren (z. B. defekt): keine neuen Versuche, bisherige Scores zählen weiter
alter table public.matches add column if not exists bs_locked boolean not null default false;

-- 4) Protokoll: jedes einzelne Spiel
create table if not exists public.best_score_games (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  match_id uuid not null references public.matches(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  -- 'playing' = läuft gerade · 'done' = Score eingetragen · 'aborted' = abgebrochen (zählt als Versuch, 0 Punkte)
  status text not null default 'playing',
  score bigint,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists best_score_games_tournament_idx on public.best_score_games (tournament_id);
create index if not exists best_score_games_match_idx on public.best_score_games (match_id);

-- 5) Warteschlange je Flipper
create table if not exists public.best_score_queue (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  match_id uuid not null references public.matches(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (match_id, player_id)
);
create index if not exists best_score_queue_tournament_idx on public.best_score_queue (tournament_id);

-- Nur die App (Server mit Service-Key) darf lesen/schreiben – kein Zugriff von außen
alter table public.best_score_games enable row level security;
alter table public.best_score_queue enable row level security;

-- 6) Schutz gegen Doppel-Tipps / zwei Geräte gleichzeitig:
--    an jedem Flipper höchstens EIN laufendes Spiel, und jeder Spieler höchstens EIN laufendes Spiel
create unique index if not exists best_score_games_one_playing_per_machine
  on public.best_score_games (match_id) where status = 'playing';
create unique index if not exists best_score_games_one_playing_per_player
  on public.best_score_games (player_id) where status = 'playing';
