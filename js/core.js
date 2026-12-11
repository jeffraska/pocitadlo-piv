// Počítadlo piv — Data, helpers, gauges, pub rule, settings, alcohol estimate.
// Plain script (not a module): shares globals with the other js/*.js files; load order is in index.html.

/*
  State:
    beers: [{ s: startMs, e: endMs }]   finished beers
    cur:   startMs | null               beer in hand (null = on a break)
    active: true once a session has started
    start: arrival time (session start) – may be before the first beer
*/
const KEY = 'beerCounter.v2';
let state = load();
// Sessions saved by older versions have no arrival time: use the first beer's start,
// so the "before you arrived" check protects them too.
if (state.active && state.start == null) {
  const st0 = state.beers.map(x => x.s).concat(state.cur != null ? [state.cur] : []);
  if (st0.length) state.start = Math.min(...st0);
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && Array.isArray(s.beers)) return s;
  } catch (e) {}
  // Migrate from v1 (list of finish times, always drinking)
  try {
    const o = JSON.parse(localStorage.getItem('beerCounter.v1'));
    if (o && o.start != null && Array.isArray(o.beers)) {
      const ends = [...o.beers].sort((a, b) => a - b);
      return { active: true, cur: ends.length ? ends[ends.length - 1] : o.start,
               beers: ends.map((e, i) => ({ s: i ? ends[i - 1] : o.start, e })) };
    }
  } catch (e) {}
  return { active: false, cur: null, beers: [] };
}
// Finished sessions: [{ start, end, beers: [{s, e}], pees: [ms] }], oldest first
const HKEY = 'beerCounter.history';
let archive = loadArchive();
function loadArchive() {
  try { const a = JSON.parse(localStorage.getItem(HKEY)); if (Array.isArray(a)) return a; } catch (e) {}
  return [];
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  try { localStorage.setItem(HKEY, JSON.stringify(archive)); } catch (e) {}
}

const $ = id => document.getElementById(id);
const sorted = () => [...state.beers].sort((a, b) => a.s - b.s);
// Undo snapshots cover the current session and the history
const snapshot = () => JSON.parse(JSON.stringify({ state, archive }));

function fmt(ms) {
  if (ms == null || !isFinite(ms)) return '—';
  ms = Math.max(0, ms);
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}
const pad = n => String(n).padStart(2, '0');
const clock = t => new Date(t).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
// Czech plurals: 1 pivo, 2–4 piva, 5+ piv (decimals use the 2–4 form: 1,5 piva)
const pl = (n, one, few, many) => { const a = Math.abs(n); return !Number.isInteger(a) ? few : a === 1 ? one : a >= 2 && a <= 4 ? few : many; };
const piv = n => pl(n, 'pivo', 'piva', 'piv');
const dec = (x, d = 1) => x.toFixed(d).replace('.', ',');
const toHM = t => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
// "HH:MM" -> most recent timestamp with that clock time that isn't later than `ref` (default now).
// So 23:40 typed at 00:30 means last night.
function fromHM(hm, ref = Date.now()) {
  if (!/^\d{1,2}:\d{2}/.test(hm || '')) return null;
  const [h, m] = hm.split(':').map(Number);
  // Pick the day so the time falls in a window around `ref`: up to 18 h before it or 6 h after it.
  // A time a bit later than now stays TODAY (and is then reported as "in the future")
  // instead of silently jumping back to yesterday. 23:40 typed at 00:30 still means last night.
  const d = new Date(ref); d.setHours(h, m, 0, 0);
  if (d.getTime() > ref + 6 * 3600000) d.setDate(d.getDate() - 1);
  else if (d.getTime() <= ref - 18 * 3600000) d.setDate(d.getDate() + 1);
  return d.getTime();
}

// Earliest beer start (finished or current), or null
function firstBeerStart() {
  const cands = state.beers.map(x => x.s);
  if (state.cur != null) cands.push(state.cur);
  return cands.length ? Math.min(...cands) : null;
}
function sessionStart() {
  const f = firstBeerStart();
  if (state.start == null) return f;            // older saved sessions
  return f == null ? state.start : Math.min(state.start, f);
}
// "Now" for stats: frozen at the end time once the session is stopped
const isEnded = () => state.end != null;
const nowT = () => isEnded() ? state.end : Date.now();

// ---------- Gauges (270° arcs) ----------
const G_R = 20, G_C = 2 * Math.PI * G_R, G_ARC = 0.75 * G_C;
document.querySelectorAll('.stat[data-g]').forEach(tile => {
  const id = tile.dataset.g, color = tile.dataset.c || '#f5a623';
  const center = tile.dataset.pct ? `<text class="pct" x="25" y="25" id="gt_${id}">0%</text>`
                                  : `<text x="25" y="26">${tile.dataset.i || ''}</text>`;
  const txt = document.createElement('div');
  txt.className = 'txt';
  while (tile.firstChild) txt.appendChild(tile.firstChild);
  txt.insertAdjacentHTML('beforeend', `<div class="s" id="gs_${id}"></div>`);
  tile.innerHTML = `<svg class="gauge" viewBox="0 0 50 50" aria-hidden="true">
      <circle class="trk" cx="25" cy="25" r="${G_R}" stroke-dasharray="${G_ARC} ${G_C}" transform="rotate(135 25 25)"/>
      <circle cx="25" cy="25" r="${G_R}" id="g_${id}" stroke="${color}" stroke-dasharray="0 ${G_C}" transform="rotate(135 25 25)"/>
      ${center}</svg>`;
  tile.appendChild(txt);
});
function setGauge(id, value, max, scaleText) {
  const f = value == null || !(max > 0) ? 0 : Math.max(0, Math.min(1, value / max));
  $('g_' + id).setAttribute('stroke-dasharray', `${f * G_ARC} ${G_C}`);
  const pt = $('gt_' + id);
  if (pt) pt.textContent = max > 0 ? Math.round(f * 100) + '%' : '–';
  else $('gs_' + id).textContent = scaleText || '';
}

// ---------- Pub rule: hours in pub × 2 + 1 = beers ----------
// Target grows continuously with time in the pub. Within ±0.5 beer of the target counts as "on track".
const hm = ms => { const m = Math.round(Math.max(0, ms) / 60000); return Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min'; };
const RULE_COL = { match: '#6cc070', behind: '#f5a623', ahead: '#7cc4e8' };
function ruleCheck(n, sessionMs) {
  const hours = sessionMs / 3600000, target = hours * 2 + 1, diff = n - target;
  const t1 = target.toFixed(1), d1 = Math.abs(diff).toFixed(1);
  const dd = Math.abs(diff), dc = dec(dd);
  if (dd < 0.5) return { hours, target, diff, state: 'match', text: '✅ Pravidlo platí — přesně v tempu!' };
  if (diff < 0) return { hours, target, diff, state: 'behind', text: `🐢 Zaostáváš o ${dc} piva — pij!` };
  return { hours, target, diff, state: 'ahead', text: `🚀 Předbíháš o ${dc} piva — trochu zpomal.` };
}

// ---------- Settings (weight, sex, beer) ----------
const SKEY = 'beerCounter.settings';
let settings = { kg: 80, sex: 'm', deg: 12, set: false };
try { Object.assign(settings, JSON.parse(localStorage.getItem(SKEY)) || {}); } catch (e) {}
const ABV = { 10: 0.04, 11: 0.045, 12: 0.05, 14: 0.06 };
const gramsPerBeer = () => 500 * (ABV[settings.deg] || 0.05) * 0.789;   // grams of alcohol in 0,5 l
// Beer size: big = 0,5 l (default), small = 0,3 l (beer.sm / state.curSm). Counts and pace count pieces;
// litres and the alcohol estimate use the real volume.
const vol = x => x && x.sm ? 0.3 : 0.5;
const litres = list => list.reduce((a, x) => a + vol(x), 0);
const malych = n => pl(n, 'malé', 'malá', 'malých');
const withSize = (o, sm) => sm ? { ...o, sm: true } : o;
const lastSm = () => { const b = sorted(); return !!(b.length && b[b.length - 1].sm); };
const sizeBox = sm => `<label class="check"><input type="checkbox" id="smallChk"${sm ? ' checked' : ''}> Malé pivo (0,3 l)</label>`;

// ---------- Blood alcohol estimate (Widmark) ----------
// Each beer's alcohol enters evenly while it is being drunk; the beer in hand counts as a whole
// beer finished at your average pace. Elimination: 0,15 ‰/h typical, 0,10 ‰/h slow (conservative).
function bacModel(rate) {
  const W = settings.kg, r = settings.sex === 'f' ? 0.55 : 0.68, g = gramsPerBeer();
  const per = g / (W * r);                               // ‰ added by one beer
  const realNow = Date.now(), b = sorted();
  const avg = b.length ? b.reduce((a, x) => a + x.e - x.s, 0) / b.length : 20 * 60000;
  const ivs = b.map(x => [x.s, x.e, vol(x) / 0.5]);
  if (state.cur != null && !isEnded()) ivs.push([state.cur, Math.max(realNow, state.cur + avg), state.curSm ? 0.6 : 1]);
  if (!ivs.length) return null;
  const t0 = Math.min(...ivs.map(v => v[0])), step = 60000;
  let bac = 0, peak = 0, peakT = t0, sober = null, nowBac = 0;
  const pts = [], lastIntake = Math.max(...ivs.map(v => v[1]));
  let i = 0;
  for (let t = t0; t < t0 + 48 * 3600000; t += step, i++) {
    for (const [a, e, f] of ivs) if (t >= a && t < e) bac += f * per * step / Math.max(step, e - a);
    bac = Math.max(0, bac - rate * step / 3600000);
    if (bac > peak) { peak = bac; peakT = t; }
    if (t <= realNow) nowBac = bac;
    if (i % 3 === 0) pts.push([t, bac]);                    // a point every 3 minutes is plenty
    if (bac === 0 && t > lastIntake) { pts.push([t, 0]); sober = t; break; }
  }
  // make sure the curve passes exactly through "now"
  pts.push([realNow, nowBac]); pts.sort((a, c) => a[0] - c[0]);
  return { pts, peak, peakT, sober, nowBac, t0 };
}
