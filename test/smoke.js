/*
 * Snelle test van het bord, OGSM Measures, het jaaroverzicht en de lokale modus (geen echte database).
 *
 *   node test/smoke.js             # draait de checks
 *   node test/smoke.js --shot      # maakt ook test/screenshot.png
 *
 * Vereist Playwright met Chromium:
 *   npm i -D playwright && npx playwright install chromium
 */
const path = require('path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const url = 'file://' + path.join(root, 'index.html') + '?demo';
const shot = process.argv.includes('--shot');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(8000);
  // Knoppen in het menu 'Meer': eerst het menu openen
  const more = async (sel) => { await page.evaluate(() => { document.getElementById('moreMenu').open = true; }); await page.click(sel); }; // een vastgelopen stap faalt snel in plaats van de hele test op te houden
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Externe bestanden (Supabase-bibliotheek, fonts) zijn in demomodus niet nodig.
  // Export-bibliotheek lokaal aanbieden als die er is (anders slaat de exporttest over)
  const fs = require('fs');
  const libCandidates = [path.join(root, 'node_modules/html-to-image/dist/html-to-image.js'), '/opt/npm-tools/node_modules/html-to-image/dist/html-to-image.js'];
  const lib = libCandidates.find((f) => fs.existsSync(f));
  await page.route(/^https?:\/\//, (r) => (lib && /html-to-image/.test(r.request().url()) ? r.fulfill({ path: lib, contentType: 'application/javascript' }) : r.abort()));

  const results = [];
  async function check(name, fn) {
    try { await fn(); results.push(['OK  ', name]); }
    catch (e) { results.push(['FOUT', name + ' — ' + e.message.split('\n')[0]]); }
  }
  function assert(cond, msg) { if (!cond) throw new Error(msg); }

  await check('wachtwoordscherm (demo&login)', async () => {
    await page.goto(url + '&login');
    await page.waitForSelector('#loginPw', { timeout: 5000 });
    assert(await page.locator('#app').isHidden(), 'bord zichtbaar zonder wachtwoord');
    await page.fill('#loginPw', 'cio');
    await page.click('#loginBtn');
    await page.waitForSelector('#loginMsg:not([hidden])', { timeout: 3000 });
    assert((await page.locator('#loginMsg').innerText()).includes('klopt niet'), 'geen foutmelding bij verkeerd wachtwoord');
    await page.fill('#loginPw', 'CIO');
    await page.click('#loginBtn');
    await page.waitForSelector('.row.compact', { timeout: 5000 });
  });

  await page.goto(url);
  await page.waitForSelector('.row.compact', { timeout: 5000 });

  await check('standaard alles ingeklapt: key results pas na openklappen', async () => {
    assert(await page.locator('.row.focus').count() === 0, 'er staat een outcome open bij laden');
    assert(await page.locator('#board .krs').count() === 0, 'key results zichtbaar bij eerste blik');
  });
  // Voor de volgende tests de eerste outcome openklappen
  await page.click('[data-oid="o1"] .otitle');
  await page.waitForSelector('.row.focus', { timeout: 5000 });

  await check('bord laadt met demodata', async () => {
    assert(await page.locator('.demobar').count() === 1, 'geen demobalk');
    assert(await page.locator('.row.focus, .row.compact').count() >= 2, 'outcomes ontbreken');
  });

  await check('doelen en teams: groepen, lijnen en waarschuwingen', async () => {
    assert(await page.locator('.ogcell[data-og="g1"]').count() === 1, 'groep G1 ontbreekt');
    assert(await page.locator('.ogcell[data-og="g1"]').locator('xpath=..').locator('[data-oid]').count() === 5, 'D1 heeft niet 5 outcomes');
    assert(await page.locator('.ciocell[data-cio="tarc"]').count() === 1 && await page.locator('.ciocell[data-cio="tpri"]').count() === 1, 'teamkolom ontbreekt');
    assert(await page.locator('[data-oid="o1"] > .bar').count() === 0, 'voortgangsbalk outcome staat er nog');
    assert(await page.locator('.ogcell[data-og="_none"]').count() === 1, 'groep Nog niet gekoppeld ontbreekt');
    await page.waitForTimeout(100);
    assert(await page.locator('#ogLines path.ogl').count() === 24, 'aantal lijnen doel/team klopt niet: ' + await page.locator('#ogLines path.ogl').count());
    assert(!(await page.locator('#board').innerText()).includes('Geen CIO Office-doel'), 'lege CIO-cel toont nog tekst');
    assert((await page.locator('#board .row.head').innerText()).includes('PI-outcome') && (await page.locator('#board .row.head').innerText()).length > 0 && (await page.locator('#board .ogroup.head').innerText()).includes('Team'), 'kop Team of PI-outcome ontbreekt');
    assert((await page.locator('#ogsmBanner').innerText()).includes('Voorbeeld: IT, data'), 'ambitie niet zichtbaar');
    assert(await page.locator('#ogsmBanner .ogwarn').count() === 0, 'alle doelen en teams hebben een outcome, geen waarschuwing verwacht');
    assert(await page.locator('.ogextra .ogtag').count() >= 1, 'extra doel-label ontbreekt');
    assert((await page.locator('#board').innerText()).indexOf('ART- &') < 0, 'ART-rij staat er nog');
  });

  await check('doel koppelen en doel toevoegen', async () => {
    await page.click('button[data-act="edit"][data-id="o99"]');
    await page.selectOption('#o-ogsm', 'g2');
    await page.waitForTimeout(100);
    await page.click('.dhead [data-d="close"]');
    await page.waitForTimeout(100);
    assert(await page.locator('.ogcell[data-og="g2"]').count() === 1, 'groep D2 niet verschenen');
    assert(await page.locator('.ogcell[data-og="_none"]').count() === 0, 'ongekoppelde groep had moeten verdwijnen');
    await page.click('#ogsmBanner [data-ogact="manage"]');
    await page.click('[data-d="addgoal"]:not([data-kind])');
    await page.fill('#ogList .ogedit:last-child [data-gf="title"]', 'Nieuw doel');
    await page.waitForTimeout(600);
    await page.click('.dhead [data-d="close"]');
    assert((await page.locator('#ogsmBanner').innerText()).includes('Nieuw doel heeft deze PI geen outcome'), 'waarschuwing leeg doel ontbreekt');
    await page.click('button[data-act="edit"][data-id="o99"]');
    await page.selectOption('#o-ogsm', '');
    await page.waitForTimeout(100);
    await page.click('.dhead [data-d="close"]');
  });

  await check('outcome compact op het bord', async () => {
    assert(await page.locator('#board .hyp, #board .confbox, #board details.learn').count() === 0, 'hypothese, check-in-blok of leerlog staat nog op het bord');
    assert(await page.locator('.row.focus .krs.mini li').count() >= 1, 'key results ontbreken in compacte weergave');
  });

  await check('verloop key result: pas aan het eind verlaagt de verwachting', async () => {
    const exp = async () => Number(/verwacht (\d+)%/.exec(await page.locator('[data-oid="o1"] .meta').first().innerText())[1]);
    const late = await exp();
    await page.click('button[data-act="edit"][data-id="o1"]');
    const sel = page.locator('#krList select[data-kr="k1"][data-kf="curve"]');
    assert((await sel.inputValue()) === 'late', 'demodata: k1 staat niet op Pas aan het eind');
    await sel.selectOption('');
    await page.waitForTimeout(100);
    await page.click('.dhead [data-d="close"]');
    const even = await exp();
    assert(even > late, 'verwachting niet hoger bij Gelijkmatig: ' + late + ' → ' + even);
    await page.click('button[data-act="edit"][data-id="o1"]');
    await page.locator('#krList select[data-kr="k1"][data-kf="curve"]').selectOption('late');
    await page.waitForTimeout(100);
    await page.click('.dhead [data-d="close"]');
    assert((await exp()) === late, 'terugzetten naar Pas aan het eind werkt niet');
  });

  await check('exporteren als afbeelding', async () => {
    if (!lib) return;
    await page.click('#exportMenu > summary');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click('[data-export="png"]')]);
    assert(/^CIO-Office-PI-Outcome-Board-.*\.png$/.test(dl.suggestedFilename()), 'onverwachte bestandsnaam: ' + dl.suggestedFilename());
    const out = await dl.path(); const buf = fs.readFileSync(out);
    assert(buf.length > 20000, 'afbeelding is (bijna) leeg');
    if (process.argv.includes('--shot')) fs.copyFileSync(out, path.join(__dirname, 'export.png'));
    assert(!(await page.evaluate(() => document.body.classList.contains('exporting'))), 'exportstand blijft hangen');
    await page.click('#exportMenu > summary');
    await page.click('[data-export="pdf"]');
    await page.waitForSelector('.toast:has-text("Opslaan als PDF")', { timeout: 20000 });
  });

  await check('mijlpalen ook bij ingeklapte outcome als kaartje met tekst', async () => {
    assert(await page.locator('#board .mdot').count() === 0, 'er staan nog losse ruitjes zonder tekst');
    const compact = page.locator('.row.compact').filter({ hasText: 'Eén datacatalogus voor EDSN' });
    assert((await compact.locator('.callout').first().innerText()).includes('Catalogus live'), 'titel van mijlpaal niet zichtbaar in ingeklapte rij');
  });

  await check('eigenaar rechtsboven bij doel en team', async () => {
    assert((await page.locator('.ogcell[data-og="g1"] .ogowner').innerText()).includes('Anne'), 'eigenaar doel ontbreekt');
    assert((await page.locator('.ciocell[data-cio="tarc"] .ogowner').getAttribute('title')).includes('Daan'), 'eigenaar team ontbreekt');
    await page.click('#ogsmBanner [data-ogact="manage"]');
    await page.fill('#cioList [data-g="tpri"][data-gf="owner"]', 'Voorbeeld E');
    await page.waitForTimeout(600);
    await page.click('.dhead [data-d="close"]');
    assert((await page.locator('.ciocell[data-cio="tpri"] .ogowner').getAttribute('title')).includes('Voorbeeld E'), 'nieuwe eigenaar niet zichtbaar op het bord');
  });

  await check('lijnen: speels en per lijn verschillend, maar stabiel', async () => {
    await page.waitForTimeout(150);
    const ds = await page.locator('#ogLines path.ogl').evaluateAll((els) => els.map((e) => e.getAttribute('style')));
    assert(new Set(ds).size > 1, 'alle lijnen zijn even dik: ' + JSON.stringify(ds));
    const before = await page.locator('#ogLines path.ogl').first().getAttribute('d');
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.waitForTimeout(150);
    assert((await page.locator('#ogLines path.ogl').first().getAttribute('d')) === before, 'lijn verspringt bij opnieuw tekenen');
  });

  await check('eigenaar bij een PI-outcome', async () => {
    assert((await page.locator('[data-oid="o1"] .ogowner').getAttribute('title')).includes('Daan'), 'eigenaar outcome o1 ontbreekt');
    await page.click('button[data-act="edit"][data-id="o99"]');
    await page.fill('#o-owner', 'Voorbeeld F');
    await page.waitForTimeout(600);
    await page.click('.dhead [data-d="close"]');
    assert((await page.locator('[data-oid="o99"] .ogowner').getAttribute('title')).includes('Voorbeeld F'), 'nieuwe eigenaar outcome niet op het bord');
  });

  await check('vakanties en feestdagen', async () => {
    try {
      assert(await page.locator('.abstrack .absbar').count() === 3, 'niet drie afwezigheidsbalkjes');
      assert(await page.locator('.abstrack .absband').count() === 1, 'schoolvakantie-band ontbreekt');
      assert(await page.locator('.absband .xmas .xm-light').count() >= 5, 'kerstboom met lampjes ontbreekt bij de kerstvakantie');
      assert(await page.locator('.row.head .abscnt').count() >= 1, 'teller afwezig in iteratiekop ontbreekt');
      await page.waitForTimeout(150);
      assert(await page.locator('#calLines .holshade').count() === 1, 'arcering feestdag ontbreekt');
      assert((await page.locator('.absbar[data-id="a3"]').innerText()).trim() === 'I', 'korte afwezigheid toont geen initialen');
      await more('#btnAbs');
      await page.waitForSelector('.abpanel');
      await page.fill('#abName', 'Voorbeeld H');
      await page.fill('#abStart', await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 2); return d.toISOString().slice(0, 10); }));
      await page.fill('#abEnd', await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 9); return d.toISOString().slice(0, 10); }));
      await page.click('.abform button[type="submit"]');
      assert(await page.locator('.abtrack, .abstrack .absbar', { hasText: 'Voorbeeld H' }).count() === 1, 'nieuwe vakantie niet op het bord');
      await page.click('.abitem:has-text("Voorbeeld H")');
      await page.selectOption('#abKind', 'afwezig');
      await page.click('.abform button[type="submit"]');
      assert(await page.locator('.absbar.k-afwezig', { hasText: 'Voorbeeld H' }).count() === 1, 'wijzigen naar afwezig werkt niet');
      await page.click('.abitem:has-text("Voorbeeld H")');
      await page.click('[data-ab="del"]');
      assert(await page.locator('.absbar', { hasText: 'Voorbeeld H' }).count() === 0, 'verwijderen werkt niet');
      await page.fill('#abName', 'X'); await page.fill('#abStart', '2027-01-10'); await page.fill('#abEnd', '2027-01-01');
      await page.click('.abform button[type="submit"]');
      assert(!(await page.locator('#abMsg').isHidden()), 'geen melding bij einddatum voor begindatum');
      await page.keyboard.press('Escape');
      assert(await page.locator('.abpanel').count() === 0, 'paneel sluit niet met Escape');
      await page.click('.absbar[data-id="a1"]');
      assert((await page.locator('#abName').inputValue()) === 'Eva', 'klik op balkje opent niet het juiste item');
    } finally {
      await page.evaluate(() => { const c = document.querySelector('#abRoot [data-ab="close"]'); if (c) c.click(); });
    }
  });

  await check('Management Review-bord', async () => {
    try {
      assert((await page.locator('#rvCount').innerText()).trim() === '4', 'teller open items klopt niet: ' + await page.locator('#rvCount').innerText());
      assert(await page.locator('[data-oid="o1"] .rvtag.rv-risk').count() === 1, 'risico-label op outcome ontbreekt');
      await page.click('#btnReview');
      await page.waitForSelector('.rvpanel');
      assert(await page.locator('.rvq').count() === 4, 'niet vier vakken');
      assert(await page.locator('.rvq.q-risk .rvnote').count() === 2, 'risks niet zichtbaar');
      assert((await page.locator('.rvnote[data-id="d5"] .rvdue').innerText()).includes('Te laat'), 'te late actie niet gemarkeerd');
      await page.fill('.rvq.q-needed .rvadd', 'Budget voor tooling');
      await page.press('.rvq.q-needed .rvadd', 'Enter');
      assert(await page.locator('.rvq.q-needed .rvnote', { hasText: 'Budget voor tooling' }).count() === 1, 'toevoegen werkt niet');
      await page.click('.rvq.q-needed .rvnote:has-text("Budget voor tooling")');
      await page.fill('.rvedit [data-rf="owner"]', 'Voorbeeld G');
      await page.selectOption('.rvedit [data-rf="outcome"]', 'o2');
      await page.selectOption('.rvedit [data-rf="kind"]', 'confirmed');
      await page.waitForTimeout(600);
      assert(await page.locator('.rvq.q-confirmed .rvnote', { hasText: 'Budget voor tooling' }).count() === 1, 'verplaatsen via Vak werkt niet');
      await page.click('.rvedit [data-rv="done"]');
      await page.dragAndDrop('.rvnote[data-id="d3"]', '.rvq.q-action', { targetPosition: { x: 40, y: 20 } });
      assert(await page.locator('.rvq.q-action .rvnote[data-id="d3"]').count() === 1, 'slepen naar Actions werkt niet');
      await page.selectOption('#rvFilter', 'o1');
      assert(await page.locator('.rvnote[data-id="d4"]').count() === 0, 'filter op outcome werkt niet');
      await page.keyboard.press('Escape');
      assert(await page.locator('.rvpanel').count() === 0, 'paneel sluit niet');
      await page.click('[data-oid="o1"] .rvtag.rv-risk');
      assert((await page.locator('#rvFilter').inputValue()) === 'o1', 'label opent paneel niet gefilterd op outcome');
      await page.click('.rvhead [data-rv="close"]');
    
    } finally {
      await page.evaluate(() => { const c = document.querySelector('#rvRoot [data-rv="close"]'); if (c) c.click(); });
    }
  });

  await check('uitgeklapte outcome: bredere kolom en key results volledig leesbaar', async () => {
    assert(await page.locator('#board.has-focus').count() === 1, 'bord krijgt geen bredere outcome-kolom');
    const ws = await page.locator('.row.focus .krs.mini .kt').first().evaluate((e) => getComputedStyle(e).whiteSpace);
    assert(ws === 'normal', 'key result wordt nog afgekapt');
  });

  await check('outcomes compact: geen grote Bewerken-knoppen, labels op één regel', async () => {
    assert(await page.locator('#board .minibtns .mini.edit').count() === 0, 'grote Bewerken-knop staat nog op het bord');
    assert(await page.locator('[data-oid="o1"] .oedit').count() === 1, 'potlood-knop ontbreekt');
    assert(await page.locator('[data-oid="o1"] .olabels').count() <= 1, 'labels staan op meerdere regels');
  });

  await check('uncommitted mijlpaal met streepjes', async () => {
    assert(await page.locator('.callout.uncommitted[data-id="m18"]').count() === 1, 'm18 is niet als uncommitted getekend');
    assert((await page.locator('.callout[data-id="m18"]').evaluate((e) => getComputedStyle(e).borderTopStyle)) === 'dashed', 'geen gestippelde rand');
    await page.click('.callout[data-id="m2"]');
    await page.check('#m-unc');
    await page.waitForTimeout(300);
    await page.click('.dhead [data-d="close"]');
    assert(await page.locator('.callout.uncommitted[data-id="m2"]').count() === 1, 'uncommitted aanzetten werkt niet');
  });

  await check('vaste kolommen en kop bij scrollen', async () => {
    const bb = page.locator('.boardbox');
    const before = await page.locator('[data-oid="o1"]').boundingBox();
    await bb.evaluate((e) => { e.scrollLeft = 400; e.scrollTop = 200; });
    await page.waitForTimeout(200);
    const after = await page.locator('[data-oid="o1"]').boundingBox();
    assert(Math.abs(after.x - before.x) < 2, 'outcome-kolom schuift mee met horizontaal scrollen');
    const head = await page.locator('.ogroup.head').boundingBox(), box = await bb.boundingBox();
    assert(Math.abs(head.y - box.y) < 3, 'kop blijft niet bovenaan staan');
    await bb.evaluate((e) => { e.scrollLeft = 0; e.scrollTop = 0; });
  });

  await check('doelen tonen alleen de titel, uitklappen toont details', async () => {
    assert(await page.locator('.ogcell[data-og="g1"] .ogmore').count() === 0, 'details van het doel staan standaard open');
    await page.click('.ogcell[data-og="g1"] [data-act="ogopen"]');
    assert((await page.locator('.ogcell[data-og="g1"] .ogmore').innerText()).includes('Security en privacy by design'), 'uitklappen toont de strategie niet');
    await page.click('.ogcell[data-og="g1"] [data-act="ogopen"]');
    assert(await page.locator('.ogcell[data-og="g1"] .ogmore').count() === 0, 'inklappen werkt niet');
  });

  await check('geen bijdragen-banen op het bord', async () => {
    assert(await page.locator('#board .lane').count() === 0, 'bijdragen staan nog op het bord');
    assert(!(await page.locator('#board .row.head').innerText()).includes('Bijdragen'), 'kolom Bijdragen staat nog in de kop');
  });

  await check('outcome-check: niet op het bord, wel inklapbaar in zijpaneel', async () => {
    assert(await page.locator('#board .ochk').count() === 0, 'check-labels staan nog op het bord');
    await page.click('button[data-act="edit"][data-id="o99"]');
    await page.click('.ocheck summary');
    await page.check('[data-ochk="invloed"]');
    await page.check('[data-ochk="termijn"]');
    assert((await page.locator('#ochkBadge').innerText()).includes('2/5'), 'badge in zijpaneel niet bijgewerkt');
    await page.click('.dhead [data-d="close"]');
  });

  await check('kwaliteit: overzicht, zijpaneel en uitleg', async () => {
    await more('#btnQuality');
    await page.waitForSelector('.qcpanel');
    const n = await page.locator('#board [data-oid]').count();
    assert(await page.locator('.qco').count() === n, 'niet elke PI-outcome staat in het overzicht');
    const b1 = await page.locator('.qco[data-id="o1"] .qcb').innerText();
    assert(b1.includes('Inhoud 5/5') && b1.includes('Compleet 2/2'), 'score o1 klopt niet: ' + b1);
    const b2 = await page.locator('.qco[data-id="o99"] .qcb').innerText();
    assert(b2.includes('Inhoud 1/5'), 'score lege outcome klopt niet: ' + b2);
    assert((await page.locator('.qcsum').innerText()).includes('van ' + n), 'samenvatting ontbreekt');
    await page.click('.qcguide summary');
    assert((await page.locator('.qcguide a').getAttribute('href')).includes('claude.ai/artifact'), 'link naar generator ontbreekt');
    await page.click('.qco[data-id="o1"]');
    assert(await page.locator('.qcpanel').count() === 0, 'overzicht blijft open');
    assert(await page.locator('#oqual[open]').count() === 1, 'kwaliteit niet open in zijpaneel');
    assert(await page.locator('#oqList li.todo').count() === 0, 'o1 zou alles in orde moeten hebben');
    assert(await page.locator('#o-hyp').count() === 0, 'veld Hypothese staat nog in het zijpaneel');
    const title = await page.inputValue('#o-title');
    await page.fill('#o-title', 'Flow-dashboard opleveren');
    await page.waitForTimeout(600);
    assert((await page.locator('#oqBadge').innerText()).includes('Inhoud 4/5'), 'score niet bijgewerkt na output-titel');
    assert((await page.locator('#oqList li.todo').innerText()).includes('“opleveren”'), 'tip noemt het output-woord niet');
    await page.fill('#o-title', title);
    await page.waitForTimeout(600);
    await page.click('[data-d="addkr"]');
    await page.keyboard.type('Teams die de cijfers bespreken');
    await page.waitForTimeout(600);
    assert((await page.locator('#oqList li.todo').innerText()).includes('standaardwaarden'), 'standaard 0 → 100% niet herkend');
    await page.locator('#krList [data-d="delkr"]').last().click();
    await page.waitForTimeout(300);
    assert(await page.locator('#oqList li.todo').count() === 0, 'na verwijderen nog open punten');
    await page.click('.dhead [data-d="close"]');
    await more('#btnQuality');
    await page.keyboard.press('Escape');
    assert(await page.locator('.qcpanel').count() === 0, 'Escape sluit het overzicht niet');
  });

  await check('knop + Mijlpaal opent nieuwe mijlpaal', async () => {
    const before = await page.locator('#board [data-act="ms"]').count();
    await page.click('#btnAddMs');
    assert((await page.locator('#m-title').inputValue()) === 'Nieuwe mijlpaal', 'zijpaneel niet geopend');
    await page.selectOption('#m-iter', '3');
    await page.waitForTimeout(100);
    await page.click('.dhead [data-d="close"]');
    assert(await page.locator('#board [data-act="ms"]').count() === before + 1, 'mijlpaal niet op het bord');
  });

  await check('mijlpaal snel toevoegen in een iteratie', async () => {
    await page.click('button[data-act="focus"][data-id="o1"]').catch(() => {});
    const before = await page.locator('#board [data-act="ms"]').count();
    await page.click('.cell[data-drop-row="o1"][data-drop-iter="4"] [data-act="addms"]');
    await page.fill('#qaddInput', 'Snelle mijlpaal');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(100);
    assert(await page.locator('#board [data-act="ms"]').count() === before + 1, 'mijlpaal niet toegevoegd');
    assert(await page.locator('.cell[data-drop-row="o1"][data-drop-iter="4"] .callout', { hasText: 'Snelle mijlpaal' }).count() === 1, 'mijlpaal staat niet in de juiste cel');
    await page.click('.cell[data-drop-row="o1"][data-drop-iter="2"] [data-act="addms"]');
    await page.keyboard.press('Escape');
    assert(await page.locator('#qaddInput').count() === 0, 'annuleren werkt niet');
  });

  await check('team koppelen', async () => {
    await page.click('button[data-act="edit"][data-id="o99"]');
    await page.selectOption('#o-cio', 'tpri');
    await page.waitForTimeout(100);
    await page.click('.dhead [data-d="close"]');
    await page.waitForTimeout(100);
    assert(await page.locator('.ogcell[data-og="_none"]').locator('xpath=..').locator('.ciocell[data-cio="tpri"]').count() === 1, 'lege outcome niet onder Privacy');
    await page.click('button[data-act="edit"][data-id="o99"]');
    await page.selectOption('#o-cio', '');
    await page.waitForTimeout(100);
    await page.click('.dhead [data-d="close"]');
  });

  await check('parkeerplaats: tonen, toevoegen en naar het bord slepen', async () => {
    assert((await page.locator('#board').innerText()).indexOf('LACE-ritme') < 0, 'rij LACE-ritme staat er nog');
    assert(await page.locator('#parking .pcard').count() === 2, 'geparkeerde items ontbreken');
    assert(await page.locator('[data-oid="p1"]').count() === 0, 'geparkeerd item staat op het bord');
    const msTot = async () => Number((await page.locator('#tMs').innerText()).split('/')[1]);
    const msBefore = await msTot();
    await page.fill('#parkInput', 'Nieuw idee');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(100);
    assert(await page.locator('#parking .pcard').count() === 3, 'item niet geparkeerd');
    assert(await page.evaluate(() => window.__lastOutcomeInsertOrder) < 2147483647, 'volgnummer past niet in de database (integer)');
    await page.locator('.boardbox').evaluate((e) => { e.scrollTop = 0; e.scrollLeft = 0; });
    await page.locator('#parking').evaluate((e) => e.scrollIntoView()); // teamkaarten maken de pagina hoger: parkeerplaats en bord samen in beeld
    const card = await page.locator('#parking .pcard[data-id="p1"]').boundingBox();
    const target = await page.locator('.ciocell[data-cio="tarc"]').locator('xpath=..').boundingBox();
    await page.mouse.move(card.x + 20, card.y + card.height / 2);
    await page.mouse.down();
    await page.mouse.move(card.x + 40, card.y + 30, { steps: 3 });
    await page.mouse.move(target.x + target.width / 2, target.y + 40, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    assert(await page.locator('#parking .pcard[data-id="p1"]').count() === 0, 'item staat nog op de parkeerplaats');
    assert(await msTot() === msBefore + 1, 'mijlpaal van geparkeerd item telde al mee in de voortgang (of telt nu niet mee)');
    assert(await page.locator('.ciocell[data-cio="tarc"]').locator('xpath=..').locator('[data-oid="p1"]').count() === 1, 'item niet onder D1/Architectuur op het bord');
    await page.click('button[data-act="edit"][data-id="p1"]').catch(async () => { await page.click('[data-oid="p1"] [data-act="focus"]'); await page.click('button[data-act="edit"][data-id="p1"]'); });
    await page.click('[data-d="park"]');
    await page.waitForTimeout(100);
    assert(await page.locator('#parking .pcard[data-id="p1"]').count() === 1, 'terug parkeren werkt niet');
  });

  await check('outcome bewerken (titel)', async () => {
    if (await page.locator('[data-oid="o1"] .otitle[data-act="focus"]').count()) await page.click('[data-oid="o1"] .otitle[data-act="focus"]');
    await page.click('button[data-act="edit"][data-id="o1"]');
    await page.fill('#o-title', 'Testtitel');
    await page.waitForTimeout(600);
    await page.click('.dhead [data-d="close"]');
    assert((await page.locator('.row.focus h3').innerText()).includes('Testtitel'), 'titel niet bijgewerkt');
  });

  await check('check-in toevoegen', async () => {
    if (await page.locator('[data-oid="o1"] .otitle[data-act="focus"]').count()) await page.click('[data-oid="o1"] .otitle[data-act="focus"]');
    await page.click('button[data-act="checkin"][data-id="o1"]');
    await page.selectOption('#ci-conf', '2');
    await page.fill('#ci-note', 'Test');
    await page.click('[data-d="addci"]');
    assert(await page.locator('#ciList li').count() === 3, 'check-in niet in lijst');
    await page.click('.dhead [data-d="close"]');
    assert((await page.locator('.row.focus .conf').innerText()).includes('2/5'), 'vertrouwen niet op bord');
  });

  await check('outcome toevoegen', async () => {
    await page.click('button[data-act="addoutcome"]');
    assert((await page.locator('#o-title').inputValue()) === 'Nieuwe PI-outcome', 'zijpaneel niet geopend');
    await page.click('.dhead [data-d="close"]');
  });

  await check('mijlpaal verslepen', async () => {
    await page.click('button[data-act="focus"][data-id="o1"]').catch(() => {});
    const card = await page.locator('button.callout[data-id="m2"]').boundingBox();
    const target = await page.locator('[data-drop-row="o1"][data-drop-iter="3"]').boundingBox();
    await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
    await page.mouse.down();
    await page.mouse.move(card.x + card.width / 2 + 20, card.y + card.height / 2 + 10, { steps: 3 });
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    assert(await page.locator('[data-drop-row="o1"][data-drop-iter="3"] button.callout[data-id="m2"]').count() === 1, 'kaartje niet verplaatst');
    assert(await page.locator('#drawerRoot aside').count() === 0, 'zijpaneel opende na slepen');
  });

  await check('afhankelijkheden: lijnen en conflict', async () => {
    await page.click('.tab[data-view="board"]').catch(() => {});
    await page.click('button[data-act="focus"][data-id="o1"]').catch(() => {});
    await page.waitForTimeout(100);
    assert(await page.locator('#depLines path.dep').count() >= 2, 'geen lijnen getekend');
    assert(await page.locator('#depLines path.dep.bad').count() >= 1, 'conflict niet rood');
    await page.click('button.callout[data-id="m4"]');
    await page.selectOption('#m-adddep', 'm6');
    await page.waitForTimeout(100);
    assert(await page.locator('#mDeps .deprow').count() === 2, 'afhankelijkheid niet toegevoegd');
    await page.click('.dhead [data-d="close"]');
    await page.waitForTimeout(100);
    assert(await page.locator('#depLines path[data-from="m6"][data-to="m4"]').count() === 1, 'nieuwe lijn ontbreekt');
  });

  await check('teams: kaarten, filter en wachten op een ander team', async () => {
    await page.click('.tab[data-view="board"]').catch(() => {});
    assert(await page.locator('#teams .teamcard').count() === 10, 'niet 9 teams plus Alle teams');
    assert((await page.locator('#teams .teamcard[data-team="tai"] .tm-wait').innerText()).includes('PRI'), 'AI Hub wacht niet op Privacy');
    const all = await page.locator('#board [data-oid]').count();
    await page.click('#teams .teamcard[data-team="tai"]');
    assert(await page.locator('#teams .teamcard[data-team="tai"][aria-pressed="true"]').count() === 1, 'team niet geselecteerd');
    assert(await page.locator('#board [data-oid]').count() === 2, 'filter toont niet alleen de 2 outcomes van AI Hub');
    assert((await page.locator('button.callout[data-id="m16"] .cteam').innerText()).includes('ITF'), 'mijlpaal toont niet op welk team hij wacht');
    await page.click('.tab[data-view="year"]');
    assert(await page.locator('#year .yteam').count() === 1, 'jaaroverzicht volgt het teamfilter niet');
    await page.click('.tab[data-view="board"]');
    await page.click('#teams .teamcard[data-team="tai"]');
    assert(await page.locator('#board [data-oid]').count() === all, 'opnieuw klikken zet het filter niet uit');
  });

  await check('geen Planner en Weekly sync meer', async () => {
    assert(await page.locator('.tab[data-view="planner"], .tab[data-view="sync"]').count() === 0, 'tab Planner of Weekly sync staat er nog');
    await page.click('button.callout[data-id="m4"]');
    assert(!(await page.locator('.drawer').innerText()).includes('Taken'), 'mijlpaal-paneel toont nog taken');
    await page.click('.dhead [data-d="close"]');
  });

  await check('OGSM Measures: KPI\'s per doel, per maand', async () => {
    await page.click('.tab[data-view="measures"]');
    await page.waitForSelector('#measures .mtable');
    assert(await page.locator('#measures .mgoal').count() >= 3, 'doelen ontbreken');
    assert(await page.locator('#measures tbody tr').count() === 7, 'niet zeven KPI\'s');
    assert((await page.locator('#measures .mtable').first().locator('thead').innerText()).includes('dec'), 'maandkolommen ontbreken');
    await page.click('#measures [data-mact="add"][data-goal="g3"]');
    await page.keyboard.type('Teams met een outcome-review');
    const row = page.locator('#measures .mgoal', { has: page.locator('[data-goal="g3"]') }).locator('tbody tr').last();
    await page.waitForTimeout(500);
    await row.locator('[data-mf="target"]').fill('9');
    await row.locator('[data-month="0"]').fill('3');
    await page.waitForTimeout(600);
    assert(!(await row.locator('.mt-now').innerText()).includes('–'), 'nu-waarde niet bijgewerkt');
    await page.click('.tab[data-view="board"]');
    await page.click('.ogcell[data-og="g3"] [data-act="ogopen"]');
    assert((await page.locator('.ogcell[data-og="g3"] .kpilist').innerText()).includes('Teams met een outcome-review'), 'KPI niet zichtbaar bij het doel op het bord');
    assert(await page.locator('.ogcell[data-og="g3"] .kpidots .hdot').count() === 3, 'KPI-stippen bij het doel kloppen niet');
    await page.click('.ogcell[data-og="g3"] [data-act="ogopen"]');
  });

  await check('jaaroverzicht: PI\'s, outcomes, mijlpalen en KPI\'s', async () => {
    await page.click('.tab[data-view="year"]');
    await page.waitForSelector('#year .ybox');
    const pis = await page.locator('#year .ypi').allInnerTexts();
    assert(pis.some((t) => t.includes('PI 26.5')) && pis.some((t) => t.includes('PI 26.4')), 'PI\'s ontbreken: ' + pis.join(' | '));
    assert(await page.locator('#year .ypi.cur').count() === 1, 'huidige PI niet uitgelicht');
    assert(await page.locator('#year .yteam .ogcode').count() === 9, 'niet 9 teamrijen');
    assert(await page.locator('#year .ybar[data-id="q1"]').count() === 1, 'outcome van vorige PI ontbreekt');
    assert(await page.locator('#year .ybar[data-id="o1"]').count() === 1, 'outcome van huidige PI ontbreekt');
    assert(await page.locator('#year .ydia').count() >= 20, 'mijlpalen ontbreken');
    assert(await page.locator('#year .ykpi').count() === 8, 'KPI-rijen ontbreken: ' + await page.locator('#year .ykpi').count());
    assert(await page.locator('#year .ytoday').count() === 1, 'vandaag-lijn ontbreekt');
    await page.click('#year .ybar[data-id="q1"]');
    assert((await page.inputValue('#o-title')).includes('Phishing'), 'klik op outcome opent het zijpaneel niet');
    await page.click('.dhead [data-d="close"]');
    await page.click('#year [data-ynav="1"]');
    assert((await page.locator('#year h2').innerText()).includes(String(new Date().getFullYear() + 1)), 'volgend jaar werkt niet');
    await page.click('#year [data-ynav="-1"]');
    await page.click('.tab[data-view="board"]');
  });

  await check('cascadering: EDSN-banden op het bord, doelvoortgang en doel aanpassen', async () => {
    await page.click('.tab[data-view="board"]');
    assert(await page.locator('#board .edsnband[data-edsn]').count() === 3, 'EDSN-banden ontbreken');
    assert((await page.locator('.ogcell[data-og="g1"] .gprog').innerText()).includes('KPI'), 'doelvoortgang met KPI\'s en outcomes ontbreekt');
    await page.click('.ogcell[data-og="g1"] [data-act="editgoal"]');
    assert((await page.locator('#dTitle').innerText()) === 'CIO Office-doel', 'doelpaneel opent niet');
    await page.fill('#g-title', 'Veilig datadelen');
    await page.selectOption('.drawer [data-gf="parentRef"]', 'e3');
    await page.waitForTimeout(600);
    assert((await page.locator('#gSummary').innerText()).includes('Doelvoortgang'), 'samenvatting in doelpaneel ontbreekt');
    await page.click('.dhead [data-d="close"]');
    assert((await page.locator('.ogcell[data-og="g1"]').innerText()).includes('Veilig datadelen'), 'titel niet aangepast op het bord');
    const band = await page.locator('#board .edsnband[data-edsn="e3"]').evaluate((b) => { const out = []; let n = b.nextElementSibling; while (n && !n.classList.contains('edsnband')) { const c = n.querySelector(':scope > [data-og]'); if (c) out.push(c.dataset.og); n = n.nextElementSibling; } return out; });
    assert(band.includes('g1') && band.includes('g3'), 'doel staat niet onder het gekozen EDSN-doel: ' + band.join(','));
    await page.click('.ogcell[data-og="g1"] [data-act="editgoal"]');
    await page.selectOption('.drawer [data-gf="parentRef"]', 'e1');
    await page.waitForTimeout(300);
    await page.click('.dhead [data-d="close"]');
  });

  await check('cascadering: tab met boom van EDSN-doel tot outcome', async () => {
    await page.click('.tab[data-view="cascade"]');
    await page.waitForSelector('#cascade .ctree');
    assert(await page.locator('#cascade .cnode.edsn').count() >= 3, 'EDSN-doelen ontbreken');
    assert(await page.locator('#cascade .cnode.goal').count() >= 3, 'CIO Office-doelen ontbreken');
    assert(await page.locator('#cascade .cnode.team').count() >= 9, 'teams ontbreken');
    assert(await page.locator('#cascade .cnode.out').count() >= 14, 'outcomes ontbreken');
    await page.click('#cascade .cnode.goal[data-id="g2"]');
    assert((await page.locator('#dTitle').innerText()) === 'CIO Office-doel', 'klik op doel opent het paneel niet');
    await page.click('.dhead [data-d="close"]');
    await page.click('.tab[data-view="board"]');
  });

  await check('KPI gevuld uit key results', async () => {
    await page.click('.tab[data-view="measures"]');
    await page.waitForSelector('#measures .mtable');
    const btn = page.locator('#measures [data-mact="link"][data-id="me5"]');
    assert((await btn.innerText()).includes('✓'), 'gekoppelde KPI niet gemarkeerd');
    const auto = page.locator('#measures input.auto[data-mid="me5"]');
    assert(await auto.count() === 1, 'huidige maand niet automatisch');
    assert((await auto.inputValue()) === '45', 'waarde niet uit key result (verwacht 45): ' + await auto.inputValue());
    await page.click('#measures [data-mact="link"][data-id="me4"]');
    await page.locator('#measures input[data-mlink="me4"][data-k="k15"]').check();
    await page.waitForTimeout(300);
    assert(await page.locator('#measures input.auto[data-mid="me4"]').count() === 1, 'koppelen maakt de maand niet automatisch');
    await page.click('#measures [data-mact="link"][data-id="me4"]');
    await page.click('.tab[data-view="board"]');
  });

  await check('maandrapportage per doel', async () => {
    await page.click('.tab[data-view="report"]');
    await page.waitForSelector('#report .rsum');
    assert((await page.locator('#report h2').innerText()).startsWith('Maandrapportage'), 'titel ontbreekt');
    assert(await page.locator('#report .rgoal').count() >= 4, 'doelen of risico-sectie ontbreken');
    assert(await page.locator('#report .rkpi').count() >= 3, 'KPI-tabellen ontbreken');
    assert(await page.locator('#report .rteam').count() >= 9, 'teams ontbreken: ' + await page.locator('#report .rteam').count());
    assert((await page.locator('#report .rteam .rstrat').first().innerText()).includes('strategie'), 'strategie per team ontbreekt');
    const txt = await page.locator('#report').innerText();
    assert(txt.includes('Highs') && txt.includes('Lows') && txt.includes('Nodig van het MT') && txt.includes('Komende maand'), 'onderdelen per team ontbreken');
    assert(await page.locator('#report .rlist li.hi').count() >= 1, 'geen highs gevonden');
    assert(txt.includes('Wie wacht op wie'), 'afhankelijkheden ontbreken');
    const m1 = await page.locator('#report h2').innerText();
    await page.click('#report [data-rnav="-1"]');
    assert((await page.locator('#report h2').innerText()) !== m1, 'maandkeuze werkt niet');
    await page.click('#report [data-rnav="1"]');
    await page.click('.tab[data-view="board"]');
  });

  await check('volgende PI starten', async () => {
    await page.click('#btnSettings');
    await page.click('[data-d="asknextpi"]');
    await page.click('[data-d="nextpi"]');
    await page.waitForTimeout(200);
    assert((await page.locator('#eyebrow').innerText()).includes('27.1'), 'nieuwe PI-naam niet in de kop');
    assert(await page.locator('#board [data-oid="p2"]').count() === 1, 'geparkeerd item niet op het bord in de nieuwe PI');
    assert(await page.locator('#board [data-oid="o1"]').count() === 0, 'outcome van de vorige PI staat nog op het bord');
    await page.click('.tab[data-view="year"]');
    assert((await page.locator('#year .ybar[data-id="o1"]').getAttribute('title')).includes('PI 26.5'), 'outcome van de vorige PI niet onder PI 26.5 in het jaaroverzicht');
    await page.click('.tab[data-view="board"]');
  });

  // Nieuwe pagina: de PDF-export van eerder laat een afdrukvenster open dat navigeren blokkeert
  const page2 = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page2.setDefaultTimeout(8000);
  page2.on('pageerror', (e) => errors.push(e.message));
  await page2.route(/^https?:\/\//, (r) => r.abort());
  await check('lokale modus zonder Supabase: wijzigingen blijven bewaard in de browser', async () => {
    const page = page2;
    const base = url.replace('?demo', '');
    await page.goto(base);
    await page.evaluate(() => localStorage.removeItem('cio-local-db-v1'));
    await page.goto(base);
    await page.waitForSelector('.row.compact', { timeout: 5000 });
    assert(await page.locator('.demobar.local').count() === 1, 'geen melding lokale modus');
    await page.click('button[data-act="edit"][data-id="o99"]');
    await page.fill('#o-title', 'Lokaal bewaard');
    await page.waitForTimeout(700);
    await page.click('.dhead [data-d="close"]');
    await page.reload();
    await page.waitForSelector('.row.compact', { timeout: 5000 });
    assert((await page.locator('[data-oid="o99"]').innerText()).includes('Lokaal bewaard'), 'wijziging niet bewaard na herladen');
    await page.click('.demobar [data-local="empty"]');
    await page.waitForSelector('#teams .teamcard', { timeout: 5000 });
    assert(await page.locator('#board [data-oid]').count() === 0, 'leeg bord heeft nog outcomes');
    assert(await page.locator('#teams .teamcard').count() === 10, 'leeg bord mist de teams');
    await page.click('.demobar [data-local="demo"]');
    await page.waitForSelector('.row.compact', { timeout: 5000 });
    assert(!(await page.locator('#board').innerText()).includes('Lokaal bewaard'), 'voorbeelddata niet teruggezet');
    await page.evaluate(() => localStorage.removeItem('cio-local-db-v1'));
  });

  await check('geen JavaScript-fouten', async () => { assert(errors.length === 0, errors.join(' | ')); });

  if (shot) {
    const page = page2;
    await page.goto(url); await page.waitForSelector('.row.compact');
    await page.screenshot({ path: path.join(__dirname, 'screenshot.png'), fullPage: true });
    await page.click('.tab[data-view="year"]'); await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(__dirname, 'screenshot-jaar.png'), fullPage: true });
    await page.click('.tab[data-view="measures"]'); await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(__dirname, 'screenshot-measures.png'), fullPage: true });
    await page.click('.tab[data-view="report"]'); await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(__dirname, 'screenshot-rapportage.png'), fullPage: true });
    await page.click('.tab[data-view="cascade"]'); await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(__dirname, 'screenshot-cascade.png'), fullPage: true });
    await page.emulateMedia({ media: 'print' }); await page.evaluate(() => document.body.classList.add('printing-report'));
    await page.pdf({ path: path.join(__dirname, 'rapportage.pdf'), format: 'A4', landscape: true, printBackground: true });
    await page.evaluate(() => document.body.classList.remove('printing-report')); await page.emulateMedia({ media: 'screen' });
  }
  await browser.close();

  results.forEach((r) => console.log(r[0] + '  ' + r[1]));
  process.exit(results.some((r) => r[0] === 'FOUT') ? 1 : 0);
})();
