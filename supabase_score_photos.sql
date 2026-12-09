-- 📷 Score-Fotos (Beweisfotos vom Handy) – Nutzer 2026-12-08
-- Additiv und rückwärtskompatibel: bestehende Turniere bekommen photo_required = false (wie bisher).
-- Einmal im Supabase SQL-Editor ausführen.

-- 1) Schalter pro Turnier: "📷 Foto-Pflicht" (Handy darf Scores nur mit Foto speichern)
alter table public.tournaments
  add column if not exists photo_required boolean not null default false;

-- 2) Ein Eintrag pro hochgeladenem Foto (Datei liegt im Speicher-Bucket "score-photos")
create table if not exists public.score_photos (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  match_id uuid not null references public.matches(id) on delete cascade,
  uploaded_by uuid references public.players(id) on delete set null,
  -- für wessen Scores das Foto als Beweis gespeichert wurde (beim Speichern gesetzt)
  player_ids uuid[] not null default '{}',
  path text not null,
  created_at timestamptz not null default now()
);
create index if not exists score_photos_tournament_idx on public.score_photos (tournament_id);
create index if not exists score_photos_match_idx on public.score_photos (match_id);

-- Zugriff nur über den Server (Service-Role) – direkt von außen nichts lesbar
alter table public.score_photos enable row level security;

-- 3) Privater Speicher-Bucket für die Fotos (nicht öffentlich, Anzeige nur über zeitlich begrenzte Links)
insert into storage.buckets (id, name, public)
values ('score-photos', 'score-photos', false)
on conflict (id) do nothing;

-- 4) (Nachtrag 2026-12-09) erkannter Text vom Foto – für "↩️ Score übernehmen" in der Foto-Galerie
--    Kann gefahrlos auch nachträglich/erneut ausgeführt werden.
alter table public.score_photos
  add column if not exists ocr_text text;
