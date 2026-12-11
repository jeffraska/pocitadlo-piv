// Počítadlo piv — Main screen, beer list, tabs.
// Plain script (not a module): shares globals with the other js/*.js files; load order is in index.html.

// ---------- Rendering ----------
function render() {
  $('startView').classList.toggle('hidden', state.active);
  $('mainView').classList.toggle('hidden', !state.active);
  $('tabs').classList.toggle('hidden', !state.active);
  document.body.classList.toggle('tabs-on', !!state.active);
  if (!state.active) { $('sessionInfo').textContent = ''; return; }

  const now = nowT();
  const ended = isEnded();
  const b = sorted();
  const n = b.length;
  const durs = b.map(x => x.e - x.s);
  const avg = n ? durs.reduce((a, c) => a + c, 0) / n : null;
  const start = sessionStart();
  const drinking = state.cur != null;

  $('endedCard').classList.toggle('hidden', !ended);
  $('endedBtns').classList.toggle('hidden', !ended);
  $('endRow').classList.toggle('hidden', ended);
  if (ended) {
    $('endedRange').textContent = `${clock(start)} – ${clock(state.end)}`;
    $('endedTotal').textContent = fmt(state.end - start);
  }

  // Breaks: gaps between a beer's end and the next beer's start
  const starts = b.map(x => x.s).concat(drinking ? [state.cur] : []).sort((x, y) => x - y);
  const gaps = [];
  b.forEach(x => { const nx = starts.find(s => s >= x.e); if (nx != null) gaps.push(nx - x.e); });

  $('sessionInfo').textContent = !start ? '' : ended ? `${clock(start)} – ${clock(state.end)}` : 'od ' + clock(start);
  $('count').textContent = n;
  {
    const nSm = b.filter(x => x.sm).length;
    $('countLbl').textContent = n ? `${pl(n, 'vypité pivo', 'vypitá piva', 'vypitých piv')} · ${dec(litres(b), 1)} l` +
      (nSm ? ` · z toho ${nSm} ${malych(nSm)}` : '') : 'vypitých piv';
  }
  $('avg').textContent = fmt(avg);
  const hours = start ? (now - start) / 3600000 : 0;
  $('bph').textContent = hours > 0 ? dec(n / hours, 2) : '0,00';
  $('total').textContent = start ? fmt(now - start) : '0:00';
  $('avgBreak').textContent = gaps.length ? fmt(gaps.reduce((a, c) => a + c, 0) / gaps.length) : '—';
  $('fastest').textContent = n ? fmt(Math.min(...durs)) : '—';
  $('slowest').textContent = n ? fmt(Math.max(...durs)) : '—';

  // Time with / without a beer in hand (includes waiting at the bar before the first one)
  const sessionMs = start ? now - start : 0;
  const withMs = durs.reduce((a, c) => a + c, 0) + (drinking ? now - state.cur : 0);
  const withoutMs = Math.max(0, sessionMs - withMs);
  const pct = v => sessionMs > 0 ? `(${Math.round(v / sessionMs * 100)}%)` : '';
  $('withBeer').textContent = fmt(withMs);
  $('noBeer').textContent = fmt(withoutMs);

  $('drinkingBox').classList.toggle('hidden', !drinking);
  $('idleBox').classList.toggle('hidden', drinking);
  $('drinkBtns').classList.toggle('hidden', !drinking || ended);
  $('idleBtns').classList.toggle('hidden', drinking || ended);
  $('curCard').classList.toggle('idle', !drinking);
  $('curCard').classList.toggle('hidden', ended);

  // ----- Gauges -----
  const MIN = 60000, roundUp = (v, step) => Math.ceil(v / step) * step;
  const durMax = Math.max(30 * MIN, roundUp(Math.max(0, ...durs) * 1.05, 10 * MIN));
  const brkMax = Math.max(30 * MIN, roundUp(Math.max(0, ...gaps) * 1.05, 10 * MIN));
  const bphV = hours > 0 ? n / hours : 0, bphMax = Math.max(4, Math.ceil(bphV));
  const sesMax = Math.max(4, Math.ceil(sessionMs / 3600000)) * 3600000;
  setGauge('avg', avg, durMax, 'z ' + minLbl(durMax));
  setGauge('fastest', n ? Math.min(...durs) : null, durMax, 'z ' + minLbl(durMax));
  setGauge('slowest', n ? Math.max(...durs) : null, durMax, 'z ' + minLbl(durMax));
  setGauge('avgBreak', gaps.length ? gaps.reduce((a, c) => a + c, 0) / gaps.length : null, brkMax, 'z ' + minLbl(brkMax));
  setGauge('bph', bphV, bphMax, 'z ' + bphMax + '/h');
  setGauge('total', sessionMs, sesMax, 'z ' + sesMax / 3600000 + ' h');
  setGauge('withBeer', withMs, sessionMs, 'podíl ze sezení');
  setGauge('noBeer', withoutMs, sessionMs, 'podíl ze sezení');

  // Ring around the big counter: progress of the current beer vs. your average
  const ring = $('ring'), RC = 2 * Math.PI * 82;
  let frac = 0, cap = '';
  if (drinking && avg) { frac = (now - state.cur) / avg; cap = `pivo #${n + 1}: ${Math.round(frac * 100)} % tvého průměru`; }
  else if (drinking) cap = `pivo #${n + 1} se pije`;
  else if (!ended) cap = n ? 'žádné pivo v ruce' : 'čekám na první pivo';
  ring.setAttribute('stroke', frac > 1 ? '#e5533d' : '#f5a623');
  ring.setAttribute('stroke-dasharray', `${Math.min(1, frac) * RC} ${RC}`);
  $('ringCap').textContent = cap;

  // ----- Pub rule gauge: hours × 2 + 1 = beers -----
  {
    const r = ruleCheck(n, sessionMs);
    const RR = 56, RC = 2 * Math.PI * RR, ARC = 0.75 * RC;               // 270° gauge
    const max = Math.max(r.target * 1.5, n * 1.1, 2);                     // target sits at 2/3 of the arc
    const fv = Math.min(1, n / max), ft = Math.min(1, r.target / max);
    const arc = $('ruleArc');
    arc.setAttribute('transform', 'rotate(135 70 70)');
    document.querySelector('#ruleCard .trk').setAttribute('transform', 'rotate(135 70 70)');
    document.querySelector('#ruleCard .trk').setAttribute('stroke-dasharray', `${ARC} ${RC}`);
    arc.setAttribute('stroke-dasharray', `${fv * ARC} ${RC}`);
    arc.setAttribute('stroke', RULE_COL[r.state]);
    // target tick across the ring
    const ang = (135 + ft * 270) * Math.PI / 180, ci = 70, r0 = RR - 11, r1 = RR + 11;
    const tk = $('ruleTick');
    tk.setAttribute('x1', ci + r0 * Math.cos(ang)); tk.setAttribute('y1', ci + r0 * Math.sin(ang));
    tk.setAttribute('x2', ci + r1 * Math.cos(ang)); tk.setAttribute('y2', ci + r1 * Math.sin(ang));
    $('ruleNum').textContent = n;
    $('ruleOf').textContent = `z ${dec(r.target)}`;
    $('ruleEq').textContent = `${hm(sessionMs)} × 2 + 1 = ${dec(r.target)} piva`;
    // Next beer due exactly by the rule: hours × 2 + 1 = n + 1  →  hours = n / 2.
    // (The ±0,5 tolerance only affects the colour, not this time.)
    const due = start != null ? start + n / 2 * 3600000 : null;
    $('ruleNext').textContent = ended ? `Měl jsi ${n} ${piv(n)}.`
      : due == null ? '' : due > now ? `Pivo #${n + 1} dopij do ${clock(due)}, ať držíš pravidlo.`
      : `Podle pravidla jsi měl pivo #${n + 1} dopít do ${clock(due)}.`;
    const st = $('ruleStatus');
    // After the session ends, show a final verdict instead of live advice
    const dd = +Math.abs(r.diff).toFixed(1), d1 = dec(dd);
    st.textContent = !ended ? r.text
      : r.state === 'match' ? '🏁 Výsledek: pravidlo platilo ✅'
      : r.state === 'behind' ? `🏁 Výsledek: chybělo ${d1} piva do pravidla`
      : `🏁 Výsledek: o ${d1} piva víc, než říká pravidlo`;
    st.style.color = RULE_COL[r.state];
  }

  // ----- Toilet counter -----
  const pees = (state.pees || []).slice().sort((a, c) => a - c), np = pees.length;
  $('peeCount').textContent = np;
  $('peeBtn').classList.toggle('hidden', ended);
  $('peeUndoBtn').disabled = np === 0;
  $('peeLast').textContent = np ? `naposledy před ${fmt(now - pees[np - 1])}` : '';
  const ps = [];
  if (np) {
    const beersBefore = b.filter(x => x.e <= pees[0]).length;
    ps.push(beersBefore ? `rozčůráno po pivu #${beersBefore}` : 'rozčůráno ještě před prvním pivem');
    if (np > 1) ps.push(`průměrně každých ${fmt((pees[np - 1] - pees[0]) / (np - 1))}`);
    if (n) ps.push(`${dec(n / np)} piva na návštěvu`);
  } else ps.push('Zatím žádná návštěva — ještě nerozčůráno 🦭');
  $('peeStats').textContent = ps.join(' · ');

  if (drinking) {
    const el = now - state.cur;
    $('curNo').textContent = n + 1;
    $('curSize').textContent = state.curSm ? 'malé pivo' : 'pivo';
    $('sizeBtn').textContent = state.curSm ? 'Je to velké' : 'Je to malé';
    $('curSince').textContent = clock(state.cur);
    $('curElapsed').textContent = fmt(el);
    const bar = $('bar');
    if (avg) {
      const left = avg - el;
      $('eta').textContent = left >= 0 ? fmt(left) : '+' + fmt(-left);
      $('etaLbl').textContent = left >= 0 ? 'odhad do dopití' : 'pomaleji než průměr';
      bar.classList.toggle('over', left < 0);
      bar.firstElementChild.style.width = Math.min(100, el / avg * 100) + '%';
    } else {
      $('eta').textContent = '—';
      $('etaLbl').textContent = 'nejdřív dopij jedno pivo';
      bar.classList.remove('over');
      bar.firstElementChild.style.width = '0%';
    }
  } else {
    const lastEnd = n ? Math.max(...b.map(x => x.e)) : null;
    if (lastEnd) {
      $('idleTitle').textContent = 'Žádné pivo v ruce 🫗';
      $('lastDone').textContent = 'poslední dopito ' + clock(lastEnd);
      $('breakLbl').textContent = 'pauza zatím';
      $('breakTime').textContent = fmt(now - lastEnd);
    } else {
      $('idleTitle').textContent = 'Čekám na první pivo ⏳';
      $('lastDone').textContent = start ? 'příchod ' + clock(start) : '';
      $('breakLbl').textContent = 'čekám zatím';
      $('breakTime').textContent = start ? fmt(now - start) : '—';
    }
  }

  $('undoBtn').disabled = n === 0 && !drinking;
}

function renderList() {
  const ul = $('list');
  const b = sorted();
  const start = sessionStart(), now = nowT(), ended = isEnded(), drinking = state.cur != null;
  if (!state.active || start == null) { ul.innerHTML = ''; return; }
  const rows = [];
  const gapRow = (from, to, label, open) => {
    if (to - from < 1000) return;
    rows.push(`<li class="brk">${label} ${fmt(to - from)}${open ? ' zatím' : ''} · ${clock(from)} → ${open ? 'teď' : clock(to)}</li>`);
  };
  // Wait before the first beer
  const firstS = b.length ? b[0].s : (drinking ? state.cur : null);
  if (firstS != null) gapRow(start, firstS, 'čekání na první pivo', false);
  else gapRow(start, now, 'čekání na první pivo', !ended);
  b.forEach((x, i) => {
    if (i > 0) gapRow(b[i - 1].e, x.s, 'pauza', false);
    rows.push(`
      <li>
        <span class="n">#${i + 1}</span>
        <span class="t">${fmt(x.e - x.s)}<small>${clock(x.s)} → ${clock(x.e)}${x.sm ? ' · malé 0,3 l' : ''}</small></span>
        <button class="edit" data-edit="${i}">Upravit</button>
        <button data-del="${i}">Smazat</button>
      </li>`);
  });
  const lastE = b.length ? b[b.length - 1].e : null;
  if (drinking) {
    // Break before the current beer, then the beer in hand
    if (lastE != null) gapRow(lastE, state.cur, 'pauza', false);
    rows.push(`<li><span class="n">#${b.length + 1}</span>
      <span class="t">${fmt(now - state.cur)} zatím<small>${clock(state.cur)} → teď · piju${state.curSm ? ' malé' : ''}</small></span></li>`);
  } else if (lastE != null) {
    // Current break (or the last one before the session ended)
    gapRow(lastE, now, ended ? 'pauza do konce' : 'pauza', !ended);
  }
  if (!rows.length) { ul.innerHTML = '<div class="empty">Zatím žádné pivo. Na zdraví! 🍻</div>'; return; }
  ul.innerHTML = rows.reverse().join('');   // newest first
}

// ---------- Tabs ----------
let tab = 'now';
function showTab(t, fromBack = false) {
  const prev = tab;
  tab = t;
  if (!fromBack && t !== prev) tabHistory(t);
  document.querySelectorAll('#mainView .pane').forEach(p => p.classList.toggle('hidden', p.dataset.pane !== t));
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  window.scrollTo({ top: 0 });
  if (t === 'stats') renderCharts();          // charts measure their width, so draw them once visible
  if (t === 'beers') renderList();
}
$('tabs').onclick = e => { const b = e.target.closest('button[data-tab]'); if (b) showTab(b.dataset.tab); };

function refresh() { save(); render(); renderList(); renderCharts(); renderHistory(); roomPush(); renderTable(); }
