// Počítadlo piv — History of past sessions.
// Plain script (not a module): shares globals with the other js/*.js files; load order is in index.html.

// ---------- History of past sessions ----------
// A finished session goes to the history when "Začít nové sezení" is tapped (or before an import replaces it).
const canArchive = () => state.active && isEnded() && state.beers.length > 0;
function archiveCurrent() {
  mergeArchive([{ start: sessionStart(), end: state.end, beers: sorted().map(x => ({ s: x.s, e: x.e })),
                  pees: (state.pees || []).slice().sort((a, c) => a - c) }]);
}
// The current session as a history-like record (used while it is ended but not archived yet)
const currentAsRecord = () => ({ start: sessionStart(), end: state.end, beers: sorted(), pees: state.pees || [], current: true });

// Stats of one finished session {start, end, beers, pees}
function sessSummary(x) {
  const b = [...x.beers].sort((a, c) => a.s - c.s), n = b.length, durs = b.map(v => v.e - v.s);
  const ms = Math.max(0, x.end - x.start), withMs = durs.reduce((a, c) => a + c, 0);
  const gaps = []; for (let i = 1; i < n; i++) gaps.push(b[i].s - b[i - 1].e);
  return {
    n, ms, withMs, withoutMs: Math.max(0, ms - withMs),
    avg: n ? withMs / n : null, fastest: n ? Math.min(...durs) : null, slowest: n ? Math.max(...durs) : null,
    bph: ms > 0 ? n / (ms / 3600000) : 0,
    avgBreak: gaps.length ? gaps.reduce((a, c) => a + c, 0) / gaps.length : null,
    waitFirst: n ? b[0].s - x.start : null,
    pees: (x.pees || []).length, rule: ruleCheck(n, ms),
  };
}
const dayLbl = (t, year) => new Date(t).toLocaleDateString('cs-CZ',
  { weekday: 'short', day: 'numeric', month: 'numeric', ...(year ? { year: 'numeric' } : {}) });
const monthLbl = t => new Date(t).toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric' });
const sezeni = n => 'sezení';                       // the same word for every count in Czech
const navstev = n => pl(n, 'návštěva', 'návštěvy', 'návštěv');
// Rule verdict as a small coloured badge: met (within 0,5 beer or ahead) / missed
function ruleBadge(r) {
  const ok = r.diff > -0.5;
  return `<span class="badge" style="background:${ok ? '#22361f' : '#3a2a0c'};color:${ok ? RULE_COL.match : RULE_COL.behind}">${ok ? '📐 ✓' : '📐 ✗'}</span>`;
}
const tile = (v, k, s = '') => `<div class="stat"><div class="v">${v}</div><div class="k">${k}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;

let histOpen = null;          // null = closed, -1 = list, index into the shown records = detail
function histRecords() {
  const recs = archive.map((x, i) => ({ ...x, idx: i }));
  if (canArchive()) recs.push(currentAsRecord());
  return recs.sort((a, c) => a.start - c.start);
}

function renderHistory() {
  if (histOpen == null) return;
  const recs = histRecords();
  if (histOpen >= 0 && !recs[histOpen]) histOpen = -1;
  $('histMain').classList.toggle('hidden', histOpen >= 0);
  $('histDetail').classList.toggle('hidden', histOpen < 0);
  if (histOpen >= 0) return renderHistDetail(recs[histOpen]);

  const S = recs.length, sum = recs.map(sessSummary);
  $('histChartBox').classList.toggle('hidden', !S);
  if (!S) {
    $('histCap').textContent = 'Zatím tu nic není. Až sezení ukončíš a klepneš na „Začít nové sezení“, uloží se sem.';
    $('histTiles').innerHTML = '';
    $('histList').innerHTML = state.active && !isEnded()
      ? '<div class="empty">Právě probíhající sezení se sem uloží, až ho ukončíš. 🍻</div>' : '';
    return;
  }
  const T = sum.reduce((a, s) => a + s.n, 0), totalMs = sum.reduce((a, s) => a + s.ms, 0);
  const withAll = sum.reduce((a, s) => a + s.withMs, 0), peesAll = sum.reduce((a, s) => a + s.pees, 0);
  const best = sum.reduce((bi, s, i) => s.n > sum[bi].n ? i : bi, 0);
  const fastI = sum.reduce((bi, s, i) => s.fastest < sum[bi].fastest ? i : bi, 0);
  // Fastest pace only counts sessions of at least 1 hour (a quick one beer would win otherwise)
  const paced = sum.map((s, i) => [s, i]).filter(([s]) => s.ms >= 3600000);
  const paceI = paced.length ? paced.reduce((bi, cur) => cur[0].bph > bi[0].bph ? cur : bi)[1] : null;
  const ruleOk = sum.filter(s => s.rule.diff > -0.5).length;
  const first = recs[0].start, thisYear = new Date().getFullYear();
  const yr = t => new Date(t).getFullYear() !== thisYear;
  $('histCap').textContent = `${S} ${sezeni(S)} od ${dayLbl(first, true)}` + (recs.some(r => r.current) ? ' · včetně právě ukončeného' : '') + '.';
  $('histTiles').innerHTML = [
    tile(`${T}`, `${piv(T)} celkem`, `${S} ${sezeni(S)}`),
    tile(dec(T / S), 'piv na sezení (průměr)'),
    tile(`${sum[best].n}`, `rekord piv za sezení`, dayLbl(recs[best].start, yr(recs[best].start))),
    tile(fmt(sum[fastI].fastest), 'nejrychlejší pivo', dayLbl(recs[fastI].start, yr(recs[fastI].start))),
    tile(T ? fmt(withAll / T) : '—', 'průměr na pivo'),
    tile(paceI == null ? '—' : dec(sum[paceI].bph, 2), 'nejlepší tempo (piv/h)', paceI == null ? 'sezení nad 1 h' : dayLbl(recs[paceI].start, yr(recs[paceI].start))),
    tile(hm(totalMs / S), 'průměrná doba sezení'),
    tile(hm(totalMs), 'celkem v hospodě'),
    tile(`${ruleOk}× z ${S}`, 'hospodské pravidlo splněno', `${Math.round(ruleOk / S * 100)} %`),
    tile(`${peesAll}`, `${navstev(peesAll)} záchodu`, peesAll ? `${dec(T / peesAll)} piva na návštěvu` : ''),
  ].join('');

  // Chart: beers per session (last 30)
  {
    const el = $('chHist'), W = chartWidth(el), H = 160, pL = 30, pR = 6, pT = 12, pB = 22;
    const show = recs.slice(-30), ss = sum.slice(-30), avgN = T / S;
    const max = Math.max(...ss.map(s => s.n), avgN, 1) * 1.15, base = H - pB, ph = base - pT;
    const y = v => base - v / max * ph, slot = (W - pL - pR) / show.length, bw = Math.max(4, Math.min(30, slot - 3));
    const step = [1, 2, 5, 10].find(m => max / m <= 5) || 20;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Piva za sezení">`;
    for (let v = step; v < max; v += step)
      s += `<line x1="${pL}" x2="${W - pR}" y1="${y(v)}" y2="${y(v)}" stroke="${C_GRID}"/><text x="${pL - 5}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
    s += `<line x1="${pL}" x2="${W - pR}" y1="${base}" y2="${base}" stroke="${C_NONE}"/>`;
    const every = Math.ceil(show.length / Math.floor((W - pL - pR) / 40));
    const off = recs.length - show.length;
    show.forEach((r, i) => {
      const cx = pL + slot * i + slot / 2, n = ss[i].n;
      const tip = `${dayLbl(r.start, yr(r.start))} · ${n} ${piv(n)} · ${hm(ss[i].ms)}`;
      s += `<path d="${barPath(cx - bw / 2, y(n), bw, base)}" fill="${ss[i].rule.diff > -0.5 ? C_BEER : C_NONE}"/>`;
      s += `<rect x="${pL + slot * i}" y="${pT}" width="${slot}" height="${ph}" fill="transparent" data-tip="${esc(tip)}" data-open="${off + i}"/>`;
      if (i % every === 0 || i === show.length - 1)
        s += `<text x="${cx}" y="${H - 6}" text-anchor="middle">${new Date(r.start).getDate()}. ${new Date(r.start).getMonth() + 1}.</text>`;
    });
    s += `<line x1="${pL}" x2="${W - pR}" y1="${y(avgN)}" y2="${y(avgN)}" stroke="var(--foam)" stroke-width="1.5" stroke-dasharray="5 4" style="pointer-events:none"/>`;
    s += `<text x="${W - pR}" y="${y(avgN) - 5}" text-anchor="end" style="fill:var(--foam);pointer-events:none">průměr ${dec(avgN)}</text>`;
    el.innerHTML = s + '</svg>' +
      `<div class="legend"><span><i style="background:${C_BEER}"></i>pravidlo splněno</span><span><i style="background:${C_NONE}"></i>nesplněno</span></div>`;
  }

  // List: newest first, grouped by month
  const rows = [];
  let mon = null;
  recs.map((r, i) => [r, sum[i], i]).reverse().forEach(([r, s, i]) => {
    const m = monthLbl(r.start);
    if (m !== mon) {
      mon = m;
      const inMon = recs.map((x, j) => [x, sum[j]]).filter(([x]) => monthLbl(x.start) === m);
      const mb = inMon.reduce((a, [, y]) => a + y.n, 0);
      rows.push(`<li class="mon"><span>${m}</span><span>${inMon.length} ${sezeni(inMon.length)} · ${mb} ${piv(mb)}</span></li>`);
    }
    rows.push(`<li class="hl" data-open="${i}">
      <span class="n">${s.n}</span>
      <span class="t">${dayLbl(r.start, yr(r.start))}${r.current ? ' <span class="badge" style="background:#2f2a12;color:var(--amber2)">aktuální</span>' : ''}${ruleBadge(s.rule)}
        <small>${clock(r.start)} – ${clock(r.end)} · ${hm(s.ms)} · ${dec(s.bph, 2)} piv/h${s.avg ? ' · ⌀ ' + fmt(s.avg) : ''}</small></span>
      <span class="go">›</span></li>`);
  });
  if (state.active && !isEnded()) rows.unshift('<div class="empty" style="padding:6px">Probíhající sezení se sem uloží, až ho ukončíš a začneš nové.</div>');
  $('histList').innerHTML = rows.join('');
}

function renderHistDetail(r) {
  const s = sessSummary(r), b = [...r.beers].sort((a, c) => a.s - c.s);
  $('hdTitle').textContent = `${new Date(r.start).toLocaleDateString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`;
  $('hdRange').textContent = `${clock(r.start)} – ${clock(r.end)} · ${hm(s.ms)}` + (r.current ? ' · aktuální sezení (ještě neuložené)' : '');
  const rr = s.rule, rd = dec(Math.abs(rr.diff));
  $('hdTiles').innerHTML = [
    tile(`${s.n}`, `${piv(s.n)} vypito`),
    tile(dec(s.bph, 2), 'piv za hodinu'),
    tile(fmt(s.avg), 'průměr na pivo'),
    tile(fmt(s.avgBreak), 'průměrná pauza'),
    tile(fmt(s.fastest), 'nejrychlejší pivo'),
    tile(fmt(s.slowest), 'nejpomalejší pivo'),
    tile(fmt(s.withMs), 'čas s pivem', s.ms ? Math.round(s.withMs / s.ms * 100) + ' %' : ''),
    tile(fmt(s.withoutMs), 'čas bez piva', s.ms ? Math.round(s.withoutMs / s.ms * 100) + ' %' : ''),
    tile(`${s.pees}`, `${navstev(s.pees)} záchodu`),
    tile(rr.state === 'match' ? '✅' : rr.state === 'behind' ? `−${rd}` : `+${rd}`, 'hospodské pravidlo', `cíl ${dec(rr.target)} piva`),
  ].join('');

  // Timeline (same look as "Průběh sezení")
  {
    const el = $('hdTimeline'), W = chartWidth(el), H = 64, pL = 4, pR = 4, top = 14, bh = 26;
    const t0 = r.start, t1 = Math.max(r.end, t0 + 60000), x = t => pL + (t - t0) / (t1 - t0) * (W - pL - pR);
    let sv = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Průběh sezení">`;
    sv += `<rect x="${pL + 1}" y="${top}" width="${W - pL - pR - 2}" height="${bh}" rx="4" fill="${C_NONE}" data-tip="Bez piva"/>`;
    b.forEach((v, i) => {
      const x0 = x(v.s), w = Math.max(2, x(v.e) - x0 - 2);
      sv += `<rect x="${x0 + 1}" y="${top}" width="${w}" height="${bh}" rx="4" fill="${C_BEER}" data-tip="${esc(`Pivo #${i + 1} · ${fmt(v.e - v.s)} · ${clock(v.s)}–${clock(v.e)}`)}"/>`;
      if (w >= 16) sv += `<text x="${x0 + 1 + w / 2}" y="${top + bh / 2 + 4}" text-anchor="middle" style="fill:#2a1800;font-weight:700;pointer-events:none">${i + 1}</text>`;
    });
    timeTicks(t0, t1).forEach(t => { const tx = x(t); if (tx > 40 && tx < W - 40) sv += `<text x="${tx}" y="${H - 6}" text-anchor="middle">${toHM(t)}</text>`; });
    (r.pees || []).filter(p => p >= t0 && p <= t1).forEach(p =>
      sv += `<circle cx="${x(p)}" cy="${top - 1}" r="5" fill="#7cc4e8" stroke="${C_SURF}" stroke-width="2" data-tip="${esc('Záchod · ' + clock(p))}"/>`);
    sv += `<text x="${pL}" y="${H - 6}">${toHM(t0)}</text><text x="${W - pR}" y="${H - 6}" text-anchor="end">${toHM(t1)}</text></svg>`;
    el.innerHTML = sv;
  }

  $('hdList').innerHTML = b.map((v, i) => `<li><span class="n">#${i + 1}</span>
    <span class="t">${fmt(v.e - v.s)}<small>${clock(v.s)} → ${clock(v.e)}${i ? ' · pauza před ' + fmt(v.s - b[i - 1].e) : ''}</small></span></li>`).reverse().join('');
  $('hdDel').classList.toggle('hidden', !!r.current);
}

function openHistory(view = -1) {
  histOpen = view;
  $('tip').classList.add('hidden');
  $('histModal').classList.remove('hidden');
  renderHistory();
  $('histModal').querySelector('.sheet').scrollTop = 0;
}
function closeHistory() { histOpen = null; $('histModal').classList.add('hidden'); }
document.querySelectorAll('.hist-open').forEach(b => b.onclick = () => openHistory());
$('histClose').onclick = closeHistory;
$('histModal').onclick = e => {
  if (e.target.id === 'histModal') return closeHistory();
  const row = e.target.closest('li[data-open]');
  if (row) openHistory(Number(row.dataset.open));
};
// Chart bars: first tap shows the tooltip, the list row opens the detail
['chHist', 'hdTimeline'].forEach(id => {
  $(id).addEventListener('pointerdown', tipFromEvent);
  $(id).addEventListener('pointermove', tipFromEvent);
});
$('chHist').addEventListener('click', e => {
  const m = e.target.closest('[data-open]');
  if (m) setTimeout(() => openHistory(Number(m.dataset.open)), 350);
});
$('histBack').onclick = () => openHistory(-1);
$('hdDel').onclick = e => tapTwice(e.currentTarget, 'Jistě? Klepni znovu', () => {
  const r = histRecords()[histOpen];
  if (!r || r.current) return;
  act(`Sezení z ${dayLbl(r.start)} smazáno z historie`, () => { archive.splice(r.idx, 1); });
  openHistory(-1);
});
