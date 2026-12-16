# CLAUDE.md – Pinball-Turnier-App

Turnierverwaltung für Flipper-Turniere (iPad-optimierte PWA) mit Handy-Seite für Spieler, TV-Ansicht, Flipper-Displays/LED und Stern-Anbindung. Sprache der UI und Kommunikation: **Deutsch**.
Stand dieser Datei: 2026-12-16. Das Programm wächst ständig – im Zweifel **im Code nachsehen statt annehmen**.

## Stack
Next.js 14 (App Router) · React 18 · TypeScript (strict, aber viele Dateien `@ts-nocheck`) · Tailwind 3 · Supabase (Postgres, Auth, Storage `avatars` + Score-Fotos) · recharts · @dnd-kit · qrcode · Google Vision REST (OCR) · Hosting: Vercel Pro (Push auf `main` = Deploy) · Repo: GitHub.

## Befehle
- `npm run dev` – lokal auf http://localhost:3000 (Achtung: `.env.local` zeigt auf die **Produktions-DB**)
- `npx tsc --noEmit --incremental false` – Typprüfung (Pflicht nach jeder Änderung)
- `npm run build` – Build-Gate vor jedem Push, **nie im Projektordner** (stört den laufenden Dev-Server), sondern in einem Worktree unter `%TEMP%\claude\pb-buildcheck` mit Junction auf `node_modules` + Platzhalter-`.env.local`; Junction vor `git worktree remove` lösen und prüfen, dass `node_modules\next` noch existiert.
- Keine Tests vorhanden; ESLint nicht konfiguriert. Reine `lib/`-Logik lässt sich per `typescript.transpileModule` in einen Temp-Ordner übersetzen und mit `node` nachrechnen.

## Env-Variablen (Werte nie lesen/ausgeben)
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (nur Server), `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `GOOGLE_CLOUD_VISION_API_KEY`, `CRON_SECRET` (Stern-Wecker), `LIVE_ELO_ENABLED` (Altcode).

## Architektur
- Client-Komponenten rufen `fetch('/api/...')`; Route-Handler nutzen `supabaseAdmin()` aus `lib/supabaseServer.ts` (Service-Role → **RLS greift nicht**, Autorisierung liegt bei `middleware.ts`). Neue GET-Routen: `revalidate = 0` + `fetchCache = "force-no-store"`.
- `middleware.ts`: öffentlich sind `/public`, `/p`, `/s`, `/api/public`, `/api/health`, `/api/ocr` (+ Startseite); alles andere braucht eine Supabase-Session. Rolle nur über `app_metadata`.
- Handy-Routen unter `/api/public/me/*`, `/api/public/tips` usw. sind öffentlich, prüfen aber den **QR-Token** des Spielers (`lib/playerLink.ts` → `readPlayerToken`).
- Kein Realtime – Polling, sparsam halten (Vercel-CPU + Supabase-Egress): Admin 12 s mit 🌿 Sparmodus (`lib/pollSaver.ts`, ruhig → 30/60 s), Handy 6 s, TV 5 s; nichts im Hintergrund-Tab, nichts nach Turnierende. Displays/LED teilen Abfragen (`lib/supabaseDeviceCache.ts`).
- Hauptbereiche:
  - **Admin** `app/t/page.tsx` (~18k Zeilen, `@ts-nocheck`): `AdminHome` (Tabs) → `Dashboard` (Live-Turnier) → `RoundMatchesCard` (Score-Eingabe, OCR, Startreihenfolge), `LeaderboardsTab`, Timer/Overlays, Ansagen. Dazu `app/t/PlayersTab.tsx`, `app/t/LocationsTab.tsx`. Neue UI als Komponente in `components/` und dort nur einbinden.
  - **Handy (Spieler)** `/s/<code>/spieler/<token>` → `components/PlayerPhone.tsx` (Reiter Mein Match · Bilanz · Turnier · 🔮 Tippen).
  - **TV** `/s/<code>/tv` (`app/s/[code]/tv/page.tsx`), **Rückblick** `/s/<code>/rueckblick`, öffentliche Turnierseite `/s/<code>`, Profil `/p/<id>`, Übersicht `/public`, Stern `/stern`.
  - **Logik**: `app/api/rounds/create` (Paarungen aller Formate), `app/api/match_players/set-score|set-position` (Ergebnis, Match-/Rundenabschluss, Elimination), `app/api/tournaments/recalc-elo` (Elo, maßgeblich; Buchungsprinzip `lib/eloBooking.ts`/`eloLedger.ts`), `app/api/tournaments/finish` (tournament_results).
  - **Finale**: neu `lib/finalStage*.ts`, `lib/finaleGames*.ts` + `app/api/final-stage/*` (Jeder gegen jeden, Super-Finale-Blöcke, K.-o., Doppel-K.-o., Vorteile, Pausieren); alt `lib/finals.ts` + `app/api/finals/*` (Super-Finale Race).
  - **Ticker/Meldungen** `lib/feed*.ts` (`tournament_feed`), **Abenteuer** `lib/adventure*.ts`, **Stern** `lib/stern/*`, **Best-Score** `lib/bestScore*.ts`.
- Formate: matchplay, timeplay, swiss, round_robin, dyp_round_robin, elimination, rotation (= Round the Pinball), best_score.

## Round the Pinball (rotation) – Begriffe
- **Runde = 1 Flipper** (je Maschine eine Runde mit einem Match; alle Spieler spielen ihn nacheinander).
- **Durchgang** = jeder spielt gleichzeitig an einem anderen Flipper (8 Spieler → 8 Durchgänge); Scores verschiedener Flipper sind nicht vergleichbar.
- **Block** = zusammen angelegte Runden (gleiches `rounds.created_at`), nur wenn Flipperzahl nicht passt/nachgelegt wird. Helfer: `lib/rotationTurn.ts` (`rotationProgress`, `rotationWaveMap`, `rotationBlocksFrom`, `rotationActiveMap`).
- Timer: `tournaments.rotation_timer`; Reparaturen/Nachspielzeit `lib/rotationRepairs*.ts`.

## Chancen / Prognosen (nicht verwechseln)
- **Siegchance im Match** `lib/favorite.ts` (`favoriteBreakdown`): Schnitt der Duell-Chancen (Summe = n/2!), aus Elo + Ø am Flipper + Form heute + Bilanz am Flipper. Gleich in Admin, Handy (`PhoneMatchInsights`), TV.
- **Leaderboard-% Finale/Podest/Sieg** `lib/finalOdds.ts` (Hook `components/TournamentOdds.tsx`): Simulation des restlichen Abends, `placeDist` = 🎲 Platz-Verteilung. Nicht bei Bots.
- **📐 Normalfall**: jeder spielt seinen Ø → ein Platz.
- **🔮 Tippspiel** `lib/tips.ts` (Rechnung) + `lib/tipsServer.ts` + `app/api/public/tips` + `components/PhoneTips.tsx` – Stufe 1 nur RtP.

## Datenbank
- Kern: tournaments, players, machines, rounds, matches, match_players, profiles, locations, location_machines, machine_tasks, tournament_ratings (Elo vor Turnier), tournament_results, standings, app_settings, profile_links, filter_presets.
- Finale: final_stages, final_stage_players, final_stage_games, final_duels (neu) · finales, final_players, final_games (alt).
- Weitere: tournament_feed(+_state), score_photos, best_score_games/queue, tournament_tips, single_play_runs, single_play_ball_events, adventure_runs/heroes/maps, stern_* (mehrere).
- **Die `supabase_*.sql`-Dateien im Root zeigen nicht das vollständige Live-Schema** – vor Schema-Annahmen im Code (`.from("…")`) bzw. beim Nutzer nachfragen. Bekannt: `tournaments.season_year` und `best_of` gibt es live NICHT.
- Schemaänderungen: als neue SQL-Datei im Repo ablegen, **nie selbst ausführen** – der Nutzer führt sie im Supabase SQL-Editor aus. Nur additive, rückwärtskompatible Änderungen (Spalten mit Default/NULL), da die laufende Produktion dieselbe DB nutzt. Code so schreiben, dass er ohne die neue Spalte weiterläuft (Fehler abfangen, Hinweis „SQL ausführen“).

## Bekannte Fallstricke (nicht „nebenbei“ ändern – erst besprechen)
- Punkteberechnung ist an mehreren Stellen unterschiedlich implementiert (stats, finish, rounds/create, standings, finals/start, season). `lib/points.ts` nicht ändern ohne Rücksprache.
- Elo existiert in `recalc-elo` (maßgeblich), `matches/submit` (Altcode) und `finals/add-game`. Bots zählen nie für Elo; Bot-Daten in Statistiken nur aus beendeten Turnieren.
- Task-Felder an `matches`: `task_text` (rounds/create, load) vs. `task_title/description/difficulty` (set-machine).
- Match-Status: `open`/`finished` (set-score schreibt teils `complete`).
- Keine Transaktionen, keine Pagination (Supabase-Limit 1000 Zeilen).
- `/t/<code>` leitet auf `/t` um; die öffentliche Turnierseite ist `/s/<code>`.
- `@ts-nocheck` in `page.tsx`: tsc findet dort keine doppelten Namen/undefinierten Variablen – vor Imports greppen, Gültigkeit von Variablen selbst prüfen.
- Tote Dateien (nicht bearbeiten, nicht als Vorlage nutzen): `app/t/test*.tsx`, `pageon.tsx`, `page - *.tsx`, `page copy.tsx`, `page_Sicherung.tsx`, `*Kopie*`, `route - *.ts`, `lib/logic.ts`, `components/{RoundMatches,RoutePill,HeaderLogout,DrainPieChart,test}.tsx`, `app/settings/*`, `public/page.tsx`.

## Arbeitsregeln für Claude
- Vor jeder Dateiänderung, Paketinstallation, DB-Änderung, Commit oder Push um Erlaubnis fragen. Keine `.env*`-Inhalte lesen.
- **Erst im Code nachsehen, dann vorschlagen** – keine Annahmen über Modi, Datenstrukturen oder vorhandene Rechnungen. Vorhandene Funktionen wiederverwenden statt neu rechnen.
- Änderungen klein und lokal halten; bestehendes Verhalten nicht verändern, außer es ist ausdrücklich gewünscht.
- Vor Änderungen an einer API-Route alle Aufrufer suchen (`grep "/api/<pfad>"` in `app/` + `components/`), vor Änderungen an DB-Spalten alle `.from("<tabelle>")`-Stellen.
- Neue Logik möglichst als reine Funktionen in `lib/` (testbar), neue UI als eigene Komponente statt weiterer Code in `page.tsx`.
- Neue Dateien ohne `@ts-nocheck`; API-Antworten einheitlich `{ ok: true, ... }` / `{ ok: false, error }` mit passendem HTTP-Status.
- Nach jeder Änderung: `npx tsc --noEmit --incremental false`; bei größeren Änderungen Build (siehe oben) und Hinweis auf manuelle Testschritte.
- Git: aussagekräftige Commit-Messages (nicht „page“); Push auf `main` nur nach ausdrücklichem „hochladen“ des Nutzers. Nur die eigenen Dateien stagen – der Nutzer hat oft fremde offene Änderungen im Arbeitsverzeichnis.
