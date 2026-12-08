/* CIO Office PI Outcome Board (prototype) — statische app op Supabase (database + realtime), met teamwachtwoord. */
(function () {
  'use strict';

  /* Kolommen: N iteraties, optioneel een IP-iteratie, en de volgende PI */
  function piIterCount() { return Math.min(6, Math.max(2, num(S.settings.iterationCount) || 4)) + (S.settings.ipIteration === false ? 0 : 1); }
  function iterNames() {
    var n = Math.min(6, Math.max(2, num(S.settings.iterationCount) || 4)), out = [];
    for (var i = 1; i <= n; i++) out.push('Iteratie ' + i);
    if (S.settings.ipIteration !== false) out.push('IP-iteratie');
    out.push('Volgende PI');
    return out;
  }
  function lastCol() { return piIterCount(); }
  function iterOf(m) { return Math.max(0, Math.min(lastCol(), num(m.iter))); }
  var CONF = { 1: 'Zeer onzeker', 2: 'Onzeker', 3: 'Neutraal', 4: 'Zeker', 5: 'Zeer zeker' };
  var DECISION = { '': '—', 'continue': 'Doorgaan', 'adjust': 'Bijsturen', 'stop': 'Stoppen' };
  var KIND = { '': '—', 'leading': 'Voorlopend', 'lagging': 'Achterlopend' };
  // Verloop van een key result: hoe de verwachte voortgang door de PI loopt (zie krExpected)
  var CURVE = { '': 'Gelijkmatig', 'late': 'Pas aan het eind' };
  function checkinsOf(o) { return (Array.isArray(o.checkins) ? o.checkins : []).slice().sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); }); }
  function daysSince(iso) { var d = new Date(iso); if (isNaN(d)) return null; var n = new Date(); return Math.floor((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000); }
  function agoLabel(n) { return n == null ? '' : n <= 0 ? 'vandaag' : n === 1 ? 'gisteren' : n + ' dagen geleden'; }
  function confClass(c) { c = num(c); return c >= 4 ? 'ok' : c === 3 ? 'watch' : 'behind'; }
  function spark(cis) {
    if (cis.length < 2) return '';
    var w = 120, h = 30, pad = 4, step = (w - pad * 2) / (cis.length - 1);
    var pts = cis.map(function (c, i) { return [pad + i * step, pad + (5 - num(c.confidence)) / 4 * (h - pad * 2)]; });
    var last = pts[pts.length - 1];
    return '<svg class="spark" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Verloop vertrouwen: ' + cis.map(function (c) { return num(c.confidence); }).join(', ') + '">' +
      '<line x1="' + pad + '" x2="' + (w - pad) + '" y1="' + (pad + (h - pad * 2) / 2) + '" y2="' + (pad + (h - pad * 2) / 2) + '" class="sp-mid"></line>' +
      '<polyline points="' + pts.map(function (q) { return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' ') + '" class="sp-line"></polyline>' +
      '<circle cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="3" class="sp-dot c-' + confClass(cis[cis.length - 1].confidence) + '"></circle></svg>';
  }
  function hiNums(text) {
    var parts = String(text == null ? '' : text).split(/(\d+(?:[.,]\d+)?\s?%?)/);
    return parts.map(function (p, i) { return i % 2 ? '<strong class="kn">' + esc(p) + '</strong>' : esc(p); }).join('');
  }
  var TYPES = { fixed: { l: 'Vaste datum', v: '--m-fixed' }, learn: { l: 'Leren', v: '--m-learn' }, sync: { l: 'Synchronisatie', v: '--m-sync' }, release: { l: 'Release', v: '--m-release' } };
  var STATUS = { planned: 'Gepland', done: 'Gehaald', risk: 'Risico', missed: 'Gemist' };
  var HEALTH = { planned: 'Gepland', ok: 'Op koers', watch: 'Aandacht', behind: 'Achter', done: 'Behaald' };
  var VIEW_KEY = 'cio-pi-view-v1';

  /* Kolomnamen in de database <-> veldnamen in de app */
  var KEYMAP = { startDate: 'start_date', endDate: 'end_date', order: 'sort_order', row: 'row_ref', createdAt: 'created_at', updatedAt: 'updated_at', updatedBy: 'updated_by', piStart: 'pi_start', iterationWeeks: 'iteration_weeks', piName: 'pi_name', contrib: 'contrib_ref', iterationCount: 'iteration_count', ipIteration: 'ip_iteration', bvPlanned: 'bv_planned', bvActual: 'bv_actual', outcome: 'outcome_ref', milestone: 'milestone_ref', dependsOn: 'depends_on', ogsmRef: 'ogsm_ref', ogsmExtra: 'ogsm_extra', cioRef: 'cio_ref', nextPiName: 'next_pi_name', goal: 'goal_ref', parentRef: 'parent_ref', krRefs: 'kr_refs', krMode: 'kr_mode' };
  var REVMAP = {}; Object.keys(KEYMAP).forEach(function (k) { REVMAP[KEYMAP[k]] = k; });
  function toRow(o) { var r = {}; Object.keys(o).forEach(function (k) { r[KEYMAP[k] || k] = o[k]; }); return r; }
  function fromRow(r) { var o = {}; Object.keys(r).forEach(function (k) { if (k !== 'id') o[REVMAP[k] || k] = r[k]; }); return o; }

  var S = { sb: null, session: null, ready: false, outcomes: {}, milestones: {}, ogsm: {}, view: 'board', settings: { piStart: '2026-12-09', iterationWeeks: 2, piName: '', iterationCount: 4, ipIteration: true }, open: {}, sel: null, readOnly: false, team: '' };
  var pending = {};
  var saving = 0;

  try { var vw = JSON.parse(localStorage.getItem(VIEW_KEY) || '{}') || {}; S.focus = vw.focus || null; S.expandAll = !!vw.expandAll; S.showDeps = vw.showDeps !== false; S.parkOpen = vw.parkOpen !== false; } catch (e) {}
  function saveView() { try { localStorage.setItem(VIEW_KEY, JSON.stringify({ focus: S.focus, expandAll: S.expandAll, showDeps: S.showDeps, parkOpen: S.parkOpen })); } catch (e) {} }
  function setFocus(id) { S.focus = id; saveView(); }

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function rid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function toast(t) { var r = $('toastRoot'); r.innerHTML = '<div class="toast">' + esc(t) + '</div>'; clearTimeout(toast._t); toast._t = setTimeout(function () { r.innerHTML = ''; }, 3200); }
  function diamond(type, size) { size = size || 14; var t = TYPES[type] || TYPES.learn; return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 14 14" aria-hidden="true"><rect x="3" y="3" width="8" height="8" transform="rotate(45 7 7)" fill="var(' + t.v + ')"></rect></svg>'; }
  var X_ICON = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"></path></svg>';

  var NAME_KEY = 'cio-pi-name-v1';
  function myName() { var v = ($('myName') && $('myName').value || '').trim(); return v || null; }

  function setLive() {
    var el = $('live'), t = $('liveText');
    if (!S.ready) { el.dataset.state = 'loading'; t.textContent = 'Verbinden…'; return; }
    if (S.readOnly) { el.dataset.state = 'error'; t.textContent = 'Alleen lezen'; return; }
    if (S.offline) { el.dataset.state = 'error'; t.textContent = 'Verbinding verbroken'; return; }
    if (saving > 0 || Object.keys(pending).length) { el.dataset.state = 'saving'; t.textContent = 'Opslaan…'; return; }
    el.dataset.state = 'live'; t.textContent = 'Live · opgeslagen';
  }

  /* ---------- tijd ---------- */
  function timeInfo() {
    var weeks = Math.min(4, Math.max(1, num(S.settings.iterationWeeks) || 2));
    var p = String(S.settings.piStart || '2026-12-09').split('-');
    var start = new Date(num(p[0]) || 2026, (num(p[1]) || 12) - 1, num(p[2]) || 9);
    if (isNaN(start.getTime())) start = new Date(2026, 11, 9);
    var len = weeks * 7;
    var now = new Date(); var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var elapsed = Math.round((today - start) / 86400000);
    var nIt = piIterCount(), names = iterNames();
    var piDays = len * nIt;
    var nowIdx = elapsed < 0 ? -1 : Math.min(nIt, Math.floor(elapsed / len));
    var frac = Math.max(0, Math.min(1, elapsed / piDays));
    var expected = Math.round(frac * 100);
    // 'Pas aan het eind': pas vanaf de laatste werkiteratie wordt voortgang verwacht
    var lateFrom = (Math.min(6, Math.max(2, num(S.settings.iterationCount) || 4)) - 1) * len / piDays;
    function add(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
    function fmt(d) { return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }); }
    var iters = names.map(function (n, i) { var s = add(start, i * len), e = add(s, len - 1); return { name: n, dates: i === nIt ? 'vanaf ' + fmt(s) : fmt(s) + ' – ' + fmt(e) }; });
    var end = add(start, piDays - 1);
    var todayIdx = elapsed >= 0 && elapsed < piDays ? nowIdx : -1;
    var tpos = todayIdx >= 0 ? Math.round(((elapsed - todayIdx * len) + 0.5) / len * 1000) / 10 : 0;
    return { start: start, end: end, elapsed: elapsed, piDays: piDays, nowIdx: nowIdx, todayIdx: todayIdx, tpos: tpos, expected: expected, frac: frac, lateFrom: lateFrom, iters: iters, fmt: fmt };
  }

  /* ---------- afgeleid ---------- */
  function krPct(k) { var s = num(k.start), t = num(k.target), c = num(k.current); if (t === s) return c >= t ? 100 : 0; return Math.max(0, Math.min(100, Math.round((c - s) / (t - s) * 100))); }
  function allOutcomes() { return Object.keys(S.outcomes).map(function (id) { return Object.assign({ id: id }, S.outcomes[id]); }).sort(function (a, b) { return num(a.order) - num(b.order) || String(a.id).localeCompare(b.id); }); }
  function boardOutcomes() { return allOutcomes().filter(isCurrent); } // alleen de huidige PI
  function sortedOutcomes() { return boardOutcomes().filter(function (o) { return !S.team || o.cioRef === S.team; }); }
  function parkedOutcomes() { return allOutcomes().filter(function (o) { return !!o.parked; }); }
  function nextPi() { return S.settings.nextPiName || '27.1'; }
  function msList() { return Object.keys(S.milestones).map(function (id) { return Object.assign({ id: id }, S.milestones[id]); }).sort(function (a, b) { return String(a.createdAt || '').localeCompare(String(b.createdAt || '')); }); }
  // Verwachte voortgang van één key result op dit moment in de PI (0-100)
  function krExpected(k, T) {
    if (k.curve !== 'late') return T.expected;
    return T.frac <= T.lateFrom ? 0 : Math.round((T.frac - T.lateFrom) / (1 - T.lateFrom) * 100);
  }
  function outcomeStats(o, T, ms) {
    var krs = Array.isArray(o.krs) ? o.krs : [];
    var pct = krs.length ? Math.round(krs.reduce(function (a, k) { return a + krPct(k); }, 0) / krs.length) : 0;
    var exp = krs.length ? Math.round(krs.reduce(function (a, k) { return a + krExpected(k, T); }, 0) / krs.length) : T.expected;
    var risk = ms.some(function (m) { return m.row === o.id && (m.status === 'risk' || m.status === 'missed'); });
    var h;
    if (krs.length && pct >= 100) h = 'done';
    else if (exp === 0 && pct === 0) h = risk ? 'watch' : 'planned';
    else if (pct >= exp - 10) h = risk ? 'watch' : 'ok';
    else if (pct >= exp - 25) h = 'watch';
    else h = 'behind';
    return { pct: pct, health: h, expected: exp };
  }
  function whoLabel(o) {
    if (!o || !o.updatedAt) return '';
    var d = new Date(o.updatedAt);
    var when = isNaN(d) ? '' : d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
    return 'Bijgewerkt' + (o.updatedBy ? ' door ' + o.updatedBy : '') + (when ? ' · ' + when : '');
  }


  /* ---------- teams (CIO Office) ---------- */
  // Mijlpaal wacht op een mijlpaal van een ander team: toon dat team op de kaart (ook als dat team weggefilterd is)
  function crossTeam(m) {
    var own = teamOf(m.row), ts = [];
    (Array.isArray(m.dependsOn) ? m.dependsOn : []).forEach(function (d) { var p = S.milestones[d]; if (!p || p.status === 'done') return; var t = teamOf(p.row); if (t && t !== own && ts.indexOf(t) < 0) ts.push(t); });
    return ts.length ? '<span class="cteam">wacht op ' + ts.map(function (t) { return esc((S.ogsm[t] && (S.ogsm[t].code || S.ogsm[t].title)) || ''); }).join(', ') + '</span>' : '';
  }

  // Teams zijn rijen in ogsm met kind 'cio'; outcomes verwijzen met cioRef. Kaart per team: outcomes, status, check-in en op wie het team wacht.
  function teamOf(outId) { var o = S.outcomes[outId]; return o ? o.cioRef || '' : ''; }
  function waitsOn(teamId, ms) {
    var byId = {}; ms.forEach(function (m) { byId[m.id] = m; });
    var res = {};
    ms.forEach(function (m) {
      if (teamOf(m.row) !== teamId || m.status === 'done') return;
      (Array.isArray(m.dependsOn) ? m.dependsOn : []).forEach(function (d) {
        var p = byId[d]; if (!p || p.status === 'done') return;
        var t = teamOf(p.row); if (t && t !== teamId) res[t] = (res[t] || 0) + 1;
      });
    });
    return res;
  }
  function renderTeams() {
    var el = $('teams'); if (!el) return;
    var teams = goalList('cio'), T = timeInfo(), ms = msList(), all = boardOutcomes();
    if (S.team && !S.ogsm[S.team]) S.team = '';
    var allStats = all.map(function (o) { return outcomeStats(o, T, ms); });
    var cards = '<button type="button" class="teamcard tm-all" data-team="" aria-pressed="' + (!S.team) + '"><span class="tm-head"><span class="ogcode">CIO</span></span><span class="tm-name">Alle teams</span><span class="tm-meta">' + all.length + ' outcomes · ' + teams.length + ' teams</span>' +
      '<span class="tm-dots">' + allStats.map(function (st) { return '<span class="hdot f-' + st.health + '"></span>'; }).join('') + '</span></button>';
    cards += teams.map(function (t) {
      var outs = all.filter(function (o) { return o.cioRef === t.id; });
      var sts = outs.map(function (o) { return outcomeStats(o, T, ms); });
      var pct = sts.length ? Math.round(sts.reduce(function (a, x) { return a + x.pct; }, 0) / sts.length) : 0;
      var cis = []; outs.forEach(function (o) { (o.checkins || []).forEach(function (c) { cis.push(c); }); });
      cis.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      var w = waitsOn(t.id, ms), wk = Object.keys(w);
      var wait = wk.length ? '<span class="tm-wait" title="Mijlpalen van dit team wachten op een ander team">wacht op ' + wk.map(function (k) { return esc((S.ogsm[k] && (S.ogsm[k].code || S.ogsm[k].title)) || ''); }).join(', ') + '</span>' : '<span class="tm-wait none">wacht op niemand</span>';
      return '<button type="button" class="teamcard ogc-' + ogColor(t) + '" data-team="' + esc(t.id) + '" aria-pressed="' + (S.team === t.id) + '">' +
        '<span class="tm-head"><span class="ogcode">' + esc(t.code || '') + '</span>' + (cis.length ? '<span class="tm-conf c-' + confClass(cis[0].confidence) + '" title="Laatste check-in: vertrouwen ' + esc(cis[0].confidence) + ' van 5">' + esc(cis[0].confidence) + '/5</span>' : '') + '</span>' +
        '<span class="tm-name">' + esc(t.title || '') + '</span>' +
        '<span class="tm-meta">' + outs.length + (outs.length === 1 ? ' outcome' : ' outcomes') + (outs.length ? ' · <span class="num">' + pct + '%</span>' : '') + '</span>' +
        '<span class="tm-dots">' + sts.map(function (st) { return '<span class="hdot f-' + st.health + '" title="' + esc(HEALTH[st.health]) + '"></span>'; }).join('') + '</span>' + wait + '</button>';
    }).join('');
    el.innerHTML = '<div class="tm-hd"><h2>Teams</h2><p class="sub">Klik op een team om alleen zijn outcomes te zien. Het jaaroverzicht volgt mee.</p></div><div class="tm-grid">' + cards + '</div>';
  }
  document.addEventListener('click', function (e) {
    var c = e.target.closest && e.target.closest('#teams .teamcard'); if (!c) return;
    var id = c.dataset.team || ''; S.team = S.team === id ? '' : id; renderAll();
  });


  /* ---------- PI's over het jaar ---------- */
  // Een outcome hoort bij een PI via o.pi (naam, bijv. '27.1'). Leeg = de huidige PI (S.settings.piName). Geparkeerd = de volgende PI.
  // De kalender rekent vanuit de huidige PI met gelijke PI-lengtes vooruit en terug. Namen 'JJ.N' tellen door; na de laatste PI van het jaar volgt JJ+1.1.
  function curPiName() { return S.settings.piName || ''; }
  function isCurrent(o) { return !o.parked && (!o.pi || o.pi === curPiName()); }
  function dayAdd(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function isoDay(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function piAt(k) {
    var T = timeInfo(), start = dayAdd(T.start, k * T.piDays), end = dayAdd(start, T.piDays - 1);
    var m = /^(\d+)\.(\d+)$/.exec(curPiName()), name;
    if (k === 0) name = curPiName() || 'Huidige PI';
    else if (k === 1 && S.settings.nextPiName) name = S.settings.nextPiName;
    else if (m) {
      var per = Math.max(1, Math.round(364 / T.piDays)), yy = num(m[1]), n = num(m[2]) + k;
      while (n > per) { n -= per; yy++; }
      while (n < 1) { n += per; yy--; }
      name = yy + '.' + n;
    } else name = k > 0 ? 'PI +' + k : 'PI ' + k;
    return { k: k, name: name, start: start, end: end };
  }
  function pisInYear(y) {
    var a = new Date(y, 0, 1), b = new Date(y, 11, 31), out = [];
    for (var k = -30; k <= 30; k++) { var p = piAt(k); if (p.end >= a && p.start <= b) out.push(p); }
    return out;
  }
  function outcomePi(o) {
    if (o.parked) return piAt(1);
    if (!o.pi || o.pi === curPiName()) return piAt(0);
    for (var k = -30; k <= 30; k++) { var p = piAt(k); if (p.name === o.pi) return p; }
    return null;
  }
  function msDate(m, pi) { var len = (Math.min(4, Math.max(1, num(S.settings.iterationWeeks) || 2))) * 7; return dayAdd(pi.start, iterOf(m) * len + Math.floor(len / 2)); }
  function fmtDay(d) { return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }); }

  /* ---------- OGSM Measures (KPI's per doel, per maand) ---------- */
  var MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  if (!S.year) S.year = new Date().getFullYear();
  function measureList(goalId, year) {
    return Object.keys(S.measures || {}).map(function (id) { return Object.assign({ id: id }, S.measures[id]); })
      .filter(function (m) { return (!goalId || m.goal === goalId) && (!year || num(m.year || year) === year); })
      .sort(function (a, b) { return num(a.order) - num(b.order) || String(a.id).localeCompare(b.id); });
  }
  function mKey(y, i) { return y + '-' + ('0' + (i + 1)).slice(-2); }
  function mVal(m, y, i) { var v = (m.values || {})[mKey(y, i)]; return v === '' || v == null || !isFinite(Number(v)) ? null : Number(v); }
  // Laatste gemeten maand, voortgang tegenover een rechte lijn van start (begin jaar) naar doel (eind jaar)
  function measureStats(m) {
    var y = num(m.year) || S.year, last = -1, val = null;
    for (var i = 0; i < 12; i++) { var v = mVal(m, y, i); if (v != null) { last = i; val = v; } }
    var s = num(m.start), t = num(m.target);
    if (last < 0) return { last: -1, value: null, pct: 0, expected: 0, health: 'planned' };
    var pct = t === s ? (val >= t ? 100 : 0) : Math.round((val - s) / (t - s) * 100);
    var exp = Math.round((last + 1) / 12 * 100), h;
    if (pct >= 100) h = 'done'; else if (pct >= exp - 10) h = 'ok'; else if (pct >= exp - 25) h = 'watch'; else h = 'behind';
    return { last: last, value: val, pct: Math.max(0, Math.min(100, pct)), expected: exp, health: h };
  }
  function fmtNum(v, unit) { if (v == null) return '–'; var s = String(Math.round(v * 100) / 100).replace('.', ','); return s + (unit ? (unit === '%' ? '%' : ' ' + unit) : ''); }
  // Kleine statusstippen per KPI, op het doel op het bord
  function goalKpiDots(goalId) {
    var ms = measureList(goalId, S.year); if (!ms.length || S.measuresMissing) return '';
    return '<span class="kpidots" title="KPI\'s ' + S.year + '">' + ms.map(function (m) { var st = measureStats(m); return '<span class="hdot f-' + st.health + '" title="' + esc((m.title || 'KPI') + ': ' + fmtNum(st.value, m.unit) + ' / doel ' + fmtNum(num(m.target), m.unit) + ' · ' + HEALTH[st.health]) + '"></span>'; }).join('') + '</span>';
  }
  function goalKpiList(goalId) {
    var ms = measureList(goalId, S.year); if (S.measuresMissing) return '';
    if (!ms.length) return '<span class="ogsub"><i>KPI\'s</i>Nog geen KPI\'s; vul ze in op het tabblad OGSM Measures.</span>';
    return '<span class="ogsub"><i>KPI\'s ' + S.year + '</i></span><ul class="kpilist">' + ms.map(function (m) {
      var st = measureStats(m);
      return '<li><span class="hdot f-' + st.health + '" aria-hidden="true"></span><span>' + esc(m.title || 'KPI') + '</span><b class="num">' + esc(fmtNum(st.value, m.unit)) + '<small> / ' + esc(fmtNum(num(m.target), m.unit)) + '</small></b></li>';
    }).join('') + '</ul>';
  }
  function yearNav() {
    return '<div class="yearnav" role="group" aria-label="Jaar kiezen"><button type="button" class="btn" data-ynav="-1" aria-label="Vorig jaar">‹</button><b class="num">' + S.year + '</b><button type="button" class="btn" data-ynav="1" aria-label="Volgend jaar">›</button></div>';
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-ynav]'); if (!b) return;
    S.year += num(b.dataset.ynav); S.mSig = null; renderAll();
  });

  function renderMeasures() {
    var el = $('measures'); if (!el) return;
    if (!S.ready) { el.innerHTML = '<div class="empty">Laden…</div>'; return; }
    if (S.measuresMissing) { el.innerHTML = '<div class="empty"><b>OGSM Measures is nog niet geactiveerd.</b> Voer in Supabase <code>supabase/migrations/001_measures_en_pi.sql</code> uit en herlaad de pagina.</div>'; return; }
    var goals = goalList(), y = S.year, ro = S.readOnly ? ' disabled' : '';
    var sig = y + '|' + goals.map(function (g) { return g.id + ':' + measureList(g.id, y).map(function (m) { return m.id; }).join(','); }).join('|') + '|' + (S.readOnly ? 1 : 0) + '|' + (S.mDel || '') + '|' + (S.mLink || '') + '|' + measureList(null, y).map(function (m) { return (m.krRefs || []).length + (m.krMode || ''); }).join(',');
    var nowY = new Date().getFullYear(), nowM = new Date().getMonth();
    if (S.mSig === sig && el.querySelector('.mtable')) {
      // Alleen waarden en berekende cellen bijwerken, zodat typen niet wordt onderbroken
      el.querySelectorAll('[data-mid]').forEach(function (inp) {
        if (inp === document.activeElement) return;
        var m = S.measures[inp.dataset.mid]; if (!m) return;
        var v = inp.dataset.month != null ? (m.values || {})[mKey(y, num(inp.dataset.month))] : m[inp.dataset.mf];
        v = v == null ? '' : v; if (String(inp.value) !== String(v)) inp.value = v;
      });
      el.querySelectorAll('[data-mcalc]').forEach(function (c) { var m = S.measures[c.dataset.mcalc]; if (m) c.innerHTML = calcCells(Object.assign({ id: c.dataset.mcalc }, m)); });
      return;
    }
    S.mSig = sig;
    function calcCells(m) { var st = measureStats(m); return '<span class="mnow"><span class="num">' + esc(fmtNum(st.value, m.unit)) + '</span><span class="pill h-' + st.health + '" title="' + esc(st.value == null ? 'Nog geen meting' : st.pct + '% van start naar doel · verwacht ' + st.expected + '%') + '">' + HEALTH[st.health] + '</span></span>'; }
    function linkRow(m, g) {
      var refs = Array.isArray(m.krRefs) ? m.krRefs : [], outs = goalOutcomes(g.id);
      function on(o, k) { return refs.some(function (r) { return r.o === o && r.k === k; }); }
      return '<tr class="mlinkrow"><td colspan="20"><div class="mlink"><p class="note">Kies key results van outcomes onder dit doel. De waarde van de huidige maand wordt dan automatisch berekend; eerdere maanden blijven staan.</p>' +
        '<label class="field mmode">Berekening<select data-mmode="' + esc(m.id) + '"' + (S.readOnly ? ' disabled' : '') + '>' + opt('pct', 'Gemiddeld % gerealiseerd (eenheid %)', m.krMode || 'pct') + opt('sum', 'Som van de huidige waarden', m.krMode || 'pct') + '</select></label>' +
        (outs.length ? outs.map(function (o) { return '<fieldset class="mlo"><legend>' + esc(o.title || '(zonder titel)') + '</legend>' + ((o.krs || []).length ? (o.krs || []).map(function (k) { return '<label class="ck"><input type="checkbox" data-mlink="' + esc(m.id) + '" data-o="' + esc(o.id) + '" data-k="' + esc(k.id) + '"' + (on(o.id, k.id) ? ' checked' : '') + (S.readOnly ? ' disabled' : '') + '> ' + esc(k.text || 'Key result') + ' <span class="meta">' + esc(num(k.current) + (k.unit || '') + ' / ' + num(k.target) + (k.unit || '')) + '</span></label>'; }).join('') : '<p class="note">Geen key results.</p>') + '</fieldset>'; }).join('') : '<p class="note">Er hangen nog geen outcomes aan dit doel in de huidige PI.</p>') +
        '</div></td></tr>';
    }
    var obj = objective();
    var h = '<div class="vhead"><div><h2>OGSM Measures ' + y + '</h2><p class="sub">Per CIO Office-doel de KPI\'s. Vul elke maand de gemeten waarde in; de status vergelijkt die met een rechte lijn van start (januari) naar doel (december).</p></div>' + yearNav() + '</div>' +
      (obj ? '<p class="mobj"><span class="ogobj-l">Ambitie CIO Office</span> <b>' + esc(obj) + '</b></p>' : '');
    if (!goals.length) h += '<div class="empty"><b>Nog geen CIO Office-doelen.</b> Vul ze in via PI-instellingen › OGSM. Daarna kun je hier per doel KPI\'s toevoegen.</div>';
    h += goals.map(function (g) {
      var ms = measureList(g.id, y);
      return '<section class="mgoal ogc-' + ogColor(g) + '" aria-label="' + esc(g.title || 'Doel') + '"><header class="mghead"><span class="ogcode">' + esc(g.code || 'Doel') + '</span><div><h3>' + esc(g.title || '(zonder titel)') + '</h3>' + (g.strategy ? '<p class="meta">Strategie: ' + esc(g.strategy) + '</p>' : '') + '</div>' + ownerChip(g) + '</header>' +
        (ms.length ? '<div class="mscroll"><table class="mtable"><thead><tr><th class="mt-name">KPI</th><th>Eigenaar</th><th>Eenheid</th><th>Start</th><th>Doel</th>' +
          MONTHS.map(function (mn, i) { return '<th class="mt-m' + (y === nowY && i === nowM ? ' now' : '') + '">' + mn + '</th>'; }).join('') + '<th class="mt-now">Nu en status</th><th><span class="sr-only">Verwijderen</span></th></tr></thead><tbody>' +
          ms.map(function (m) {
            var id = esc(m.id), linked = (m.krRefs || []).length > 0;
            function inp(f, type, cls, label) { return '<input type="' + type + '" class="' + cls + '" aria-label="' + esc(label) + '" data-mid="' + id + '" data-mf="' + f + '" value="' + esc(m[f] == null ? '' : m[f]) + '"' + ro + '>'; }
            return '<tr><td class="mt-name">' + inp('title', 'text', 'mi-name', 'Naam KPI') + '</td><td>' + inp('owner', 'text', 'mi-own', 'Eigenaar') + '</td><td>' + inp('unit', 'text', 'mi-unit', 'Eenheid') + '</td><td>' + inp('start', 'number', 'mi-num', 'Startwaarde') + '</td><td>' + inp('target', 'number', 'mi-num', 'Doelwaarde') + '</td>' +
              MONTHS.map(function (mn, i) { var v = (m.values || {})[mKey(y, i)], auto = linked && y === nowY && i === nowM; return '<td class="mt-m' + (y === nowY && i === nowM ? ' now' : '') + '"><input type="number" class="mi-num' + (auto ? ' auto' : '') + '" aria-label="' + esc((m.title || 'KPI') + ', ' + mn + ' ' + y) + '" data-mid="' + id + '" data-month="' + i + '" value="' + esc(v == null ? '' : v) + '"' + (auto ? ' disabled title="Automatisch uit de gekoppelde key results"' : ro) + '></td>'; }).join('') +
              '<td class="mt-now" data-mcalc="' + id + '">' + calcCells(m) + '</td><td class="mt-act">' + '<button type="button" class="btn small mlinkbtn' + (linked ? ' on' : '') + '" data-mact="link" data-id="' + id + '" aria-expanded="' + (S.mLink === m.id) + '" title="KPI vullen uit key results">' + (linked ? 'KR ✓' : 'KR') + '</button>' + (S.readOnly ? '' : (S.mDel === m.id ? '<button type="button" class="btn danger small" data-mact="del2" data-id="' + id + '">Zeker?</button>' : '<button type="button" class="x" data-mact="del" data-id="' + id + '" aria-label="KPI verwijderen">' + X_ICON + '</button>')) + '</td></tr>' + (S.mLink === m.id ? linkRow(m, g) : '');
          }).join('') + '</tbody></table></div>' : '<p class="note">Nog geen KPI\'s voor dit doel in ' + y + '.</p>') +
        (S.readOnly ? '' : '<button type="button" class="btn ghost" data-mact="add" data-goal="' + esc(g.id) + '">+ KPI</button>') + '</section>';
    }).join('');
    el.innerHTML = h;
  }
  $('measures').addEventListener('input', function (e) {
    var el = e.target; if (!el.dataset || !el.dataset.mid || S.readOnly) return;
    var m = S.measures[el.dataset.mid]; if (!m) return;
    if (el.dataset.month != null) {
      var vals = Object.assign({}, m.values || {}), k = mKey(S.year, num(el.dataset.month));
      if (el.value === '') delete vals[k]; else vals[k] = Number(el.value);
      queue('measures', el.dataset.mid, { values: vals });
    } else {
      var p = {}, f = el.dataset.mf; p[f] = (f === 'start' || f === 'target') ? (el.value === '' ? null : Number(el.value)) : el.value;
      queue('measures', el.dataset.mid, p);
    }
  });
  $('measures').addEventListener('change', function (e) {
    var el = e.target; if (S.readOnly || !S.ready) return;
    if (el.dataset.mmode) { queue('measures', el.dataset.mmode, { krMode: el.value }, 0); S.mSig = null; renderAll(); return; }
    if (el.dataset.mlink) {
      var m = S.measures[el.dataset.mlink]; if (!m) return;
      var refs = (Array.isArray(m.krRefs) ? m.krRefs : []).filter(function (r) { return !(r.o === el.dataset.o && r.k === el.dataset.k); });
      if (el.checked) refs.push({ o: el.dataset.o, k: el.dataset.k });
      var p = { krRefs: refs }; if (refs.length && !m.krMode) p.krMode = 'pct';
      if (refs.length && (p.krMode || m.krMode) === 'pct' && !m.unit) { p.unit = '%'; if (m.start == null || m.start === '') p.start = 0; if (m.target == null || m.target === '') p.target = 100; }
      queue('measures', el.dataset.mlink, p, 0); S.mSig = null; renderAll();
    }
  });
  $('measures').addEventListener('click', function (e) {
    var b = e.target.closest('[data-mact]'); if (!b || S.readOnly || !S.ready) return;
    var a = b.dataset.mact;
    if (a === 'add') {
      var id = rid('me'), n = measureList(b.dataset.goal, S.year).length;
      insert('measures', id, Object.assign({ goal: b.dataset.goal, title: '', unit: '', start: 0, target: null, owner: '', year: S.year, values: {}, order: n + 1, createdAt: new Date().toISOString() }, meta()));
      S.mSig = null; renderAll();
      var f = $('measures').querySelector('[data-mid="' + id + '"][data-mf="title"]'); if (f) f.focus();
    } else if (a === 'link') { S.mLink = S.mLink === b.dataset.id ? null : b.dataset.id; S.mSig = null; renderMeasures(); }
    else if (a === 'del') { S.mDel = b.dataset.id; S.mSig = null; renderMeasures(); }
    else if (a === 'del2') {
      var did = b.dataset.id; delete pending['measures/' + did]; delete S.measures[did]; S.mDel = null;
      track(S.sb.from('measures').delete().eq('id', did)); S.mSig = null; renderAll(); toast('KPI verwijderd.');
    }
  });

  /* ---------- Jaaroverzicht ---------- */
  function yPos(d, y) { var a = new Date(y, 0, 1), b = new Date(y + 1, 0, 1); return Math.max(0, Math.min(100, (d - a) / (b - a) * 100)); }
  function renderYear() {
    var el = $('year'); if (!el) return;
    if (!S.ready) { el.innerHTML = '<div class="empty">Laden…</div>'; return; }
    var y = S.year, pis = pisInYear(y), T = timeInfo(), now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var teams = goalList('cio').filter(function (t) { return !S.team || S.team === t.id; });
    var outs = allOutcomes(), ms = msList();
    function span(a, b) { var l = yPos(a, y), r = yPos(dayAdd(b, 1), y); return 'left:' + l.toFixed(2) + '%;width:' + Math.max(0.6, r - l).toFixed(2) + '%'; }
    var h = '<div class="vhead"><div><h2>Jaaroverzicht ' + y + '</h2><p class="sub">Alle PI\'s, outcomes per team, mijlpalen en KPI\'s van het jaar. Klik op een outcome of mijlpaal om hem te openen.' + (S.team && S.ogsm[S.team] ? ' Gefilterd op ' + esc(S.ogsm[S.team].title) + '.' : '') + '</p></div>' + yearNav() + '</div>';
    h += '<div class="ybox"' + (today.getFullYear() === y ? ' style="--p:' + (yPos(today, y) / 100).toFixed(4) + '"' : '') + '>';
    // maanden
    h += '<div class="yrow ymonths"><div class="ylab"></div><div class="ytrack">' + MONTHS.map(function (mn, i) { return '<span style="' + span(new Date(y, i, 1), new Date(y, i + 1, 0)) + '">' + mn + '</span>'; }).join('') + '</div></div>';
    // PI's
    h += '<div class="yrow ypis"><div class="ylab"><b>PI\'s</b></div><div class="ytrack">' + pis.map(function (p) {
      var cls = p.k === 0 ? 'cur' : p.k < 0 ? 'past' : 'next';
      return '<div class="ypi ' + cls + '" style="' + span(p.start, p.end) + '" title="' + esc('PI ' + p.name + ' · ' + fmtDay(p.start) + ' – ' + fmtDay(p.end)) + '"><b>PI ' + esc(p.name) + '</b><span>' + esc(fmtDay(p.start)) + ' – ' + esc(fmtDay(p.end)) + '</span></div>';
    }).join('') + (pis.length ? '' : '<span class="yempty">Geen PI\'s in dit jaar</span>') + '</div></div>';
    // Outcomes en mijlpalen per team
    h += '<div class="ysec"><h3>Outcomes en mijlpalen per team</h3></div>';
    function teamRow(label, filter, color) {
      var mine = outs.map(function (o) { return { o: o, pi: outcomePi(o) }; }).filter(function (x) { return x.pi && filter(x.o) && x.pi.end >= new Date(y, 0, 1) && x.pi.start <= new Date(y, 11, 31); });
      var lanes = {}, bars = mine.map(function (x) {
        var key = x.pi.k; lanes[key] = (lanes[key] || 0) + 1; var lane = lanes[key] - 1;
        var st = outcomeStats(x.o, T, ms), state = x.pi.k > 0 || x.o.parked ? 'planned' : x.pi.k < 0 ? (st.pct >= 100 ? 'done' : 'behind') : st.health;
        var lbl = x.pi.k < 0 ? (st.pct >= 100 ? 'Behaald' : 'Niet volledig behaald') : x.pi.k > 0 || x.o.parked ? 'Gepland voor PI ' + x.pi.name : HEALTH[st.health];
        return '<button type="button" class="ybar h-' + state + (x.pi.k > 0 || x.o.parked ? ' future' : '') + '" style="' + span(x.pi.start, x.pi.end) + ';top:' + (4 + lane * 28) + 'px" data-yact="o" data-id="' + esc(x.o.id) + '" title="' + esc((x.o.title || '') + ' · PI ' + x.pi.name + ' · ' + lbl + (x.pi.k <= 0 ? ' · ' + st.pct + '%' : '')) + '">' + esc(x.o.title || '(zonder titel)') + '</button>';
      }).join('');
      var nl = Math.max(1, Object.keys(lanes).reduce(function (a, k) { return Math.max(a, lanes[k]); }, 0));
      var ids = {}; mine.forEach(function (x) { ids[x.o.id] = x.pi; });
      var dias = ms.filter(function (m) { return ids[m.row]; }).map(function (m) {
        var d = msDate(m, ids[m.row]); if (d.getFullYear() !== y) return '';
        var t = TYPES[m.type] || TYPES.learn, s = msState(m, T), o = S.outcomes[m.row];
        return '<button type="button" class="ydia s-' + s.cls + (m.committed === false ? ' uncommitted' : '') + '" style="left:' + yPos(d, y).toFixed(2) + '%;--mc:var(' + t.v + ')" data-yact="m" data-id="' + esc(m.id) + '" aria-label="' + esc(t.l + ' mijlpaal: ' + (m.title || '') + ', ' + s.label) + '" title="' + esc((m.title || '') + ' · ' + fmtDay(d) + ' · ' + s.label + (o ? ' · ' + o.title : '')) + '"></button>';
      }).join('');
      var hgt = 8 + nl * 28;
      return '<div class="yrow yteam"><div class="ylab">' + label + '</div><div class="ytrack"><div class="ybars" style="height:' + hgt + 'px">' + bars + (mine.length ? '' : '<span class="yempty">Geen outcomes in ' + y + '</span>') + '</div><div class="ydias">' + dias + '</div></div></div>';
    }
    teams.forEach(function (t) {
      h += teamRow('<span class="ogc-' + ogColor(t) + '"><span class="ogcode">' + esc(t.code || '') + '</span></span><b>' + esc(t.title || '') + '</b>', function (o) { return o.cioRef === t.id; });
    });
    if (!S.team && outs.some(function (o) { return !o.cioRef || !S.ogsm[o.cioRef]; })) h += teamRow('<b class="muted">Zonder team</b>', function (o) { return !o.cioRef || !S.ogsm[o.cioRef]; });
    // KPI's
    h += '<div class="ysec"><h3>KPI\'s (OGSM Measures)</h3></div>';
    var goals = goalList(), anyK = false;
    goals.forEach(function (g) {
      var list = measureList(g.id, y); if (!list.length) return; anyK = true;
      h += '<div class="yrow ygoal"><div class="ylab"><span class="ogc-' + ogColor(g) + '"><span class="ogcode">' + esc(g.code || 'Doel') + '</span></span><b>' + esc(g.title || '') + '</b></div><div class="ytrack"></div></div>';
      list.forEach(function (m) {
        var st = measureStats(m), vals = [], s = num(m.start), t = m.target == null || m.target === '' ? null : num(m.target);
        for (var i = 0; i < 12; i++) vals.push(mVal(m, y, i));
        var all = vals.filter(function (v) { return v != null; }).concat([s]).concat(t == null ? [] : [t]);
        var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all); if (hi === lo) { hi += 1; lo -= 1; }
        var H = 44, pad = 6; function yy(v) { return pad + (1 - (v - lo) / (hi - lo)) * (H - pad * 2); }
        var pts = vals.map(function (v, i) { return v == null ? null : [(i + 0.5) / 12 * 1000, yy(v)]; }).filter(Boolean);
        var svg = '<svg class="kspark" viewBox="0 0 1000 ' + H + '" preserveAspectRatio="none" aria-hidden="true">' +
          (t == null ? '' : '<line class="ktarget" x1="0" y1="' + yy(s).toFixed(1) + '" x2="1000" y2="' + yy(t).toFixed(1) + '" vector-effect="non-scaling-stroke"></line>') +
          (pts.length > 1 ? '<polyline class="kline" points="' + pts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '" vector-effect="non-scaling-stroke"></polyline>' : '') + '</svg>';
        var dots = vals.map(function (v, i) { return v == null ? '' : '<span class="kdot" style="left:' + ((i + 0.5) / 12 * 100).toFixed(2) + '%;top:' + yy(v).toFixed(1) + 'px" title="' + esc(MONTHS[i] + ': ' + fmtNum(v, m.unit)) + '"></span>'; }).join('');
        h += '<div class="yrow ykpi"><div class="ylab"><span class="kname">' + esc(m.title || 'KPI') + '</span><span class="meta"><span class="num">' + esc(fmtNum(st.value, m.unit)) + '</span> / doel ' + esc(fmtNum(t, m.unit)) + ' <span class="pill h-' + st.health + '">' + HEALTH[st.health] + '</span></span></div><div class="ytrack" style="height:' + H + 'px">' + svg + dots + '</div></div>';
      });
    });
    if (!anyK) h += '<div class="yrow"><div class="ylab"></div><div class="ytrack"><span class="yempty">Nog geen KPI\'s voor ' + y + '. Voeg ze toe op het tabblad OGSM Measures.</span></div></div>';
    h += (today.getFullYear() === y ? '<div class="ytoday" aria-hidden="true"></div>' : '') + '</div>';
    h += '<div class="ylegend"><span><span class="ybar-l h-ok"></span>Huidige PI (kleur = status)</span><span><span class="ybar-l h-done"></span>Behaald</span><span><span class="ybar-l h-behind"></span>Niet volledig behaald</span><span><span class="ybar-l future"></span>Gepland (parkeerplaats)</span><span><span class="kline-l"></span>KPI per maand</span><span><span class="ktarget-l"></span>Lijn naar het doel</span>' + (today.getFullYear() === y ? '<span><span class="todayline"></span>Vandaag</span>' : '') + '</div>';
    el.innerHTML = h;
  }
  $('year').addEventListener('click', function (e) {
    var b = e.target.closest('[data-yact]'); if (!b) return;
    openDrawer({ kind: b.dataset.yact === 'm' ? 'm' : 'o', id: b.dataset.id });
  });

  // Volgende PI starten: huidige outcomes krijgen de naam van deze PI (blijven zichtbaar in het jaaroverzicht), geparkeerde worden de nieuwe PI-outcomes
  function startNextPi() {
    var old = curPiName(); if (!old) { toast('Geef de huidige PI eerst een naam, bijv. 27.1.'); return false; }
    var T = timeInfo(), nxt = piAt(1).name, after = piAt(2).name;
    boardOutcomes().forEach(function (o) { if (!o.pi) queue('outcomes', o.id, { pi: old }, 0); });
    parkedOutcomes().forEach(function (o) { queue('outcomes', o.id, { parked: false, pi: nxt }, 0); });
    writeSettings({ piName: nxt, piStart: isoDay(dayAdd(T.start, T.piDays)), nextPiName: after }, 0);
    renderAll(); toast('PI ' + nxt + ' is gestart. PI ' + old + ' staat in het jaaroverzicht.');
    return true;
  }


  /* ---------- Maandrapportage (per CIO Office-doel, voor het MT) ---------- */
  // Alles wordt afgeleid uit het bord: niets apart invullen. Per doel: KPI's met trend en per team strategie, outcomes,
  // highs en lows van de maand, mijlpalen terug en vooruit, wat het team van het MT nodig heeft en op wie het wacht.
  var MONTHS_LONG = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
  if (S.repMonth == null) { var rn = new Date(); S.repMonth = rn.getFullYear() * 12 + rn.getMonth() - 1; } // standaard de vorige maand
  function repYM() { return { y: Math.floor(S.repMonth / 12), i: S.repMonth % 12 }; }
  function mValKey(m, k) { var v = (m.values || {})[k]; return v === '' || v == null || !isFinite(Number(v)) ? null : Number(v); }
  function ymKey(n) { return Math.floor(n / 12) + '-' + ('0' + (n % 12 + 1)).slice(-2); }
  // Status van een KPI op het eind van maand n (zelfde drempels als measureStats)
  function measureAt(m, n) {
    var v = mValKey(m, ymKey(n)), prev = mValKey(m, ymKey(n - 1)), s = num(m.start), t = num(m.target), i = n % 12;
    if (v == null) return { value: null, prev: prev, health: 'planned' };
    var pct = t === s ? (v >= t ? 100 : 0) : Math.round((v - s) / (t - s) * 100), exp = Math.round((i + 1) / 12 * 100), h;
    if (pct >= 100) h = 'done'; else if (pct >= exp - 10) h = 'ok'; else if (pct >= exp - 25) h = 'watch'; else h = 'behind';
    return { value: v, prev: prev, health: h };
  }
  function inMonth(d, a, b) { return d >= a && d < b; }
  function goalStrategies(teamId) {
    var seen = {}, out = [];
    allOutcomes().forEach(function (o) {
      if (o.cioRef !== teamId || o.parked) return;
      [o.ogsmRef].concat(o.ogsmExtra || []).forEach(function (gid) { var g = S.ogsm[gid]; if (g && g.kind === 'goal' && !seen[gid]) { seen[gid] = 1; out.push(g); } });
    });
    return out.sort(function (a, b) { return num(a.order) - num(b.order); });
  }
  function renderReport() {
    var el = $('report'); if (!el) return;
    if (!S.ready) { el.innerHTML = '<div class="empty">Laden…</div>'; return; }
    var ym = repYM(), a = new Date(ym.y, ym.i, 1), b = new Date(ym.y, ym.i + 1, 1), c = new Date(ym.y, ym.i + 2, 1);
    var T = timeInfo(), now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var mlabel = MONTHS_LONG[ym.i] + ' ' + ym.y, nlabel = MONTHS_LONG[(ym.i + 1) % 12];
    var all = allOutcomes().filter(function (o) { return !o.parked; }), ms = msList(), byId = {};
    ms.forEach(function (m) { byId[m.id] = m; });
    // Outcomes waarvan de PI de maand raakt
    var rel = all.map(function (o) { return { o: o, pi: outcomePi(o) }; }).filter(function (x) { return x.pi && x.pi.end >= a && x.pi.start < b; });
    var piOf = {}; all.forEach(function (o) { var p = outcomePi(o); if (p) piOf[o.id] = p; });
    function mDate(m) { var p = piOf[m.row]; return p ? msDate(m, p) : null; }
    function team(id) { return S.ogsm[id] && S.ogsm[id].kind === 'cio' ? S.ogsm[id] : null; }
    function tcode(id) { var t = team(id); return t ? (t.code || t.title) : 'zonder team'; }
    function li(cls, html) { return '<li class="' + cls + '">' + html + '</li>'; }

    // Highs en lows van de maand voor een set outcomes
    function highsLows(outs) {
      var ids = {}; outs.forEach(function (x) { ids[x.o.id] = x; });
      var hi = [], lo = [];
      ms.forEach(function (m) {
        if (!ids[m.row]) return; var d = mDate(m); if (!d || !inMonth(d, a, b)) return;
        var o = ids[m.row].o, lbl = '<b>' + esc(m.title || 'Mijlpaal') + '</b> <span class="meta">' + esc(fmtDay(d)) + ' · ' + esc(o.title || '') + '</span>';
        if (m.status === 'done') hi.push(li('hi', 'Mijlpaal behaald: ' + lbl));
        else if (m.status === 'missed') lo.push(li('lo', 'Mijlpaal gemist: ' + lbl));
        else if (m.status === 'risk') lo.push(li('lo', 'Mijlpaal met risico: ' + lbl));
        else if (d < today && m.committed !== false) lo.push(li('lo', 'Mijlpaal over datum: ' + lbl));
      });
      outs.forEach(function (x) {
        (x.o.checkins || []).forEach(function (ci) {
          var d = new Date(ci.date); if (!inMonth(d, a, b)) return;
          var txt = esc(x.o.title || '') + ': vertrouwen ' + esc(ci.confidence) + '/5' + (ci.note ? ' · ' + esc(ci.note) : '');
          if (num(ci.confidence) >= 4) hi.push(li('hi', 'Check-in ' + txt)); else if (num(ci.confidence) <= 2) lo.push(li('lo', 'Check-in ' + txt));
        });
        if (x.pi.k === 0) {
          var st = outcomeStats(x.o, T, ms);
          if (st.health === 'done') hi.push(li('hi', 'Outcome behaald: <b>' + esc(x.o.title || '') + '</b>'));
          if (st.health === 'watch') lo.push(li('lo', 'Outcome vraagt aandacht: <b>' + esc(x.o.title || '') + '</b> <span class="meta">' + st.pct + '%, verwacht ' + st.expected + '%</span>'));
          if (st.health === 'behind') lo.push(li('lo', 'Outcome loopt achter: <b>' + esc(x.o.title || '') + '</b> <span class="meta">' + st.pct + '%, verwacht ' + st.expected + '%</span>'));
        }
      });
      return { hi: hi, lo: lo };
    }
    function nextMonth(outs) {
      var ids = {}; outs.forEach(function (x) { ids[x.o.id] = x; });
      return ms.filter(function (m) { var d = ids[m.row] && mDate(m); return d && inMonth(d, b, c) && m.status !== 'done'; })
        .sort(function (p, q) { return mDate(p) - mDate(q); })
        .map(function (m) { var t = TYPES[m.type] || TYPES.learn; return li('nx', '<span class="rdia" style="--mc:var(' + t.v + ')" aria-hidden="true"></span><b>' + esc(m.title || 'Mijlpaal') + '</b> <span class="meta">' + esc(fmtDay(mDate(m))) + (m.committed === false ? ' · uncommitted' : '') + '</span>'); });
    }
    function askMt(outs) {
      var ids = {}; outs.forEach(function (x) { ids[x.o.id] = 1; });
      return decList().filter(function (d) { return ids[d.outcome] && (d.kind === 'needed' || d.kind === 'risk'); })
        .map(function (d) { return li(d.kind === 'needed' ? 'ask' : 'risk', (d.kind === 'needed' ? 'Besluit nodig: ' : 'Risico: ') + '<b>' + esc(d.title || '') + '</b>' + (d.owner ? ' <span class="meta">' + esc(d.owner) + (d.due ? ' · uiterlijk ' + esc(fmtDay(new Date(d.due))) : '') + '</span>' : '')); });
    }
    function waits(outs) {
      var ids = {}; outs.forEach(function (x) { ids[x.o.id] = 1; });
      var res = [];
      ms.forEach(function (m) {
        if (!ids[m.row] || m.status === 'done') return;
        (Array.isArray(m.dependsOn) ? m.dependsOn : []).forEach(function (did) {
          var p = byId[did]; if (!p || p.status === 'done') return;
          var mine = S.outcomes[m.row], theirs = S.outcomes[p.row]; if (!mine || !theirs || mine.cioRef === theirs.cioRef) return;
          res.push(li('wait', '<b>' + esc(m.title || '') + '</b> wacht op <b>' + esc(tcode(theirs.cioRef)) + '</b>: ' + esc(p.title || '') + (p.status === 'risk' ? ' <span class="pill h-watch">risico</span>' : '')));
        });
      });
      return res;
    }
    function decList() { return Object.keys(S.decisions || {}).map(function (id) { return Object.assign({ id: id }, S.decisions[id]); }); }
    function list(items, empty) { return items.length ? '<ul class="rlist">' + items.join('') + '</ul>' : '<p class="rnone">' + empty + '</p>'; }

    // Samenvatting
    var cur = rel.filter(function (x) { return x.pi.k === 0; }), cnt = { ok: 0, watch: 0, behind: 0, done: 0, planned: 0 };
    cur.forEach(function (x) { cnt[outcomeStats(x.o, T, ms).health]++; });
    var msIn = ms.filter(function (m) { var d = mDate(m); return d && inMonth(d, a, b) && S.outcomes[m.row] && !S.outcomes[m.row].parked; });
    var msDone = msIn.filter(function (m) { return m.status === 'done'; }).length, msMissed = msIn.filter(function (m) { return m.status === 'missed' || m.status === 'risk' || (m.status !== 'done' && mDate(m) < today && m.committed !== false); }).length;
    var kp = { ok: 0, watch: 0, behind: 0, done: 0, planned: 0 }, kn = 0;
    measureList(null, ym.y).forEach(function (m) { kn++; kp[measureAt(m, S.repMonth).health]++; });
    var decs = decList(), needed = decs.filter(function (d) { return d.kind === 'needed'; }), risks = decs.filter(function (d) { return d.kind === 'risk'; });
    var allWaits = waits(all.map(function (o) { return { o: o }; }));
    function tile(n, l, cls) { return '<div class="rtile' + (cls ? ' ' + cls : '') + '"><b class="num">' + n + '</b><span>' + l + '</span></div>'; }

    var h = '<div class="vhead rhead"><div><h2>Maandrapportage ' + esc(mlabel) + '</h2><p class="sub">Per CIO Office-doel: KPI\'s, en per team de strategie, outcomes, highs en lows, mijlpalen en wat het team van het MT nodig heeft. Alles komt uit het bord. Gemaakt op ' + esc(today.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })) + '.</p></div>' +
      '<div class="ractions"><div class="yearnav" role="group" aria-label="Maand kiezen"><button type="button" class="btn" data-rnav="-1" aria-label="Vorige maand">‹</button><b>' + esc(MONTHS_LONG[ym.i].slice(0, 3) + ' ' + ym.y) + '</b><button type="button" class="btn" data-rnav="1" aria-label="Volgende maand">›</button></div><button type="button" class="btn primary" data-rprint="1">Afdrukken of PDF</button></div></div>';
    h += '<section class="rsum" aria-label="Samenvatting voor het MT"><h3>Samenvatting voor het MT</h3><div class="rtiles">' +
      tile(cur.length, 'outcomes in de huidige PI') + tile(cnt.ok + cnt.done, 'op koers of behaald', 'ok') + tile(cnt.watch, 'aandacht', cnt.watch ? 'watch' : '') + tile(cnt.behind, 'achter', cnt.behind ? 'behind' : '') +
      tile(msDone + ' / ' + msIn.length, 'mijlpalen behaald in ' + MONTHS_LONG[ym.i]) + tile(msMissed, 'mijlpalen gemist, risico of over datum', msMissed ? 'watch' : '') +
      tile((kp.ok + kp.done) + ' / ' + kn, 'KPI\'s op koers') + tile(needed.length, 'besluiten nodig van het MT', needed.length ? 'watch' : '') + tile(risks.length + ' · ' + allWaits.length, 'risico\'s · wachten op ander team') + '</div></section>';

    var goals = goalList(), teams = goalList('cio');
    goals.concat([{ id: '_none', code: '–', title: 'Niet gekoppeld aan een doel' }]).forEach(function (g) {
      var gOuts = rel.filter(function (x) { return g.id === '_none' ? !x.o.ogsmRef || !S.ogsm[x.o.ogsmRef] : x.o.ogsmRef === g.id || (x.o.ogsmExtra || []).indexOf(g.id) >= 0; });
      var kpis = g.id === '_none' ? [] : measureList(g.id, ym.y);
      if (g.id === '_none' && !gOuts.length) return;
      h += '<section class="rgoal ogc-' + (g.id === '_none' ? 'none' : ogColor(g)) + '"><header class="mghead"><span class="ogcode">' + esc(g.code || 'Doel') + '</span><div><h3>' + esc(g.title || '') + '</h3>' + (g.strategy ? '<p class="meta">Strategie: ' + esc(g.strategy) + '</p>' : '') + '</div>' + (g.owner ? ownerChip(g) : '') + '</header>' + (g.id !== '_none' ? '<div class="rprog">' + (parentOf(g) ? '<span class="meta">Draagt bij aan EDSN-doel <b>' + esc((parentOf(g).code ? parentOf(g).code + ' · ' : '') + (parentOf(g).title || '')) + '</b></span>' : '') + progLine(goalProgress(g.id)) + '</div>' : '');
      if (kpis.length) {
        h += '<table class="rkpi"><thead><tr><th>KPI</th><th class="r">' + esc(MONTHS_LONG[ym.i]) + '</th><th class="r">t.o.v. vorige maand</th><th class="r">Doel ' + ym.y + '</th><th>Status</th></tr></thead><tbody>' + kpis.map(function (m) {
          var st = measureAt(m, S.repMonth), d = st.value != null && st.prev != null ? st.value - st.prev : null, t = num(m.target), s = num(m.start);
          var good = d == null || d === 0 ? '' : ((t >= s) === (d > 0) ? 'up' : 'down');
          return '<tr><td>' + esc(m.title || 'KPI') + (m.owner ? ' <span class="meta">· ' + esc(m.owner) + '</span>' : '') + '</td><td class="r num">' + esc(fmtNum(st.value, m.unit)) + '</td><td class="r num ' + good + '">' + (d == null ? '–' : (d > 0 ? '▲ +' : d < 0 ? '▼ ' : '') + esc(fmtNum(d, m.unit))) + '</td><td class="r num">' + esc(fmtNum(m.target == null || m.target === '' ? null : t, m.unit)) + '</td><td><span class="pill h-' + st.health + '">' + (st.value == null ? 'Geen meting' : HEALTH[st.health]) + '</span></td></tr>';
        }).join('') + '</tbody></table>';
      } else if (g.id !== '_none') h += '<p class="rnone">Geen KPI\'s voor ' + ym.y + '. Voeg ze toe op het tabblad OGSM Measures.</p>';
      var tids = teams.map(function (t) { return t.id; }).filter(function (tid) { return gOuts.some(function (x) { return x.o.cioRef === tid; }); });
      if (gOuts.some(function (x) { return !team(x.o.cioRef); })) tids.push('');
      if (!tids.length) h += '<p class="rnone">Geen teams met outcomes voor dit doel in ' + esc(mlabel) + '.</p>';
      h += '<div class="rteams">' + tids.map(function (tid) {
        var t = team(tid), outs = gOuts.filter(function (x) { return tid ? x.o.cioRef === tid : !team(x.o.cioRef); });
        var strat = tid ? goalStrategies(tid) : [], hl = highsLows(outs), nx = nextMonth(outs), ask = askMt(outs), wt = waits(outs);
        return '<article class="rteam ogc-' + (t ? ogColor(t) : 'none') + '"><header><span class="ogcode">' + esc(t ? t.code || '' : '–') + '</span><h4>' + esc(t ? t.title : 'Zonder team') + '</h4>' + (t && t.owner ? ownerChip(t) : '') + '</header>' +
          (strat.length ? '<p class="rstrat"><i>Werkt aan strategie</i>' + strat.map(function (sg) { return '<span><b>' + esc(sg.code || '') + '</b> ' + esc(sg.strategy || sg.title || '') + '</span>'; }).join('') + '</p>' : '') +
          '<ul class="routs">' + outs.map(function (x) {
            var st = outcomeStats(x.o, T, ms), lbl = x.pi.k < 0 ? (st.pct >= 100 ? 'Behaald' : 'Afgesloten') : HEALTH[st.health], cls = x.pi.k < 0 ? (st.pct >= 100 ? 'done' : 'planned') : st.health;
            return '<li><span class="pill h-' + cls + '">' + lbl + '</span><span>' + esc(x.o.title || '') + (x.pi.k !== 0 ? ' <span class="meta">PI ' + esc(x.pi.name) + '</span>' : '') + '</span><b class="num">' + st.pct + '%</b></li>';
          }).join('') + '</ul>' +
          '<div class="rcols"><div><h5 class="hi">Highs</h5>' + list(hl.hi, 'Geen highs in ' + MONTHS_LONG[ym.i] + '.') + '</div><div><h5 class="lo">Lows</h5>' + list(hl.lo, 'Geen lows in ' + MONTHS_LONG[ym.i] + '.') + '</div></div>' +
          '<div class="rcols"><div><h5>Komende maand (' + esc(nlabel) + ')</h5>' + list(nx, 'Geen mijlpalen gepland.') + '</div><div><h5>Nodig van het MT</h5>' + list(ask.concat(wt), 'Niets.') + '</div></div></article>';
      }).join('') + '</div></section>';
    });
    // Risico's en afhankelijkheden over alle teams
    h += '<section class="rgoal rrisk"><header class="mghead"><div><h3>Risico\'s en afhankelijkheden tussen teams</h3></div></header><div class="rcols"><div><h5>Risico\'s (Review-bord)</h5>' +
      list(risks.map(function (d) { var o = S.outcomes[d.outcome]; return li('risk', '<b>' + esc(d.title || '') + '</b>' + (o ? ' <span class="meta">' + esc(tcode(o.cioRef)) + ' · ' + esc(o.title || '') + '</span>' : '') + (d.notes ? '<br><span class="meta">' + esc(d.notes) + '</span>' : '')); }), 'Geen open risico\'s.') +
      '</div><div><h5>Wie wacht op wie</h5>' + list(all.length ? (function () {
        var res = [];
        goalList('cio').forEach(function (t) {
          var w = waits(all.filter(function (o) { return o.cioRef === t.id; }).map(function (o) { return { o: o }; }));
          w.forEach(function (x) { res.push(x.replace('<li class="wait">', '<li class="wait"><b>' + esc(t.code || t.title) + '</b>: ')); });
        });
        return res;
      })() : [], 'Geen teams die op elkaar wachten.') + '</div></div></section>';
    el.innerHTML = h;
  }
  $('report').addEventListener('click', function (e) {
    var n = e.target.closest('[data-rnav]'); if (n) { S.repMonth += num(n.dataset.rnav); renderReport(); return; }
    if (e.target.closest('[data-rprint]')) {
      document.body.classList.add('printing-report');
      try { window.print(); } catch (er) { toast('Afdrukken lukt hier niet. Open het bord in een eigen venster.'); }
      setTimeout(function () { document.body.classList.remove('printing-report'); }, 500);
    }
  });


  /* ---------- Cascadering: EDSN-doel → CIO Office-doel → team → outcome ---------- */
  // EDSN-doelen zijn rijen in ogsm met kind 'edsn'. Een CIO Office-doel wijst er met parentRef naar.
  // Doelvoortgang = gemiddelde van de KPI-voortgang (OGSM Measures) en de voortgang van de gekoppelde outcomes van de huidige PI.
  function parentOf(g) { var p = g && g.parentRef && S.ogsm[g.parentRef]; return p && p.kind === 'edsn' ? Object.assign({ id: g.parentRef }, p) : null; }
  function healthOf(pct, exp) { if (pct >= 100) return 'done'; if (pct === 0 && exp === 0) return 'planned'; if (pct >= exp - 10) return 'ok'; if (pct >= exp - 25) return 'watch'; return 'behind'; }
  function avgOf(a) { return a.length ? Math.round(a.reduce(function (x, y) { return x + y; }, 0) / a.length) : null; }
  function goalOutcomes(gid) { return boardOutcomes().filter(function (o) { return o.ogsmRef === gid || (Array.isArray(o.ogsmExtra) && o.ogsmExtra.indexOf(gid) >= 0); }); }
  function goalProgress(gid) {
    var T = timeInfo(), ms = msList();
    var ks = measureList(gid, S.year).map(measureStats).filter(function (s) { return s.value != null; });
    var os = goalOutcomes(gid).map(function (o) { return outcomeStats(o, T, ms); });
    var kp = avgOf(ks.map(function (s) { return s.pct; })), ke = avgOf(ks.map(function (s) { return s.expected; }));
    var op = avgOf(os.map(function (s) { return s.pct; })), oe = avgOf(os.map(function (s) { return s.expected; }));
    var parts = [kp, op].filter(function (x) { return x != null; }), exps = [ke, oe].filter(function (x) { return x != null; });
    var pct = parts.length ? avgOf(parts) : 0, exp = exps.length ? avgOf(exps) : 0;
    return { pct: pct, expected: exp, kpct: kp, opct: op, nK: ks.length, nO: os.length, health: parts.length ? healthOf(pct, exp) : 'planned' };
  }
  function edsnProgress(eid) {
    var kids = goalList().filter(function (g) { return g.parentRef === eid; }).map(function (g) { return goalProgress(g.id); }).filter(function (p) { return p.nK || p.nO; });
    var pct = avgOf(kids.map(function (p) { return p.pct; })), exp = avgOf(kids.map(function (p) { return p.expected; }));
    return { pct: pct || 0, expected: exp || 0, n: kids.length, health: kids.length ? healthOf(pct, exp) : 'planned' };
  }
  function progLine(p) {
    var parts = [];
    if (p.kpct != null) parts.push('KPI\'s ' + p.kpct + '%');
    if (p.opct != null) parts.push('outcomes ' + p.opct + '%');
    return '<span class="gprog"><span class="pill h-' + p.health + '">' + HEALTH[p.health] + '</span><b class="num">' + p.pct + '%</b>' + (parts.length ? '<span class="meta">' + parts.join(' · ') + '</span>' : '<span class="meta">nog geen KPI\'s of outcomes</span>') + '</span>' +
      '<div class="ogbar" role="progressbar" aria-label="Doelvoortgang" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + p.pct + '"><span style="width:' + p.pct + '%"></span></div>';
  }

  /* KPI's gevuld uit key results: measure.krRefs = [{o, k}], krMode 'pct' (gemiddeld % gerealiseerd) of 'sum' (som van de huidige waarden) */
  function krOf(ref) { var o = S.outcomes[ref.o]; if (!o) return null; var k = (o.krs || []).filter(function (x) { return x.id === ref.k; })[0]; return k ? { o: o, k: k } : null; }
  function measureFromKrs(m) {
    var refs = (Array.isArray(m.krRefs) ? m.krRefs : []).map(krOf).filter(Boolean); if (!refs.length) return null;
    if (m.krMode === 'sum') return Math.round(refs.reduce(function (a, r) { return a + num(r.k.current); }, 0) * 100) / 100;
    return avgOf(refs.map(function (r) { return krPct(r.k); }));
  }
  function nowKey() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); }
  // Zet de waarde van de huidige maand gelijk aan de gekoppelde key results; eerdere maanden blijven staan als historie
  function syncKrMeasures() {
    if (S.readOnly || !S.ready || S.measuresMissing) return;
    var y = new Date().getFullYear(), key = nowKey();
    measureList(null, null).forEach(function (m) {
      if (num(m.year || y) !== y) return;
      var v = measureFromKrs(m); if (v == null) return;
      var cur = (m.values || {})[key];
      if (cur == null || Number(cur) !== v) { var vals = Object.assign({}, m.values || {}); vals[key] = v; queue('measures', m.id, { values: vals }, 800); }
    });
  }

  /* Bord: band per EDSN-doel boven de CIO Office-doelen die eraan bijdragen */
  function edsnBand(e) {
    if (!e) return '<div class="edsnband none"><span class="ogcode">EDSN</span><b>Nog niet gekoppeld aan een EDSN-doel</b></div>';
    var p = edsnProgress(e.id);
    return '<div class="edsnband ogc-' + ogColor(e) + '" data-edsn="' + esc(e.id) + '"><span class="ogcode">' + esc(e.code || 'EDSN') + '</span><span class="eb-l">EDSN-doel</span><button type="button" class="eb-t" data-act="editgoal" data-id="' + esc(e.id) + '">' + esc(e.title || '(zonder titel)') + '</button>' +
      (p.n ? '<span class="pill h-' + p.health + '">' + HEALTH[p.health] + '</span><b class="num">' + p.pct + '%</b>' : '') + ownerChip(e) + '</div>';
  }

  /* Tab Cascadering: boom van links naar rechts */
  function renderCascade() {
    var el = $('cascade'); if (!el) return;
    if (!S.ready) { el.innerHTML = '<div class="empty">Laden…</div>'; return; }
    var T = timeInfo(), ms = msList(), outs = sortedOutcomes(), edsn = goalList('edsn'), goals = goalList(), teams = goalList('cio');
    function node(cls, code, label, title, extra, act, id) {
      var inner = '<span class="cn-top">' + (code ? '<span class="ogcode">' + esc(code) + '</span>' : '') + '<span class="cn-l">' + label + '</span></span><span class="cn-t">' + esc(title || '(zonder titel)') + '</span>' + (extra || '');
      return act ? '<button type="button" class="cnode ' + cls + '" data-cact="' + act + '" data-id="' + esc(id) + '">' + inner + '</button>' : '<div class="cnode ' + cls + '">' + inner + '</div>';
    }
    function bar(pct, health, txt) { return '<span class="cn-p"><span class="pill h-' + health + '">' + HEALTH[health] + '</span><b class="num">' + pct + '%</b>' + (txt ? '<span class="meta">' + txt + '</span>' : '') + '</span><span class="cn-bar"><span class="f-' + health + '" style="width:' + pct + '%"></span></span>'; }
    function goalBranch(g) {
      var p = goalProgress(g.id), gOuts = outs.filter(function (o) { return o.ogsmRef === g.id || (o.ogsmExtra || []).indexOf(g.id) >= 0; });
      var tids = teams.filter(function (t) { return gOuts.some(function (o) { return o.cioRef === t.id; }); });
      var noTeam = gOuts.filter(function (o) { return !o.cioRef || !S.ogsm[o.cioRef]; });
      var kpis = measureList(g.id, S.year);
      var kids = tids.map(function (t) {
        var tOuts = gOuts.filter(function (o) { return o.cioRef === t.id; }), sts = tOuts.map(function (o) { return outcomeStats(o, T, ms); });
        var tp = avgOf(sts.map(function (s) { return s.pct; })) || 0, te = avgOf(sts.map(function (s) { return s.expected; })) || 0;
        return '<div class="citem"><div class="cpair">' + node('team ogc-' + ogColor(t), t.code, 'Team', t.title, bar(tp, healthOf(tp, te), tOuts.length + (tOuts.length === 1 ? ' outcome' : ' outcomes'))) +
          '<div class="cch">' + tOuts.map(function (o, i) { var st = sts[i]; return '<div class="citem">' + node('out', '', 'PI-outcome', o.title, bar(st.pct, st.health, o.commitment === 'stretch' ? 'stretch' : ''), 'o', o.id) + '</div>'; }).join('') + '</div></div></div>';
      });
      if (noTeam.length) kids.push('<div class="citem"><div class="cpair">' + node('team ogc-none', '–', 'Team', 'Zonder team', '') + '<div class="cch">' + noTeam.map(function (o) { var st = outcomeStats(o, T, ms); return '<div class="citem">' + node('out', '', 'PI-outcome', o.title, bar(st.pct, st.health), 'o', o.id) + '</div>'; }).join('') + '</div></div></div>');
      var kpiTxt = kpis.length ? '<span class="cn-k">' + kpis.map(function (m) { var s = measureStats(m); return '<span title="' + esc((m.title || 'KPI') + ': ' + fmtNum(s.value, m.unit) + ' / doel ' + fmtNum(m.target == null || m.target === '' ? null : num(m.target), m.unit)) + '"><span class="hdot f-' + s.health + '"></span>' + esc(m.title || 'KPI') + '</span>'; }).join('') + '</span>' : '';
      return '<div class="citem"><div class="cpair">' + node('goal ogc-' + ogColor(g), g.code, 'CIO Office-doel', g.title, bar(p.pct, p.health, [p.kpct != null ? 'KPI\'s ' + p.kpct + '%' : '', p.opct != null ? 'outcomes ' + p.opct + '%' : ''].filter(Boolean).join(' · ')) + kpiTxt, 'g', g.id) +
        '<div class="cch">' + (kids.join('') || '<div class="citem"><span class="cempty">Nog geen outcomes in deze PI</span></div>') + '</div></div></div>';
    }
    var h = '<div class="vhead"><div><h2>Cascadering</h2><p class="sub">Van EDSN-doel via CIO Office-doel en team naar de PI-outcomes. De voortgang van een CIO Office-doel is het gemiddelde van zijn KPI\'s en zijn outcomes; die van een EDSN-doel het gemiddelde van zijn CIO Office-doelen. Klik op een doel of outcome om hem aan te passen.' + (S.team && S.ogsm[S.team] ? ' Gefilterd op ' + esc(S.ogsm[S.team].title) + '.' : '') + '</p></div>' + yearNav() + '</div>';
    var obj = objective(); if (obj) h += '<p class="mobj"><span class="ogobj-l">Ambitie CIO Office</span> <b>' + esc(obj) + '</b></p>';
    if (!goals.length) h += '<div class="empty"><b>Nog geen CIO Office-doelen.</b> Vul ze in via PI-instellingen › OGSM.</div>';
    h += '<div class="ctree">';
    edsn.forEach(function (e) {
      var gs = goals.filter(function (g) { return g.parentRef === e.id; }), p = edsnProgress(e.id);
      h += '<div class="citem root"><div class="cpair">' + node('edsn ogc-' + ogColor(e), e.code, 'EDSN-doel', e.title, (p.n ? bar(p.pct, p.health) : '<span class="meta">Nog geen CIO Office-doelen met voortgang</span>'), 'g', e.id) +
        '<div class="cch">' + (gs.map(goalBranch).join('') || '<div class="citem"><span class="cempty">Nog geen CIO Office-doelen gekoppeld</span></div>') + '</div></div></div>';
    });
    var loose = goals.filter(function (g) { return !parentOf(g); });
    if (loose.length) h += '<div class="citem root"><div class="cpair">' + node('edsn ogc-none', 'EDSN', 'EDSN-doel', 'Nog niet gekoppeld aan een EDSN-doel', '<span class="meta">Kies het EDSN-doel bij het CIO Office-doel</span>') + '<div class="cch">' + loose.map(goalBranch).join('') + '</div></div></div>';
    h += '</div>';
    el.innerHTML = h;
  }
  $('cascade').addEventListener('click', function (e) {
    var b = e.target.closest('[data-cact]'); if (!b) return;
    openDrawer({ kind: b.dataset.cact === 'o' ? 'o' : 'g', id: b.dataset.id });
  });

  /* Zijpaneel van een doel (CIO Office-doel of EDSN-doel) */
  function goalDrawerBody(g, ro) {
    var id = esc(g.id), isE = g.kind === 'edsn';
    var b = '<div class="two"><label class="field">Code<input type="text" data-g="' + id + '" data-gf="code" value="' + esc(g.code || '') + '"' + ro + '></label>' +
      '<label class="field">Kleur<select data-g="' + id + '" data-gf="color"' + ro + '>' + Object.keys(OG_COLORS).map(function (k) { return opt(k, OG_COLORS[k], ogColor(g)); }).join('') + '</select></label></div>' +
      '<label class="field">' + (isE ? 'EDSN-doel' : 'CIO Office-doel') + '<input id="g-title" type="text" data-g="' + id + '" data-gf="title" value="' + esc(g.title || '') + '"' + ro + '></label>' +
      '<label class="field">Strategie<input type="text" data-g="' + id + '" data-gf="strategy" value="' + esc(g.strategy || '') + '" placeholder="Hoe gaan we dit bereiken?"' + ro + '></label>' +
      '<label class="field">Eigenaar<input type="text" data-g="' + id + '" data-gf="owner" value="' + esc(g.owner || '') + '" placeholder="Wie trekt dit?"' + ro + '></label>';
    if (!isE) b += '<label class="field">Draagt bij aan EDSN-doel<select data-g="' + id + '" data-gf="parentRef"' + ro + '>' + opt('', goalList('edsn').length ? 'Nog niet gekoppeld' : 'Nog geen EDSN-doelen (PI-instellingen › OGSM)', g.parentRef || '') + goalList('edsn').map(function (e) { return opt(e.id, (e.code ? e.code + ' · ' : '') + (e.title || ''), g.parentRef || ''); }).join('') + '</select></label>';
    b += '<div class="sec" id="gSummary">' + goalSummary(g) + '</div>';
    return b;
  }
  function goalSummary(g) {
    if (g.kind === 'edsn') {
      var kids = goalList().filter(function (x) { return x.parentRef === g.id; });
      return '<h3>CIO Office-doelen die bijdragen</h3>' + (kids.length ? '<ul class="glist">' + kids.map(function (k) { var p = goalProgress(k.id); return '<li><span class="ogtag ogc-' + ogColor(k) + '">' + esc(k.code || '') + '</span><span>' + esc(k.title || '') + '</span><span class="pill h-' + p.health + '">' + p.pct + '%</span></li>'; }).join('') + '</ul>' : '<p class="note">Nog geen. Kies dit EDSN-doel bij een CIO Office-doel.</p>');
    }
    var p = goalProgress(g.id), kp = measureList(g.id, S.year), outs = goalOutcomes(g.id), T = timeInfo(), ms = msList();
    return '<h3>Doelvoortgang</h3>' + progLine(p) +
      '<h3>KPI\'s ' + S.year + '</h3>' + (kp.length ? '<ul class="glist">' + kp.map(function (m) { var s = measureStats(m); return '<li><span class="hdot f-' + s.health + '"></span><span>' + esc(m.title || 'KPI') + ((m.krRefs || []).length ? ' <span class="tag">uit key results</span>' : '') + '</span><span class="num">' + esc(fmtNum(s.value, m.unit)) + ' / ' + esc(fmtNum(m.target == null || m.target === '' ? null : num(m.target), m.unit)) + '</span></li>'; }).join('') + '</ul>' : '<p class="note">Nog geen KPI\'s.</p>') +
      '<button type="button" class="btn ghost" data-d="gotomeasures" style="align-self:flex-start">KPI\'s bewerken in OGSM Measures</button>' +
      '<h3>Outcomes in deze PI</h3>' + (outs.length ? '<ul class="glist">' + outs.map(function (o) { var s = outcomeStats(o, T, ms), t = S.ogsm[o.cioRef]; return '<li>' + (t ? '<span class="ogtag ogc-' + ogColor(t) + '">' + esc(t.code || '') + '</span>' : '<span></span>') + '<span>' + esc(o.title || '') + '</span><span class="pill h-' + s.health + '">' + s.pct + '%</span></li>'; }).join('') + '</ul>' : '<p class="note">Nog geen outcomes gekoppeld.</p>');
  }

  /* ---------- weergave ---------- */
  function renderAll() { syncKrMeasures(); renderHeader(); renderTeams(); renderViews(); setLive(); syncDrawer(); renderReview(); renderQuality(); renderAbsPanel(); }

  function renderHeader() {
    var T = timeInfo();
    var name = S.settings.piName ? S.settings.piName + ' · ' : '';
    $('eyebrow').textContent = 'PI-planning · ' + name + T.fmt(T.start) + ' ' + T.start.getFullYear() + ' – ' + T.fmt(T.end) + ' ' + T.end.getFullYear();
    // Alleen mijlpalen van outcomes op het bord tellen (niet van de parkeerplaats of de oude LACE-ritme-rij)
    var outs = sortedOutcomes(), onBoard = {}; outs.forEach(function (o) { onBoard[o.id] = 1; });
    var ms = msList().filter(function (m) { return onBoard[m.row]; });
    var tot = outs.length ? Math.round(outs.reduce(function (a, o) { return a + outcomeStats(o, T, ms).pct; }, 0) / outs.length) : 0;
    $('tPct').textContent = tot + '%'; $('tFill').style.width = tot + '%'; $('tBar').setAttribute('aria-valuenow', tot);
    var done = ms.filter(function (m) { return m.status === 'done'; }).length;
    var planned = ms.filter(function (m) { return !m.status || m.status === 'planned'; }).length;
    var risk = ms.filter(function (m) { return m.status === 'risk' || m.status === 'missed'; }).length;
    $('tMs').textContent = done + ' / ' + ms.length; $('tMsSub').textContent = ms.length ? planned + ' nog gepland' : 'nog niets gepland';
    var plannedBV = outs.filter(function (o) { return o.commitment !== 'stretch' && o.bvPlanned != null; }).reduce(function (a, o) { return a + num(o.bvPlanned); }, 0);
    var withActual = outs.filter(function (o) { return o.bvActual != null; });
    var actualBV = withActual.reduce(function (a, o) { return a + num(o.bvActual); }, 0);
    if (plannedBV > 0 && withActual.length) {
      var pred = Math.round(actualBV / plannedBV * 100);
      $('tPred').textContent = pred + '%'; $('tPred').style.color = pred >= 80 && pred <= 100 ? 'var(--ok)' : pred < 80 ? 'var(--watch)' : '';
      $('tPredSub').textContent = actualBV + ' werkelijk / ' + plannedBV + ' gepland (committed) · doel 80–100%';
    } else {
      $('tPred').textContent = '–'; $('tPred').style.color = '';
      $('tPredSub').textContent = plannedBV > 0 ? plannedBV + ' BV gepland · werkelijke waarde vul je in bij I&A' : 'Vul business value in bij de outcomes';
    }
    $('tRisk').textContent = risk; $('tRisk').style.color = risk ? 'var(--bad)' : '';
    if (T.nowIdx < 0) { var d = -T.elapsed; $('tNow').textContent = 'Start over ' + d + (d === 1 ? ' dag' : ' dagen'); $('tNowSub').textContent = 'PI start ' + T.start.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); }
    else if (T.nowIdx >= piIterCount()) { $('tNow').textContent = 'PI afgerond'; $('tNowSub').textContent = 'Tijd voor de volgende PI Planning'; }
    else { $('tNow').textContent = iterNames()[T.nowIdx]; $('tNowSub').textContent = 'Dag ' + (T.elapsed + 1) + ' van ' + T.piDays + ' · verwacht ' + T.expected + '% gerealiseerd'; }
  }

  function msState(m, T) {
    var st = STATUS[m.status] ? m.status : 'planned';
    var late = st === 'planned' && T.nowIdx >= 0 && iterOf(m) < T.nowIdx;
    var cls = late ? 'late' : st;
    var label = late ? 'Verlopen' : STATUS[st];
    var icon = { done: '✓ ', risk: '! ', late: '! ', missed: '× ' }[cls] || '';
    return { cls: cls, label: label, icon: icon };
  }
  function msCard(m, T) {
    var t = TYPES[m.type] || TYPES.learn, s = msState(m, T);
    var sel = S.sel && S.sel.kind === 'm' && S.sel.id === m.id;
    var title = m.title || '(zonder titel)';
    var unc = m.committed === false;
    return '<button type="button" class="callout s-' + s.cls + (unc ? ' uncommitted' : '') + (sel ? ' sel' : '') + '" style="--mc:var(' + t.v + ')" data-act="ms" data-id="' + esc(m.id) + '" aria-label="' + esc(t.l + ' mijlpaal' + (unc ? ' (uncommitted)' : '') + ': ' + title + ', ' + s.label) + '">' + (unc ? '<span class="cunc">Uncommitted</span>' : '') +
      '<span class="dia" aria-hidden="true"></span><span class="ctitle">' + esc(title) + '</span>' +
      '<span class="cstat">' + s.icon + esc(s.label) + (m.decision ? ' · ' + DECISION[m.decision] : '') + '</span>' + (depIssues(m).length ? '<span class="cdep">Wacht op latere mijlpaal</span>' : '') + crossTeam(m) + (m.learning ? '<span class="clearn" title="' + esc(m.learning) + '">Leerpunt vastgelegd</span>' : '') + '</button>';
  }
  function addBtn(row, i, contrib) {
    if (S.readOnly) return '';
    var q = S.quick;
    if (q && q.row === row && q.iter === i && (q.contrib || '') === (contrib || '')) {
      return '<div class="qadd"><input type="text" id="qaddInput" aria-label="Titel nieuwe mijlpaal in ' + esc(iterNames()[i]) + '" placeholder="Titel mijlpaal" autocomplete="off"><span class="qhint">Enter = toevoegen · Esc = annuleren</span></div>';
    }
    return '<button type="button" class="add" data-act="addms" data-row="' + esc(row) + '" data-iter="' + i + '" data-contrib="' + esc(contrib || '') + '" aria-label="Mijlpaal toevoegen in ' + esc(iterNames()[i]) + '">+ mijlpaal</button>';
  }
  function cell(i, r, T, inner, extra, drop) {
    var cls = 'cell' + (i === T.nowIdx ? ' now' : '') + (i === T.todayIdx ? ' today' : '') + (extra ? ' ' + extra : '');
    var st = 'grid-column:' + (i + 2) + ';grid-row:' + r + (i === T.todayIdx ? ';--tpos:' + T.tpos + '%' : '');
    var dz = drop ? ' data-drop-row="' + esc(drop.row) + '" data-drop-contrib="' + esc(drop.contrib) + '" data-drop-iter="' + i + '"' : '';
    return '<div class="' + cls + '" style="' + st + '"' + dz + '>' + inner + '</div>';
  }
  function focusId(outs) {
    if (S.focus === '__none__') return null;
    if (S.focus && S.outcomes[S.focus] && !S.outcomes[S.focus].parked) return S.focus;
    return null; // standaard alles ingeklapt: key results pas zien na openklappen
  }

  function confBadge(o) {
    var cis = checkinsOf(o); if (!cis.length) return '';
    var c = cis[cis.length - 1];
    return ' · <span class="conf c-' + confClass(c.confidence) + '" title="Vertrouwen: ' + esc(CONF[num(c.confidence)] || '') + '">Vertrouwen ' + num(c.confidence) + '/5</span>';
  }
  var OCHECK = [
    { k: 'invloed', q: 'Invloed', d: 'Ligt het binnen wat het team kan beïnvloeden, zonder te wachten op besluiten die we niet in handen hebben?' },
    { k: 'termijn', q: 'Termijn', d: 'Is er binnen deze PI een beweging te zien? Zo niet: kies een tussenstap.' },
    { k: 'meetbaar', q: 'Meetbaar tijdens de PI', d: 'Is er een voorlopende indicator die al in iteratie 2 of 3 kan bewegen?' },
    { k: 'capaciteit', q: 'Capaciteit', d: 'Past het naast het run-werk? Reken op hooguit 50 à 60% van de tijd voor outcomes.' },
    { k: 'eerstestap', q: 'Eerste stap', d: 'Staat de eerste mijlpaal al in iteratie 1?' }
  ];
  function checkCount(o) { var c = o.checks || {}; return OCHECK.filter(function (x) { return c[x.k]; }).length; }
  function checkHint(o, k) {
    if (k === 'meetbaar') return (o.krs || []).some(function (x) { return x.kind === 'leading'; }) ? 'Er is al een voorlopend key result.' : 'Nog geen key result gemarkeerd als voorlopend.';
    if (k === 'eerstestap') return msList().some(function (m) { return m.row === o.id && iterOf(m) === 0; }) ? 'Er staat al een mijlpaal in iteratie 1.' : 'Er staat nog geen mijlpaal in iteratie 1.';
    return '';
  }
  function checkBadge(o) {
    var n = checkCount(o);
    if (n === OCHECK.length) return '<span class="ochk ok" title="Outcome-check: alle vragen afgevinkt">✓ Getoetst</span>';
    if (n === 0) return '<span class="ochk none" title="Outcome-check nog niet gedaan">Nog niet getoetst</span>';
    return '<span class="ochk part" title="Outcome-check: ' + n + ' van ' + OCHECK.length + ' afgevinkt">Check ' + n + '/' + OCHECK.length + '</span>';
  }
  function goalList(kind) { kind = kind || 'goal'; return Object.keys(S.ogsm || {}).map(function (id) { return Object.assign({ id: id }, S.ogsm[id]); }).filter(function (g) { return g.kind === kind; }).sort(function (a, b) { return num(a.order) - num(b.order) || String(a.code || '').localeCompare(String(b.code || '')); }); }
  function objective() { var o = S.ogsm && S.ogsm.objective; return o ? (o.title || '') : ''; }
  function ogColor(g) { var c = num(g.color); return c >= 1 && c <= 6 ? c : 1; }
  function ogsmGroups(outs) {
    var goals = goalList(), byId = {}; goals.forEach(function (g) { byId[g.id] = { goal: g, outs: [] }; });
    var none = { goal: null, outs: [] };
    outs.forEach(function (o) { (byId[o.ogsmRef] || none).outs.push(o); });
    return goals.map(function (g) { return byId[g.id]; }).filter(function (g) { return g.outs.length; }).concat(none.outs.length ? [none] : []);
  }
  function cioGroups(outs) {
    var cios = goalList('cio'), byId = {}; cios.forEach(function (c) { byId[c.id] = { cio: c, outs: [] }; });
    var none = { cio: null, outs: [] };
    outs.forEach(function (o) { (byId[o.cioRef] || none).outs.push(o); });
    return cios.map(function (c) { return byId[c.id]; }).filter(function (c) { return c.outs.length; }).concat(none.outs.length ? [none] : []);
  }
  // Extra doelen en review-labels samen op één regel
  function labelsLine(o) { var x = extraGoals(o) + reviewTags(o); return x ? '<div class="olabels">' + x + '</div>' : ''; }
  function extraGoals(o) {
    var ex = (Array.isArray(o.ogsmExtra) ? o.ogsmExtra : []).filter(function (id) { return S.ogsm[id] && id !== o.ogsmRef; });
    if (!ex.length) return '';
    return '<span class="ogextra" title="Draagt ook bij aan">ook ' + ex.map(function (id) { var g = S.ogsm[id]; return '<span class="ogtag ogc-' + ogColor(g) + '">' + esc(g.code || g.title || '') + '</span>'; }).join(' ') + '</span>';
  }
  function renderOgsmBanner() {
    var el = $('ogsmBanner'); if (!el) return;
    if (S.ogsmMissing) { el.innerHTML = '<p class="ogwarn">OGSM is nog niet geactiveerd. Voer supabase/schema.sql uit in Supabase.</p>'; return; }
    var obj = objective(), goals = goalList(), outs = sortedOutcomes();
    var empty = goals.filter(function (g) { return !outs.some(function (o) { return o.ogsmRef === g.id || (Array.isArray(o.ogsmExtra) && o.ogsmExtra.indexOf(g.id) >= 0); }); });
    var unl = outs.filter(function (o) { return !o.ogsmRef || !S.ogsm[o.ogsmRef]; }).length;
    var cios = goalList('cio'), cioEmpty = cios.filter(function (c) { return !outs.some(function (o) { return o.cioRef === c.id; }); });
    empty = S.team ? [] : empty.concat(cioEmpty);
    var h = '<div class="ogobj"><span class="ogobj-l">Ambitie CIO Office</span>' + (obj ? '<b>' + esc(obj) + '</b>' : '<b class="muted">Nog niet ingevuld</b>') +
      (S.readOnly ? '' : '<button type="button" class="mini edit" data-ogact="manage">' + (goals.length || obj ? '✎ Doelen en teams beheren' : '+ OGSM invullen') + '</button>') + '</div>';
    if (empty.length || unl) h += '<div class="ogchips">' + empty.map(function (g) { return '<span class="ogwarn">' + esc((g.code ? g.code + ' · ' : '') + (g.title || '')) + ' heeft deze PI geen outcome</span>'; }).join('') +
      (unl ? '<span class="ogchip">' + unl + (unl === 1 ? ' outcome' : ' outcomes') + ' nog niet gekoppeld aan een CIO Office-doel</span>' : '') +
      '</div>';
    el.innerHTML = h;
  }

  function ownerChip(g, cls) { return g && g.owner ? '<span class="ogowner' + (cls ? ' ' + cls : '') + '" title="Eigenaar: ' + esc(g.owner) + '"><span class="ini" aria-hidden="true">' + esc(initials(g.owner)) + '</span>' + esc(String(g.owner).trim().split(/\s+/)[0]) + '</span>' : ''; } // voornaam zichtbaar, volledige naam bij aanwijzen
  function initials(n) { return String(n).trim().split(/\s+/).filter(Boolean).map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase(); }
  /* ---------- vakanties en feestdagen ---------- */
  var ABS = { vakantie: 'Vakantie', afwezig: 'Afwezig', feestdag: 'Feestdag', schoolvakantie: 'Schoolvakantie' };
  // Kerstboom met lampjes bij de kerstvakantie; de lampjes flikkeren af en toe (niet bij 'minder beweging')
  var XMAS_TREE = '<svg class="xmas" width="30" height="38" viewBox="0 0 30 38" aria-hidden="true">' +
    '<path class="xm-star" d="M15 1.5l1.3 2.7 3 .4-2.2 2.1.5 3-2.6-1.4-2.6 1.4.5-3-2.2-2.1 3-.4z"></path>' +
    '<path class="xm-tree" d="M15 7l6 8h-3l6 8h-3.5L28 31H2l7.5-8H6l6-8H9z"></path><rect class="xm-trunk" x="12.5" y="31" width="5" height="5" rx="1"></rect>' +
    [[13, 13, 1], [17.5, 15.5, 2], [10, 19.5, 3], [16, 21, 1], [20.5, 23.5, 2], [8.5, 26.5, 2], [13.5, 27.5, 3], [19, 28.5, 1], [24, 29.5, 3]].map(function (l, i) {
      return '<circle class="xm-light l' + l[2] + '" style="animation-delay:' + (i * 1.37 % 7).toFixed(2) + 's" cx="' + l[0] + '" cy="' + l[1] + '" r="1.5"></circle>';
    }).join('') + '</svg>';
  function absList() { return Object.keys(S.absences || {}).map(function (id) { return Object.assign({ id: id }, S.absences[id]); }).filter(function (a) { return a.startDate && a.endDate; }).sort(function (a, b) { return String(a.startDate).localeCompare(String(b.startDate)) || String(a.name).localeCompare(String(b.name)); }); }
  function dayOf(str, T) { var p = String(str).split('-'); return Math.round((new Date(+p[0], +p[1] - 1, +p[2]) - T.start) / 86400000); }
  // Personen die in iteratie i (een deel van de tijd) afwezig zijn
  function awayIn(i, T) {
    if (S.absencesMissing) return null;
    var len = T.piDays / T.iters.length, a0 = i * len, a1 = a0 + len - 1, names = {};
    absList().forEach(function (a) { if (a.kind !== 'vakantie' && a.kind !== 'afwezig') return; var d0 = dayOf(a.startDate, T), d1 = dayOf(a.endDate, T); if (d1 >= a0 && d0 <= a1) names[String(a.name).trim() || '?'] = 1; });
    var n = Object.keys(names); return n.length ? { n: n.length, names: n } : null;
  }
  function absDates(a) {
    function f(x) { var p = String(x).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }); }
    return a.startDate === a.endDate ? f(a.startDate) : f(a.startDate) + ' – ' + f(a.endDate);
  }
  // Eén rij onder de iteratiekoppen met balkjes per afwezigheid, schoolvakanties als achtergrondband
  function absRow(T) {
    if (S.absencesMissing) return '';
    var items = absList().map(function (a) { return { a: a, d0: Math.max(0, dayOf(a.startDate, T)), d1: Math.min(T.piDays - 1, dayOf(a.endDate, T)) }; }).filter(function (x) { return x.d1 >= 0 && x.d0 <= T.piDays - 1 && x.d1 >= x.d0; });
    function pos(x) { return 'left:' + (x.d0 / T.piDays * 100).toFixed(3) + '%;width:' + ((x.d1 - x.d0 + 1) / T.piDays * 100).toFixed(3) + '%'; }
    var bands = items.filter(function (x) { return x.a.kind === 'schoolvakantie'; }).map(function (x) {
      return '<button type="button" class="absband" data-act="abs" data-id="' + esc(x.a.id) + '" style="' + pos(x) + '" title="' + esc(x.a.name + ' (school, regio Midden) · ' + absDates(x.a)) + '"><span>' + esc(x.a.name) + '</span>' + (/kerst/i.test(x.a.name || '') ? XMAS_TREE : '') + '</button>';
    }).join('');
    var hols = items.filter(function (x) { return x.a.kind === 'feestdag'; }).map(function (x) {
      return '<button type="button" class="abshol" data-act="abs" data-id="' + esc(x.a.id) + '" style="' + pos(x) + '" title="' + esc(x.a.name + ' · ' + absDates(x.a)) + '"><span>' + esc(x.a.name) + '</span></button>';
    }).join('');
    // Balkjes per persoon, overlap op aparte lagen
    var lanes = [], bars = '';
    items.filter(function (x) { return x.a.kind === 'vakantie' || x.a.kind === 'afwezig'; }).forEach(function (x) {
      var l = 0; while (lanes[l] != null && lanes[l] >= x.d0) l++; lanes[l] = x.d1;
      bars += '<button type="button" class="absbar k-' + esc(x.a.kind) + '" data-act="abs" data-id="' + esc(x.a.id) + '" style="' + pos(x) + ';top:' + (26 + l * 30) + 'px" title="' + esc(x.a.name + ' · ' + ABS[x.a.kind] + ' · ' + absDates(x.a)) + '"><span>' + esc((x.d1 - x.d0 < 5 ? initials(x.a.name || '?') : x.a.name) || '?') + '</span></button>'; // korte afwezigheid: initialen
    });
    var hgt = 26 + Math.max(1, lanes.length) * 30 + 6;
    return '<div class="ogroup absgroup"><div class="ogcell abslabel"><b>Vakanties</b><span class="ogsub">en feestdagen</span></div><div class="ogrows"><div class="cgroup"><div class="ogcell ciocell cio-skip" aria-hidden="true"></div><div class="ogrows">' +
      '<div class="row absrowx"><div class="ocell absocell">' + (S.readOnly ? '' : '<button type="button" class="btn ghost small" data-act="absnew">+ Vakantie of afwezig</button>') + '</div>' +
      '<div class="abstrack" style="grid-column:2 / -1;height:' + hgt + 'px">' + bands + hols + bars + (lanes.length ? '' : '<span class="absempty">Nog geen vakanties ingepland</span>') + '</div></div>' +
      '</div></div></div></div>';
  }
  // Doelen tonen alleen de titel; uitklappen toont strategie, meetwaarde en voortgang (per browser onthouden)
  S.ogOpen = (function () { try { return JSON.parse(localStorage.getItem('cio-og-open') || '{}') || {}; } catch (e) { return {}; } })();
  function ogOpen(id) { return !!S.ogOpen[id]; }
  function ogTitle(id, title) {
    var open = ogOpen(id);
    return '<button type="button" class="ogtoggle" data-act="ogopen" data-id="' + esc(id) + '" aria-expanded="' + open + '"><span class="chev" aria-hidden="true">' + (open ? '▾' : '▸') + '</span><b>' + esc(title || '(zonder titel)') + '</b></button>';
  }
  function renderBoard() {
    if (!S.ready) { $('board').innerHTML = '<div class="empty">Bord laden…</div>'; return; }
    var T = timeInfo(), ms = msList(), outs = sortedOutcomes(), fid = focusId(outs);
    $('board').classList.toggle('has-focus', !!fid || !!S.expandAll);
    var h = '<div class="ogroup head"><div class="ogh">CIO Office-doel</div><div class="ogrows"><div class="cgroup head"><div class="ogh">Team</div><div class="ogrows"><div class="row head"><div>PI-outcome</div>' + T.iters.map(function (it, i) {
      var na = awayIn(i, T);
      return '<div class="it' + (i === T.nowIdx ? ' now' : '') + '">' + esc(it.name) + (i === T.nowIdx ? '<span class="nowpill">Nu</span>' : '') + '<span class="dates">' + esc(it.dates) + '</span>' +
        (na ? '<span class="abscnt" title="' + esc(na.names.join(', ')) + '">' + na.n + ' afwezig</span>' : '') + '</div>';
    }).join('') + '</div></div></div></div></div>' + absRow(T);

    if (!outs.length) h += '<div class="empty"><b>Nog geen PI-outcomes.</b> Voeg de eerste toe met “+ PI-outcome”. Daarna kun je key results en mijlpalen per iteratie toevoegen.</div>';

    function outcomeRow(o) {
      var h = '';
      var st = outcomeStats(o, T, ms);
      var expanded = S.expandAll || o.id === fid;
      var krs = Array.isArray(o.krs) ? o.krs : [];
      var oms = ms.filter(function (m) { return m.row === o.id; });
      var sel = S.sel && S.sel.kind === 'o' && S.sel.id === o.id;
      var bar = '';

      if (!expanded) {
        h += '<div class="row compact' + (sel ? ' sel' : '') + '">' +
          '<div class="ocell" data-oid="' + esc(o.id) + '" style="grid-column:1;grid-row:1"><div class="otop"><h3><button type="button" class="otitle" data-act="focus" data-id="' + esc(o.id) + '" aria-label="' + esc((o.title || 'Outcome') + ' uitklappen') + '"><span class="chev" aria-hidden="true">▸</span>' + esc(o.title || '(zonder titel)') + '</button></h3><div class="otags"><span class="otagrow"><span class="pill h-' + st.health + '" title="' + esc(st.pct + '% gerealiseerd · verwacht ' + st.expected + '%') + '">' + HEALTH[st.health] + '</span>' + (S.readOnly ? '' : '<button type="button" class="oedit" data-act="edit" data-id="' + esc(o.id) + '" aria-label="' + esc((o.title || 'Outcome') + ' bewerken') + '" title="Bewerken">✎</button>') + '</span>' + ownerChip(o, 'o-own') + '</div></div>' + bar +
          '</div>' + // ingeklapt: alleen titel, status en eigenaar; details bij openklappen
          // Mijlpalen altijd als kaartje met tekst, ook als de outcome is ingeklapt
          T.iters.map(function (n, i) { return cell(i, 1, T, oms.filter(function (m) { return iterOf(m) === i; }).map(function (m) { return msCard(m, T); }).join('') + addBtn(o.id, i, ''), 'l first', { row: o.id, contrib: '*' }); }).join('') +
          '</div>';
        return h;
      }

      var n = 1;

      h += '<div class="row focus' + (sel ? ' sel' : '') + '">' +
        '<div class="ocell" data-oid="' + esc(o.id) + '" style="grid-column:1;grid-row:1 / span ' + n + '">' +
        '<div class="otop"><h3>' + (S.expandAll ? '' : '<button type="button" class="otitle open" data-act="unfocus" aria-label="Inklappen"><span class="chev" aria-hidden="true">▾</span></button>') + esc(o.title || '(zonder titel)') + '</h3><div class="otags"><span class="otagrow"><span class="pill h-' + st.health + '" title="' + esc(st.pct + '% gerealiseerd · verwacht ' + st.expected + '%') + '">' + HEALTH[st.health] + '</span>' + (S.readOnly ? '' : '<button type="button" class="oedit" data-act="edit" data-id="' + esc(o.id) + '" aria-label="' + esc((o.title || 'Outcome') + ' bewerken') + '" title="Bewerken">✎</button>') + '</span>' + ownerChip(o, 'o-own') + '</div></div>' + bar +
        // Compact: kerncijfers en key results op één regel; check-ins, business value en leerlog staan in het zijpaneel
        '<span class="meta"><span class="num" style="color:var(--ink)">' + st.pct + '%</span> gerealiseerd · verwacht ' + st.expected + '%' + confBadge(o) + (o.commitment === 'stretch' ? ' · <span class="tag">Stretch</span>' : '') + '</span>' + labelsLine(o) +
        (krs.length ? '<ul class="krs mini">' + krs.map(function (k) { var p = krPct(k), u = k.unit || ''; return '<li title="' + esc(k.text + (k.curve === 'late' ? ' · voortgang pas aan het eind verwacht' : '')) + '"><span class="kt">' + esc(k.text) + '</span><span class="num">' + esc(num(k.current) + u + '/' + num(k.target) + u) + '</span><span class="bar thin"><span class="fill" style="display:block;width:' + p + '%;background:' + (p >= 100 ? 'var(--done-bar)' : 'var(--muted)') + '"></span></span></li>'; }).join('') + '</ul>' : '') +
        (S.readOnly ? '' : '<div class="minibtns"><button type="button" class="mini" data-act="addmsout" data-id="' + esc(o.id) + '">+ Mijlpaal</button><button type="button" class="mini" data-act="checkin" data-id="' + esc(o.id) + '">+ Check-in</button></div>') + '</div>';

      // Eén rij per outcome: alle mijlpalen per iteratie, zonder banen per bijdrage
      T.iters.forEach(function (nm, i) {
        h += cell(i, 1, T, oms.filter(function (m) { return iterOf(m) === i; }).map(function (m) { return msCard(m, T); }).join('') + addBtn(o.id, i, ''), 'l first', { row: o.id, contrib: '*' });
      });
      h += '</div>';
      return h;
    }

    var groups = ogsmGroups(outs), hasE = goalList('edsn').length > 0, lastE = null;
    if (hasE) groups.sort(function (x, y) { function ord(gr) { var p = gr.goal ? parentOf(gr.goal) : null; return p ? num(p.order) : (gr.goal ? 1e6 : 2e6); } return ord(x) - ord(y); });
    groups.forEach(function (g) {
      if (hasE) { var pe = g.goal ? parentOf(g.goal) : null, pk = pe ? pe.id : '_'; if (pk !== lastE) { h += edsnBand(pe); lastE = pk; } }
      var stats = g.outs.map(function (o) { return outcomeStats(o, T, ms).pct; });
      var avg = stats.length ? Math.round(stats.reduce(function (a2, b2) { return a2 + b2; }, 0) / stats.length) : 0;
      var left = g.goal
        ? '<div class="ogcell ogc-' + ogColor(g.goal) + '" data-og="' + esc(g.goal.id) + '"><div class="oghead"><span class="ogcode">' + esc(g.goal.code || 'Doel') + '</span>' + ownerChip(g.goal) + (S.readOnly ? '' : '<button type="button" class="mini gedit" data-act="editgoal" data-id="' + esc(g.goal.id) + '" aria-label="Doel aanpassen" title="Doel aanpassen">✎</button>') + '</div>' + ogTitle(g.goal.id, g.goal.title) + goalKpiDots(g.goal.id) + '<div class="gprogwrap">' + progLine(goalProgress(g.goal.id)) + '</div>' + (ogOpen(g.goal.id) ? '<div class="ogmore">' +
          (g.goal.strategy ? '<span class="ogsub"><i>Strategie</i>' + esc(g.goal.strategy) + '</span>' : '') +
          goalKpiList(g.goal.id) +
          '<span class="ogstat">' + g.outs.length + (g.outs.length === 1 ? ' outcome' : ' outcomes') + ' · ' + avg + '% gerealiseerd</span></div>' : '') + '</div>'
        : '<div class="ogcell ogc-none" data-og="_none"><b>Nog niet gekoppeld</b></div>';
      var subs = cioGroups(g.outs).map(function (c) {
        var cl = c.cio
          ? '<div class="ogcell ciocell ogc-' + ogColor(c.cio) + '" data-cio="' + esc(c.cio.id) + '"><div class="oghead"><span class="ogcode">' + esc(c.cio.code || 'CIO') + '</span>' + ownerChip(c.cio) + '</div>' + ogTitle(c.cio.id, c.cio.title) +
            (ogOpen(c.cio.id) ? '<div class="ogmore">' + (c.cio.measure ? '<span class="ogsub">' + esc(c.cio.measure) + '</span>' : '') + '<span class="ogstat">' + c.outs.length + (c.outs.length === 1 ? ' outcome' : ' outcomes') + '</span></div>' : '') + '</div>'
          : '<div class="ogcell ciocell cio-skip" data-cio="_none" aria-hidden="true"></div>'; // CIO Office-doel is optioneel: de outcome hangt dan direct aan het OGSM-doel
        return '<div class="cgroup">' + cl + '<div class="ogrows">' + c.outs.map(outcomeRow).join('') + '</div></div>';
      }).join('');
      h += '<div class="ogroup">' + left + '<div class="ogrows">' + subs + '</div></div>';
    });
    if (!S.readOnly) h += '<div class="addrow"><button type="button" class="btn ghost" data-act="addoutcome">+ PI-outcome toevoegen</button></div>';
    $('board').style.setProperty('--cols', T.iters.length);
    renderOgsmBanner();
    renderParking();
    $('board').innerHTML = h + '<svg class="deps" aria-hidden="true"><defs>' +
      '<marker id="dep-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M1 1L9 5L1 9z" class="dep-head"></path></marker>' +
      '<marker id="dep-b" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M1 1L9 5L1 9z" class="dep-head bad"></path></marker></defs><g id="calLines"></g><g id="depLines"></g></svg><svg class="deps oglayer" aria-hidden="true"><g id="ogLines"></g></svg>';
    drawDeps();
    var qi = $('qaddInput');
    if (qi && S.quick) { qi.value = S.quick.text || ''; S.quickFocusing = true; qi.focus(); try { qi.setSelectionRange(qi.value.length, qi.value.length); } catch (e) {} S.quickFocusing = false; }
    var db = $('btnDeps'); if (db) { db.textContent = S.showDeps ? 'Afhankelijkheden verbergen' : 'Afhankelijkheden tonen'; db.setAttribute('aria-pressed', String(!!S.showDeps)); }
    var vt = $('btnView'); if (vt) { vt.textContent = S.expandAll ? 'Focus op één outcome' : 'Alles uitklappen'; vt.setAttribute('aria-pressed', String(!!S.expandAll)); }
  }

  function depsOf(m) { return (Array.isArray(m.dependsOn) ? m.dependsOn : []).filter(function (id) { return S.milestones[id] && id !== m.id; }); }
  function blockedBy(id) { return msList().filter(function (m) { return depsOf(m).indexOf(id) >= 0; }); }
  function depConflict(m, pre) { return iterOf(pre) > iterOf(m) || pre.status === 'missed'; }
  function depIssues(m) {
    return depsOf(m).map(function (id) { return S.milestones[id] ? Object.assign({ id: id }, S.milestones[id]) : null; }).filter(function (p) { return p && depConflict(m, p); });
  }
  var depRaf = null;
  // Vaste 'willekeur' per lijn (zelfde id = zelfde vorm), zodat lijnen speels verschillen maar niet verspringen bij elke update
  function seeded(str) {
    var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return function () { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; };
  }
  function f1(n) { return n.toFixed(1); }
  // Vaste kolommen bewegen mee bij horizontaal scrollen: lijnen opnieuw tekenen
  (function () { var bb = document.querySelector('.boardbox'); if (bb) bb.addEventListener('scroll', function () { drawDeps(); }, { passive: true }); })();
  function drawDeps() {
    if (depRaf) cancelAnimationFrame(depRaf);
    depRaf = requestAnimationFrame(function () {
      depRaf = null;
      var board = $('board'), g = $('depLines'), svg = board && board.querySelector('svg.deps'); if (!g || !svg) return;
      svg.setAttribute('width', board.scrollWidth); svg.setAttribute('height', board.scrollHeight);
      var ogs = board.querySelector('svg.oglayer'); if (ogs) { ogs.setAttribute('width', board.scrollWidth); ogs.setAttribute('height', board.scrollHeight); }
      var br0 = board.getBoundingClientRect(), og = '';
      // Feestdagen: lichte arcering over de hele hoogte van het bord
      var cal = '', tr = board.querySelector('.abstrack'), cg = $('calLines');
      if (tr && cg) {
        var trr = tr.getBoundingClientRect(), T0 = timeInfo();
        absList().forEach(function (a) {
          if (a.kind !== 'feestdag') return;
          var d0 = Math.max(0, dayOf(a.startDate, T0)), d1 = Math.min(T0.piDays - 1, dayOf(a.endDate, T0)); if (d1 < d0) return;
          var x = trr.left - br0.left + d0 / T0.piDays * trr.width, w = Math.max(3, (d1 - d0 + 1) / T0.piDays * trr.width), y = trr.top - br0.top;
          cal += '<rect class="holshade" x="' + f1(x) + '" y="' + f1(y) + '" width="' + f1(w) + '" height="' + f1(board.scrollHeight - y) + '"></rect>';
        });
      }
      if (cg) cg.innerHTML = cal;
      board.querySelectorAll('[data-og],[data-cio]').forEach(function (blk) {
        var gid = blk.dataset.og || blk.dataset.cio, isOg = !!blk.dataset.og, r0 = blk.getBoundingClientRect();
        if (!isOg && gid === '_none') return; // geen CIO Office-doel: lijnen lopen direct van het OGSM-doel naar de outcomes
        var rows = [];
        if (isOg) blk.parentNode.querySelectorAll(':scope > .ogrows > .cgroup > [data-cio]').forEach(function (c) {
          if (c.dataset.cio === '_none') c.parentNode.querySelectorAll(':scope > .ogrows [data-oid]').forEach(function (o) { rows.push(o); });
          else rows.push(c);
        });
        else blk.parentNode.querySelectorAll(':scope > .ogrows [data-oid]').forEach(function (o) { rows.push(o); });
        var sx = r0.right - br0.left - 10, cls = gid === '_none' ? 'ogl none' : 'ogl ogc-' + (S.ogsm[gid] ? ogColor(S.ogsm[gid]) : 1);
        rows.forEach(function (oc) {
          var r1 = oc.getBoundingClientRect(), sy = Math.min(r0.top + 28, r0.bottom - 16) - br0.top, tx = r1.left - br0.left + 4, ty = r1.top - br0.top + (oc.dataset.cio ? 28 : 24);
          var d, rnd = seeded(gid + '>' + (oc.dataset.cio || oc.dataset.oid)), sw = 1.5 + rnd() * 1.1;
          if (isOg && oc.dataset.oid && Math.abs(ty - sy) > 12) {
            // Direct van OGSM-doel naar outcome: omlaag langs de rand van de OGSM-kolom (licht golvend), dan in een ruime boog door de lege CIO-cel, zodat de lijn niet over tekst loopt
            var vx = r0.right - br0.left + 6, span = Math.abs(ty - sy), dn = ty > sy ? 1 : -1;
            var ra = Math.min(30 + rnd() * 14, span / 3), rb = Math.min(48 + rnd() * 40, span / 2, Math.max(0, tx - vx - 8)), wob = (rnd() < 0.5 ? -1 : 1) * (2 + rnd() * 3);
            var y1 = sy + dn * ra, y2 = ty - dn * rb, ym = (y1 + y2) / 2;
            d = 'M' + f1(sx) + ' ' + f1(sy) + ' C' + f1(vx) + ' ' + f1(sy) + ' ' + f1(vx) + ' ' + f1(sy) + ' ' + f1(vx) + ' ' + f1(y1) +
              ' C' + f1(vx + wob) + ' ' + f1(y1 + (ym - y1) * 0.6) + ' ' + f1(vx + wob) + ' ' + f1(ym) + ' ' + f1(vx) + ' ' + f1(ym) +
              ' S' + f1(vx) + ' ' + f1(y2) + ' ' + f1(vx) + ' ' + f1(y2) +
              ' C' + f1(vx) + ' ' + f1(ty - dn * rb * (0.1 + rnd() * 0.3)) + ' ' + f1(vx + rb * (0.1 + rnd() * 0.3)) + ' ' + f1(ty) + ' ' + f1(vx + rb) + ' ' + f1(ty) +
              ' Q' + f1((vx + rb + tx) / 2) + ' ' + f1(ty + (rnd() - 0.5) * 8) + ' ' + f1(tx) + ' ' + f1(ty);
          } else {
            // Speelse S-bocht: horizontaal weinig uitslag (blijft in de tussenruimte), verticaal steeds een andere vorm
            var vs = ty - sy, k1 = 6 + rnd() * 14, k2 = 6 + rnd() * 14;
            d = 'M' + f1(sx) + ' ' + f1(sy) + ' C' + f1(sx + k1) + ' ' + f1(sy + vs * (0.15 + rnd() * 0.5)) + ' ' + f1(tx - k2) + ' ' + f1(ty - vs * (0.15 + rnd() * 0.5)) + ' ' + f1(tx) + ' ' + f1(ty);
          }
          og += '<path class="' + cls + '" style="stroke-width:' + sw.toFixed(2) + '" d="' + d + '"></path>' +
            '<circle class="' + cls + ' dot" cx="' + tx.toFixed(1) + '" cy="' + ty.toFixed(1) + '" r="3"></circle>';
        });
        if (rows.length) og += '<circle class="' + cls + ' dot" cx="' + sx.toFixed(1) + '" cy="' + (Math.min(r0.top + 28, r0.bottom - 16) - br0.top).toFixed(1) + '" r="3.5"></circle>';
      });
      var ogl = $('ogLines'); if (ogl) ogl.innerHTML = og;
      if (!S.showDeps) { g.innerHTML = ''; return; }
      var br = board.getBoundingClientRect(), focusId = (S.sel && S.sel.kind === 'm' && S.sel.id) || S.hoverMs || null, out = '';
      function box(id) { var el = board.querySelector('[data-act="ms"][data-id="' + id + '"]'); if (!el) return null; var r = el.getBoundingClientRect(); return { l: r.left - br.left, r: r.right - br.left, t: r.top - br.top, b: r.bottom - br.top, cy: r.top - br.top + r.height / 2 }; }
      msList().forEach(function (m) {
        depsOf(m).forEach(function (pid) {
          var a = box(pid), b = box(m.id); if (!a || !b) return;
          var pre = Object.assign({ id: pid }, S.milestones[pid]), bad = depConflict(m, pre);
          var rd = seeded(pid + '>' + m.id), bend = (rd() - 0.5) * 36;
          var sx = a.r, sy = a.cy, tx = b.l - 3, ty = b.cy, dx = Math.max(40, Math.abs(tx - sx) / 2) * (0.6 + rd() * 0.8);
          var d = 'M' + f1(sx) + ' ' + f1(sy) + ' C' + f1(sx + dx) + ' ' + f1(sy + bend) + ' ' + f1(tx - dx) + ' ' + f1(ty - bend * 0.6) + ' ' + f1(tx) + ' ' + f1(ty);
          var cls = 'dep' + (bad ? ' bad' : '') + (focusId ? (focusId === m.id || focusId === pid ? ' hl' : ' dim') : '');
          out += '<path class="' + cls + '" d="' + d + '" marker-end="url(#' + (bad ? 'dep-b' : 'dep-a') + ')" data-from="' + esc(pid) + '" data-to="' + esc(m.id) + '"></path>';
        });
      });
      g.innerHTML = out;
    });
  }
  window.addEventListener('resize', drawDeps);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(drawDeps);

  function renderLegend() {
    $('legend').innerHTML = Object.keys(TYPES).map(function (k) { return '<span>' + diamond(k) + esc(TYPES[k].l) + ' mijlpaal</span>'; }).join('') +
      '<span><span aria-hidden="true" class="todayline"></span>Vandaag</span>' +
      '<span><span aria-hidden="true" style="display:inline-block;width:2px;height:14px;background:var(--ink)"></span>Verwachte voortgang op basis van de tijd in de PI</span>' +
      '<span>Gestippelde rand: gepland, maar de iteratie is voorbij</span>' +
      '<span><svg width="34" height="10" aria-hidden="true"><line x1="1" y1="5" x2="28" y2="5" class="dep"></line><path d="M26 1L33 5L26 9z" class="dep-head"></path></svg>Hangt af van</span>' +
      '<span><svg width="34" height="10" aria-hidden="true"><line x1="1" y1="5" x2="28" y2="5" class="dep bad"></line><path d="M26 1L33 5L26 9z" class="dep-head bad"></path></svg>Afhankelijkheid klopt niet in de tijd</span>';
  }

  /* ---------- schrijven ---------- */
  function meta() { return { updatedBy: myName(), updatedAt: new Date().toISOString() }; }
  function check(res) {
    if (res && res.error) {
      var e = res.error;
      if (/checks/.test(e.message || '')) { toast('De outcome-check is nog niet geactiveerd. Voer supabase/schema.sql uit in Supabase.'); return; }
      if (/parked|next_pi_name/.test(e.message || '')) { toast('De parkeerplaats is nog niet geactiveerd. Voer supabase/schema.sql uit in Supabase.'); return; }
      if (/committed/.test(e.message || '') && /milestones/.test(e.message || '')) { toast('Uncommitted mijlpalen zijn nog niet geactiveerd. Voer supabase/schema.sql uit in Supabase.'); return; }
      if (/absences/.test(e.message || '')) { toast('Vakanties zijn nog niet geactiveerd. Voer supabase/schema.sql uit in Supabase.'); return; }
      if (/decisions/.test(e.message || '')) { toast('Het Management Review-bord is nog niet geactiveerd. Voer supabase/schema.sql uit in Supabase.'); return; }
      if (/owner/.test(e.message || '') && /outcomes/.test(e.message || '')) { toast('Eigenaar bij outcomes is nog niet geactiveerd. Voer supabase/schema.sql uit in Supabase.'); return; }
      if (/owner/.test(e.message || '') && /ogsm/.test(e.message || '')) { toast('Eigenaar bij doelen is nog niet geactiveerd. Voer supabase/schema.sql uit in Supabase.'); return; }
      if (/parent_ref|kr_refs|kr_mode|ogsm_kind_check/.test(e.message || '')) { toast('De cascadering is nog niet geactiveerd. Voer supabase/migrations/002_cascadering.sql uit in Supabase.'); return; }
      if (/measures|goal_ref/.test(e.message || '') || (/\bpi\b/.test(e.message || '') && /outcomes/.test(e.message || ''))) { toast('OGSM Measures en het jaaroverzicht zijn nog niet geactiveerd. Voer supabase/migrations/001_measures_en_pi.sql uit in Supabase.'); return; }
      if (/cio_ref|ogsm_kind_check/.test(e.message || '')) { toast('De CIO Office-kolom is nog niet geactiveerd. Voer supabase/schema.sql uit in Supabase.'); return; }
      if (/ogsm/.test(e.message || '')) { toast('OGSM is nog niet geactiveerd. Voer supabase/schema.sql uit in Supabase.'); return; }
      if (/depends_on/.test(e.message || '')) { toast('Afhankelijkheden zijn nog niet geactiveerd. Voer supabase/schema.sql uit in Supabase.'); return; }
      if (/hypothesis|commitment|bv_planned|bv_actual|checkins|learning|decision/.test(e.message || '')) { toast('De database mist nog kolommen. Voer supabase/schema.sql uit in Supabase.'); return; }
      if (/iteration_count|ip_iteration|iter_check/.test(e.message || '')) { toast('De database mist nog een aanpassing. Voer supabase/schema.sql uit in Supabase.'); return; }
      if (/contrib_ref/.test(e.message || '')) { toast('De database mist nog een kolom. Voer supabase/schema.sql uit in Supabase.'); return; }
      if (e.code === '42501' || /row-level security|permission/i.test(e.message || '')) { S.readOnly = true; toast('Opslaan lukt niet: je account heeft geen schrijfrechten op dit bord.'); renderAll(); }
      else toast('Opslaan mislukt: ' + (e.message || 'onbekende fout') + '. Probeer het opnieuw.');
    }
  }
  function track(promise) { saving++; setLive(); return Promise.resolve(promise).then(check, function () { toast('Opslaan mislukt. Controleer je verbinding en probeer het opnieuw.'); }).then(function () { saving--; setLive(); }); }
  function storeFor(col) { return col === 'outcomes' ? S.outcomes : col === 'measures' ? (S.measures || (S.measures = {})) : col === 'ogsm' ? S.ogsm : col === 'decisions' ? (S.decisions || (S.decisions = {})) : col === 'absences' ? (S.absences || (S.absences = {})) : S.milestones; }
  function queue(col, id, patch, delay) {
    var k = col + '/' + id;
    var p = pending[k] || (pending[k] = { col: col, id: id, patch: {}, t: null });
    Object.assign(p.patch, patch);
    var store = storeFor(col);
    if (store[id]) store[id] = Object.assign({}, store[id], patch);
    clearTimeout(p.t);
    p.t = setTimeout(function () { flush(k); }, delay == null ? 450 : delay);
    renderHeader(); renderViews(); setLive();
    if (col === 'decisions') renderReview();
    if (col === 'absences') renderAbsPanel();
    if (col === 'outcomes') { syncQuality(id); renderQuality(); }
  }
  function flush(k) {
    var p = pending[k]; if (!p) return; delete pending[k]; clearTimeout(p.t);
    track(S.sb.from(p.col).update(toRow(Object.assign({}, p.patch, meta()))).eq('id', p.id));
  }
  function flushAll() { Object.keys(pending).forEach(flush); }
  window.addEventListener('pagehide', flushAll);

  function insert(col, id, body) {
    storeFor(col)[id] = body;
    return track(S.sb.from(col).insert(toRow(Object.assign({ id: id }, body))));
  }

  function addOutcome() {
    var max = sortedOutcomes().reduce(function (a, o) { return Math.max(a, num(o.order)); }, 0);
    var id = rid('o');
    insert('outcomes', id, Object.assign({ title: 'Nieuwe PI-outcome', pi: curPiName(), cioRef: S.team || '', order: max + 1, krs: [{ id: rid('k'), text: 'Nieuw key result', start: 0, target: 100, current: 0, unit: '%' }], contribs: [{ id: rid('c'), owner: '', text: '' }], createdAt: new Date().toISOString() }, meta()));
    setFocus(id);
    openDrawer({ kind: 'o', id: id }); renderAll();
  }
  function addMs(row, iter, contrib) {
    var id = rid('m');
    insert('milestones', id, Object.assign({ row: row, iter: iter, contrib: contrib || '', title: 'Nieuwe mijlpaal', type: row === 'art' ? 'fixed' : 'learn', status: 'planned', createdAt: new Date().toISOString() }, meta()));
    openDrawer({ kind: 'm', id: id }); renderAll();
  }

  // Nieuwe mijlpaal via de knop: bij de opengeklapte outcome (of LACE-ritme) in de huidige iteratie.
  function addMsQuick(outcomeId) {
    var outs = sortedOutcomes(), row = outcomeId || focusId(outs);
    if (!row) { toast('Voeg eerst een PI-outcome toe; een mijlpaal hoort altijd bij een outcome.'); return; }
    var T = timeInfo(), iter = T.nowIdx >= 0 ? Math.min(T.nowIdx, lastCol()) : 0;
    if (row !== 'art') setFocus(row);
    addMs(row, iter, '');
    toast('Nieuwe mijlpaal: kies in het paneel de iteratie, de outcome en de baan.');
  }

  /* ---------- parkeerplaats volgende PI ---------- */
  function renderParking() {
    var el = $('parking'); if (!el) return;
    var items = parkedOutcomes(), open = S.parkOpen !== false;
    var keep = $('parkInput') ? $('parkInput').value : '', hadFocus = document.activeElement && document.activeElement.id === 'parkInput';
    var h = '<div class="phead"><button type="button" class="ptoggle" data-pk="toggle" aria-expanded="' + open + '"><span class="chev" aria-hidden="true">' + (open ? '▾' : '▸') + '</span>Parkeerplaats PI ' + esc(nextPi()) + ' <span class="pcnt">' + items.length + '</span></button>' +
      '<span class="meta">Sleep een item naar een doel of team op het bord om er een PI-outcome van te maken.</span></div>';
    if (open) {
      h += '<div class="plist">' + items.map(function (o) {
        var g = o.ogsmRef && S.ogsm[o.ogsmRef];
        return '<button type="button" class="pcard" data-pk="open" data-id="' + esc(o.id) + '" title="Klik om uit te werken, sleep naar het bord om in te plannen"><span class="pgrip" aria-hidden="true">⋮⋮</span><span class="pt">' + esc(o.title || '(zonder titel)') + '</span>' +
          (g ? '<span class="ogtag ogc-' + ogColor(g) + '">' + esc(g.code || g.title || '') + '</span>' : '') + '</button>';
      }).join('') +
        (S.readOnly ? '' : '<div class="padd"><input type="text" id="parkInput" autocomplete="off" aria-label="Nieuw item voor PI ' + esc(nextPi()) + '" placeholder="Nieuw item voor PI ' + esc(nextPi()) + ', Enter = toevoegen"></div>') +
        (items.length ? '' : '<span class="meta pempty">Nog niets geparkeerd.</span>') + '</div>';
    }
    el.innerHTML = h;
    var pi = $('parkInput'); if (pi) { pi.value = keep; if (hadFocus) pi.focus(); }
  }
  function addParked(title) {
    if (!title) return;
    // sort_order is een integer-kolom: blijf ruim onder 2^31, ook als er lokaal nog een oud, te groot getal staat.
    var maxAll = allOutcomes().reduce(function (m, x) { var v = num(x.order); return v < 1e9 ? Math.max(m, v) : m; }, 0);
    insert('outcomes', rid('o'), Object.assign({ title: title, parked: true, order: maxAll + 1, krs: [], contribs: [], createdAt: new Date().toISOString() }, meta()));
    renderAll(); toast('Geparkeerd voor PI ' + nextPi() + '.');
  }
  function unpark(id, ogsmRef, cioRef) {
    var o = S.outcomes[id]; if (!o) return;
    var max = sortedOutcomes().reduce(function (a, x) { return Math.max(a, num(x.order)); }, 0);
    var p = { parked: false, pi: curPiName(), order: max + 1 };
    if (ogsmRef !== undefined) p.ogsmRef = ogsmRef;
    if (cioRef !== undefined) p.cioRef = cioRef;
    setFocus(id);
    queue('outcomes', id, p, 0);
    renderAll(); toast('‘' + (o.title || 'Item') + '’ is nu een PI-outcome.');
  }
  $('parking').addEventListener('click', function (e) {
    if (drag.suppress) { drag.suppress = false; return; }
    var b = e.target.closest('[data-pk]'); if (!b) return;
    if (b.dataset.pk === 'toggle') { S.parkOpen = !(S.parkOpen !== false); saveView(); renderParking(); }
    else if (b.dataset.pk === 'open') openDrawer({ kind: 'o', id: b.dataset.id });
  });
  $('parking').addEventListener('keydown', function (e) {
    if (e.target.id !== 'parkInput' || e.key !== 'Enter' || S.readOnly || !S.ready) return;
    e.preventDefault(); var t = e.target.value.trim(); e.target.value = ''; addParked(t);
  });

  /* ---------- mijlpaal snel toevoegen in een iteratiecel ---------- */
  function commitQuick() {
    var q = S.quick; if (!q) return;
    var title = String(q.text || '').trim();
    S.quick = null;
    if (!title) { renderViews(); return; }
    insert('milestones', rid('m'), Object.assign({ row: q.row, iter: q.iter, contrib: q.contrib || '', title: title, type: q.row === 'art' ? 'fixed' : 'learn', status: 'planned', createdAt: new Date().toISOString() }, meta()));
    renderAll(); toast('Mijlpaal toegevoegd. Klik erop om soort, status of baan aan te passen.');
  }
  $('board').addEventListener('input', function (e) { if (e.target.id === 'qaddInput' && S.quick) S.quick.text = e.target.value; });
  $('board').addEventListener('keydown', function (e) {
    if (e.target.id !== 'qaddInput') return;
    if (e.key === 'Enter') { e.preventDefault(); commitQuick(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); S.quick = null; renderViews(); }
  });
  $('board').addEventListener('focusout', function (e) {
    if (e.target.id !== 'qaddInput' || S.quickFocusing || !S.quick) return;
    var q0 = S.quick;
    setTimeout(function () { if (S.quick === q0 && document.activeElement && document.activeElement.id !== 'qaddInput') commitQuick(); }, 120);
  });

  /* ---------- bord-events ---------- */
  $('board').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-act]'); if (!b) return;
    if (drag.suppress) { drag.suppress = false; return; }
    var a = b.dataset.act, id = b.dataset.id;
    if (a === 'ms') { var mm = S.milestones[id]; if (mm && mm.row !== 'art' && !S.expandAll) setFocus(mm.row); openDrawer({ kind: 'm', id: id }); }
    else if (a === 'edit') openDrawer({ kind: 'o', id: id });
    else if (a === 'editgoal') openDrawer({ kind: 'g', id: id });
    else if (a === 'addoutcome' && S.ready && !S.readOnly) addOutcome();
    else if (a === 'addmsout' && S.ready && !S.readOnly) addMsQuick(id);
    else if (a === 'checkin') { openDrawer({ kind: 'o', id: id }); var cf = $('ci-conf'); if (cf) { cf.scrollIntoView({ block: 'center' }); cf.focus(); } }
    else if (a === 'focus') { setFocus(id); renderViews(); }
    else if (a === 'unfocus') { setFocus('__none__'); renderViews(); }
    else if (a === 'review') { openReview(b.dataset.id); }
    else if (a === 'ogopen') { var oid = b.dataset.id; if (S.ogOpen[oid]) delete S.ogOpen[oid]; else S.ogOpen[oid] = 1; try { localStorage.setItem('cio-og-open', JSON.stringify(S.ogOpen)); } catch (e) {} renderViews(); }
    else if (a === 'abs') { openAbs(b.dataset.id); }
    else if (a === 'absnew') { openAbs(); }
    else if (a === 'addms' && S.ready && !S.readOnly) { S.quick = { row: b.dataset.row, iter: num(b.dataset.iter), contrib: b.dataset.contrib || '', text: '' }; renderViews(); }
  });
  $('btnAddOutcome').addEventListener('click', function () { if (S.ready && !S.readOnly) addOutcome(); });
  $('btnView').addEventListener('click', function () { S.expandAll = !S.expandAll; saveView(); renderViews(); });

  /* ---------- vakanties: paneel om toe te voegen en te wijzigen ---------- */
  S.ab = { open: false, edit: null };
  function openAbs(id) { S.ab.open = true; S.ab.edit = id || null; renderAbsPanel(true); var f = $('abRoot').querySelector(id ? '#abName' : '#abName'); if (f) f.focus(); }
  function closeAbs() { S.ab.open = false; S.ab.edit = null; $('abRoot').innerHTML = ''; var b = $('btnAbs'); if (b) b.focus(); }
  function renderAbsPanel(force) {
    var root = $('abRoot'); if (!root || !S.ab.open) return;
    if (S.absencesMissing) { root.innerHTML = '<div class="scrim rvscrim" data-ab="close"></div><section class="rvpanel abpanel" role="dialog" aria-modal="true" aria-label="Vakanties"><header class="rvhead"><h2>Vakanties</h2><button type="button" class="x" data-ab="close" aria-label="Sluiten">' + X_ICON + '</button></header><p class="empty">Vakanties zijn nog niet geactiveerd. Voer <code>supabase/schema.sql</code> uit in Supabase.</p></section>'; return; }
    var e = S.ab.edit && S.absences[S.ab.edit] ? Object.assign({ id: S.ab.edit }, S.absences[S.ab.edit]) : null;
    var ae = document.activeElement, inForm = ae && root.contains(ae) && ae.closest && ae.closest('.abform');
    if (force || !root.firstChild || !inForm) {
      var ro = S.readOnly ? ' disabled' : '';
      root.innerHTML = '<div class="scrim rvscrim" data-ab="close"></div><section class="rvpanel abpanel" role="dialog" aria-modal="true" aria-labelledby="abTitle">' +
        '<header class="rvhead"><div><h2 id="abTitle">Vakanties en feestdagen</h2><p class="sub">Wie is wanneer weg? Feestdagen en schoolvakanties (regio Midden) staan er al in.</p></div><button type="button" class="x" data-ab="close" aria-label="Sluiten">' + X_ICON + '</button></header>' +
        '<div class="abbody"><form class="abform" id="abForm"><h3>' + (e ? 'Wijzigen' : 'Toevoegen') + '</h3>' +
        '<label class="field">' + (e && (e.kind === 'feestdag' || e.kind === 'schoolvakantie') ? 'Naam' : 'Wie') + '<input id="abName" type="text" required autocomplete="off" placeholder="Naam" value="' + esc(e ? e.name : '') + '"' + ro + '></label>' +
        '<div class="two"><label class="field">Van<input id="abStart" type="date" required value="' + esc(e ? e.startDate : '') + '"' + ro + '></label><label class="field">Tot en met<input id="abEnd" type="date" required value="' + esc(e ? e.endDate : '') + '"' + ro + '></label></div>' +
        '<label class="field">Soort<select id="abKind"' + ro + '>' + Object.keys(ABS).map(function (k) { return opt(k, ABS[k], e ? e.kind : 'vakantie'); }).join('') + '</select></label>' +
        '<p class="warn" id="abMsg" role="alert" hidden></p>' +
        (S.readOnly ? '' : '<div class="rvedit-foot">' + (e ? '<button type="button" class="btn ghost danger" data-ab="del">Verwijderen</button>' : '<span></span>') + '<span class="abfoot">' + (e ? '<button type="button" class="btn ghost" data-ab="new">Annuleren</button>' : '') + '<button type="submit" class="btn primary">' + (e ? 'Opslaan' : 'Toevoegen') + '</button></span></div>') + '</form>' +
        '<div class="ablist" id="abList"></div></div></section>';
    }
    var groups = [['Vakanties en afwezig', ['vakantie', 'afwezig']], ['Feestdagen', ['feestdag']], ['Schoolvakanties regio Midden', ['schoolvakantie']]];
    var today = todayIso();
    $('abList').innerHTML = groups.map(function (g) {
      var xs = absList().filter(function (a) { return g[1].indexOf(a.kind) >= 0 && a.endDate >= today; });
      return '<section><h3>' + esc(g[0]) + ' <span class="cnt">' + xs.length + '</span></h3>' + (xs.length ? '<ul>' + xs.map(function (a) {
        return '<li><button type="button" class="abitem k-' + esc(a.kind) + (a.id === S.ab.edit ? ' sel' : '') + '" data-ab="edit" data-id="' + esc(a.id) + '"><b>' + esc(a.name || '?') + '</b><span>' + esc(absDates(a)) + (a.kind === 'afwezig' ? ' · afwezig' : '') + '</span></button></li>';
      }).join('') + '</ul>' : '<p class="note">Nog niets gepland.</p>') + '</section>';
    }).join('');
  }
  function saveAbs() {
    var name = $('abName').value.trim(), s0 = $('abStart').value, s1 = $('abEnd').value, k = $('abKind').value, m = $('abMsg');
    if (!name || !s0 || !s1) { m.hidden = false; m.textContent = 'Vul naam, van en tot en met in.'; return; }
    if (s1 < s0) { m.hidden = false; m.textContent = '‘Tot en met’ ligt voor ‘Van’.'; return; }
    if (S.ab.edit && S.absences[S.ab.edit]) { queue('absences', S.ab.edit, { name: name, startDate: s0, endDate: s1, kind: k }, 0); toast('Opgeslagen.'); }
    else { insert('absences', rid('a'), Object.assign({ kind: k, name: name, startDate: s0, endDate: s1 }, meta())); toast(ABS[k] + ' toegevoegd.'); }
    S.ab.edit = null; renderAll(); renderAbsPanel(true); var f = $('abName'); if (f) f.focus();
  }
  $('btnAbs').addEventListener('click', function () { if (S.ready) openAbs(); });
  $('abRoot').addEventListener('submit', function (e) { e.preventDefault(); if (!S.readOnly) saveAbs(); });
  $('abRoot').addEventListener('click', function (e) {
    var b = e.target.closest('[data-ab]'); if (!b) return;
    var a = b.dataset.ab;
    if (a === 'close') closeAbs();
    else if (a === 'edit') { S.ab.edit = b.dataset.id; renderAbsPanel(true); $('abName').focus(); }
    else if (a === 'new') { S.ab.edit = null; renderAbsPanel(true); $('abName').focus(); }
    else if (a === 'del' && S.ab.edit) {
      var id = S.ab.edit; delete pending['absences/' + id]; delete S.absences[id]; S.ab.edit = null;
      track(S.sb.from('absences').delete().eq('id', id)); renderAll(); renderAbsPanel(true); toast('Verwijderd.');
    }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.ab.open) closeAbs(); });

  /* ---------- Management Review-bord (Decisions Needed, Risks, Decisions Confirmed, Actions) ---------- */
  var RV = [
    { k: 'needed', l: 'Decisions Needed', one: 'besluit nodig', many: 'besluiten nodig' },
    { k: 'risk', l: 'Risks', one: 'risico', many: "risico's" },
    { k: 'confirmed', l: 'Decisions Confirmed', one: 'besluit', many: 'besluiten' },
    { k: 'action', l: 'Actions', one: 'actie', many: 'acties' }
  ];
  var RVL = {}; RV.forEach(function (q) { RVL[q.k] = q; });
  S.rv = { open: false, edit: null, filter: '' };
  function decList() { return Object.keys(S.decisions || {}).map(function (id) { return Object.assign({ id: id }, S.decisions[id]); }).sort(function (a, b) { return num(a.order) - num(b.order); }); }
  function openCount() { return decList().filter(function (d) { return d.kind !== 'confirmed'; }).length; }
  function todayIso() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function dueLabel(d) {
    if (!d.due) return '';
    var late = d.kind !== 'confirmed' && d.due < todayIso();
    var dt = new Date(d.due + 'T12:00:00');
    return '<span class="rvdue' + (late ? ' late' : '') + '">' + (late ? 'Te laat · ' : '') + esc(dt.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })) + '</span>';
  }
  // Kleine labels op een outcome, bijv. "2 risico's · 1 besluit nodig"
  function reviewTags(o) {
    if (S.decisionsMissing) return '';
    var ds = decList().filter(function (d) { return d.outcome === o.id && d.kind !== 'confirmed'; });
    if (!ds.length) return '';
    return '<div class="rvtags">' + ['risk', 'needed', 'action'].map(function (k) {
      var n = ds.filter(function (d) { return d.kind === k; }).length; if (!n) return '';
      return '<button type="button" class="rvtag rv-' + k + '" data-act="review" data-id="' + esc(o.id) + '">' + n + ' ' + (n === 1 ? RVL[k].one : RVL[k].many) + '</button>';
    }).join('') + '</div>';
  }
  function renderReviewBtn() {
    var b = $('btnReview'); if (!b) return;
    var n = S.decisionsMissing ? 0 : openCount();
    $('rvCount').textContent = n; $('rvCount').hidden = !n;
    b.setAttribute('aria-label', 'Management Review-bord openen' + (n ? ', ' + n + ' open' : ''));
  }
  function openReview(filter) { S.rv.open = true; S.rv.edit = null; S.rv.filter = filter || ''; renderReview(true); var f = $('rvRoot').querySelector('.rvhead [data-rv="close"]'); if (f) f.focus(); }
  function closeReview() { S.rv.open = false; S.rv.edit = null; $('rvRoot').innerHTML = ''; var b = $('btnReview'); if (b) b.focus(); }
  function noteHtml(d) {
    var o = d.outcome && S.outcomes[d.outcome];
    return '<li><button type="button" class="rvnote n-' + esc(d.kind) + '" draggable="' + (S.readOnly ? 'false' : 'true') + '" data-rv="edit" data-id="' + esc(d.id) + '">' +
      '<span class="rvt">' + esc(d.title || '(zonder titel)') + '</span>' +
      (d.notes ? '<span class="rvn">' + esc(d.notes) + '</span>' : '') +
      '<span class="rvmeta">' + (d.owner ? '<span class="rvown" title="' + esc(d.owner) + '"><span class="ini" aria-hidden="true">' + esc(initials(d.owner)) + '</span>' + esc(String(d.owner).trim().split(/\s+/)[0]) + '</span>' : '') + dueLabel(d) +
      (o ? '<span class="rvout" title="' + esc(o.title || '') + '">' + esc(o.title || 'Outcome') + '</span>' : '') + '</span></button></li>';
  }
  function editorHtml(d) {
    var ro = S.readOnly ? ' disabled' : '';
    var outs = allOutcomes().filter(function (o) { return !o.parked; });
    return '<div class="rvedit" role="group" aria-label="Item bewerken"><div class="rvedit-top"><h3>' + esc(RVL[d.kind] ? RVL[d.kind].l : '') + '</h3><button type="button" class="x" data-rv="done" aria-label="Sluiten">' + X_ICON + '</button></div>' +
      '<label class="field">Titel<input type="text" data-rf="title" value="' + esc(d.title || '') + '"' + ro + '></label>' +
      '<label class="field">Toelichting<textarea rows="3" data-rf="notes"' + ro + '>' + esc(d.notes || '') + '</textarea></label>' +
      '<div class="two"><label class="field">Eigenaar<input type="text" data-rf="owner" autocomplete="off" value="' + esc(d.owner || '') + '"' + ro + '></label>' +
      '<label class="field">Datum / deadline<input type="date" data-rf="due" value="' + esc(d.due || '') + '"' + ro + '></label></div>' +
      '<div class="two"><label class="field">Vak<select data-rf="kind"' + ro + '>' + RV.map(function (q) { return opt(q.k, q.l, d.kind); }).join('') + '</select></label>' +
      '<label class="field">PI-outcome (optioneel)<select data-rf="outcome"' + ro + '>' + opt('', 'Geen', d.outcome || '') + outs.map(function (o) { return opt(o.id, o.title || '(zonder titel)', d.outcome || ''); }).join('') + '</select></label></div>' +
      (S.readOnly ? '' : '<div class="rvedit-foot"><button type="button" class="btn ghost danger" data-rv="del">Verwijderen</button><button type="button" class="btn primary" data-rv="done">Klaar</button></div>') + '</div>';
  }
  function renderReview(force) {
    renderReviewBtn();
    var root = $('rvRoot'); if (!root || !S.rv.open) return;
    var ae = document.activeElement, inEdit = ae && root.contains(ae) && ae.dataset && ae.dataset.rf;
    var addFocus = ae && ae.dataset && ae.dataset.rvadd ? [ae.dataset.rvadd, ae.value] : null;
    if (!root.firstChild || force) {
      root.innerHTML = '<div class="scrim rvscrim" data-rv="close"></div><section class="rvpanel" role="dialog" aria-modal="true" aria-labelledby="rvTitle">' +
        '<header class="rvhead"><div><h2 id="rvTitle">Management Review</h2><p class="sub">Besluiten, risico\'s en acties van het CIO Office MT. Sleep een briefje naar een ander vak.</p></div>' +
        '<div class="rvtools"><label class="field inline">Toon<select id="rvFilter"></select></label><button type="button" class="x" data-rv="close" aria-label="Sluiten">' + X_ICON + '</button></div></header>' +
        '<div class="rvbody"><div class="rvgrid" id="rvGrid"></div><div id="rvEditBox"></div></div></section>';
    }
    if (S.decisionsMissing) { $('rvGrid').innerHTML = '<p class="empty">Het Management Review-bord is nog niet geactiveerd. Voer <code>supabase/schema.sql</code> uit in Supabase.</p>'; return; }
    var outs = allOutcomes().filter(function (o) { return !o.parked; });
    $('rvFilter').innerHTML = opt('', 'Alle items', S.rv.filter) + outs.map(function (o) { return opt(o.id, o.title || '(zonder titel)', S.rv.filter); }).join('');
    var all = decList().filter(function (d) { return !S.rv.filter || d.outcome === S.rv.filter; });
    $('rvGrid').innerHTML = RV.map(function (q) {
      var ds = all.filter(function (d) { return d.kind === q.k; });
      return '<section class="rvq q-' + q.k + '" data-rvq="' + q.k + '" aria-label="' + esc(q.l) + '"><h3>' + esc(q.l) + ' <span class="cnt">' + ds.length + '</span></h3>' +
        '<ul class="rvlist">' + ds.map(noteHtml).join('') + '</ul>' +
        (S.readOnly ? '' : '<input type="text" class="rvadd" data-rvadd="' + q.k + '" placeholder="+ Toevoegen, Enter = opslaan" aria-label="Toevoegen aan ' + esc(q.l) + '" autocomplete="off">') + '</section>';
    }).join('');
    if (addFocus) { var ai = $('rvGrid').querySelector('[data-rvadd="' + addFocus[0] + '"]'); if (ai) { ai.value = addFocus[1]; ai.focus(); } }
    var box = $('rvEditBox'), d = S.rv.edit && S.decisions[S.rv.edit] ? Object.assign({ id: S.rv.edit }, S.decisions[S.rv.edit]) : null;
    if (!d) { box.innerHTML = ''; return; }
    if (!inEdit || box.dataset.id !== d.id) { box.dataset.id = d.id; box.innerHTML = editorHtml(d); var t = box.querySelector('[data-rf="title"]'); if (force !== 'keep' && t && !inEdit) t.focus(); }
    else box.querySelectorAll('[data-rf]').forEach(function (el) { if (el === ae) return; var v = d[el.dataset.rf]; el.value = v == null ? '' : v; });
  }
  function addDecision(kind, title) {
    var id = rid('d'), max = decList().reduce(function (a, d) { return Math.max(a, num(d.order)); }, 0);
    insert('decisions', id, Object.assign({ kind: kind, title: title, notes: '', owner: '', due: null, outcome: S.rv.filter || '', order: max + 1, createdAt: new Date().toISOString() }, meta()));
    renderAll();
  }
  $('btnReview').addEventListener('click', function () { if (S.ready) openReview(); });

  /* ---------- kwaliteit van een outcome (automatisch, op basis van de formulering) ---------- */
  // Regels overgenomen uit de PI Outcome Generator: output (wat je maakt) is geen outcome (wat er verandert).
  var GENERATOR_URL = 'https://claude.ai/artifact/4JgStqGPzwFhvXV4PhrWik';
  var OUTPUT_WORDS = /\b(opleveren|opgeleverd|implementeren|implementatie|geïmplementeerd|bouwen|gebouwd|realiseren|migreren|gemigreerd|migratie|inrichten|ingericht|ontwikkelen|ontwikkeld|uitrollen|uitgerold|invoeren|ingevoerd|afronden|afgerond|opstellen|opgesteld|aanschaffen|aangeschaft|beschikbaar\s+(stellen|gesteld)|livegang|go-live|live\s+(gaan|gegaan|zetten|gezet))\b|\blive\s*$/i;
  function outputWord(t) { var m = OUTPUT_WORDS.exec(String(t || '')); return m ? m[0].trim() : ''; }
  function filledKrs(o) { return (Array.isArray(o.krs) ? o.krs : []).filter(function (k) { return String(k.text || '').trim().length > 3; }); }
  function hasVal(v) { return v !== '' && v != null; }
  // Een nieuw key result krijgt 0 → 100% mee; zolang niemand dat aanpast, zijn het geen echte cijfers
  function isPlaceholderKr(k) { return hasVal(k.start) && num(k.start) === 0 && num(k.target) === 100 && num(k.current) === 0 && (k.unit || '%') === '%'; }
  // Twee groepen: 'inhoud' (is het een outcome?) weegt het zwaarst; 'compleet' gaat over wat er verder bij hoort (OGSM-doel, eigenaar)
  function qualityChecks(o) {
    var t = String(o.title || '').trim(), krs = filledKrs(o), w = outputWord(t);
    var kw = ''; krs.some(function (k) { kw = outputWord(k.text); return !!kw; });
    var ph = krs.some(isPlaceholderKr);
    var list = [
      { g: 'inhoud', k: 'doel', ok: t.length >= 10 && !w, l: 'Beschrijft wat er beter wordt, niet het werk', tip: w ? 'Het woord “' + w + '” klinkt als werk. Wat is er anders als het af is, en voor wie?' : 'Beschrijf in een paar woorden wat er verandert.' },
      { g: 'inhoud', k: 'aantal', ok: krs.length >= 2 && krs.length <= 5, l: '2 tot 5 key results', tip: 'Nu ' + krs.length + '. Eén key result zegt te weinig; meer dan vijf verliest de focus.' },
      { g: 'inhoud', k: 'resultaat', ok: krs.length > 0 && !kw, l: 'Key results meten resultaat, geen opgeleverd werk', tip: kw ? 'Het woord “' + kw + '” klinkt als werk. Dus niet “dashboard live”, maar “teams die het dashboard wekelijks gebruiken”.' : 'Voeg key results toe die laten zien wat er verandert.' },
      { g: 'inhoud', k: 'cijfers', ok: krs.length > 0 && !ph && krs.every(function (k) { return hasVal(k.start) && hasVal(k.target) && num(k.start) !== num(k.target); }), l: 'Elk key result heeft echte cijfers: start en doel', tip: ph ? 'Een key result staat nog op de standaardwaarden 0 → 100%. Vul de echte startwaarde en het doel in.' : 'Van waar naar waar? Weet je de startwaarde nog niet, meet die dan in iteratie 1.' },
      { g: 'inhoud', k: 'voorlopend', ok: krs.some(function (k) { return k.kind === 'leading'; }), l: 'Minstens één voorlopend key result', tip: 'Een signaal dat al in iteratie 2 of 3 beweegt, zodat je op tijd kunt bijsturen.' },
      { g: 'compleet', k: 'ogsm', ok: !!o.ogsmRef, l: 'Gekoppeld aan een CIO Office-doel', tip: 'Aan welk doel draagt dit bij? Lukt dat niet, dan is de vraag of dit werk deze PI moet.' },
      { g: 'compleet', k: 'eigenaar', ok: !!String(o.owner || '').trim(), l: 'Er is één eigenaar', tip: 'Eén naam die erop aanspreekbaar is.' }
    ];
    return S.ogsmMissing ? list.filter(function (c) { return c.k !== 'ogsm'; }) : list;
  }
  function qualityScore(o) {
    var c = qualityChecks(o);
    function part(g) { var x = c.filter(function (y) { return y.g === g; }); return { n: x.filter(function (y) { return y.ok; }).length, of: x.length }; }
    return { n: c.filter(function (x) { return x.ok; }).length, of: c.length, list: c, inh: part('inhoud'), com: part('compleet') };
  }
  function qualityBadge(o) {
    var q = qualityScore(o), i = q.inh, c = q.com;
    var ci = i.n === i.of ? 'ok' : i.n >= i.of - 1 ? 'part' : 'low', cc = c.n === c.of ? 'ok' : 'part';
    return '<span class="ochk ' + ci + '" title="Inhoud: is dit een outcome? ' + i.n + ' van ' + i.of + ' in orde">Inhoud ' + i.n + '/' + i.of + '</span> ' +
      '<span class="ochk ' + cc + '" title="Compleet: OGSM-doel en eigenaar. ' + c.n + ' van ' + c.of + ' in orde">Compleet ' + c.n + '/' + c.of + '</span>';
  }
  function qualityList(o) {
    var c = qualityChecks(o);
    return ['inhoud', 'compleet'].map(function (g) {
      return '<li class="qgh">' + (g === 'inhoud' ? 'Inhoud: is dit een outcome?' : 'Compleet') + '</li>' + c.filter(function (x) { return x.g === g; }).map(function (x) {
        return '<li class="' + (x.ok ? 'ok' : 'todo') + '"><span class="qmark" aria-hidden="true">' + (x.ok ? '✓' : '○') + '</span><span><span class="sr-only">' + (x.ok ? 'In orde: ' : 'Nog doen: ') + '</span>' + esc(x.l) + (x.ok ? '' : '<small>' + esc(x.tip) + '</small>') + '</span></li>';
      }).join('');
    }).join('');
  }
  function guideHtml() {
    return '<div class="qguide">' +
      '<p><b>Output is wat je maakt. Een outcome is wat er daardoor verandert.</b> Na de PI wil je niet alleen weten dat iets af is, maar ook wat het heeft opgeleverd.</p>' +
      '<div class="qvs"><div class="qno"><b>Output</b>“DORA-dashboard opleveren.”<small>Na de PI weet je alleen dat het af is.</small></div>' +
      '<div class="qyes"><b>Outcome</b>ART\'s gebruiken DORA-cijfers, zodat ze zien waar hun flow vastloopt.<ul><li>ART\'s die het dashboard actief gebruiken: van 0 naar 4 <i>(voorlopend)</i></li><li>Doorlooptijd idee tot productie: van 40 naar 30 dagen <i>(achterlopend)</i></li></ul></div></div>' +
      '<p><b>Vijf vragen om een outcome op te stellen</b></p><ol class="qq">' +
      '<li>Voor wie wordt het beter?</li><li>Wat loopt er nu niet goed?</li><li>Wat is er anders als het gelukt is? <small>Het resultaat, niet wat je bouwt.</small></li>' +
      '<li>Hoe merk of meet je dat? <small>Een aantal, percentage of doorlooptijd.</small></li><li>Wat mag er niet misgaan terwijl je eraan werkt?</li></ol>' +
      '<p>Elk plan is een aanname: of jullie werk tot het resultaat leidt, blijkt pas als de cijfers bewegen. Leg daarom bij de mijlpalen vast wat jullie leren en wat je besluit: doorgaan, bijsturen of stoppen.</p>' +
      (GENERATOR_URL ? '<p>Hulp bij het formuleren? De <a href="' + esc(GENERATOR_URL) + '" target="_blank" rel="noopener">PI Outcome Generator</a> maakt met Claude een voorstel van je antwoorden op de vijf vragen.</p>' : '') +
      '</div>';
  }

  // Score en tips in het zijpaneel bijwerken terwijl iemand typt (queue ververst het zijpaneel niet)
  function syncQuality(id) {
    if (!S.sel || S.sel.kind !== 'o' || S.sel.id !== id || !S.outcomes[id]) return;
    var o = S.outcomes[id], qb = $('oqBadge'), ql = $('oqList');
    if (qb) qb.innerHTML = qualityBadge(o);
    if (ql) ql.innerHTML = qualityList(o);
  }

  /* Overzicht: alle PI-outcomes getoetst */
  S.qc = { open: false };
  function openQuality() { S.qc.open = true; renderQuality(); var f = $('qcRoot').querySelector('[data-qc="close"]'); if (f) f.focus(); }
  function closeQuality(noFocus) { S.qc.open = false; $('qcRoot').innerHTML = ''; var b = $('btnQuality'); if (b && !noFocus) b.focus(); }
  function renderQuality() {
    var root = $('qcRoot'); if (!root || !S.qc || !S.qc.open) return;
    var outs = sortedOutcomes().map(function (o) { return { o: o, q: qualityScore(o) }; });
    outs.sort(function (a, b) { return (a.q.inh.n / a.q.inh.of) - (b.q.inh.n / b.q.inh.of) || (a.q.n / a.q.of) - (b.q.n / b.q.of) || num(a.o.order) - num(b.o.order); });
    var full = outs.filter(function (x) { return x.q.inh.n === x.q.inh.of; }).length, both = outs.filter(function (x) { return x.q.n === x.q.of; }).length;
    var miss = {}; outs.forEach(function (x) { x.q.list.forEach(function (c) { if (!c.ok) miss[c.l] = (miss[c.l] || 0) + 1; }); });
    var top = Object.keys(miss).sort(function (a, b) { return miss[b] - miss[a]; }).slice(0, 3);
    var keepGuide = root.querySelector('.qcguide'), guideOpen = keepGuide ? keepGuide.open : false;
    root.innerHTML = '<div class="scrim rvscrim" data-qc="close"></div><section class="rvpanel qcpanel" role="dialog" aria-modal="true" aria-labelledby="qcTitle">' +
      '<header class="rvhead"><div><h2 id="qcTitle">Kwaliteit van de outcomes</h2><p class="sub">Het bord toetst de formulering automatisch. Of de inhoud klopt, bepaal je samen.</p></div>' +
      '<div class="rvtools"><button type="button" class="x" data-qc="close" aria-label="Sluiten">' + X_ICON + '</button></div></header>' +
      '<div class="qcbody">' +
      (outs.length ? '<p class="qcsum"><b>' + full + ' van ' + outs.length + '</b> PI-outcomes zijn inhoudelijk in orde' + (full ? ', waarvan ' + both + ' ook compleet' : '') + '.' +
        (top.length ? ' Het vaakst gemist: ' + top.map(function (l) { return esc(l.charAt(0).toLowerCase() + l.slice(1)) + ' (' + miss[l] + '×)'; }).join(', ') + '.' : '') + '</p>' : '') +
      '<details class="qcguide"' + (guideOpen || !outs.length ? ' open' : '') + '><summary>Hoe schrijf je een goede outcome?</summary>' + guideHtml() + '</details>' +
      (outs.length ? '<ul class="qcl">' + outs.map(function (x) {
        var todo = x.q.list.filter(function (c) { return !c.ok; });
        return '<li><button type="button" class="qco" data-qc="open" data-id="' + esc(x.o.id) + '"><span class="qct"><b>' + esc(x.o.title || '(zonder titel)') + '</b>' + (x.o.owner ? '<small>' + esc(x.o.owner) + '</small>' : '') + '</span><span class="qcb">' + qualityBadge(x.o) + '</span>' + '</button>' +
          (todo.length ? '<ul class="qctodo">' + todo.map(function (c) { return '<li>' + esc(c.l) + '</li>'; }).join('') + '</ul>' : '<p class="qcok">Alles in orde.</p>') + '</li>';
      }).join('') + '</ul>' : '<p class="empty">Nog geen PI-outcomes op het bord.</p>') +
      '</div></section>';
  }
  $('btnQuality').addEventListener('click', function () { if (S.ready) openQuality(); });
  $('qcRoot').addEventListener('click', function (e) {
    var b = e.target.closest('[data-qc]'); if (!b) return;
    if (b.dataset.qc === 'close') closeQuality();
    else if (b.dataset.qc === 'open') { closeQuality(true); openDrawer({ kind: 'o', id: b.dataset.id }); var d = $('oqual'); if (d) { d.open = true; d.scrollIntoView({ block: 'nearest' }); } }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.qc.open && !$('drawerRoot').firstChild) closeQuality(); });

  $('rvRoot').addEventListener('click', function (e) {
    var b = e.target.closest('[data-rv]'); if (!b) return;
    var a = b.dataset.rv;
    if (a === 'close') closeReview();
    else if (a === 'edit') { S.rv.edit = b.dataset.id; renderReview(); }
    else if (a === 'done') { var id = S.rv.edit; S.rv.edit = null; renderReview(); var n = id && $('rvGrid').querySelector('[data-rv="edit"][data-id="' + id + '"]'); if (n) n.focus(); }
    else if (a === 'del' && S.rv.edit) {
      var did = S.rv.edit; delete pending['decisions/' + did]; delete S.decisions[did]; S.rv.edit = null;
      track(S.sb.from('decisions').delete().eq('id', did)); renderAll(); toast('Item verwijderd.');
    }
  });
  $('rvRoot').addEventListener('keydown', function (e) {
    var t = e.target;
    if (t.dataset && t.dataset.rvadd && e.key === 'Enter' && !S.readOnly) { e.preventDefault(); var v = t.value.trim(); if (!v) return; t.value = ''; addDecision(t.dataset.rvadd, v); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !S.rv.open || $('drawerRoot').firstChild) return;
    if (S.rv.edit) { S.rv.edit = null; renderReview(); } else closeReview();
  });
  $('rvRoot').addEventListener('input', function (e) {
    var el = e.target; if (!el.dataset || !el.dataset.rf || !S.rv.edit) return;
    var p = {}; p[el.dataset.rf] = el.dataset.rf === 'due' ? (el.value || null) : el.value;
    queue('decisions', S.rv.edit, p, el.tagName === 'SELECT' || el.type === 'date' ? 0 : null);
  });
  $('rvRoot').addEventListener('change', function (e) {
    if (e.target.id === 'rvFilter') { S.rv.filter = e.target.value; renderReview(); }
    else if (e.target.dataset && (e.target.dataset.rf === 'kind' || e.target.dataset.rf === 'outcome')) renderReview('keep');
  });
  // Slepen tussen de vakken
  $('rvRoot').addEventListener('dragstart', function (e) { var n = e.target.closest && e.target.closest('.rvnote'); if (!n) return; e.dataTransfer.setData('text/plain', n.dataset.id); e.dataTransfer.effectAllowed = 'move'; n.classList.add('dragging'); });
  $('rvRoot').addEventListener('dragend', function (e) { var n = e.target.closest && e.target.closest('.rvnote'); if (n) n.classList.remove('dragging'); [].forEach.call($('rvRoot').querySelectorAll('.rvq.drop-over'), function (q) { q.classList.remove('drop-over'); }); });
  $('rvRoot').addEventListener('dragover', function (e) { var q = e.target.closest && e.target.closest('.rvq'); if (!q) return; e.preventDefault(); [].forEach.call($('rvRoot').querySelectorAll('.rvq.drop-over'), function (x) { if (x !== q) x.classList.remove('drop-over'); }); q.classList.add('drop-over'); });
  $('rvRoot').addEventListener('drop', function (e) {
    var q = e.target.closest && e.target.closest('.rvq'); if (!q) return; e.preventDefault(); q.classList.remove('drop-over');
    var id = e.dataTransfer.getData('text/plain'); if (!id || !S.decisions[id] || S.decisions[id].kind === q.dataset.rvq) return;
    queue('decisions', id, { kind: q.dataset.rvq }, 0); toast('Verplaatst naar ' + RVL[q.dataset.rvq].l + '.');
  });

  /* ---------- exporteren (afbeelding of PDF) ---------- */
  var EXPORT_LIB = 'https://cdn.jsdelivr.net/npm/html-to-image@1.11.13/dist/html-to-image.js';
  function loadExportLib() {
    if (window.htmlToImage) return Promise.resolve(window.htmlToImage);
    if (loadExportLib.p) return loadExportLib.p;
    loadExportLib.p = new Promise(function (resolve, reject) {
      var sc = document.createElement('script'); sc.src = EXPORT_LIB; sc.async = true;
      sc.onload = function () { window.htmlToImage ? resolve(window.htmlToImage) : reject(new Error('bibliotheek niet geladen')); };
      sc.onerror = function () { loadExportLib.p = null; reject(new Error('bibliotheek niet bereikbaar')); };
      document.head.appendChild(sc);
    });
    return loadExportLib.p;
  }
  function exportName(ext) {
    var pi = (S.settings.piName || '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '');
    return 'CIO-Office-PI-Outcome-Board' + (pi ? '-PI-' + pi : '') + '-' + new Date().toISOString().slice(0, 10) + '.' + ext;
  }
  function boardImage() {
    var node = $('viewBoard'), T = timeInfo();
    $('exportHead').innerHTML = '<b>CIO Office PI Outcome Board</b><span>' + esc((S.settings.piName ? 'PI ' + S.settings.piName + ' · ' : '') + T.fmt(T.start) + ' ' + T.start.getFullYear() + ' – ' + T.fmt(T.end) + ' ' + T.end.getFullYear() + ' · stand ' + new Date().toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })) + '</span>';
    document.body.classList.add('exporting');
    drawDeps();
    var frame = function () { return new Promise(function (r) { requestAnimationFrame(function () { r(); }); }); };
    var svgEls = [], saved = [];
    function done() {
      svgEls.forEach(function (el, i) { if (saved[i] == null) el.removeAttribute('style'); else el.setAttribute('style', saved[i]); });
      document.body.classList.remove('exporting'); drawDeps();
    }
    // Wacht tot drawDeps (requestAnimationFrame) de lijnen in de exportbreedte heeft getekend
    return frame().then(frame).then(function () {
      // SVG-lijnen krijgen hun kleur via CSS-variabelen; zet die tijdelijk inline, anders worden ze zwart in de export
      svgEls = [].slice.call(node.querySelectorAll('svg path, svg line, svg circle, svg polyline, svg rect'));
      saved = svgEls.map(function (el) {
        var cs = getComputedStyle(el), old = el.getAttribute('style');
        ['stroke', 'fill', 'stroke-width', 'stroke-dasharray', 'opacity', 'stroke-linecap'].forEach(function (k) { el.style.setProperty(k, cs.getPropertyValue(k)); });
        return old;
      });
      var w = Math.max(node.scrollWidth, $('board').scrollWidth + 34), h = Math.ceil(node.getBoundingClientRect().height);
      var ratio = Math.max(1, Math.min(2, 16000 / Math.max(w, h)));
      var opts = {
        width: w, height: h, pixelRatio: ratio, cacheBust: true,
        backgroundColor: getComputedStyle(document.body).backgroundColor,
        style: { width: w + 'px' },
        // Mijlpaal-plusjes en knoppen horen niet in de export (de rest verbergt body.exporting in CSS)
        filter: function (el) { return !(el.classList && (el.classList.contains('add') || el.classList.contains('minibtns') || el.classList.contains('qadd'))); }
      };
      return loadExportLib().then(function (lib) {
        return lib.toPng(node, opts).catch(function () { return lib.toPng(node, Object.assign({}, opts, { skipFonts: true })); });
      });
    }).then(function (url) { done(); return url; }, function (e) { done(); throw e; });
  }
  function downloadUrl(url, name) {
    var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }
  function printImage(url) {
    var f = document.createElement('iframe');
    f.setAttribute('aria-hidden', 'true'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    var d = f.contentWindow.document;
    d.open();
    d.write('<!doctype html><html><head><meta charset="utf-8"><title>' + esc(exportName('pdf').replace(/\.pdf$/, '')) + '</title><style>@page{size:landscape;margin:8mm}html,body{margin:0}img{display:block;max-width:100%;max-height:100vh;margin:0 auto;object-fit:contain}</style></head><body><img alt="CIO Office PI Outcome Board"></body></html>');
    d.close();
    var img = d.querySelector('img');
    img.onload = function () { setTimeout(function () { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(function () { f.remove(); }, 1000); }, 50); };
    img.src = url;
  }
  $('exportMenu').addEventListener('click', function (e) {
    var b = e.target.closest('[data-export]'); if (!b || !S.ready) return;
    var kind = b.dataset.export; $('exportMenu').open = false;
    toast(kind === 'pdf' ? 'PDF voorbereiden…' : 'Afbeelding maken…');
    boardImage().then(function (url) {
      if (kind === 'pdf') { printImage(url); toast('Kies ‘Opslaan als PDF’ in het afdrukvenster.'); }
      else { downloadUrl(url, exportName('png')); toast('Afbeelding gedownload.'); }
    }, function (err) { toast('Exporteren lukt niet: ' + (err && err.message || 'onbekende fout') + '.'); });
  });
  document.addEventListener('click', function (e) { ['exportMenu', 'moreMenu'].forEach(function (id) { var m = $(id); if (m && m.open && !m.contains(e.target)) m.open = false; }); });
  // Menu 'Meer': na een keuze dichtklappen
  $('moreMenu').addEventListener('click', function (e) { if (e.target.closest('.exportpop button')) $('moreMenu').open = false; });
  $('ogsmBanner').addEventListener('click', function (e) {
    var b = e.target.closest('[data-ogact]'); if (!b) return;
    openDrawer({ kind: 's' }); var sec = $('ogSection'); if (sec) { sec.scrollIntoView({ block: 'start' }); var f = $('og-obj'); if (f && !f.value) f.focus(); }
  });
  $('btnDeps').addEventListener('click', function () { S.showDeps = !S.showDeps; saveView(); renderViews(); });
  $('board').addEventListener('mouseover', function (e) { var c = e.target.closest('[data-act="ms"]'); var id = c ? c.dataset.id : null; if (id !== S.hoverMs) { S.hoverMs = id; drawDeps(); } });
  $('board').addEventListener('mouseleave', function () { if (S.hoverMs) { S.hoverMs = null; drawDeps(); } });
  $('btnAddMs').addEventListener('click', function () { if (S.ready && !S.readOnly) addMsQuick(); });
  $('btnSettings').addEventListener('click', function () { openDrawer({ kind: 's' }); });
  try { $('myName').value = localStorage.getItem(NAME_KEY) || ''; } catch (e) {}
  $('myName').addEventListener('input', function () { try { localStorage.setItem(NAME_KEY, $('myName').value.trim()); } catch (e) {} });

  /* ---------- slepen (muis/pen) ---------- */
  var drag = { id: null, src: null, ghost: null, sx: 0, sy: 0, on: false, over: null, suppress: false };
  function dropCellAt(x, y) {
    var el = document.elementFromPoint(x, y);
    if (!el) return null;
    if (drag.kind === 'p') { var cg = el.closest('#board .ogroup:not(.head) .cgroup'); if (cg) return cg; return el.closest('.boardbox'); }
    return el.closest('[data-drop-row]');
  }
  document.addEventListener('pointerdown', function (e) {
    if (e.target.closest && e.target.closest('#rvRoot')) { drag.id = null; return; } // het review-bord gebruikt eigen (native) slepen
    if (e.pointerType === 'touch' || e.button !== 0 || S.readOnly || !S.ready) return;
    var b = e.target.closest('#board .callout, #board .mdot, #parking .pcard'); if (!b) return;
    drag.kind = b.classList.contains('pcard') ? 'p' : 'm';
    drag.id = b.dataset.id; drag.src = b; drag.sx = e.clientX; drag.sy = e.clientY; drag.on = false;
  });
  window.addEventListener('pointermove', function (e) {
    if (!drag.id) return;
    if (!drag.on) {
      if (Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 6) return;
      drag.on = true;
      var r = drag.src.getBoundingClientRect();
      var g = drag.src.cloneNode(true);
      g.classList.add('dragghost'); g.style.width = r.width + 'px';
      g.style.left = '0px'; g.style.top = '0px';
      drag.offX = e.clientX - r.left; drag.offY = e.clientY - r.top;
      document.body.appendChild(g); drag.ghost = g;
      drag.src.classList.add('dragging'); document.body.classList.add('is-dragging');
    }
    e.preventDefault();
    drag.ghost.style.transform = 'translate(' + (e.clientX - drag.offX) + 'px,' + (e.clientY - drag.offY) + 'px)';
    var c = dropCellAt(e.clientX, e.clientY);
    if (c !== drag.over) { if (drag.over) drag.over.classList.remove('drop-over'); drag.over = c; if (c) c.classList.add('drop-over'); }
    var box = $('board').parentNode; if (!box) return;
    var br = box.getBoundingClientRect();
    if (e.clientX > br.right - 40) box.scrollLeft += 12; else if (e.clientX < br.left + 40) box.scrollLeft -= 12;
  });
  function endDrag(e, cancel) {
    if (!drag.id) return;
    var id = drag.id, was = drag.on, c = drag.over;
    if (drag.ghost) drag.ghost.remove();
    if (drag.src) drag.src.classList.remove('dragging');
    if (c) c.classList.remove('drop-over');
    document.body.classList.remove('is-dragging');
    drag.id = null; drag.src = null; drag.ghost = null; drag.over = null; drag.on = false;
    if (!was) return;
    drag.suppress = true; setTimeout(function () { drag.suppress = false; }, 0);
    if (cancel || !c) return;
    if (drag.kind === 'p') {
      var og = '', ci = '';
      if (c.classList.contains('cgroup')) {
        var gEl = c.closest('.ogroup').querySelector(':scope > [data-og]'), cEl = c.querySelector(':scope > [data-cio]');
        og = gEl && gEl.dataset.og !== '_none' ? gEl.dataset.og : ''; ci = cEl && cEl.dataset.cio !== '_none' ? cEl.dataset.cio : '';
        unpark(id, og, ci);
      } else unpark(id);
      return;
    }
    var m = S.milestones[id]; if (!m) return;
    var row = c.dataset.dropRow, iter = num(c.dataset.dropIter), contrib = c.dataset.dropContrib;
    if (contrib === '*') contrib = m.row === row ? (m.contrib || '') : '';
    if (row === 'art') contrib = '';
    if (m.row === row && iterOf(m) === iter && (m.contrib || '') === contrib) return;
    queue('milestones', id, { row: row, iter: iter, contrib: contrib }, 0);
    syncDrawer();
    toast('Verplaatst naar ' + iterNames()[iter] + '.');
  }
  window.addEventListener('pointerup', function (e) { endDrag(e, false); });
  window.addEventListener('pointercancel', function (e) { endDrag(e, true); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && drag.on) endDrag(e, true); });

  /* ---------- zijpaneel ---------- */
  var lastFocus = null;
  function openDrawer(sel) { flushAll(); lastFocus = document.activeElement; S.sel = sel; buildDrawer(); renderViews(); }
  function closeDrawer() { flushAll(); S.sel = null; $('drawerRoot').innerHTML = ''; renderViews(); if (lastFocus && document.contains(lastFocus)) lastFocus.focus(); }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.sel) closeDrawer(); });

  function depOptions(m) {
    var have = depsOf(m), names = iterNames(), blockers = blockedBy(m.id).map(function (x) { return x.id; });
    var list = msList().filter(function (x) { return x.id !== m.id && have.indexOf(x.id) < 0 && blockers.indexOf(x.id) < 0; });
    return opt('', 'Kies een mijlpaal…', '') + list.map(function (x) {
      var where = x.row === 'art' ? '(oude rij)' : (S.outcomes[x.row] ? S.outcomes[x.row].title : '');
      return opt(x.id, (x.title || '(zonder titel)') + ' · ' + (names[iterOf(x)] || '') + (where ? ' · ' + where : ''), '');
    }).join('');
  }
  function renderMsDeps() {
    var el = $('mDeps'), bl = $('mBlocks'), sel2 = $('m-adddep'); if (!el || !S.sel) return;
    var m = S.milestones[S.sel.id]; if (!m) return;
    m = Object.assign({ id: S.sel.id }, m);
    var names = iterNames();
    el.innerHTML = depsOf(m).map(function (pid) {
      var p = Object.assign({ id: pid }, S.milestones[pid]), bad = depConflict(m, p);
      return '<li><span class="deprow' + (bad ? ' bad' : '') + '">' + diamond(p.type) + '<span class="st">Hangt af van <b>' + esc(p.title || '') + '</b><span class="meta">' + esc(names[iterOf(p)] || '') + ' · ' + esc(STATUS[p.status] || 'Gepland') + (bad ? ' · staat later gepland dan deze mijlpaal' : '') + '</span></span>' +
        (S.readOnly ? '' : '<button type="button" class="x" aria-label="Afhankelijkheid verwijderen" data-d="deldep" data-id="' + esc(pid) + '">' + X_ICON + '</button>') + '</span></li>';
    }).join('') || '<li class="note">Hangt nergens van af.</li>';
    var b = blockedBy(m.id);
    bl.innerHTML = b.length ? '<li class="note">Blokkeert: ' + b.map(function (x) { return esc(x.title || ''); }).join(', ') + '</li>' : '';
    if (sel2 && sel2 !== document.activeElement) sel2.innerHTML = depOptions(m);
  }
  var OG_COLORS = { 1: 'Groen', 2: 'Paars', 3: 'Koraal', 4: 'Blauw', 5: 'Roze', 6: 'Oker' };
  function renderOgList(force) { renderGoalEditor('edsn', 'edsnList', force); renderGoalEditor('goal', 'ogList', force); renderGoalEditor('cio', 'cioList', force); }
  function renderGoalEditor(kind, listId, force) {
    var el = $(listId); if (!el) return;
    var goals = goalList(kind), ro = S.readOnly ? ' disabled' : '', isCio = kind === 'cio';
    var gsig = sig(goals) + (kind === 'goal' ? '#' + goalList('edsn').map(function (e) { return e.id + ':' + (e.code || '') + (e.title || ''); }).join('|') : '');
    if (!force && el.dataset.sig === gsig) {
      el.querySelectorAll('[data-g]').forEach(function (inp) { if (inp === document.activeElement) return; var g = S.ogsm[inp.dataset.g]; if (!g) return; var v = g[inp.dataset.gf]; v = v == null ? '' : v; if (String(inp.value) !== String(v)) inp.value = v; });
      return;
    }
    var a = document.activeElement, keep = a && a.dataset && a.dataset.g ? [a.dataset.g, a.dataset.gf] : null;
    el.dataset.sig = gsig;
    el.innerHTML = goals.map(function (g) {
      var id = esc(g.id);
      return '<div class="ogedit ogc-' + ogColor(g) + '"><div class="ogedit-top">' +
        '<input type="text" class="code" aria-label="Code" placeholder="' + (isCio ? 'C1' : 'G1') + '" data-g="' + id + '" data-gf="code" value="' + esc(g.code || '') + '"' + ro + '>' +
        '<input type="text" aria-label="Doel" placeholder="' + (isCio ? 'Naam van het team' : kind === 'edsn' ? 'Doel van EDSN' : 'Doel van het CIO Office') + '" data-g="' + id + '" data-gf="title" value="' + esc(g.title || '') + '"' + ro + '>' +
        '<select aria-label="Kleur" data-g="' + id + '" data-gf="color"' + ro + '>' + Object.keys(OG_COLORS).map(function (k) { return opt(k, OG_COLORS[k], ogColor(g)); }).join('') + '</select>' +
        (S.readOnly ? '' : '<span data-delzone="' + id + '"><button type="button" class="x" aria-label="Doel verwijderen" data-d="delgoal" data-id="' + id + '">' + X_ICON + '</button></span>') + '</div>' +
        (isCio ? '' : '<input type="text" aria-label="Strategie" placeholder="Strategie (S)" data-g="' + id + '" data-gf="strategy" value="' + esc(g.strategy || '') + '"' + ro + '>') +
        (isCio ? '<input type="text" aria-label="Toelichting" placeholder="Toelichting (optioneel)" data-g="' + id + '" data-gf="measure" value="' + esc(g.measure || '') + '"' + ro + '>' : '') +
        (kind === 'goal' ? '<select aria-label="Draagt bij aan EDSN-doel" data-g="' + id + '" data-gf="parentRef"' + ro + '>' + opt('', 'Draagt bij aan EDSN-doel…', g.parentRef || '') + goalList('edsn').map(function (e) { return opt(e.id, (e.code ? e.code + ' · ' : '') + (e.title || ''), g.parentRef || ''); }).join('') + '</select>' : '') +
        '<input type="text" aria-label="Eigenaar" placeholder="Eigenaar (wie trekt dit?)" data-g="' + id + '" data-gf="owner" value="' + esc(g.owner || '') + '"' + ro + '></div>';
    }).join('') || '<p class="note">Nog geen doelen.</p>';
    if (keep) { var n = el.querySelector('[data-g="' + keep[0] + '"][data-gf="' + keep[1] + '"]'); if (n) n.focus(); }
  }
  function contribOptions(rowId, cur) {
    if (rowId === 'art') return opt('', '— (LACE-ritme)', '');
    var o = S.outcomes[rowId], cs = o && Array.isArray(o.contribs) ? o.contribs : [];
    var has = cs.some(function (c) { return c.id === cur; });
    return opt('', 'Hele outcome', has ? cur : '') + cs.map(function (c) { return opt(c.id, (c.owner || '–') + (c.text ? ' – ' + c.text : ''), cur); }).join('');
  }
  function opt(v, l, cur) { return '<option value="' + esc(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(l) + '</option>'; }

  function buildDrawer() {
    var r = $('drawerRoot'), sel = S.sel; if (!sel) { r.innerHTML = ''; return; }
    var ro = S.readOnly ? ' disabled' : '';
    var title = '', body = '', foot = '';
    if (sel.kind === 'm') {
      var m = S.milestones[sel.id]; if (!m) { closeDrawer(); return; }
      title = 'Mijlpaal';
      body = '<label class="field">Titel<input id="m-title" data-f="title" type="text" value="' + esc(m.title) + '"' + ro + '></label>' +
        '<label class="check"><input type="checkbox" id="m-unc" data-f="uncommitted"' + (m.committed === false ? ' checked' : '') + ro + '> Uncommitted (nog niet toegezegd, met streepjes op het bord)</label>' +
        '<div class="two"><label class="field">Soort<select id="m-type" data-f="type"' + ro + '>' + Object.keys(TYPES).map(function (k) { return opt(k, TYPES[k].l, m.type); }).join('') + '</select></label>' +
        '<label class="field">Status<select id="m-status" data-f="status"' + ro + '>' + Object.keys(STATUS).map(function (k) { return opt(k, STATUS[k], m.status || 'planned'); }).join('') + '</select></label>' +
        '<label class="field">Hoort bij<select id="m-row" data-f="row"' + ro + '>' + (m.row === 'art' ? opt('art', 'LACE-ritme (niet meer op het bord)', m.row) : '') + (S.outcomes[m.row] && !isCurrent(S.outcomes[m.row]) ? opt(m.row, (S.outcomes[m.row].title || '(zonder titel)') + ' (andere PI)', m.row) : '') + sortedOutcomes().map(function (o) { return opt(o.id, o.title || '(zonder titel)', m.row); }).join('') + '</select></label>' +
        '<label class="field">Iteratie<select id="m-iter" data-f="iter"' + ro + '>' + iterNames().map(function (n, i) { return opt(i, n, iterOf(m)); }).join('') + '</select></label></div>' +
        '<div class="sec"><h3>Leerpunt</h3><p class="note">Vooral bij leermijlpalen: wat hebben we geleerd, en wat doen we ermee?</p>' +
        '<label class="field">Wat hebben we geleerd?<textarea class="prose" id="m-learning" data-f="learning" rows="3" placeholder="bijv. teams gebruiken het dashboard alleen als het in hun sync zit"' + ro + '>' + esc(m.learning || '') + '</textarea></label>' +
        '<label class="field">Besluit<select id="m-decision" data-f="decision"' + ro + '>' + Object.keys(DECISION).map(function (k) { return opt(k, DECISION[k], m.decision || ''); }).join('') + '</select></label></div>' +
        '<div class="sec"><h3>Afhankelijkheden</h3><ul id="mDeps" class="mtasks"></ul>' +
        (S.readOnly ? '' : '<label class="field">Hangt ook af van<select id="m-adddep">' + depOptions(m) + '</select></label>') +
        '<ul id="mBlocks" class="mtasks"></ul></div>' +
        '<p class="note" id="m-who">' + esc(whoLabel(m)) + '</p>';
      foot = S.readOnly ? '' : '<button class="btn" type="button" data-d="left">← Eerder</button><button class="btn" type="button" data-d="right">Later →</button><span style="flex:1"></span><span id="delZone"><button class="btn danger" type="button" data-d="askdel">Verwijderen</button></span>';
    } else if (sel.kind === 'o') {
      var o = S.outcomes[sel.id]; if (!o) { closeDrawer(); return; }
      title = 'PI-outcome';
      var goals = goalList();
      body = '<label class="field">Outcome<input id="o-title" class="big" data-f="title" type="text" value="' + esc(o.title) + '"' + ro + '></label>' +
        '<label class="field">Eigenaar<input id="o-owner" data-f="owner" type="text" placeholder="Wie trekt deze outcome?" autocomplete="off" value="' + esc(o.owner || '') + '"' + ro + '></label>' +
        (S.ogsmMissing ? '' : '<div class="sec"><label class="field">CIO Office-doel<select id="o-ogsm" data-f="ogsmRef"' + ro + '>' + opt('', 'Nog niet gekoppeld', o.ogsmRef || '') + goals.map(function (g) { return opt(g.id, (g.code ? g.code + ' · ' : '') + (g.title || ''), o.ogsmRef || ''); }).join('') + '</select></label>' +
          (goals.length > 1 ? '<div class="ogx"><span class="h">Draagt ook bij aan</span>' + goals.map(function (g) { return '<label class="ogxl"><input type="checkbox" data-ogx="' + esc(g.id) + '"' + ((o.ogsmExtra || []).indexOf(g.id) >= 0 ? ' checked' : '') + (g.id === o.ogsmRef ? ' disabled' : '') + ro + '>' + esc((g.code ? g.code + ' · ' : '') + (g.title || '')) + '</label>'; }).join('') + '</div>' : '') +
          (goals.length ? '' : '<p class="note">Nog geen OGSM-doelen. Vul ze in via PI-instellingen › OGSM.</p>') +
          '<label class="field">Team<select id="o-cio" data-f="cioRef"' + ro + '>' + opt('', 'Nog geen team', o.cioRef || '') + goalList('cio').map(function (g) { return opt(g.id, (g.code ? g.code + ' · ' : '') + (g.title || ''), o.cioRef || ''); }).join('') + '</select></label>' +
          (goalList('cio').length ? '' : '<p class="note">Nog geen teams. Vul ze in via PI-instellingen.</p>') + '</div>') +
        '<div class="three"><label class="field">Commitment<select id="o-commit" data-f="commitment"' + ro + '>' + opt('committed', 'Committed', o.commitment || 'committed') + opt('stretch', 'Stretch (uncommitted)', o.commitment || 'committed') + '</select></label>' +
        '<label class="field">BV gepland (1–10)<input id="o-bvp" data-f="bvPlanned" type="number" min="1" max="10" value="' + esc(o.bvPlanned == null ? '' : o.bvPlanned) + '"' + ro + '></label>' +
        '<label class="field">BV werkelijk (bij I&amp;A)<input id="o-bva" data-f="bvActual" type="number" min="0" max="10" value="' + esc(o.bvActual == null ? '' : o.bvActual) + '"' + ro + '></label></div>' +
        '<details class="sec oqual" id="oqual"' + (qualityScore(o).n < qualityScore(o).of ? ' open' : '') + '><summary><h3>Kwaliteit <span id="oqBadge">' + qualityBadge(o) + '</span></h3></summary><p class="note">Het bord kijkt automatisch naar de formulering.</p><ul class="oqlist" id="oqList">' + qualityList(o) + '</ul>' +
          '<details class="qcguide"><summary>Hoe schrijf je een goede outcome?</summary>' + guideHtml() + '</details></details>' +
        '<details class="sec ocheck"><summary><h3>Haalbaarheid <span id="ochkBadge">' + checkBadge(o) + '</span></h3></summary><p class="note">Optioneel: toets samen of deze outcome haalbaar is.</p>' +
          OCHECK.map(function (x) {
            return '<label class="ochkrow"><input type="checkbox" data-ochk="' + x.k + '"' + ((o.checks || {})[x.k] ? ' checked' : '') + ro + '><span class="ochktext"><b>' + x.q + '</b><span>' + x.d + '</span>' +
              '<span class="ochkhint" data-ochkhint="' + x.k + '">' + esc(checkHint(Object.assign({ id: sel.id }, o), x.k)) + '</span></span></label>';
          }).join('') + '</details>' +
        '<div class="sec"><h3>Key results</h3><div style="overflow-x:auto"><div class="grid krgrid"><span class="h">Wat meten we</span><span class="h">Soort</span><span class="h">Verloop</span><span class="h">Start</span><span class="h">Doel</span><span class="h">Nu</span><span class="h unit">Eenheid</span><span></span></div><div id="krList" class="sec"></div></div>' +
        (S.readOnly ? '' : '<button class="btn ghost" type="button" data-d="addkr" style="align-self:flex-start">+ Key result</button>') + '</div>' +
        '<div class="sec"><h3>Check-ins</h3><p class="note">Elke iteratie: hoe zeker zijn we dat deze outcome gehaald wordt, en wat zien we?</p>' +
        (S.readOnly ? '' : '<div class="cigrid"><label class="field">Vertrouwen<select id="ci-conf">' + [5, 4, 3, 2, 1].map(function (n) { return opt(n, n + ' – ' + CONF[n], 3); }).join('') + '</select></label>' +
        '<label class="field">Toelichting<input id="ci-note" type="text" placeholder="Wat zien we, wat zit tegen?"></label>' +
        '<button class="btn primary" type="button" data-d="addci">Check-in toevoegen</button></div>') +
        '<ul id="ciList" class="cilist"></ul></div>' +
        '<p class="note" id="o-who">' + esc(whoLabel(o)) + '</p>';
      if (o.parked) title = 'Geparkeerd voor PI ' + esc(nextPi());
      foot = S.readOnly ? '' : (o.parked
        ? '<button class="btn primary" type="button" data-d="unpark">Naar PI-outcomes</button>'
        : '<button class="btn" type="button" data-d="up">↑ Omhoog</button><button class="btn" type="button" data-d="down">↓ Omlaag</button><button class="btn" type="button" data-d="park">Parkeren voor PI ' + esc(nextPi()) + '</button>') +
        '<span style="flex:1"></span><span id="delZone"><button class="btn danger" type="button" data-d="askdel">Verwijderen</button></span>';
    } else if (sel.kind === 'g') {
      var gg = S.ogsm[sel.id]; if (!gg) { closeDrawer(); return; }
      title = gg.kind === 'edsn' ? 'EDSN-doel' : 'CIO Office-doel';
      body = goalDrawerBody(Object.assign({ id: sel.id }, gg), ro);
    } else {
      var s = S.settings;
      title = 'PI-instellingen';
      body = '<label class="field">Naam van de PI<input id="s-name" data-s="piName" type="text" placeholder="bijv. PI 2027.1" value="' + esc(s.piName || '') + '"' + ro + '></label>' +
        '<div class="two"><label class="field">Start iteratie 1<input id="s-start" data-s="piStart" type="date" value="' + esc(s.piStart) + '"' + ro + '></label>' +
        '<label class="field">Lengte iteratie<select id="s-weeks" data-s="iterationWeeks"' + ro + '>' + [1, 2, 3, 4].map(function (w) { return opt(w, w + (w === 1 ? ' week' : ' weken'), num(s.iterationWeeks) || 2); }).join('') + '</select></label></div>' +
        '<div class="two"><label class="field">Aantal iteraties<select id="s-count" data-s="iterationCount"' + ro + '>' + [2, 3, 4, 5, 6].map(function (n) { return opt(n, n + ' iteraties', num(s.iterationCount) || 4); }).join('') + '</select></label>' +
        '<label class="field">IP-iteratie<select id="s-ip" data-s="ipIteration"' + ro + '>' + opt('true', 'Ja, aparte IP-iteratie', String(s.ipIteration !== false)) + opt('false', 'Nee', String(s.ipIteration !== false)) + '</select></label></div>' +
        '<p class="note">Na de laatste iteratie volgt altijd een kolom voor de volgende PI. Deze instellingen gelden voor iedereen.</p>' +
        '<label class="field">Naam volgende PI (parkeerplaats)<input id="s-next" data-s="nextPiName" type="text" placeholder="27.1" value="' + esc(s.nextPiName || '27.1') + '"' + ro + '></label>' +
        (S.ogsmMissing ? '<div class="sec"><h3>OGSM</h3><p class="note">OGSM is nog niet geactiveerd. Voer supabase/schema.sql uit in Supabase.</p></div>' :
        '<div class="sec" id="ogSection"><h3>OGSM</h3><p class="note">Vul de ambitie, de doelen en de teams in. Outcomes koppel je daarna aan een doel en een team. De KPI\'s per doel (measures) houd je bij op het tabblad OGSM Measures.</p>' +
        '<label class="field">Ambitie (Objective)<input id="og-obj" data-ogobj="1" type="text" value="' + esc(objective()) + '" placeholder="De ambitie uit jullie OGSM"' + ro + '></label>' +
        '<h3 style="margin-top:8px">EDSN-doelen</h3><p class="note">De doelen uit de OGSM van EDSN. Elk CIO Office-doel draagt bij aan een EDSN-doel; zo zie je de cascadering van EDSN tot outcome.</p>' +
        '<div id="edsnList" class="sec"></div>' + (S.readOnly ? '' : '<button class="btn ghost" type="button" data-d="addgoal" data-kind="edsn" style="align-self:flex-start">+ EDSN-doel</button>') +
        '<h3 style="margin-top:12px">CIO Office-doelen</h3>' +
        '<div id="ogList" class="sec"></div>' + (S.readOnly ? '' : '<button class="btn ghost" type="button" data-d="addgoal" style="align-self:flex-start">+ Doel</button>') +
        '<h3 style="margin-top:12px">Teams</h3><p class="note">De teams van het CIO Office. Ze vormen de tweede kolom op het bord, tussen het doel en de outcome.</p>' +
        '<div id="cioList" class="sec"></div>' + (S.readOnly ? '' : '<button class="btn ghost" type="button" data-d="addgoal" data-kind="cio" style="align-self:flex-start">+ Team</button>') + '</div>') +
        (S.readOnly ? '' : '<div class="sec"><h3>Volgende PI starten</h3><p class="note">Aan het eind van de PI: de outcomes van deze PI gaan naar het jaaroverzicht (met de naam van deze PI), de items op de parkeerplaats worden de nieuwe PI-outcomes en de startdatum schuift één PI op.</p>' +
        '<div class="actions"><span id="nextPiZone"><button class="btn" type="button" data-d="asknextpi">Volgende PI starten</button></span></div></div>');
    }
    r.innerHTML = '<div class="scrim" data-d="close"></div><aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="dTitle">' +
      '<div class="dhead"><h2 id="dTitle">' + title + '</h2><button class="btn" type="button" data-d="close">Klaar</button></div>' +
      '<div class="dbody">' + body + '</div>' + (foot ? '<div class="dfoot">' + foot + '</div>' : '') + '</aside>';
    if (sel.kind === 'o') { renderKrList(true); renderCList(true); renderCiList(true); }
    if (sel.kind === 's') renderOgList(true);
    if (sel.kind === 'm') renderMsDeps();
    var first = r.querySelector('input,select'); if (first) first.focus();
  }

  function sig(arr) { return (arr || []).map(function (x) { return x.id; }).join('|'); }
  function keepFocus(fn) {
    var a = document.activeElement;
    var idk = a && a.dataset ? (a.dataset.kr || a.dataset.c) : null, f = a && a.dataset ? (a.dataset.kf || a.dataset.cf) : null, pos = a && a.selectionStart;
    fn();
    if (idk && f) {
      var n = $('drawerRoot').querySelector('[data-kr="' + idk + '"][data-kf="' + f + '"],[data-c="' + idk + '"][data-cf="' + f + '"]');
      if (n) { n.focus(); try { if (pos != null) n.setSelectionRange(pos, pos); } catch (e) {} }
    }
  }
  function renderKrList(force) {
    var o = S.outcomes[S.sel.id], el = $('krList'); if (!o || !el) return;
    var krs = Array.isArray(o.krs) ? o.krs : [];
    if (!force && el.dataset.sig === sig(krs)) return syncInputs(el);
    var ro = S.readOnly ? ' disabled' : '';
    keepFocus(function () {
      el.dataset.sig = sig(krs);
      el.innerHTML = krs.map(function (k) {
        var id = esc(k.id);
        return '<div class="grid krgrid">' +
          '<input type="text" aria-label="Key result" data-kr="' + id + '" data-kf="text" value="' + esc(k.text) + '"' + ro + '>' +
          '<select aria-label="Soort indicator" data-kr="' + id + '" data-kf="kind"' + ro + '>' + Object.keys(KIND).map(function (kk) { return opt(kk, KIND[kk], k.kind || ''); }).join('') + '</select>' +
          '<select aria-label="Verloop" title="Gelijkmatig: voortgang verwacht door de hele PI. Pas aan het eind: pas vanaf de laatste iteratie." data-kr="' + id + '" data-kf="curve"' + ro + '>' + Object.keys(CURVE).map(function (kk) { return opt(kk, CURVE[kk], k.curve || ''); }).join('') + '</select>' +
          '<input type="number" aria-label="Startwaarde" data-kr="' + id + '" data-kf="start" value="' + esc(k.start) + '"' + ro + '>' +
          '<input type="number" aria-label="Doelwaarde" data-kr="' + id + '" data-kf="target" value="' + esc(k.target) + '"' + ro + '>' +
          '<input type="number" class="cur" aria-label="Huidige waarde" data-kr="' + id + '" data-kf="current" value="' + esc(k.current) + '"' + ro + '>' +
          '<input type="text" class="unit" aria-label="Eenheid" data-kr="' + id + '" data-kf="unit" value="' + esc(k.unit) + '"' + ro + '>' +
          (S.readOnly ? '<span></span>' : '<button type="button" class="x" aria-label="Key result verwijderen" data-d="delkr" data-id="' + id + '">' + X_ICON + '</button>') + '</div>';
      }).join('') || '<p class="note">Nog geen key results.</p>';
    });
  }
  function renderCList(force) {
    var o = S.outcomes[S.sel.id], el = $('cList'); if (!o || !el) return;
    var cs = Array.isArray(o.contribs) ? o.contribs : [];
    if (!force && el.dataset.sig === sig(cs)) return syncInputs(el);
    var ro = S.readOnly ? ' disabled' : '';
    keepFocus(function () {
      el.dataset.sig = sig(cs);
      el.innerHTML = cs.map(function (c) {
        var id = esc(c.id);
        return '<div class="grid cgrid">' +
          '<input type="text" aria-label="Wie" placeholder="Wie / team" data-c="' + id + '" data-cf="owner" value="' + esc(c.owner) + '"' + ro + '>' +
          '<input type="text" aria-label="Bijdrage" placeholder="Bijdrage aan deze outcome" data-c="' + id + '" data-cf="text" value="' + esc(c.text) + '"' + ro + '>' +
          (S.readOnly ? '<span></span>' : '<button type="button" class="x" aria-label="Bijdrage verwijderen" data-d="delc" data-id="' + id + '">' + X_ICON + '</button>') + '</div>';
      }).join('') || '<p class="note">Nog geen bijdragen.</p>';
    });
  }
  function renderCiList(force) {
    var o = S.outcomes[S.sel.id], el = $('ciList'); if (!o || !el) return;
    var cis = checkinsOf(o).reverse();
    if (!force && el.dataset.sig === sig(cis)) return;
    el.dataset.sig = sig(cis);
    el.innerHTML = cis.map(function (c) {
      var d = new Date(c.date);
      return '<li><span class="conf c-' + confClass(c.confidence) + '">' + num(c.confidence) + '/5</span><span class="cimeta">' + esc((isNaN(d) ? '' : d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })) + (c.by ? ' · ' + c.by : '')) + '</span>' +
        '<span class="citext">' + esc(c.note || '') + '</span>' +
        (S.readOnly ? '' : '<button type="button" class="x" aria-label="Check-in verwijderen" data-d="delci" data-id="' + esc(c.id) + '">' + X_ICON + '</button>') + '</li>';
    }).join('') || '<li class="note">Nog geen check-ins.</li>';
  }
  function syncInputs(scope) {
    var o = S.sel && S.sel.kind === 'o' ? S.outcomes[S.sel.id] : null;
    scope.querySelectorAll('input[data-kr],select[data-kr],input[data-c]').forEach(function (inp) {
      if (inp === document.activeElement || !o) return;
      var list = inp.dataset.kr ? o.krs : o.contribs, idk = inp.dataset.kr || inp.dataset.c, f = inp.dataset.kf || inp.dataset.cf;
      var item = (list || []).find(function (x) { return x.id === idk; });
      if (item && String(inp.value) !== String(item[f] == null ? '' : item[f])) inp.value = item[f] == null ? '' : item[f];
    });
  }
  function syncDrawer() {
    var sel = S.sel, r = $('drawerRoot'); if (!sel || !r.firstChild) return;
    if (sel.kind === 'g') {
      var gx = S.ogsm[sel.id]; if (!gx) { closeDrawer(); toast('Dit doel is verwijderd.'); return; }
      r.querySelectorAll('[data-g]').forEach(function (inp) { if (inp === document.activeElement) return; var v = gx[inp.dataset.gf]; v = v == null ? '' : v; if (String(inp.value) !== String(v)) inp.value = v; });
      var gs = $('gSummary'); if (gs) gs.innerHTML = goalSummary(Object.assign({ id: sel.id }, gx));
      return;
    }
    if (sel.kind === 'm') {
      var m = S.milestones[sel.id]; if (!m) { closeDrawer(); toast('Deze mijlpaal is verwijderd.'); return; }
      var uc = $('m-unc'); if (uc && uc !== document.activeElement) uc.checked = m.committed === false;
      r.querySelectorAll('[data-f]').forEach(function (el) { if (el.type === 'checkbox') return; if (el !== document.activeElement) { var v = el.dataset.f === 'iter' ? String(num(m.iter)) : (m[el.dataset.f] == null ? '' : m[el.dataset.f]); if (String(el.value) !== String(v)) el.value = v; } });
      var w = $('m-who'); if (w) w.textContent = whoLabel(m);
      renderMsDeps();
    } else if (sel.kind === 'o') {
      var o = S.outcomes[sel.id]; if (!o) { closeDrawer(); toast('Deze outcome is verwijderd.'); return; }
      r.querySelectorAll('.dbody > .field [data-f], .dbody > .three [data-f]').forEach(function (el) {
        if (el === document.activeElement) return;
        var f = el.dataset.f, v = o[f]; if (f === 'commitment' && !v) v = 'committed';
        v = v == null ? '' : v; if (String(el.value) !== String(v)) el.value = v;
      });
      renderKrList(false); renderCList(false); renderCiList(false);
      r.querySelectorAll('[data-ochk]').forEach(function (c) { if (c !== document.activeElement) c.checked = !!(o.checks || {})[c.dataset.ochk]; });
      r.querySelectorAll('[data-ochkhint]').forEach(function (h) { h.textContent = checkHint(Object.assign({ id: sel.id }, o), h.dataset.ochkhint); });
      var bd2 = $('ochkBadge'); if (bd2) bd2.innerHTML = checkBadge(o);
      var qb = $('oqBadge'); if (qb) qb.innerHTML = qualityBadge(o);
      var ql = $('oqList'); if (ql) ql.innerHTML = qualityList(o);
      var w2 = $('o-who'); if (w2) w2.textContent = whoLabel(o);
    } else {
      r.querySelectorAll('[data-s]').forEach(function (el) { if (el !== document.activeElement) { var v = S.settings[el.dataset.s]; if (v != null && String(el.value) !== String(v)) el.value = v; } });
      var ob = $('og-obj'); if (ob && ob !== document.activeElement && ob.value !== objective()) ob.value = objective();
      renderOgList(false);
    }
  }

  var settingsTimer = null;
  function writeSettings(patch, delay) {
    Object.assign(S.settings, patch); renderHeader(); renderViews();
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(function () { track(S.sb.from('settings').upsert(toRow(Object.assign({ id: 'pi' }, S.settings, meta())))); }, delay == null ? 450 : delay);
  }

  $('drawerRoot').addEventListener('input', function (e) {
    var el = e.target, sel = S.sel; if (!sel || !S.ready || S.readOnly) return;
    if (el.dataset.ogobj) {
      if (S.ogsm.objective) queue('ogsm', 'objective', { title: el.value });
      else insert('ogsm', 'objective', Object.assign({ kind: 'objective', title: el.value, order: 0 }, meta()));
      renderOgsmBanner(); return;
    }
    if (el.dataset.g) {
      var pg = {}; pg[el.dataset.gf] = el.dataset.gf === 'color' ? num(el.value) : el.value;
      queue('ogsm', el.dataset.g, pg, el.tagName === 'SELECT' ? 0 : 450);
      if (el.dataset.gf === 'color') { var card = el.closest('.ogedit'); if (card) card.className = 'ogedit ogc-' + num(el.value); }
      return;
    }
    if (el.dataset.s) {
      var v = (el.dataset.s === 'iterationWeeks' || el.dataset.s === 'iterationCount') ? num(el.value) : el.dataset.s === 'ipIteration' ? el.value === 'true' : el.value;
      if (el.dataset.s === 'piStart' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
      var p = {}; p[el.dataset.s] = v; writeSettings(p, el.tagName === 'SELECT' ? 0 : 450); return;
    }
    if (sel.kind === 'm' && el.id === 'm-adddep') {
      if (!el.value) return;
      var mx = S.milestones[sel.id]; if (!mx) return;
      var nd = depsOf(Object.assign({ id: sel.id }, mx)).concat([el.value]);
      queue('milestones', sel.id, { dependsOn: nd }, 0); renderMsDeps(); drawDeps(); return;
    }
    if (sel.kind === 'm' && el.dataset.f === 'uncommitted') { queue('milestones', sel.id, { committed: !el.checked }, 0); return; }
    if (sel.kind === 'm' && el.dataset.f) {
      var pm = {}; pm[el.dataset.f] = el.dataset.f === 'iter' ? num(el.value) : el.value;
      if (el.dataset.f === 'row') { pm.contrib = ''; var cSel = $('m-contrib'); if (cSel) { cSel.innerHTML = contribOptions(el.value, ''); cSel.disabled = el.value === 'art'; } if (el.value !== 'art') setFocus(el.value); }
      if (el.dataset.f === 'contrib') { var mm = S.milestones[sel.id]; if (mm && mm.row !== 'art') setFocus(mm.row); }
      if (el.dataset.f === 'status' && el.value === 'done') { var ml = S.milestones[sel.id]; if (ml && ml.type === 'learn' && !ml.learning) { var lt = $('m-learning'); if (lt) { lt.focus(); lt.scrollIntoView({ block: 'center' }); } toast('Gehaald! Wat hebben we geleerd? Vul het leerpunt in.'); } }
      queue('milestones', sel.id, pm, el.tagName === 'SELECT' ? 0 : 450); return;
    }
    if (sel.kind === 'o') {
      var o = S.outcomes[sel.id]; if (!o) return;
      if (el.dataset.f === 'ogsmRef') { $('drawerRoot').querySelectorAll('[data-ogx]').forEach(function (c) { c.disabled = c.dataset.ogx === el.value; }); }
      if (el.dataset.f) {
        var po = {}, f0 = el.dataset.f;
        if (f0 === 'bvPlanned' || f0 === 'bvActual') po[f0] = el.value === '' ? null : Math.max(0, Math.min(10, num(el.value)));
        else po[f0] = el.value;
        queue('outcomes', sel.id, po, el.tagName === 'SELECT' ? 0 : 450); return;
      }
      if (el.dataset.kr) { var krs = clone(o.krs || []); krs.forEach(function (k) { if (k.id === el.dataset.kr) { var f = el.dataset.kf; k[f] = (f === 'text' || f === 'unit' || f === 'kind' || f === 'curve') ? el.value : (el.value === '' ? '' : Number(el.value)); } }); queue('outcomes', sel.id, { krs: krs }); return; }
      if (el.dataset.c) { var cs = clone(o.contribs || []); cs.forEach(function (c) { if (c.id === el.dataset.c) c[el.dataset.cf] = el.value; }); queue('outcomes', sel.id, { contribs: cs }); }
    }
  });

  $('drawerRoot').addEventListener('change', function (e) {
    var el = e.target, sel = S.sel;
    if (sel && sel.kind === 'o' && el.dataset.ochk && !S.readOnly) {
      var oc = S.outcomes[sel.id]; if (!oc) return;
      var ck = Object.assign({}, oc.checks || {}); ck[el.dataset.ochk] = el.checked;
      queue('outcomes', sel.id, { checks: ck }, 0);
      var bd = $('ochkBadge'); if (bd) bd.innerHTML = checkBadge(S.outcomes[sel.id]);
      return;
    }
    if (sel && sel.kind === 'o' && el.dataset.ogx && !S.readOnly) {
      var ox = S.outcomes[sel.id]; if (!ox) return;
      var ex = (Array.isArray(ox.ogsmExtra) ? ox.ogsmExtra : []).filter(function (id) { return id !== el.dataset.ogx; });
      if (el.checked) ex.push(el.dataset.ogx);
      queue('outcomes', sel.id, { ogsmExtra: ex }, 0); return;
    }
  });

  $('drawerRoot').addEventListener('click', function (e) {
    var b = e.target.closest('[data-d]'); if (!b) return;
    var d = b.dataset.d, sel = S.sel;
    if (d === 'close') return closeDrawer();
    if (!S.ready || S.readOnly || !sel) return;
    if (sel.kind === 'm') {
      var m = S.milestones[sel.id]; if (!m) return;
      if (d === 'deldep') { queue('milestones', sel.id, { dependsOn: depsOf(Object.assign({ id: sel.id }, m)).filter(function (x) { return x !== b.dataset.id; }) }, 0); renderMsDeps(); return; }
      if (d === 'left' || d === 'right') { queue('milestones', sel.id, { iter: Math.max(0, Math.min(lastCol(), iterOf(m) + (d === 'left' ? -1 : 1))) }, 0); syncDrawer(); }
      else if (d === 'askdel') $('delZone').innerHTML = '<span class="confirm">Mijlpaal verwijderen? <button class="btn danger" type="button" data-d="del">Ja, verwijderen</button><button class="btn" type="button" data-d="nodel">Nee</button></span>';
      else if (d === 'nodel') $('delZone').innerHTML = '<button class="btn danger" type="button" data-d="askdel">Verwijderen</button>';
      else if (d === 'del') { var gone = sel.id; blockedBy(gone).forEach(function (x) { queue('milestones', x.id, { dependsOn: depsOf(x).filter(function (y) { return y !== gone; }) }, 0); }); delete pending['milestones/' + sel.id]; delete S.milestones[sel.id]; track(S.sb.from('milestones').delete().eq('id', sel.id)); S.sel = null; $('drawerRoot').innerHTML = ''; renderAll(); toast('Mijlpaal verwijderd.'); }
      return;
    }
    if (sel.kind === 'o') {
      var o = S.outcomes[sel.id]; if (!o) return;
      if (d === 'park') { queue('outcomes', sel.id, { parked: true }, 0); closeDrawer(); renderAll(); toast('Geparkeerd voor PI ' + nextPi() + '.'); return; }
      if (d === 'unpark') { closeDrawer(); unpark(sel.id); return; }
      if (d === 'addkr') { var krs = clone(o.krs || []); krs.push({ id: rid('k'), text: '', start: 0, target: 100, current: 0, unit: '%' }); queue('outcomes', sel.id, { krs: krs }, 0); renderKrList(true); var ins = $('krList').querySelectorAll('input[data-kf="text"]'); if (ins.length) ins[ins.length - 1].focus(); }
      else if (d === 'addci') {
        var cis = clone(Array.isArray(o.checkins) ? o.checkins : []);
        cis.push({ id: rid('ci'), date: new Date().toISOString(), confidence: num($('ci-conf').value) || 3, note: $('ci-note').value.trim(), by: myName() || '' });
        queue('outcomes', sel.id, { checkins: cis }, 0); $('ci-note').value = ''; renderCiList(true); toast('Check-in opgeslagen.');
      }
      else if (d === 'delci') { queue('outcomes', sel.id, { checkins: (o.checkins || []).filter(function (c) { return c.id !== b.dataset.id; }) }, 0); renderCiList(true); }
      else if (d === 'delkr') { queue('outcomes', sel.id, { krs: (o.krs || []).filter(function (k) { return k.id !== b.dataset.id; }) }, 0); renderKrList(true); }
      else if (d === 'addc') { var cs = clone(o.contribs || []); cs.push({ id: rid('c'), owner: '', text: '' }); queue('outcomes', sel.id, { contribs: cs }, 0); renderCList(true); var ci = $('cList').querySelectorAll('input[data-cf="owner"]'); if (ci.length) ci[ci.length - 1].focus(); }
      else if (d === 'delc') {
        var cid = b.dataset.id;
        msList().forEach(function (x) { if (x.contrib === cid) S.milestones[x.id] = Object.assign({}, S.milestones[x.id], { contrib: '' }); });
        track(S.sb.from('milestones').update({ contrib_ref: '' }).eq('contrib_ref', cid));
        queue('outcomes', sel.id, { contribs: (o.contribs || []).filter(function (c) { return c.id !== cid; }) }, 0); renderCList(true);
      }
      else if (d === 'up' || d === 'down') {
        var list = sortedOutcomes(), i = list.findIndex(function (x) { return x.id === sel.id; }), j = i + (d === 'up' ? -1 : 1);
        if (i < 0 || j < 0 || j >= list.length) return;
        list.forEach(function (x, n) { if (num(x.order) !== n + 1 && n !== i && n !== j) queue('outcomes', x.id, { order: n + 1 }, 0); });
        queue('outcomes', list[i].id, { order: j + 1 }, 0); queue('outcomes', list[j].id, { order: i + 1 }, 0);
      }
      else if (d === 'askdel') $('delZone').innerHTML = '<span class="confirm">Outcome én bijbehorende mijlpalen verwijderen? <button class="btn danger" type="button" data-d="del">Ja, verwijderen</button><button class="btn" type="button" data-d="nodel">Nee</button></span>';
      else if (d === 'nodel') $('delZone').innerHTML = '<button class="btn danger" type="button" data-d="askdel">Verwijderen</button>';
      else if (d === 'del') {
        var oid = sel.id; delete pending['outcomes/' + oid]; delete S.outcomes[oid];
        msList().filter(function (x) { return x.row === oid; }).forEach(function (x) { delete S.milestones[x.id]; delete pending['milestones/' + x.id]; });
        track(S.sb.from('milestones').delete().eq('row_ref', oid));
        track(S.sb.from('outcomes').delete().eq('id', oid));
        S.sel = null; $('drawerRoot').innerHTML = ''; renderAll(); toast('Outcome verwijderd.');
      }
      return;
    }
    if (d === 'gotomeasures') { closeDrawer(); setView('measures'); return; }
    if (sel.kind === 's' && d === 'addgoal') {
      var kind = b.dataset.kind === 'cio' ? 'cio' : b.dataset.kind === 'edsn' ? 'edsn' : 'goal', n0 = goalList(kind).length, gid = rid(kind === 'cio' ? 'c' : kind === 'edsn' ? 'e' : 'g');
      insert('ogsm', gid, Object.assign({ kind: kind, code: (kind === 'cio' ? 'C' : kind === 'edsn' ? 'E' : 'D') + (n0 + 1), title: '', strategy: '', measure: '', color: kind === 'cio' ? ((n0 + 3) % 6) + 1 : (n0 % 6) + 1, order: n0 + 1 }, meta()));
      renderOgList(true); var ti = $(kind === 'cio' ? 'cioList' : kind === 'edsn' ? 'edsnList' : 'ogList').querySelector('[data-g="' + gid + '"][data-gf="title"]'); if (ti) ti.focus(); renderAll();
      return;
    }
    if (sel.kind === 's' && d === 'delgoal') {
      var z = $('drawerRoot').querySelector('[data-delzone="' + b.dataset.id + '"]');
      if (z) z.innerHTML = '<span class="confirm">Verwijderen? <button class="btn danger" type="button" data-d="delgoal2" data-id="' + esc(b.dataset.id) + '">Ja</button></span>';
      return;
    }
    if (sel.kind === 's' && d === 'delgoal2') {
      var did = b.dataset.id;
      sortedOutcomes().forEach(function (o) {
        var p2 = {}; if (o.ogsmRef === did) p2.ogsmRef = ''; if (o.cioRef === did) p2.cioRef = '';
        if (Array.isArray(o.ogsmExtra) && o.ogsmExtra.indexOf(did) >= 0) p2.ogsmExtra = o.ogsmExtra.filter(function (x) { return x !== did; });
        if (Object.keys(p2).length) queue('outcomes', o.id, p2, 0);
      });
      goalList().forEach(function (x) { if (x.parentRef === did) queue('ogsm', x.id, { parentRef: '' }, 0); });
      delete pending['ogsm/' + did]; delete S.ogsm[did];
      track(S.sb.from('ogsm').delete().eq('id', did));
      renderOgList(true); renderAll(); toast('Doel verwijderd.');
      return;
    }
    if (sel.kind === 's' && d === 'asknextpi') { $('nextPiZone').innerHTML = '<span class="confirm">PI ' + esc(piAt(1).name) + ' starten? <button class="btn danger" type="button" data-d="nextpi">Ja, starten</button><button class="btn" type="button" data-d="nonextpi">Nee</button></span>'; return; }
    if (sel.kind === 's' && d === 'nonextpi') { $('nextPiZone').innerHTML = '<button class="btn" type="button" data-d="asknextpi">Volgende PI starten</button>'; return; }
    if (sel.kind === 's' && d === 'nextpi') { if (startNextPi()) closeDrawer(); return; }
  });

  /* ---------- weergaven (tabs) ---------- */
  var VIEWS = { board: 'viewBoard', cascade: 'viewCascade', year: 'viewYear', measures: 'viewMeasures', report: 'viewReport' };
  function setView(v, fromHash) {
    if (!VIEWS[v]) v = 'board';
    S.view = v;
    Object.keys(VIEWS).forEach(function (k) { $(VIEWS[k]).hidden = k !== v; });
    document.querySelectorAll('.tab').forEach(function (t) { if (t.dataset.view === v) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });
    if (!fromHash) { try { history.replaceState(null, '', v === 'board' ? location.pathname + location.search : '#' + v); } catch (e) {} }
    renderViews();
  }
  document.querySelector('.tabs').addEventListener('click', function (e) { var t = e.target.closest('.tab'); if (t) setView(t.dataset.view); });
  window.addEventListener('hashchange', function () { setView(location.hash.slice(1) || 'board', true); });

  function renderViews() {
    renderBoard();
    if (S.view === 'year') renderYear();
    if (S.view === 'measures') renderMeasures();
    if (S.view === 'report') renderReport();
    if (S.view === 'cascade') renderCascade();
  }

  /* ---------- laden + realtime ---------- */
  function overlay(col, id, body) { var p = pending[col + '/' + id]; return p ? Object.assign({}, body, p.patch) : body; }
  function applySettings(r) { var v = fromRow(r); S.settings = { piStart: v.piStart || '2026-12-09', iterationWeeks: num(v.iterationWeeks) || 2, piName: v.piName || '', iterationCount: num(v.iterationCount) || 4, ipIteration: v.ipIteration !== false, nextPiName: v.nextPiName || '27.1' }; }

  function loadAll() {
    return Promise.all([S.sb.from('outcomes').select('*'), S.sb.from('milestones').select('*'), S.sb.from('settings').select('*').eq('id', 'pi')]).then(function (res) {
      var err = res.find(function (r) { return r.error; });
      if (err) { toast('Laden mislukt: ' + err.error.message); return; }
      var o = {}; res[0].data.forEach(function (r) { o[r.id] = overlay('outcomes', r.id, fromRow(r)); });
      var m = {}; res[1].data.forEach(function (r) { m[r.id] = overlay('milestones', r.id, fromRow(r)); });
      S.outcomes = o; S.milestones = m;
      if (res[2].data[0]) applySettings(res[2].data[0]);
      S.ready = true; $('btnAddOutcome').disabled = false; $('btnAddMs').disabled = false;
      renderAll();
      return Promise.all([loadOgsm(), loadDecisions(), loadAbsences(), loadMeasures()]);
    });
  }
  function loadOgsm() {
    return Promise.resolve(S.sb.from('ogsm').select('*')).then(function (r) {
      if (r.error) { S.ogsmMissing = true; renderAll(); return; }
      S.ogsmMissing = false;
      var g = {}; (r.data || []).forEach(function (row) { g[row.id] = overlay('ogsm', row.id, fromRow(row)); });
      S.ogsm = g; renderAll();
      if (!S.ogsmChannel) S.ogsmChannel = S.sb.channel('cio-pi-ogsm').on('postgres_changes', { event: '*', schema: 'public', table: 'ogsm' }, onChange('ogsm')).subscribe();
    }, function () { S.ogsmMissing = true; renderAll(); });
  }
  function loadMeasures() {
    return Promise.resolve(S.sb.from('measures').select('*')).then(function (r) {
      if (r.error) { S.measuresMissing = true; renderAll(); return; }
      S.measuresMissing = false;
      var d = {}; (r.data || []).forEach(function (row) { d[row.id] = overlay('measures', row.id, fromRow(row)); });
      S.measures = d; S.mSig = null; renderAll();
      if (!S.measChannel) S.measChannel = S.sb.channel('cio-pi-measures').on('postgres_changes', { event: '*', schema: 'public', table: 'measures' }, onChange('measures')).subscribe();
    }, function () { S.measuresMissing = true; renderAll(); });
  }
  function loadAbsences() {
    return Promise.resolve(S.sb.from('absences').select('*')).then(function (r) {
      if (r.error) { S.absencesMissing = true; renderAll(); return; }
      S.absencesMissing = false;
      var d = {}; (r.data || []).forEach(function (row) { d[row.id] = overlay('absences', row.id, fromRow(row)); });
      S.absences = d; renderAll();
      if (!S.absChannel) S.absChannel = S.sb.channel('cio-pi-absences').on('postgres_changes', { event: '*', schema: 'public', table: 'absences' }, onChange('absences')).subscribe();
    }, function () { S.absencesMissing = true; renderAll(); });
  }
  function loadDecisions() {
    return Promise.resolve(S.sb.from('decisions').select('*')).then(function (r) {
      if (r.error) { S.decisionsMissing = true; renderAll(); return; }
      S.decisionsMissing = false;
      var d = {}; (r.data || []).forEach(function (row) { d[row.id] = overlay('decisions', row.id, fromRow(row)); });
      S.decisions = d; renderAll();
      if (!S.decChannel) S.decChannel = S.sb.channel('cio-pi-decisions').on('postgres_changes', { event: '*', schema: 'public', table: 'decisions' }, onChange('decisions')).subscribe();
    }, function () { S.decisionsMissing = true; renderAll(); });
  }
  function onChange(col) {
    return function (payload) {
      var store = storeFor(col);
      if (payload.eventType === 'DELETE') { if (payload.old && payload.old.id) delete store[payload.old.id]; }
      else if (payload.new && payload.new.id) store[payload.new.id] = overlay(col, payload.new.id, fromRow(payload.new));
      renderAll();
    };
  }

  function subscribe() {
    S.sb.channel('cio-pi-board')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'outcomes' }, onChange('outcomes'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'milestones' }, onChange('milestones'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, function (p) { if (p.new && p.new.id === 'pi') { applySettings(p.new); renderAll(); } })
      .subscribe(function (status) {
        if (status === 'SUBSCRIBED') { S.offline = false; loadAll(); }
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') { S.offline = true; setLive(); }
      });
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && S.ready) loadAll(); });

  /* ---------- start ---------- */
  var cfg = window.LACE_CONFIG || {};
  if (!window.supabase || !cfg.supabaseUrl || !cfg.supabaseAnonKey || /JOUW/.test(cfg.supabaseUrl)) {
    $('app').hidden = true; var g = $('gate'); g.hidden = false;
    g.innerHTML = '<div class="gate"><h1>Nog niet ingesteld</h1><p class="sub">Vul <code>config.js</code> met de URL en de anon key van je Supabase-project. Zie de README voor de stappen. Intussen kun je de <a href="?demo">demo met voorbeelddata</a> bekijken.</p></div>';
    return;
  }
  S.sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'cio-bord-auth' } });

  function openBoard(session) {
    if (session && S.sb.realtime && S.sb.realtime.setAuth) S.sb.realtime.setAuth(session.access_token);
    $('gate').hidden = true; $('gate').innerHTML = '';
    $('app').hidden = false;
    renderLegend();
    setView(location.hash.slice(1) || 'board', true);
    subscribe();
  }
  // Wachtwoord: één gedeeld Supabase-account (cfg.boardEmail). De data is alleen leesbaar voor ingelogde gebruikers (migratie 011).
  function showLogin(msg) {
    var g = $('gate'); g.hidden = false; $('app').hidden = true;
    g.innerHTML = '<form class="gate" id="loginForm"><h1>CIO Office PI Outcome Board</h1><p class="sub">Vul het wachtwoord van het CIO Office in.</p>' +
      '<label class="field">Wachtwoord<input type="password" id="loginPw" autocomplete="current-password" required></label>' +
      '<p class="warn" id="loginMsg" role="alert"' + (msg ? '' : ' hidden') + '>' + esc(msg || '') + '</p>' +
      '<button class="btn primary" type="submit" id="loginBtn">Openen</button></form>';
    $('loginPw').focus();
    $('loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var pw = $('loginPw').value, btn = $('loginBtn'), m = $('loginMsg');
      btn.disabled = true; btn.textContent = 'Bezig…';
      S.sb.auth.signInWithPassword({ email: cfg.boardEmail, password: pw + (cfg.passwordSuffix || '') }).then(function (res) {
        if (res.error || !res.data || !res.data.session) {
          btn.disabled = false; btn.textContent = 'Openen'; m.hidden = false;
          m.textContent = res.error && /invalid/i.test(res.error.message || '') ? 'Wachtwoord klopt niet.' : 'Inloggen lukt niet: ' + ((res.error && res.error.message) || 'onbekende fout');
          $('loginPw').select(); return;
        }
        openBoard(res.data.session);
      });
    });
  }
  if (!cfg.boardEmail) openBoard(null);
  else S.sb.auth.getSession().then(function (res) {
    var session = res && res.data && res.data.session;
    if (session) openBoard(session); else showLogin();
  }, function () { showLogin(); });
})();
