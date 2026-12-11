// Počítadlo piv — Hand-drawn SVG charts.
// Plain script (not a module): shares globals with the other js/*.js files; load order is in index.html.

// ---------- Charts (plain SVG, no internet needed) ----------
const C_BEER = '#f5a623', C_NONE = '#857049', C_GRID = '#3d2c12', C_SURF = '#2a1e0c';
const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const minLbl = ms => { const m = ms / 60000; return m >= 60 ? dec(m / 60, m % 60 ? 1 : 0) + ' h' : Math.round(m) + ' min'; };

// Nice clock-time ticks between t0 and t1 (~4 ticks)
function timeTicks(t0, t1) {
  const span = (t1 - t0) / 60000;
  const steps = [5, 10, 15, 30, 60, 120, 180, 240];
  const step = (steps.find(s => span / s <= 4) || 360) * 60000;
  // align ticks to the local clock (e.g. 20:00, 20:30)
  const off = new Date(t0).getTimezoneOffset() * 60000;
  let t = Math.ceil((t0 - off) / step) * step + off;
  const out = [];
  for (; t <= t1; t += step) out.push(t);
  return out;
}

// Rounded-top bar anchored to baseline (4px radius on the data end only)
function barPath(x, y, w, base) {
  const r = Math.min(4, w / 2, (base - y));
  if (base - y < 1) return '';
  return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${base}Z`;
}

function chartWidth(el) { return Math.max(280, Math.round(el.clientWidth || 340)); }

function renderCharts() {
  if (!state.active) return;
  const now = nowT(), start = sessionStart(), ended = isEnded();
  if (start == null) return;
  const b = sorted(), n = b.length, drinking = state.cur != null;
  const intervals = b.map((x, i) => ({ s: x.s, e: x.e, no: i + 1, done: true }));
  if (drinking) intervals.push({ s: state.cur, e: now, no: n + 1, done: false });
  const t1 = Math.max(now, start + 60000);

  // --- 1. Timeline ---
  {
    const el = $('chTimeline'), W = chartWidth(el), H = 64, pl = 4, pr = 4, top = 14, bh = 26;
    const x = t => pl + (t - start) / (t1 - start) * (W - pl - pr);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Průběh sezení">`;
    // Gaps (no beer) — draw each gap as its own block so it can show a tooltip
    const segs = [];
    let cursor = start;
    intervals.forEach(iv => { if (iv.s > cursor) segs.push({ s: cursor, e: iv.s, gap: true }); segs.push(iv); cursor = Math.max(cursor, iv.e); });
    if (cursor < t1 && !drinking) segs.push({ s: cursor, e: t1, gap: true, open: !ended });
    segs.forEach(g => {
      const x0 = x(g.s), x1 = x(g.e), w = Math.max(2, x1 - x0 - 2);
      const tip = g.gap
        ? `${g.s === start && !b.some(v => v.e <= g.s) ? 'Čekání na první pivo' : 'Bez piva'} · ${fmt(g.e - g.s)}${g.open ? ' (zatím)' : ''}`
        : `Pivo #${g.no} · ${fmt(g.e - g.s)}${g.done ? '' : ' (právě piju)'}`;
      s += `<rect x="${x0 + 1}" y="${top}" width="${w}" height="${bh}" rx="4" fill="${g.gap ? C_NONE : C_BEER}"
              ${!g.gap && !g.done ? 'fill-opacity=".6"' : ''} data-tip="${esc(tip + ' · ' + clock(g.s) + '–' + ((g.gap ? g.open : !g.done) ? 'teď' : clock(g.e)))}"/>`;
      if (!g.gap && w >= 16) s += `<text x="${x0 + 1 + w / 2}" y="${top + bh / 2 + 4}" text-anchor="middle" style="fill:#2a1800;font-weight:700;pointer-events:none">${g.no}</text>`;
    });
    timeTicks(start, t1).forEach(t => {
      const tx = x(t); if (tx < 14 || tx > W - 14) return;
      s += `<line x1="${tx}" x2="${tx}" y1="${top + bh + 2}" y2="${top + bh + 6}" stroke="${C_GRID}"/>
            <text x="${tx}" y="${H - 6}" text-anchor="middle">${toHM(t)}</text>`;
    });
    // Toilet visits: small dots on the top edge of the bar
    (state.pees || []).filter(p => p >= start && p <= t1).forEach((p, i, arr) => {
      s += `<circle cx="${x(p)}" cy="${top - 1}" r="5" fill="#7cc4e8" stroke="${C_SURF}" stroke-width="2"
              data-tip="${esc('Záchod · ' + clock(p))}"/>`;
    });
    s += `<text x="${pl}" y="10">${toHM(start)}</text><text x="${W - pr}" y="10" text-anchor="end">${ended ? 'konec ' + toHM(state.end) : 'teď'}</text></svg>`;
    el.innerHTML = s;
  }

  // --- Sober estimate ---
  renderSober();

  // --- 2. Time per beer ---
  {
    const el = $('chDur'), W = chartWidth(el), H = 170, pl = 46, pr = 6, pt = 14, pb = 22;
    if (!intervals.length) { el.innerHTML = '<div class="empty">Zatím žádné pivo.</div>'; }
    else {
      const durs = intervals.map(iv => iv.e - iv.s);
      const done = durs.slice(0, n);
      const avg = n ? done.reduce((a, c) => a + c, 0) / n : null;
      const max = Math.max(...durs, avg || 0, 60000) * 1.12;
      const base = H - pb, ph = base - pt;
      const y = v => base - v / max * ph;
      const slot = (W - pl - pr) / intervals.length, bw = Math.max(4, Math.min(32, slot - 2));
      let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Minuty na pivo">`;
      // gridlines
      const stepMin = [1, 2, 5, 10, 15, 20, 30, 60].find(m => max / 60000 / m <= 4) || 120;
      for (let v = stepMin * 60000; v < max; v += stepMin * 60000)
        s += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" stroke="${C_GRID}"/><text x="${pl - 5}" y="${y(v) + 4}" text-anchor="end">${minLbl(v)}</text>`;
      s += `<line x1="${pl}" x2="${W - pr}" y1="${base}" y2="${base}" stroke="${C_NONE}"/>`;
      const every = Math.ceil(intervals.length / Math.floor((W - pl - pr) / 22));
      intervals.forEach((iv, i) => {
        const cx = pl + slot * i + slot / 2, d = durs[i];
        const tip = `Pivo #${iv.no} · ${fmt(d)}${iv.done ? '' : ' zatím'} · ${clock(iv.s)}–${iv.done ? clock(iv.e) : 'teď'}`;
        s += `<path d="${barPath(cx - bw / 2, y(d), bw, base)}" fill="${C_BEER}" ${iv.done ? '' : 'fill-opacity=".6"'}/>`;
        s += `<rect x="${pl + slot * i}" y="${pt}" width="${slot}" height="${ph}" fill="transparent" data-tip="${esc(tip)}"/>`;
        if (i % every === 0 || i === intervals.length - 1) s += `<text x="${cx}" y="${H - 6}" text-anchor="middle">${iv.done ? '#' + iv.no : 'teď'}</text>`;
      });
      if (avg) {
        s += `<line x1="${pl}" x2="${W - pr}" y1="${y(avg)}" y2="${y(avg)}" stroke="var(--foam)" stroke-width="1.5" stroke-dasharray="5 4" style="pointer-events:none"/>`;
        s += `<text x="${W - pr}" y="${y(avg) - 5}" text-anchor="end" style="fill:var(--foam);pointer-events:none">průměr ${fmt(avg)}</text>`;
      }
      el.innerHTML = s + '</svg>';
    }
  }

}

// "Kdy vystřízlivím" chart: estimated ‰ over time, past solid, future dashed
// Clock time plus the weekday when it isn't today (e.g. "01:55 (ne)")
const clockD = t => clock(t) + (new Date(t).toDateString() !== new Date().toDateString()
  ? ' (' + new Date(t).toLocaleDateString('cs-CZ', { weekday: 'short' }) + ')' : '');
function renderSober() {
  const el = $('chSober'), cap = $('soberCap');
  const slow = bacModel(0.10), fast = bacModel(0.15);
  if (!slow) { el.innerHTML = '<div class="empty">Zatím žádné pivo — jsi střízlivý jak sklo. 🧊</div>';
    cap.textContent = settings.set ? '' : `Počítám s ${settings.kg} kg, ${settings.sex === 'f' ? 'žena' : 'muž'} — uprav v nastavení.`; return; }
  const realNow = Date.now();
  const left = slow.sober ? slow.sober - realNow : null;
  const who = `${settings.kg} kg, ${settings.sex === 'f' ? 'žena' : 'muž'}, ${settings.deg}°`;
  cap.textContent = slow.nowBac <= 0 && slow.sober && slow.sober <= realNow
    ? `Podle odhadu už máš 0 ‰ (od ${clock(slow.sober)}). (${who})`
    : `Teď cca ${dec(slow.nowBac, 2)} ‰ · vrchol ${dec(slow.peak, 2)} ‰ v ${clock(slow.peakT)} · ` +
      `střízlivý nejdřív ${fast.sober ? clockD(fast.sober) : '—'}, spíš až ${slow.sober ? clockD(slow.sober) : '—'}` +
      (left > 0 ? ` (za ${hm(left)})` : '') + `. (${who})`;

  const W = chartWidth(el), H = 180, pl = 40, pr = 10, pt = 16, pb = 24;
  const t0 = slow.t0, t1 = Math.max(slow.sober || realNow, realNow, t0 + 3600000);
  const ymax = Math.max(0.5, Math.ceil(slow.peak * 1.15 * 10) / 10);
  const x = t => pl + (t - t0) / (t1 - t0) * (W - pl - pr), y = v => H - pb - v / ymax * (H - pt - pb);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Odhad promile v čase">`;
  const ystep = ymax <= 1 ? 0.2 : ymax <= 2 ? 0.5 : 1;
  for (let v = ystep; v < ymax + 1e-9; v += ystep)
    s += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" stroke="${C_GRID}"/><text x="${pl - 6}" y="${y(v) + 4}" text-anchor="end">${dec(v, 1)} ‰</text>`;
  s += `<line x1="${pl}" x2="${W - pr}" y1="${y(0)}" y2="${y(0)}" stroke="${C_NONE}"/>`;
  timeTicks(t0, t1).forEach(t => { const tx = x(t); if (tx > pl + 14 && tx < W - 18) s += `<text x="${tx}" y="${H - 6}" text-anchor="middle">${toHM(t)}</text>`; });
  // fast-elimination line (faint) and the conservative line (main)
  const path = pts => pts.map(([t, v], i) => (i ? 'L' : 'M') + x(Math.min(t, t1)).toFixed(1) + ',' + y(v).toFixed(1)).join('');
  s += `<path d="${path(fast.pts)}" fill="none" stroke="${C_BEER}" stroke-width="1.5" opacity=".35"/>`;
  const past = slow.pts.filter(p => p[0] <= realNow), fut = slow.pts.filter(p => p[0] >= realNow);
  if (past.length > 1) s += `<path d="${path(past)}" fill="none" stroke="${C_BEER}" stroke-width="2.5" stroke-linejoin="round"/>`;
  if (fut.length > 1) s += `<path d="${path(fut)}" fill="none" stroke="${C_BEER}" stroke-width="2.5" stroke-dasharray="6 5"/>`;
  // now marker
  const nx = x(Math.min(realNow, t1));
  s += `<line x1="${nx}" x2="${nx}" y1="${pt}" y2="${H - pb}" stroke="var(--foam)" stroke-width="1" opacity=".6"/>`;
  s += `<circle cx="${nx}" cy="${y(slow.nowBac)}" r="5" fill="${C_BEER}" stroke="${C_SURF}" stroke-width="2"/>`;
  s += `<text x="${Math.min(nx + 6, W - 70)}" y="${pt + 2}" style="fill:var(--foam)">teď ${dec(slow.nowBac, 2)} ‰</text>`;
  // sober point
  if (slow.sober && slow.sober > realNow) {
    const sx = x(slow.sober);
    s += `<circle cx="${sx}" cy="${y(0)}" r="5" fill="#6cc070" stroke="${C_SURF}" stroke-width="2"/>`;
    s += `<text x="${sx - 4}" y="${y(0) - 9}" text-anchor="end" style="fill:#6cc070;font-weight:700">0 ‰ ~${clockD(slow.sober)}</text>`;
  }
  el.innerHTML = s + '</svg>';
}

// Shared tooltip for [data-tip] marks
let tipTimer;
function showTip(text, cx, cy) {
  const t = $('tip');
  t.textContent = text;
  t.classList.remove('hidden');
  const w = t.offsetWidth;
  t.style.left = Math.min(window.innerWidth - w / 2 - 6, Math.max(w / 2 + 6, cx)) + 'px';
  t.style.top = Math.max(t.offsetHeight + 6, cy) + 'px';
  hideTipSoon(2500);
}
function hideTipSoon(ms = 1200) { clearTimeout(tipTimer); tipTimer = setTimeout(() => $('tip').classList.add('hidden'), ms); }
function tipFromEvent(ev) {
  const m = ev.target.closest && ev.target.closest('[data-tip]');
  if (!m) return;
  const r = m.getBoundingClientRect();
  showTip(m.getAttribute('data-tip'), r.left + r.width / 2, r.top - 6);
}
['chTimeline', 'chDur'].forEach(id => {
  $(id).addEventListener('pointerdown', tipFromEvent);
  $(id).addEventListener('pointermove', tipFromEvent);
});
let lastW = 0;
window.addEventListener('resize', () => { if (window.innerWidth !== lastW) { lastW = window.innerWidth; renderCharts(); } });
