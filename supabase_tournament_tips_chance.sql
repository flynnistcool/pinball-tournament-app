-- 🔮 Tippspiel – Nachtrag (Nutzer 2026-12-16): Chance im Moment des Tippens mitspeichern
-- Rundensieger = aktuelle Admin-Siegchance an diesem Flipper (auf 100 % umgerechnet),
-- Plätze 1–3 = aktuelle 🎲 Platz-Verteilung. Damit bleiben die Punkte eines Tipps fest,
-- auch wenn sich die Siegchance später (Form heute) noch verschiebt.
-- Nur Ergänzung (leer erlaubt) – vorhandene Tipps bleiben unverändert. Mehrfach ausführen schadet nicht.

alter table public.tournament_tips add column if not exists chance double precision;
