# CIO Office PI Outcome Board

Eén gedeeld bord waarop de teams van het CIO Office richting PI-outcomes plannen en bijhouden hoe ver ze zijn: outcomes per CIO Office-doel en per team, met key results, mijlpalen per iteratie en afhankelijkheden tussen teams. Wijzigingen zijn direct zichtbaar voor iedereen die het bord open heeft.

Teams: Architectuur, Privacy, Security, IT Foundation ART, Data Office, AI Hub, Kantoorautomatisering (KA), LACE en Business Strategy Office.

Het bord is gebaseerd op het [LACE PI Outcome Board](https://github.com/pietermeijer91/lacepioutcomeboard) en werkt op dezelfde manier. Nieuw zijn de teams.

**Zonder database (lokale modus):** zolang er geen Supabase is ingesteld, opent https://pietermeijer91.github.io/ciopioutcomeboard/ met voorbeelddata en bewaart het je wijzigingen in je eigen browser. Collega's zien jouw wijzigingen niet. Met *Voorbeelddata terugzetten* of *Leeg beginnen* (balk bovenaan) begin je opnieuw. De namen en cijfers in de voorbeelddata zijn verzonnen.

**Demo:** `?demo` achter het adres toont de voorbeelddata zonder iets te bewaren.

## Opbouw van het bord

Van links naar rechts: **CIO Office-doel → Team → PI-outcome → mijlpalen per iteratie**.

- **Teamkaarten** boven het bord: per team het aantal outcomes, de voortgang, de laatste check-in, een stip per outcome (status) en op welk team het wacht. Klik op een team om alleen zijn outcomes te zien; de cijfers bovenaan en het jaaroverzicht volgen mee. Klik nog een keer om weer alle teams te zien.
- **Afhankelijkheden tussen teams**: geef bij een mijlpaal aan waar hij op wacht, ook als dat een mijlpaal van een ander team is. Het bord tekent een lijn, en op het kaartje staat "wacht op SEC" (of een ander team), ook als je op één team filtert.
- **Cascadering**: boven de CIO Office-doelen staan de **EDSN-doelen** (PI-instellingen › OGSM). Elk CIO Office-doel draagt bij aan een EDSN-doel. Op het bord staat per EDSN-doel een band met daaronder zijn CIO Office-doelen, teams en outcomes. De tab **Cascadering** toont dezelfde keten als boom: EDSN-doel → CIO Office-doel → team → outcome, met de voortgang per niveau.
- **Doelvoortgang**: de voortgang van een CIO Office-doel is het gemiddelde van zijn KPI's (OGSM Measures) en de outcomes die eraan hangen; die van een EDSN-doel het gemiddelde van zijn CIO Office-doelen.
- **Doel aanpassen**: klik op ✎ bij een doel op het bord, op een EDSN-band of op een doel in de Cascadering. Je past daar titel, code, kleur, strategie, eigenaar en EDSN-doel aan en ziet de KPI's en outcomes van het doel.
- **Jaaroverzicht** (tab): alle PI's van het jaar op een tijdlijn, per team de outcomes per PI (huidige PI in de kleur van de status, vorige PI's behaald of niet, de parkeerplaats als gepland), de mijlpalen op hun datum en de KPI's maand voor maand. Met ‹ › kies je een ander jaar. Klik op een outcome of mijlpaal om hem te openen.
- **OGSM Measures** (tab): per CIO Office-doel meerdere KPI's met eigenaar, eenheid, startwaarde (januari) en doel (december). Vul elke maand de gemeten waarde in; de status (Op koers, Aandacht, Achter, Behaald) vergelijkt die met een rechte lijn van start naar doel. Bij het doel op het bord zie je een stip per KPI. Met de knop **KR** koppel je een KPI aan key results van outcomes: de waarde van de huidige maand rekent dan automatisch mee (gemiddeld % gerealiseerd of de som van de waarden); eerdere maanden blijven staan.
- **Maandrapportage** (knop rechts in de tabbalk): per CIO Office-doel de KPI's met de stand van de maand, het verschil met de vorige maand en de status, en per team aan welke strategie het werkt, de outcomes, de highs en lows van de maand, de mijlpalen van de komende maand en wat het team van het MT nodig heeft (besluiten, risico's, wachten op een ander team). Bovenaan een samenvatting voor het MT, onderaan alle risico's en afhankelijkheden. Alles komt automatisch uit het bord; met *Afdrukken of PDF* maak je er een A4 van.
- **Volgende PI starten** (PI-instellingen): de outcomes van de huidige PI gaan naar het jaaroverzicht, de parkeerplaats wordt de nieuwe PI.
- **IT Foundation ART** plant in een eigen PI Planning. Op dit bord staan alleen de PI-objectives van de ART, als outcomes.
- **Leesbaarheid**: met 9 teams wordt het bord snel vol. Afspraak: hooguit 3 committed outcomes per team per PI. Run-werk hoort niet als outcome op het bord.

De rest werkt zoals op het LACE-bord: key results met verloop, check-ins, commitment en business value (predictability), leerpunten, kwaliteit van de outcome, parkeerplaats voor de volgende PI, Management Review (van het CIO Office MT), vakanties en feestdagen en exporteren als PNG of PDF. De Planner en de Weekly sync zitten niet in dit bord.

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
Open het bord, kies **PI-instellingen** en vul onder OGSM de ambitie en de doelen van het CIO Office in. De KPI's per doel vul je in op het tabblad **OGSM Measures**. Bij **Teams** kun je per team een eigenaar zetten. Daarna koppel je outcomes aan een doel en een team via Bewerken (✎).

### Lokaal draaien
```bash
python3 -m http.server 8000
# open http://localhost:8000/?demo
```

## Datamodel
| Tabel | Inhoud |
|---|---|
| `ogsm` | ambitie (`objective`), EDSN-doelen (`edsn`), CIO Office-doelen (`goal`, met `parent_ref` naar het EDSN-doel) en teams (`cio`) |
| `measures` | KPI's per CIO Office-doel (OGSM Measures): naam, eenheid, start, doel, eigenaar, jaar en een waarde per maand |
| `outcomes` | titel, eigenaar, doel (`ogsm_ref`), team (`cio_ref`), PI (`pi`), commitment, business value, parkeerplaats, en als JSON key results, check-ins en haalbaarheid |
| `milestones` | outcome, iteratie, titel, soort, status, leerpunt, besluit, `depends_on`, committed |
| `decisions` | briefjes van het Management Review-bord |
| `absences` | vakanties, afwezigheid, feestdagen en schoolvakanties |
| `settings` | één rij `pi`: naam, startdatum, iteratielengte, aantal iteraties, IP-iteratie, naam volgende PI |

Het volledige schema staat in `supabase/schema.sql`. Bij gelijktijdig typen in hetzelfde veld wint de laatst opgeslagen wijziging.

## Samenwerken
- **Meebouwen met Claude Code:** open de repo in Claude Code. `CLAUDE.md` vertelt hoe het bord in elkaar zit en welke afspraken gelden.
- **Werkwijze:** werk op een eigen branch en open een pull request; `main` gaat direct live. Het PR-sjabloon bevat de checklist.
- **Databasewijzigingen:** als nieuw, genummerd bestand in `supabase/migrations/`, en draaien in Supabase vóórdat de pull request wordt gemerged.
- **Testen:** `index.html?demo` in de browser, of `node test/smoke.js` (Playwright).
