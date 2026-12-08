/*
 * Demo en lokale modus: vervangt Supabase door een database in het geheugen met voorbeelddata.
 *
 * - index.html?demo: demomodus. Niets wordt opgeslagen; herladen zet alles terug.
 *   Bedoeld om te testen zonder de echte database te raken (door mensen én door Claude Code).
 * - Geen Supabase ingesteld in config.js (en geen ?demo): lokale modus. Wijzigingen worden
 *   bewaard in deze browser (localStorage, sleutel cio-local-db-v1); collega's zien ze niet.
 */
(function () {
  window.LACE_DEMO = true;
  var LOCAL = !/[?&]demo\b/.test(location.search), KEY = 'cio-local-db-v1';
  window.LACE_CONFIG = { supabaseUrl: 'https://demo.invalid', supabaseAnonKey: 'demo' };
  // index.html?demo&login test het wachtwoordscherm (wachtwoord: CIO)
  var withLogin = /[?&]login\b/.test(location.search);
  if (withLogin) { window.LACE_CONFIG.boardEmail = 'demo@example.com'; window.LACE_CONFIG.passwordSuffix = '1234'; }

  function iso(d) { return d.toISOString().slice(0, 10); }
  var today = new Date();
  var start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 31); // midden in iteratie 3
  function daysAgo(n) { var d = new Date(); d.setDate(d.getDate() - n); return d.toISOString(); }
  function inDays(n) { return iso(new Date(today.getTime() + n * 864e5)); }
  function kr(id, text, kind, s, t, c, unit, curve) { return { id: id, text: text, kind: kind, start: s, target: t, current: c, unit: unit || '', curve: curve || '' }; }
  function ci(id, ago, conf, note, by) { return { id: id, date: daysAgo(ago), confidence: conf, note: note, by: by }; }
  function out(id, team, goal, title, owner, order, krs, extra) { return Object.assign({ id: id, cio_ref: team, ogsm_ref: goal, title: title, owner: owner, sort_order: order, commitment: 'committed', krs: krs, contribs: [], checkins: [], checks: {}, updated_by: 'Demo', updated_at: daysAgo(2) }, extra || {}); }
  function ms(id, row, iter, title, type, status, deps, extra) { return Object.assign({ id: id, row_ref: row, contrib_ref: '', iter: iter, title: title, type: type, status: status, depends_on: deps || [], created_at: daysAgo(40) }, extra || {}); }

  // KPI's per doel (OGSM Measures), per maand tot en met vorige maand ingevuld
  function series(s, t, f, wob) { var v = {}, y = today.getFullYear(); for (var i = 0; i < today.getMonth(); i++) { var x = s + (t - s) * ((i + 1) / 12) * f + (i % 3 - 1) * wob; v[y + '-' + ('0' + (i + 1)).slice(-2)] = Math.round(x * 10) / 10; } return v; }
  function measureRows() {
    var y = today.getFullYear();
    function m(id, goal, title, unit, s, t, owner, f, wob, order) { return { id: id, goal_ref: goal, title: title, unit: unit, start: s, target: t, owner: owner, year: y, values: series(s, t, f, wob), sort_order: order }; }
    return [
      m('me1', 'g1', 'Kritieke bevindingen bij audit', '', 12, 0, 'Femke', 1.05, 0.4, 1),
      m('me2', 'g1', 'Datadelingen met DPIA', '%', 40, 100, 'Eva', 0.7, 2, 2),
      m('me3', 'g1', 'Beschikbaarheid kernplatform', '%', 99.2, 99.9, 'Gijs', 1, 0.05, 3),
      m('me4', 'g2', 'Medewerkers die wekelijks AI gebruiken', '%', 10, 50, 'Ivo', 1.1, 1.5, 1),
      Object.assign(m('me5', 'g2', 'Datasets met eigenaar', '%', 20, 80, 'Hanna', 0.95, 1, 2), { kr_refs: [{ o: 'o6', k: 'k11' }], kr_mode: 'sum' }),
      m('me6', 'g3', 'Predictability CIO Office', '%', 65, 85, 'Karin', 0.6, 2, 1),
      m('me7', 'g3', 'Doorlooptijd portfoliobesluit', 'weken', 6, 2, 'Lars', 0.9, 0.2, 2)
    ];
  }

  var db = {
    settings: [{ id: 'pi', pi_start: iso(start), iteration_weeks: 2, pi_name: '26.5', iteration_count: 5, ip_iteration: false, next_pi_name: '27.1' }],
    ogsm: [
      { id: 'objective', kind: 'objective', title: 'Voorbeeld: IT, data en strategie in lijn, zodat EDSN veilig en wendbaar bijdraagt aan de energietransitie', sort_order: 0 },
      // EDSN-doelen (bovenste laag van de cascadering)
      { id: 'e1', kind: 'edsn', code: 'E1', title: 'Een betrouwbaar en veilig energiedatastelsel', strategy: 'Data delen met vertrouwen', owner: 'Directie', color: 4, sort_order: 1 },
      { id: 'e2', kind: 'edsn', code: 'E2', title: 'Data versnelt de energietransitie', strategy: 'Datagedreven sturen', owner: 'Directie', color: 2, sort_order: 2 },
      { id: 'e3', kind: 'edsn', code: 'E3', title: 'Een wendbare en efficiënte organisatie', strategy: 'Wendbaar werken', owner: 'Directie', color: 1, sort_order: 3 },
      // CIO Office-doelen (eerste kolom)
      { id: 'g1', kind: 'goal', code: 'D1', title: 'Veilig en betrouwbaar datadelen', strategy: 'Security en privacy by design', measure: '0 kritieke bevindingen bij audit', owner: 'Anne', color: 4, sort_order: 1, parent_ref: 'e1' },
      { id: 'g2', kind: 'goal', code: 'D2', title: 'Datagedreven en AI-native werken', strategy: 'Data als product, AI in het dagelijks werk', measure: '50% medewerkers gebruikt AI wekelijks', owner: 'Bas', color: 2, sort_order: 2, parent_ref: 'e2' },
      { id: 'g3', kind: 'goal', code: 'D3', title: 'Wendbaar en voorspelbaar leveren', strategy: 'Sturen op outcomes en flow', measure: 'Predictability ≥ 80%', owner: 'Carla', color: 1, sort_order: 3, parent_ref: 'e3' },
      // Teams (tweede kolom)
      { id: 'tarc', kind: 'cio', code: 'ARC', title: 'Architectuur', owner: 'Daan', color: 3, sort_order: 1 },
      { id: 'tpri', kind: 'cio', code: 'PRI', title: 'Privacy', owner: 'Eva', color: 5, sort_order: 2 },
      { id: 'tsec', kind: 'cio', code: 'SEC', title: 'Security', owner: 'Femke', color: 6, sort_order: 3 },
      { id: 'tita', kind: 'cio', code: 'ITF', title: 'IT Foundation ART', measure: 'PI-objectives van de ART; features op het ART-bord', owner: 'Gijs', color: 4, sort_order: 4 },
      { id: 'tdat', kind: 'cio', code: 'DATA', title: 'Data Office', owner: 'Hanna', color: 1, sort_order: 5 },
      { id: 'tai', kind: 'cio', code: 'AI', title: 'AI Hub', owner: 'Ivo', color: 2, sort_order: 6 },
      { id: 'tka', kind: 'cio', code: 'KA', title: 'Kantoorautomatisering', owner: 'Joost', color: 3, sort_order: 7 },
      { id: 'tlac', kind: 'cio', code: 'LACE', title: 'LACE', owner: 'Karin', color: 5, sort_order: 8 },
      { id: 'tbso', kind: 'cio', code: 'BSO', title: 'Business Strategy Office', owner: 'Lars', color: 6, sort_order: 9 }
    ],
    outcomes: [
      // D1 Veilig en betrouwbaar datadelen
      out('o1', 'tarc', 'g1', 'Doelarchitectuur datadeling vastgesteld', 'Daan', 1,
        [kr('k1', 'Domeinen met vastgestelde doelarchitectuur', 'lagging', 0, 5, 3, '', 'late'), kr('k2', 'Projecten die de architectuur toetsen bij start', 'leading', 20, 90, 55, '%')],
        { checkins: [ci('c0', 16, 3, 'Principes akkoord, domeinen lastig', 'Daan'), ci('c1', 3, 4, 'Twee domeinen nog in review', 'Daan')], ogsm_extra: ['g2'], bv_planned: 8 }),
      out('o2', 'tpri', 'g1', 'Privacy by design in elke nieuwe dataflow', 'Eva', 2,
        [kr('k3', 'Nieuwe dataflows met DPIA vóór livegang', 'leading', 40, 100, 50, '%'), kr('k4', 'Doorlooptijd DPIA in weken', 'lagging', 8, 3, 6, '', 'late')],
        { checkins: [ci('c2', 4, 2, 'Wacht op doelarchitectuur; capaciteit krap', 'Eva')], bv_planned: 8 }),
      out('o3', 'tsec', 'g1', 'Zero trust-toegang voor kritieke applicaties', 'Femke', 3,
        [kr('k5', 'Kritieke applicaties achter zero trust', 'lagging', 0, 12, 6), kr('k6', 'Teams met MFA op alle beheeraccounts', 'leading', 60, 100, 85, '%')],
        { checkins: [ci('c3', 2, 4, 'Op schema', 'Femke')], bv_planned: 10, bv_actual: 6 }),
      out('o4', 'tsec', 'g1', 'Sneller reageren op security-incidenten', 'Femke', 4,
        [kr('k7', 'Mediane responstijd in uren', 'lagging', 24, 4, 20), kr('k8', 'Geoefende incidentscenario’s', 'leading', 0, 4, 1)],
        { commitment: 'stretch', bv_planned: 5 }),
      out('o5', 'tita', 'g1', 'Cloudplatform klaar voor productie-workloads', 'Gijs', 5,
        [kr('k9', 'Workloads in productie op het platform', 'lagging', 0, 8, 2, '', 'late'), kr('k10', 'Platformcomponenten met geautomatiseerde uitrol', 'leading', 30, 100, 60, '%')],
        { checkins: [ci('c4b', 20, 2, 'Netwerkleverancier levert later', 'Gijs'), ci('c4', 5, 3, 'Landing zone af, netwerk loopt achter', 'Gijs')], bv_planned: 10 }),
      // D2 Datagedreven en AI-native werken
      out('o6', 'tdat', 'g2', 'Eén datacatalogus voor EDSN', 'Hanna', 6,
        [kr('k11', 'Datasets met eigenaar en beschrijving', 'lagging', 10, 80, 45, '%'), kr('k12', 'Wekelijkse gebruikers van de catalogus', 'leading', 0, 150, 70)],
        { checkins: [ci('c5', 3, 4, 'Adoptie gaat sneller dan verwacht', 'Hanna')], bv_planned: 8 }),
      out('o7', 'tdat', 'g2', 'Datakwaliteit marktdata meetbaar verbeterd', 'Hanna', 7,
        [kr('k13', 'Kwaliteitsscore marktdata', 'lagging', 72, 90, 74, '%'), kr('k14', 'Kritieke datasets met kwaliteitsregels', 'leading', 0, 20, 3)],
        { checkins: [ci('c6', 6, 2, 'Bronsystemen leveren nog geen metadata', 'Hanna')], bv_planned: 5 }),
      out('o8', 'tai', 'g2', 'AI-assistent in dagelijks gebruik', 'Ivo', 8,
        [kr('k15', 'Medewerkers die wekelijks AI gebruiken', 'lagging', 15, 50, 30, '%'), kr('k16', 'Afdelingen met een AI-ambassadeur', 'leading', 2, 12, 7)],
        { checkins: [ci('c7', 2, 4, 'Ambassadeurs actief', 'Ivo')], bv_planned: 8, bv_actual: 5 }),
      out('o9', 'tai', 'g2', 'AI-use cases veilig naar productie', 'Ivo', 9,
        [kr('k17', 'Use cases in productie', 'lagging', 0, 4, 0, '', 'late'), kr('k18', 'Use cases met goedgekeurde DPIA en risicoanalyse', 'leading', 0, 6, 1)],
        { checkins: [ci('c8', 5, 3, 'Afhankelijk van Privacy en het cloudplatform', 'Ivo')], bv_planned: 8 }),
      out('o10', 'tka', 'g2', 'Moderne werkplek met Copilot uitgerold', 'Joost', 10,
        [kr('k19', 'Medewerkers met Copilot-licentie actief', 'lagging', 0, 400, 120), kr('k20', 'Tevredenheid werkplek (1–10)', 'lagging', 6.4, 7.5, 6.8, '', 'late')],
        { checkins: [ci('c9', 4, 3, 'Uitrol wacht op conditional access', 'Joost')], bv_planned: 8 }),
      // D3 Wendbaar en voorspelbaar leveren
      out('o11', 'tlac', 'g3', 'Outcome-gedreven PI-planning in alle ARTs', 'Karin', 11,
        [kr('k21', 'ARTs die plannen met PI-outcomes', 'lagging', 1, 4, 2), kr('k22', 'Teams met een outcome-check vóór PI Planning', 'leading', 20, 100, 50, '%')],
        { checkins: [ci('c10', 3, 4, 'Twee ARTs enthousiast', 'Karin')], bv_planned: 10, bv_actual: 7 }),
      out('o12', 'tlac', 'g3', 'Flow-metrics zichtbaar per ART', 'Karin', 12,
        [kr('k23', 'ARTs met een flow-dashboard', 'lagging', 0, 4, 1), kr('k24', 'Teams die lead time meten', 'leading', 20, 80, 35, '%')],
        { commitment: 'stretch', bv_planned: 5 }),
      out('o13', 'tbso', 'g3', 'OGSM CIO Office vertaald naar PI-outcomes', 'Lars', 13,
        [kr('k25', 'Teams met outcomes gekoppeld aan een CIO Office-doel', 'lagging', 2, 9, 9), kr('k26', 'Doelen zonder outcome', 'leading', 3, 0, 0)],
        { checkins: [ci('c11', 1, 5, 'Afgerond, alle teams gekoppeld', 'Lars')], bv_planned: 8, bv_actual: 8 }),
      out('o14', 'tbso', 'g3', 'Portfolio-keuzes op basis van strategische fit', 'Lars', 14,
        [kr('k27', 'Epics met fit-score bij de portfoliokeuze', 'leading', 0, 100, 40, '%'), kr('k28', 'Besluiten in portfolio-overleg binnen 2 weken', 'lagging', 30, 80, 45, '%')],
        { bv_planned: 5 }),
      // Vorige PI (26.4): staan niet op het bord, wel in het jaaroverzicht
      out('q1', 'tsec', 'g1', 'Phishing-meldingen sneller opgepakt', 'Femke', 201, [kr('kq1', 'Meldingen binnen 1 dag opgepakt', 'lagging', 40, 90, 92, '%'), kr('kq2', 'Teams met phishing-training', 'leading', 2, 9, 9)], { pi: '26.4', bv_planned: 8, bv_actual: 8 }),
      out('q2', 'tdat', 'g2', 'Datastrategie vastgesteld en gedeeld', 'Hanna', 202, [kr('kq3', 'Afdelingen die de strategie kennen', 'lagging', 0, 12, 12), kr('kq4', 'Data-eigenaren benoemd', 'leading', 5, 30, 24)], { pi: '26.4', bv_planned: 8, bv_actual: 6 }),
      out('q3', 'tlac', 'g3', 'PI Planning in één dag', 'Karin', 203, [kr('kq5', 'Duur PI Planning in dagen', 'lagging', 2, 1, 1), kr('kq6', 'Teams met voorbereide outcomes', 'leading', 20, 100, 100, '%')], { pi: '26.4', bv_planned: 5, bv_actual: 5 }),
      out('q4', 'tai', 'g2', 'AI-beleid voor medewerkers', 'Ivo', 204, [kr('kq7', 'Medewerkers die het AI-beleid kennen', 'lagging', 0, 80, 55, '%'), kr('kq8', 'Vragen bij het AI-loket', 'leading', 0, 40, 31)], { pi: '26.4', bv_planned: 5, bv_actual: 3 }),
      // Lege outcome zonder doel en team, om mee te testen
      { id: 'o99', title: '[Lege outcome om mee te testen]', sort_order: 99, commitment: 'committed', krs: [], contribs: [], checkins: [] },
      // Parkeerplaats
      { id: 'p1', title: 'Gedeelde security-champions per team', parked: true, sort_order: 100, ogsm_ref: 'g1', cio_ref: 'tsec', krs: [], contribs: [], checkins: [] },
      { id: 'p2', title: 'Architectuurprincipes voor AI', parked: true, sort_order: 101, ogsm_ref: 'g2', cio_ref: 'tarc', krs: [], contribs: [], checkins: [] }
    ],
    milestones: [
      ms('m1', 'o1', 0, 'Principes datadeling akkoord', 'learn', 'done'),
      ms('m2', 'o1', 2, 'Doelarchitectuur v1 vastgesteld', 'fixed', 'planned'),
      ms('m3', 'o2', 1, 'DPIA-sjabloon vernieuwd', 'learn', 'done'),
      ms('m4', 'o2', 3, 'Privacy-check in architectuurboard', 'sync', 'risk', ['m2']),
      ms('m5', 'o3', 1, 'Pilot zero trust 2 applicaties', 'learn', 'done'),
      ms('m6', 'o3', 2, 'Conditional access voor alle medewerkers', 'release', 'planned', ['m5']),
      ms('m7', 'o4', 3, 'Incidentoefening met IT Foundation', 'sync', 'planned', ['m9']),
      ms('m8', 'o5', 0, 'Landing zone opgeleverd', 'release', 'done'),
      ms('m9', 'o5', 2, 'Netwerksegmentatie klaar', 'release', 'risk', ['m8']),
      ms('m10', 'o5', 4, 'Eerste productie-workloads live', 'release', 'planned', ['m9']),
      ms('m11', 'o6', 1, 'Catalogus live voor 3 domeinen', 'release', 'done'),
      ms('m12', 'o6', 3, 'Alle domeinen in de catalogus', 'release', 'planned', ['m11']),
      ms('m13', 'o7', 2, 'Kwaliteitsregels marktdata', 'learn', 'risk', ['m11']),
      ms('m14', 'o8', 1, 'AI-ambassadeursnetwerk gestart', 'sync', 'done'),
      ms('m15', 'o8', 3, 'AI-assistent voor iedereen', 'release', 'planned', ['m17']),
      ms('m16', 'o9', 3, 'Eerste use case in productie', 'release', 'planned', ['m4', 'm10']),
      ms('m17', 'o10', 2, 'Copilot-uitrol fase 1', 'release', 'planned', ['m6']),
      ms('m18', 'o10', 4, 'Werkplekmeting', 'learn', 'planned', [], { committed: false }),
      ms('m19', 'o11', 0, 'Outcome-training voor RTE’s', 'learn', 'done'),
      ms('m20', 'o11', 4, 'Inspect & Adapt met outcome-review', 'fixed', 'planned', ['m22']),
      ms('m21', 'o12', 2, 'Flow-dashboard eerste ART', 'release', 'planned', ['m11'], { committed: false }),
      ms('m22', 'o13', 1, 'OGSM vertaald naar outcomes', 'fixed', 'done'),
      ms('m23', 'o14', 2, 'Fit-score in portfolio-overleg', 'learn', 'planned', ['m22']),
      ms('m24', 'p1', 1, 'Voorbereid voor volgende PI', 'learn', 'planned'),
      ms('mq1', 'q1', 1, 'Meldknop in Outlook', 'release', 'done'),
      ms('mq2', 'q1', 3, 'Phishing-oefening', 'sync', 'done'),
      ms('mq3', 'q2', 2, 'Datastrategie in MT', 'fixed', 'done'),
      ms('mq4', 'q3', 4, 'PI Planning 26.5 in één dag', 'fixed', 'done'),
      ms('mq5', 'q4', 2, 'AI-beleid gepubliceerd', 'release', 'done'),
      ms('mq6', 'q4', 4, 'Evaluatie AI-loket', 'learn', 'missed')
    ],
    absences: [
      { id: 'a1', kind: 'vakantie', name: 'Eva', start_date: inDays(3), end_date: inDays(12) },
      { id: 'a2', kind: 'vakantie', name: 'Gijs', start_date: inDays(8), end_date: inDays(20) },
      { id: 'a3', kind: 'afwezig', name: 'Ivo', start_date: inDays(-3), end_date: inDays(-1) },
      { id: 'fd1', kind: 'feestdag', name: 'Feestdag', start_date: inDays(15), end_date: inDays(15) },
      { id: 'sv1', kind: 'schoolvakantie', name: 'Kerstvakantie', start_date: inDays(30), end_date: inDays(38) }
    ],
    decisions: [
      { id: 'd1', kind: 'needed', title: 'Welke AI-use cases gaan eerst naar productie?', notes: '', owner: 'Ivo', due: inDays(5), outcome_ref: 'o9', sort_order: 1 },
      { id: 'd2', kind: 'risk', title: 'Te weinig reviewcapaciteit voor de doelarchitectuur', notes: 'Raakt Privacy en AI Hub', owner: 'Daan', due: null, outcome_ref: 'o1', sort_order: 2 },
      { id: 'd3', kind: 'risk', title: 'Netwerksegmentatie loopt uit', notes: 'Raakt Security en AI Hub', owner: 'Gijs', due: null, outcome_ref: 'o5', sort_order: 3 },
      { id: 'd4', kind: 'confirmed', title: 'Alle teams plannen deze PI op dit bord', notes: '', owner: 'Lars', due: null, outcome_ref: 'o13', sort_order: 4 },
      { id: 'd5', kind: 'action', title: 'Afspraken architectuurboard en privacy-check', notes: '', owner: 'Daan', due: inDays(-2), outcome_ref: 'o1', sort_order: 5 }
    ],
    measures: measureRows()
  };

  // Lokale modus: eerder bewaarde gegevens laden; tabellen die er nog niet waren komen uit de voorbeelddata
  if (LOCAL) {
    try {
      var saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (saved && saved.v === 1 && saved.db) Object.keys(saved.db).forEach(function (t) { db[t] = saved.db[t]; });
    } catch (e) {}
  }
  function persist() { if (LOCAL) try { localStorage.setItem(KEY, JSON.stringify({ v: 1, db: db })); } catch (e) {} }
  // Leeg bord: alleen PI-instellingen en de 9 teams (zoals supabase/seed.sql)
  function emptyDb() {
    var t = db.ogsm.filter(function (g) { return g.kind === 'cio'; }).map(function (g) { return Object.assign({}, g, { owner: '' }); });
    var mon = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
    return { settings: [{ id: 'pi', pi_start: iso(new Date(mon.getTime() + 12 * 36e5)), iteration_weeks: 2, pi_name: '', iteration_count: 4, ip_iteration: true, next_pi_name: '' }], ogsm: t, outcomes: [], milestones: [], absences: db.absences.filter(function (a) { return a.kind === 'feestdag' || a.kind === 'schoolvakantie'; }), decisions: [], measures: [] };
  }

  function query(table) {
    var op = 'select', payload = null, filters = [];
    var q = {
      select: function () { return q; },
      eq: function (col, val) { filters.push([col, val]); return q; },
      insert: function (rows) { op = 'insert'; payload = rows; return q; },
      update: function (patch) { op = 'update'; payload = patch; return q; },
      upsert: function (row) { op = 'upsert'; payload = row; return q; },
      delete: function () { op = 'delete'; return q; },
      then: function (resolve, reject) {
        var rows = db[table] || (db[table] = []);
        var match = function (r) { return filters.every(function (f) { return r[f[0]] === f[1]; }); };
        if (op === 'insert') [].concat(payload).forEach(function (r) { if (table === 'outcomes') window.__lastOutcomeInsertOrder = r.sort_order; rows.push(Object.assign({}, r)); });
        if (op === 'update') rows.forEach(function (r) { if (match(r)) Object.assign(r, payload); });
        if (op === 'upsert') { var ex = rows.find(function (r) { return r.id === payload.id; }); if (ex) Object.assign(ex, payload); else rows.push(Object.assign({}, payload)); }
        if (op === 'delete') db[table] = rows.filter(function (r) { return !match(r); });
        if (op !== 'select') persist();
        var data = op === 'select' ? JSON.parse(JSON.stringify((db[table] || []).filter(match))) : null;
        return Promise.resolve({ data: data, error: null }).then(resolve, reject);
      }
    };
    return q;
  }

  window.supabase = {
    createClient: function () {
      return {
        from: query,
        channel: function () { var c = { on: function () { return c; }, subscribe: function (cb) { if (cb) setTimeout(function () { cb('SUBSCRIBED'); }, 0); return c; } }; return c; },
        removeAllChannels: function () {},
        auth: {
          getSession: function () { return Promise.resolve({ data: { session: withLogin ? null : { access_token: 'demo' } }, error: null }); },
          signInWithPassword: function (c) {
            var ok = c.password === 'CIO1234';
            return Promise.resolve(ok ? { data: { session: { access_token: 'demo' } }, error: null } : { data: {}, error: { message: 'Invalid login credentials' } });
          }
        }
      };
    }
  };

  document.addEventListener('DOMContentLoaded', function () {
    var b = document.createElement('div');
    b.className = 'demobar';
    if (!LOCAL) b.textContent = 'Demomodus: voorbeelddata met verzonnen namen en cijfers, er wordt niets opgeslagen. Herlaad de pagina om opnieuw te beginnen.';
    else {
      b.classList.add('local');
      b.innerHTML = '<span>Lokale modus: er is nog geen gedeelde database. Je wijzigingen worden bewaard in deze browser; collega\'s zien ze niet.</span> ' +
        '<button type="button" class="btn small" data-local="demo">Voorbeelddata terugzetten</button> <button type="button" class="btn small" data-local="empty">Leeg beginnen</button>';
      b.addEventListener('click', function (e) {
        var k = e.target.closest('[data-local]'); if (!k) return;
        if (k.dataset.local === 'demo') { try { localStorage.removeItem(KEY); } catch (er) {} }
        else { try { localStorage.setItem(KEY, JSON.stringify({ v: 1, db: emptyDb() })); } catch (er) {} }
        location.reload();
      });
    }
    document.body.insertBefore(b, document.body.firstChild);
  });
})();
