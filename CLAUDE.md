# CIO Office PI Outcome Board — instructies voor Claude Code

Gedeeld planningsbord van het CIO Office van EDSN, met 9 teams: Architectuur, Privacy, Security, IT Foundation ART, Data Office, AI Hub, Kantoorautomatisering (KA), LACE en Business Strategy Office. PI-outcomes hangen aan een CIO Office-doel en een team, met key results en mijlpalen per iteratie (één rij per outcome), plus check-ins, business value en leerpunten. Gebaseerd op het SAFe PI Outcome Planning Board en op de code van het LACE PI Outcome Board (`pietermeijer91/lacepioutcomeboard`).

Live: https://pietermeijer91.github.io/ciopioutcomeboard/ — alles wat op `main` staat gaat direct live. Demo: `index.html?demo`.

## Opbouw
- **Geen build-stap, geen framework.** `index.html` (opmaak), `styles.css`, `app.js` (alle logica, vanilla JS in één IIFE), `config.js` (Supabase-URL en anon key). Zolang `supabaseUrl` leeg is, laadt `index.html` vanzelf `test/demo-data.js` in **lokale modus**: voorbeelddata, en wijzigingen worden bewaard in `localStorage` (`cio-local-db-v1`) van die browser. Met `?demo` is het de gewone demomodus: niets wordt bewaard.
- **Supabase** (Postgres + Realtime) via de UMD-build van `@supabase/supabase-js@2.45.4` van jsDelivr. **Wachtwoord, geen persoonlijke accounts**: het startscherm vraagt het wachtwoord en logt in met één gedeeld Supabase-account (`boardEmail` in `config.js`; accountwachtwoord = wachtwoord + `passwordSuffix`). Alleen `authenticated` mag lezen en schrijven, `anon` niets. Nieuwe tabellen dus ook `to authenticated`. `index.html?demo&login` test het wachtwoordscherm (wachtwoord `CIO`). Zet nooit een `service_role`-key in de code.
- **Eigen opslag per browser**: sleutels in `localStorage` beginnen met `cio-` (bijv. `cio-pi-view-v1`, `cio-bord-auth`). Het LACE-bord draait op hetzelfde domein (`pietermeijer91.github.io`) en gebruikt `lace-`; hergebruik die namen niet, anders delen de borden hun login en instellingen.
- **Datamodel** (zie `supabase/schema.sql`). De kolomnamen komen van het LACE-bord, zodat de code gedeeld kan blijven:
  - `ogsm`: `kind = 'objective'` (één rij `id = 'objective'`, de ambitie van het CIO Office), `kind = 'goal'` (CIO Office-doel, eerste kolom: `code`, `title`, `strategy`, `measure`, `owner`, `color` 1-6) en `kind = 'cio'` (**team**, tweede kolom: `code` zoals SEC, `title`, `measure` als toelichting, `owner`).
  - `outcomes`: `ogsm_ref` (CIO Office-doel), `ogsm_extra` (extra doelen), `cio_ref` (**team**), `pi` (naam van de PI; `''` = de huidige PI uit `settings.pi_name`), titel, `sort_order`, `owner`, `commitment`, `bv_planned`, `bv_actual`, en JSON: `krs` (`{id,text,kind,curve,start,target,current,unit}`), `checkins`, `checks` (haalbaarheid), `parked` (parkeerplaats volgende PI). `hypothesis` en `contribs` bestaan nog maar worden niet getoond.
  - `milestones`: `row_ref` (outcome-id), `iter`, `type` (`fixed`/`learn`/`sync`/`release`), `status`, `learning`, `decision`, `depends_on` (mijlpaal-id's, ook van andere teams), `committed` (false = uncommitted).
  - `measures` (**OGSM Measures**): KPI's per CIO Office-doel: `goal_ref`, `title`, `unit`, `start` (begin jaar), `target` (eind jaar), `owner`, `year`, `values` (JSON, `{"2027-01": 12, …}`). In de app heet `goal_ref` `goal` (`KEYMAP`).
  - `decisions` (Management Review van het CIO Office MT), `absences` (vakanties, feestdagen, schoolvakanties), `settings` (één rij `pi`: de huidige PI). De oude tabel `tasks` (Planner) wordt niet meer gebruikt.
- **Teams in de app**: `renderTeams()` tekent de teamkaarten boven het bord (`#teams`, klassen `.teamcard`, `.tm-*`): aantal outcomes, voortgang, laatste check-in, een stip per outcome en `waitsOn()` (op welk ander team mijlpalen van dit team wachten). Klik zet `S.team`; `sortedOutcomes()` geeft dan alleen de outcomes van dat team (bord, cijfers bovenaan, jaaroverzicht). `boardOutcomes()` geeft alle outcomes van de huidige PI (`isCurrent()`: niet geparkeerd en `pi` leeg of gelijk aan de huidige PI). `crossTeam(m)` zet "wacht op …" op een mijlpaalkaartje als een voorganger bij een ander team hoort.
- Op het bord: `ogsmGroups` (doel) → `cioGroups` (team) → outcome-rijen, met lijnen in `drawDeps()`.
- In `app.js` heten velden camelCase; `KEYMAP` vertaalt naar de snake_case-kolommen (`toRow`/`fromRow`). Nieuwe kolom met een andere naam? Voeg hem toe aan `KEYMAP`.
- Schrijven gaat via `queue(col, id, patch, delay)` (optimistisch lokaal bijwerken, daarna debounced `update`). Realtime-events en `loadAll()` leggen openstaande wijzigingen eroverheen (`overlay`).
- Vier weergaven via tabs en de URL-hash: Outcome Board (standaard), `#year` (Jaaroverzicht, `renderYear()`), `#measures` (OGSM Measures, `renderMeasures()`) en `#report` (Maandrapportage, `renderReport()`, de knop rechts in de tabbalk). `renderViews()` tekent de actieve weergave; `renderAll()` ook de teamkaarten en de kop. Planner en Weekly sync zijn weggehaald.
- **PI-kalender**: `piAt(k)` rekent vanuit de huidige PI (k = 0) met gelijke PI-lengtes vooruit en terug; namen `JJ.N` tellen door (aantal PI's per jaar = 364 / PI-lengte, afgerond), `k = 1` gebruikt `settings.next_pi_name` als die is ingevuld. `outcomePi(o)` zoekt de PI van een outcome (geparkeerd = volgende PI). `pisInYear(y)` geeft de PI's die een jaar raken. `msDate()` zet een mijlpaal op het midden van zijn iteratie.
- **Volgende PI starten** (PI-instellingen, `startNextPi()`): outcomes van de huidige PI krijgen `pi` = naam van deze PI (blijven zichtbaar in het jaaroverzicht), geparkeerde outcomes worden de nieuwe PI-outcomes, startdatum en namen schuiven één PI op.
- **OGSM Measures**: `measureStats(m)` vergelijkt de laatst ingevulde maand met een rechte lijn van `start` (januari) naar `target` (december), met dezelfde drempels als key results. `goalKpiDots()` en `goalKpiList()` tonen de KPI's bij het doel op het bord. `renderMeasures()` bouwt de tabel alleen opnieuw als de structuur verandert (`S.mSig`), zodat typen niet wordt onderbroken. `S.year` is het jaar van Jaaroverzicht en Measures (`data-ynav`).
- **Maandrapportage** (`renderReport()`, maand in `S.repMonth` = jaar×12 + maand, standaard de vorige maand): per CIO Office-doel de KPI's (stand, verschil met vorige maand via `measureAt()`, status) en per team: strategie (de `strategy` van de doelen waar de outcomes van het team aan hangen, `goalStrategies()`), outcomes van PI's die de maand raken, highs en lows (automatisch: mijlpalen behaald/gemist/risico/over datum in de maand, check-ins met vertrouwen ≥ 4 of ≤ 2 in de maand, outcomes die behaald zijn, aandacht vragen of achterlopen), mijlpalen van de komende maand, en wat nodig is van het MT (besluiten `needed` en risico's van het Review-bord, en wachten op een ander team). Bovenaan een samenvatting, onderaan risico's en wie op wie wacht. Afdrukken zet `body.printing-report`; de `@media print`-regels tonen dan alleen de rapportage (A4 liggend). Niets in de rapportage wordt apart ingevuld.
- Klassenamen controleren op botsingen (teamkaarten heten `.teamcard`, jaaroverzicht `.y*`, measures `.m*`/`.kpi*`).

## Afspraken
- **Alle tekst in de interface is Nederlands**, kort en concreet. Termen uit SAFe (PI, ART, IP-iteratie, Inspect & Adapt, business value, predictability) blijven zoals ze zijn.
- **Kleuren alleen via de tokens** bovenaan `styles.css`, met waarden voor licht én donker thema. Geen losse hex-waarden in componenten.
- Escapen: alle gebruikersdata die in HTML terechtkomt gaat door `esc()`.
- Toegankelijk: echte `<button>`s, `aria-label` op icoonknoppen, klikdoelen ±44px waar het kan.

## Databasewijzigingen
1. Maak een nieuw, genummerd bestand in `supabase/migrations/` (`001_….sql`, `002_…`) met `add column if not exists` e.d., zodat het veilig opnieuw kan draaien.
2. Werk ook `supabase/schema.sql` bij, zodat een nieuwe installatie meteen goed is.
3. Voeg in `check()` in `app.js` een herkenbare foutmelding toe die naar de migratie verwijst.
4. **De migratie moet in Supabase gedraaid zijn vóór de code op `main` komt.** Zet dit expliciet in de pull request.

## Testen
- `index.html?demo` (lokaal of op de live site): voorbeelddata in het geheugen (`test/demo-data.js`), niets wordt opgeslagen. Zonder `?demo` en zonder Supabase: lokale modus (bewaard in de browser), met knoppen *Voorbeelddata terugzetten* en *Leeg beginnen*. De namen en cijfers zijn verzonnen. Breid de demodata uit als je nieuwe velden toevoegt.
- `node test/smoke.js` draait een browsertest in demomodus (bord, teams en filter, zijpaneel, review, vakanties, OGSM Measures, jaaroverzicht, maandrapportage, volgende PI, lokale modus, geen JS-fouten). `--shot` maakt screenshots in `test/`. Vereist Playwright (`npm i -D playwright && npx playwright install chromium`).
- Draai minimaal `node --check app.js` en de smoke-test vóór je een pull request maakt, en voeg een check toe aan `test/smoke.js` voor nieuwe functies.

## Werkwijze
- Werk op een eigen branch en open een pull request naar `main`; push niet direct naar `main`.
- Commitberichten en PR-beschrijvingen in het Nederlands.

## Versie en cache
GitHub Pages cachet bestanden tot ±10 minuten. `index.html` laadt `styles.css`, `config.js` en `app.js` met `?v=<versie>`; verhoog die versie (ook in de tekst `Versie …` onder het bord) bij elke wijziging die live gaat.
