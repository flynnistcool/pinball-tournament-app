-- ⭐ Stern-Anbindung: Spielverlauf + Technik-Meldungen
-- Zwei NEUE Tabellen – bestehende Tabellen und Daten bleiben unverändert.
-- Voraussetzung: supabase_stern.sql wurde schon ausgeführt.
-- „Meine Statistiken“ braucht keine eigene Tabelle (liegt in stern_state).
-- Kann gefahrlos mehrfach ausgeführt werden (if not exists). Im Supabase SQL-Editor ausführen.

-- 1) Technik-Meldungen: Stern zeigt nur 7 Tage – hier bleibt alles, was die App einmal gesehen hat
create table if not exists public.stern_alerts (
  key text primary key,                     -- '<Gerät>|<Zeitpunkt>|<Meldung>' → keine Doppelten
  stern_machine_id bigint not null,
  message text not null,
  event_at timestamptz,
  first_seen_at timestamptz not null default now()
);
create index if not exists stern_alerts_machine on public.stern_alerts (stern_machine_id, event_at);

-- 2) Spielverlauf: Stern merkt sich je Spiel nur den LETZTEN Score – hier jede Änderung
create table if not exists public.stern_history (
  id text primary key,                      -- '<Titel>-<Zeitpunkt>'
  title_id text not null,
  game text not null,
  score bigint not null,
  played_at timestamptz not null,
  record boolean not null default false,    -- neuer persönlicher Rekord?
  where_played text not null default 'away',-- 'home' oder 'away'
  location text,
  edition text,
  source text not null,                     -- 'home-trigger', 'away-mode', 'hourly', 'start'
  imported boolean not null default false,  -- Stand beim ersten Start (kein echtes neues Spiel)
  detected_at timestamptz not null default now()
);
create index if not exists stern_history_played on public.stern_history (played_at desc);

-- 🔒 Zugriff nur über die App-Server (Service-Role umgeht RLS); keine Policies = kein direkter Zugriff
alter table public.stern_alerts enable row level security;
alter table public.stern_history enable row level security;

-- Kontrolle: sollte 2 Zeilen liefern, beide mit rowsecurity = true
select tablename, rowsecurity from pg_tables
where schemaname = 'public' and tablename in ('stern_alerts', 'stern_history') order by tablename;
