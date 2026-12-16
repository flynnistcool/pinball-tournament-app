-- 🔮 Tippspiel (Nutzer 2026-12-16) – Stufe 1 Round the Pinball: Rundensieger (je Flipper) + Leaderboard Plätze 1–3
-- Gespeichert werden nur die Rohdaten (wie bei der Elo): wer wann worauf getippt hat.
-- Punkte und Quoten werden NICHT gespeichert, sondern immer neu ausgerechnet (lib/tips.ts).
-- Tipp ändern = neue Zeile, die alte bleibt stehen (es zählt die neueste je Tipp-Art).
-- Rein additiv: eine neue Spalte (Standard = an) + eine neue Tabelle. Bestehende Daten bleiben unverändert.
-- Kann gefahrlos mehrfach ausgeführt werden. Im Supabase SQL-Editor ausführen.

-- 1) Schalter je Turnier (Admin), Standard: an
alter table public.tournaments add column if not exists tips_enabled boolean not null default true;

-- 2) Tipps
create table if not exists public.tournament_tips (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  -- wer tippt (Spieler dieses Turniers, über seinen QR-Link)
  player_id uuid not null references public.players(id) on delete cascade,
  -- 'round_winner' = Wer gewinnt diese Runde (= diesen Flipper)? → match_id = die Runde
  -- 'place1' / 'place2' / 'place3' = Plätze 1–3 im Live-Leaderboard · später: 'champion', 'match'
  kind text not null,
  -- auf wen getippt wurde
  target_player_id uuid not null references public.players(id) on delete cascade,
  -- Rundensieger: welche Runde (= welcher Flipper); später auch Match-Tipps (Stufe 2); sonst leer
  match_id uuid references public.matches(id) on delete cascade,
  -- getippt VOR Durchgang X (1 = vor dem ersten) – beim Rundensieger: vor dem X. Spieler an diesem Flipper …
  before_turn integer not null,
  -- … von insgesamt Y Durchgängen (Stand beim Tippen; kommt später ein Block dazu, wird Y größer)
  total_turns integer not null,
  created_at timestamptz not null default now()
);
create index if not exists tournament_tips_tournament_idx on public.tournament_tips (tournament_id);

-- Zugriff nur über die App (Server mit Service-Schlüssel), nicht direkt von außen
alter table public.tournament_tips enable row level security;
