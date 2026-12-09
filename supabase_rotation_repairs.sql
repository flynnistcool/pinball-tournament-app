-- 🔧 Round the Pinball: Flipper-Reparaturen (Zeit-Gutschrift) + ⏱️ Nachspielzeit
-- Speichert Meldungen/Gutschriften und die Nachspielzeit als JSON am Turnier (lib/rotationRepairs.ts).
-- Nur eine neue, leere Spalte – bestehende Daten bleiben unverändert. Mehrfach ausführbar.

alter table public.tournaments
  add column if not exists rotation_repairs jsonb;
