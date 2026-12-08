# CIO Office PI Outcome Board

Eén gedeeld bord waarop de teams van het CIO Office richting PI-outcomes plannen en bijhouden hoe ver ze zijn: outcomes per CIO Office-doel en per team, met key results, mijlpalen per iteratie en afhankelijkheden tussen teams. Wijzigingen zijn direct zichtbaar voor iedereen die het bord open heeft.

Teams: Architectuur, Privacy, Security, IT Foundation ART, Data Office, AI Hub, Kantoorautomatisering (KA), LACE en Business Strategy Office.

Het bord is gebaseerd op het [LACE PI Outcome Board](https://github.com/pietermeijer91/lacepioutcomeboard) en werkt op dezelfde manier. Nieuw zijn de teams.

**Demo met voorbeelddata:** open `index.html?demo` (na het publiceren: `https://pietermeijer91.github.io/ciopioutcomeboard/?demo`). De namen en cijfers in de demo zijn verzonnen en er wordt niets opgeslagen.

## Opbouw van het bord

Van links naar rechts: **CIO Office-doel → Team → PI-outcome → mijlpalen per iteratie**.

- **Teamkaarten** boven het bord: per team het aantal outcomes, de voortgang, de laatste check-in, een stip per outcome (status) en op welk team het wacht. Klik op een team om alleen zijn outcomes te zien; de cijfers bovenaan, de Planner en de Weekly sync volgen mee. Klik nog een keer om weer alle teams te zien.
- **Afhankelijkheden tussen teams**: geef bij een mijlpaal aan waar hij op wacht, ook als dat een mijlpaal van een ander team is. Het bord tekent een lijn, en op het kaartje staat "wacht op SEC" (of een ander team), ook als je op één team filtert.
- **IT Foundation ART** plant in een eigen PI Planning. Op dit bord staan alleen de PI-objectives van de ART, als outcomes.
- **Leesbaarheid**: met 9 teams wordt het bord snel vol. Afspraak: hooguit 3 committed outcomes per team per PI. Run-werk gaat naar *Run & overig* in de Planner.

De rest werkt zoals op het LACE-bord: key results met verloop, check-ins, commitment en business value (predictability), leerpunten, kwaliteit van de outcome, parkeerplaats voor de volgende PI, Management Review (van het CIO Office MT), vakanties en feestdagen, Planner, Weekly sync en exporteren als PNG of PDF.

## Installeren

### 1. Supabase-project
Gebruik een **eigen** Supabase-project, los van het LACE-bord.
1. Maak een project aan op supabase.com (de gratis tier is genoeg).
2. Open **SQL Editor**, plak `supabase/schema.sql` en kies **Run**.
3. Voer daarna `supabase/seed.sql` uit: dat zet de 9 teams klaar.
4. Maak bij **Authentication > Users** een gebruiker aan voor het gedeelde account (bijv. `ciobord@…`) met als wachtwoord het wachtwoord van het bord plus een vaste toevoeging (`passwordSuffix`, Supabase eist minimaal 6 tekens).

### 2. Configuratie
Vul `config.js` met de **Project URL** en de **anon public key** (Project Settings > API), en met `boardEmail` en `passwordSuffix`. De anon key staat zichtbaar in de pagina; zonder wachtwoord geeft hij geen toegang tot de data. Gebruik nooit de `service_role`-key in de frontend.

### 3. Publiceren
GitHub: Settings > Pages > Deploy from a branch > `main` / root. Het bord staat dan op `https://pietermeijer91.github.io/ciopioutcomeboard/`.

### 4. Doelen invullen
Open het bord, kies **PI-instellingen** en vul onder OGSM de ambitie en de doelen van het CIO Office in. Bij **Teams** kun je per team een eigenaar zetten. Daarna koppel je outcomes aan een doel en een team via Bewerken (✎).

### Lokaal draaien
```bash
python3 -m http.server 8000
# open http://localhost:8000/?demo
```

## Datamodel
| Tabel | Inhoud |
|---|---|
| `ogsm` | ambitie (`objective`), CIO Office-doelen (`goal`) en teams (`cio`) |
| `outcomes` | titel, eigenaar, doel (`ogsm_ref`), team (`cio_ref`), commitment, business value, parkeerplaats, en als JSON key results, check-ins en haalbaarheid |
| `milestones` | outcome, iteratie, titel, soort, status, leerpunt, besluit, `depends_on`, committed |
| `tasks` | taken van de Planner |
| `decisions` | briefjes van het Management Review-bord |
| `absences` | vakanties, afwezigheid, feestdagen en schoolvakanties |
| `settings` | één rij `pi`: naam, startdatum, iteratielengte, aantal iteraties, IP-iteratie, naam volgende PI |

Het volledige schema staat in `supabase/schema.sql`. Bij gelijktijdig typen in hetzelfde veld wint de laatst opgeslagen wijziging.

## Samenwerken
- **Meebouwen met Claude Code:** open de repo in Claude Code. `CLAUDE.md` vertelt hoe het bord in elkaar zit en welke afspraken gelden.
- **Werkwijze:** werk op een eigen branch en open een pull request; `main` gaat direct live. Het PR-sjabloon bevat de checklist.
- **Databasewijzigingen:** als nieuw, genummerd bestand in `supabase/migrations/`, en draaien in Supabase vóórdat de pull request wordt gemerged.
- **Testen:** `index.html?demo` in de browser, of `node test/smoke.js` (Playwright).
