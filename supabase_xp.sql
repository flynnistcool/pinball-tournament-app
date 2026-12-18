-- ⭐ XP + Ränge (Nutzer 2026-12-18)
-- XP werden wie die Elo als BUCHUNGEN je Turnier gespeichert:
--   * Turnier beenden → die XP dieses Turniers werden gebucht (ersetzt nur die eigenen alten Buchungen)
--   * Turnier löschen → seine Buchungen verschwinden automatisch mit (on delete cascade)
--   * Admin-Knopf „XP von Anfang an neu rechnen“ (Seite /xp) bucht alle beendeten Turniere neu
-- Single Play / Arcade / Abenteuer werden NICHT gebucht, sondern immer frisch gezählt (+2 je Spiel, max. 20 am Tag).
-- Rein additiv: eine neue Tabelle. Bestehende Daten bleiben unverändert.
-- Kann gefahrlos mehrfach ausgeführt werden. Im Supabase SQL-Editor ausführen.

-- 1) Buchungen: je Turnier, Spieler-Profil und XP-Art eine Zeile
create table if not exists public.xp_bookings (
  id bigserial primary key,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  -- XP-Art (lib/xpRules.ts XpKind), z. B. 'match', 'climb', 'eloWinner', 'record', 'tip'
  kind text not null,
  xp integer not null,
  -- wie oft (z. B. Anzahl Matches)
  n integer not null default 1,
  -- kurze Erklärung, z. B. „Platz 5 → 1“ oder „erstmals über 1700“
  note text,
  -- 'finish' = beim Turnier-Beenden gebucht, 'rebuild' = über „Neu rechnen“
  source text not null default 'finish',
  booked_at timestamptz not null default now(),
  unique (tournament_id, profile_id, kind)
);
create index if not exists xp_bookings_profile_idx on public.xp_bookings (profile_id);

-- Zugriff nur über die App (Server mit Service-Schlüssel), nicht direkt von außen
alter table public.xp_bookings enable row level security;

-- 🎭 Das Rang-Thema (Star Wars, Star Trek, …) braucht KEINE eigene Spalte: es gilt global und steht in app_settings
--    (Schlüssel 'xp_rank_theme'). Eine evtl. schon angelegte Spalte tournaments.xp_rank_theme wird nicht genutzt und stört nicht.
