// Počítadlo piv — Share text and picture, saving files, settings sheet.
// Plain script (not a module): shares globals with the other js/*.js files; load order is in index.html.

// ---------- Share with wife ----------
function sessionStats() {
  const now = nowT(), start = sessionStart(), b = sorted(), n = b.length, drinking = state.cur != null;
  const durs = b.map(x => x.e - x.s);
  const sessionMs = start != null ? now - start : 0;
  const withMs = durs.reduce((a, c) => a + c, 0) + (drinking ? now - state.cur : 0);
  return {
    now, start, n, drinking, ended: isEnded(), sessionMs, withMs,
    withoutMs: Math.max(0, sessionMs - withMs),
    avg: n ? durs.reduce((a, c) => a + c, 0) / n : null,
    fastest: n ? Math.min(...durs) : null, slowest: n ? Math.max(...durs) : null,
    bph: sessionMs > 0 ? n / (sessionMs / 3600000) : 0,
    pees: (state.pees || []).length,
    curEl: drinking ? now - state.cur : null,
    ...extraStats(b, start, now, drinking),
  };
}
// Breaks, waiting time and toilet details
function extraStats(b, start, now, drinking) {
  const gaps = [];
  for (let i = 1; i < b.length; i++) gaps.push(b[i].s - b[i - 1].e);
  if (drinking && b.length) gaps.push(state.cur - b[b.length - 1].e);
  const firstS = b.length ? b[0].s : (drinking ? state.cur : null);
  const pees = (state.pees || []).slice().sort((a, c) => a - c);
  const sealAfter = pees.length ? b.filter(x => x.e <= pees[0]).length : null;
  return {
    avgBreak: gaps.length ? gaps.reduce((a, c) => a + c, 0) / gaps.length : null,
    longestBreak: gaps.length ? Math.max(...gaps) : null,
    waitFirst: start == null ? null : (firstS != null ? firstS - start : now - start),
    gotFirst: firstS != null,
    sealAfter,
    peeEvery: pees.length > 1 ? (pees[pees.length - 1] - pees[0]) / (pees.length - 1) : null,
  };
}
function shareSummary() {
  const s = sessionStats();
  const day = new Date(s.start || Date.now()).toLocaleDateString('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric' });
  const L = [`🍺 Pivní zpráva — ${day}`];
  L.push(s.ended ? `🕒 ${clock(s.start)} – ${clock(state.end)} (${fmt(s.sessionMs)})`
                 : `🕒 Od ${clock(s.start)} (${fmt(s.sessionMs)}) — pořád v hospodě`);
  {
    const b = sorted(), nSm = b.filter(x => x.sm).length;
    L.push(`🍺 Vypito: ${s.n} ${piv(s.n)}${nSm ? ` (z toho ${nSm} ${malych(nSm)})` : ''}${s.n ? ` · ${dec(litres(b), 1)} l` : ''}${s.drinking ? ' (+1 v ruce)' : ''}`);
  }
  if (s.n) {
    L.push(`⏱ Průměr na pivo: ${fmt(s.avg)}`);
    L.push(`🐇 Nejrychlejší: ${fmt(s.fastest)} · 🐢 Nejpomalejší: ${fmt(s.slowest)}`);
  }
  L.push(`📈 Tempo: ${dec(s.bph)} piva/hod`);
  if (s.sessionMs > 0) L.push(`🫗 Čas bez piva: ${fmt(s.withoutMs)} (${Math.round(s.withoutMs / s.sessionMs * 100)} %)`);
  L.push(`🚽 Návštěvy záchodu: ${s.pees}`);
  {
    const r = ruleCheck(s.n, s.sessionMs);
    L.push(`📐 Hospodské pravidlo (${hm(s.sessionMs)} × 2 + 1 = ${dec(r.target)} piva, vypito ${s.n}): ` +
           (r.state === 'match' ? 'platí ✅' : r.state === 'behind' ? `zaostávám o ${dec(Math.abs(r.diff))} 🐢` : `předbíhám o ${dec(r.diff)} 🚀`));
  }
  if (!s.ended && s.drinking && s.avg) {
    const left = s.avg - s.curEl;
    L.push(left > 0 ? `⏳ Aktuální pivo dopiju za ~${Math.ceil(left / 60000)} min` : `⏳ Aktuální pivo: trvá déle než obvykle`);
  }
  if (s.ended) L.push('🏁 Už jdu domů ❤️');
  return L.join('\n');
}

function shareMsg(t) { $('shMsg').textContent = t; }
document.querySelectorAll('.share-open').forEach(btn => btn.onclick = () => {
  $('shareText').value = shareSummary();
  prepareReportImage();
  $('shNative').classList.toggle('hidden', !navigator.share);
  shareMsg('');
  $('shareModal').classList.remove('hidden');
});
$('shClose').onclick = () => $('shareModal').classList.add('hidden');
$('shareModal').onclick = e => { if (e.target.id === 'shareModal') $('shareModal').classList.add('hidden'); };

const shareTextVal = () => $('shareText').value;
$('shNative').onclick = async () => {
  try { await navigator.share({ title: 'Pivní zpráva', text: shareTextVal() }); }
  catch (e) { if (e.name !== 'AbortError') shareMsg('Sdílení tu nefunguje — zkus Sdílet jako obrázek.'); }
};
// Picture: draws a full report card on a canvas
function drawReportCard() {
  const s = sessionStats(), W = 800, H = 1830;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const font = (w, px) => `${w} ${px}px -apple-system, "Segoe UI", Roboto, sans-serif`;
  const AMBER = '#f5a623', AMBER2 = '#ffcf6b', FOAM = '#fff7e6', MUTED = '#b59b74', CARD = '#2a1e0c',
        NONE = '#857049', BLUE = '#7cc4e8', RED = '#e5533d';
  const text = (t, x, y, px, w = 500, col = MUTED, align = 'left') => {
    g.fillStyle = col; g.font = font(w, px); g.textAlign = align; g.fillText(t, x, y); g.textAlign = 'left';
  };
  const card = (x, y, w, h) => { g.fillStyle = CARD; roundRect(g, x, y, w, h, 18); g.fill(); };
  const pct = v => s.sessionMs > 0 ? Math.round(v / s.sessionMs * 100) + ' %' : '';

  g.fillStyle = '#1a1206'; g.fillRect(0, 0, W, H);

  // --- Header ---
  text('🍺 Pivní zpráva', 50, 88, 46, 800, AMBER2);
  const day = new Date(s.start || Date.now()).toLocaleDateString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long' });
  text(`${day} · ${clock(s.start)} – ${s.ended ? clock(state.end) : 'pořád v hospodě'}`, 50, 132, 25);

  // --- Big count with ring: progress of the current beer vs. the average, same as on the "Teď" tab ---
  const cx = W / 2, cy = 285, r = 105;
  g.lineWidth = 15; g.lineCap = 'round';
  g.strokeStyle = CARD; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  let frac = 0, cap = '';
  if (s.drinking && s.avg) { frac = s.curEl / s.avg; cap = `pivo #${s.n + 1}: ${Math.round(frac * 100)} % mého průměru`; }
  else if (s.drinking) cap = `pivo #${s.n + 1} se pije`;
  else if (!s.ended) cap = s.n ? 'žádné pivo v ruce' : 'čekám na první pivo';
  if (frac > 0) {
    g.strokeStyle = frac > 1 ? RED : AMBER;
    g.beginPath(); g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, frac)); g.stroke();
  }
  text(String(s.n), cx, cy + 40, 118, 800, AMBER2, 'center');
  text(pl(s.n, 'VYPITÉ PIVO', 'VYPITÁ PIVA', 'VYPITÝCH PIV') + (s.drinking ? ' (+1 v ruce)' : ''), cx, cy + r + 45, 23, 600, MUTED, 'center');
  if (cap) text(cap, cx, cy + r + 73, 19, 500, MUTED, 'center');

  // --- Status line ---
  let status;
  if (s.ended) status = `🏁 Sezení skončilo v ${clock(state.end)} — jdu domů ❤️`;
  else if (s.drinking) {
    const left = s.avg ? s.avg - s.curEl : null;
    status = `🍺 Piju pivo #${s.n + 1} · ${fmt(s.curEl)}` +
             (left == null ? '' : left > 0 ? ` · zbývá ~${Math.ceil(left / 60000)} min` : ' · pomaleji než obvykle');
  } else status = s.n ? `🫗 Pauza · ${fmt(s.now - Math.max(...sorted().map(x => x.e)))}` : `⏳ Čekám na první pivo · ${fmt(s.waitFirst)}`;
  card(50, 490, W - 100, 62);
  text(status, cx, 530, 24, 700, FOAM, 'center');

  // --- Stat tiles (2 columns) ---
  const tiles = [
    ['🕒 Doba sezení', fmt(s.sessionMs)],
    ['📈 Piv za hodinu', dec(s.bph, 2)],
    ['⏱ Průměr na pivo', fmt(s.avg)],
    ['🍺 Čas s pivem', `${fmt(s.withMs)}  ${pct(s.withMs)}`],
    ['🐇 Nejrychlejší pivo', fmt(s.fastest)],
    ['🫗 Čas bez piva', `${fmt(s.withoutMs)}  ${pct(s.withoutMs)}`],
    ['🐢 Nejpomalejší pivo', fmt(s.slowest)],
    ['⏸ Průměrná pauza', fmt(s.avgBreak)],
    ['⏳ Čekání na 1. pivo', s.waitFirst == null ? '—' : fmt(s.waitFirst) + (s.gotFirst ? '' : '…')],
    ['📏 Nejdelší pauza', fmt(s.longestBreak)],
  ];
  const ty0 = 572, th = 96, tgap = 12, tw = (W - 100 - 16) / 2;
  tiles.forEach(([k, v], i) => {
    const x = 50 + (i % 2) * (tw + 16), y = ty0 + Math.floor(i / 2) * (th + tgap);
    card(x, y, tw, th);
    text(v, x + 20, y + 50, 36, 700, FOAM);
    text(k, x + 20, y + 80, 20);
  });
  let y = ty0 + 5 * (th + tgap) + 4;

  // --- Toilet card ---
  card(50, y, W - 100, 92);
  text(`🚽 Návštěvy záchodu: ${s.pees}`, 72, y + 42, 30, 700, FOAM);
  const pd = s.pees
    ? [s.sealAfter ? `rozčůráno po pivu #${s.sealAfter}` : 'rozčůráno před prvním pivem',
       s.peeEvery ? `každých ${fmt(s.peeEvery)}` : null,
       s.n ? `${dec(s.n / s.pees)} piva na návštěvu` : null].filter(Boolean).join(' · ')
    : 'ještě nerozčůráno 🦭';
  text(pd, 72, y + 74, 20);
  y += 92 + 28;

  // --- Time per beer bar chart ---
  card(50, y, W - 100, 290);
  text('Čas na pivo', 72, y + 40, 24, 700, FOAM);
  if (s.avg) text(`- - průměr ${fmt(s.avg)}`, W - 72, y + 40, 20, 600, FOAM, 'right');
  const iv = sorted().map((x, i) => ({ d: x.e - x.s, lbl: '#' + (i + 1), done: true }));
  if (s.drinking) iv.push({ d: s.curEl, lbl: 'teď', done: false });
  const cx0 = 110, cx1 = W - 72, cBase = y + 245, cTop = y + 65, ch = cBase - cTop;
  if (!iv.length) text('Zatím žádné pivo', cx, y + 160, 22, 500, MUTED, 'center');
  else {
    const max = Math.max(...iv.map(v => v.d), s.avg || 0, 60000) * 1.12;
    const yv = v => cBase - v / max * ch;
    const stepMin = [1, 2, 5, 10, 15, 20, 30, 60].find(m => max / 60000 / m <= 4) || 120;
    g.lineWidth = 1;
    for (let v = stepMin * 60000; v < max; v += stepMin * 60000) {
      g.strokeStyle = '#3d2c12'; g.beginPath(); g.moveTo(cx0, yv(v)); g.lineTo(cx1, yv(v)); g.stroke();
      text(minLbl(v), cx0 - 8, yv(v) + 6, 16, 500, MUTED, 'right');
    }
    const slot = (cx1 - cx0) / iv.length, bw = Math.max(6, Math.min(44, slot - 6));
    const every = Math.ceil(iv.length / 12);
    iv.forEach((v, i) => {
      const bx = cx0 + slot * i + (slot - bw) / 2;
      g.fillStyle = AMBER; g.globalAlpha = v.done ? 1 : 0.55;
      roundRect(g, bx, yv(v.d), bw, cBase - yv(v.d), Math.min(5, bw / 2)); g.fill(); g.globalAlpha = 1;
      if (i % every === 0 || i === iv.length - 1) text(v.lbl, bx + bw / 2, cBase + 26, 16, 500, MUTED, 'center');
    });
    g.strokeStyle = NONE; g.beginPath(); g.moveTo(cx0, cBase); g.lineTo(cx1, cBase); g.stroke();
    if (s.avg) {
      g.strokeStyle = FOAM; g.lineWidth = 2; g.setLineDash([8, 6]);
      g.beginPath(); g.moveTo(cx0, yv(s.avg)); g.lineTo(cx1, yv(s.avg)); g.stroke(); g.setLineDash([]);
    }
  }
  y += 290 + 28;

  // --- Timeline ---
  card(50, y, W - 100, 196);
  text('Průběh sezení', 72, y + 40, 24, 700, FOAM);
  const t1 = Math.max(s.now, s.start + 60000), lx0 = 72, lx1 = W - 72;
  const tx = t => lx0 + (t - s.start) / (t1 - s.start) * (lx1 - lx0), tly = y + 72;
  g.fillStyle = NONE; roundRect(g, lx0, tly, lx1 - lx0, 34, 6); g.fill();
  const segs = sorted().map((x, i) => [x.s, x.e, i + 1]); if (s.drinking) segs.push([state.cur, s.now, s.n + 1]);
  segs.forEach(([a, b2, no]) => {
    const w = Math.max(3, tx(b2) - tx(a) - 2);
    g.fillStyle = AMBER; roundRect(g, tx(a) + 1, tly, w, 34, 5); g.fill();
    if (w > 22) text(String(no), tx(a) + 1 + w / 2, tly + 24, 17, 700, '#2a1800', 'center');
  });
  (state.pees || []).forEach(p => {
    g.fillStyle = BLUE; g.strokeStyle = CARD; g.lineWidth = 3;
    g.beginPath(); g.arc(tx(p), tly - 3, 8, 0, Math.PI * 2); g.fill(); g.stroke();
  });
  text(toHM(s.start), lx0, tly + 60, 16);
  text(s.ended ? toHM(state.end) : 'teď', lx1, tly + 60, 16, 500, MUTED, 'right');
  timeTicks(s.start, t1).forEach(t => { const x = tx(t); if (x > lx0 + 60 && x < lx1 - 60) text(toHM(t), x, tly + 60, 16, 500, MUTED, 'center'); });
  // legend
  const lgY = y + 176;
  [[AMBER, 'pivo'], [NONE, 'bez piva'], [BLUE, 'záchod']].forEach(([col, l], i) => {
    const lx = lx0 + i * 150;
    g.fillStyle = col; roundRect(g, lx, lgY - 14, 16, 16, 4); g.fill();
    text(l, lx + 24, lgY, 17);
  });
  y += 196 + 40;

  text('Vytvořeno v Počítadle piv 🍻', cx, Math.min(H - 20, y), 18, 500, '#6b5636', 'center');
  return c;
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
// The picture is drawn when the share sheet opens, so that tapping "Share as picture"
// can call the phone's share menu immediately (phones only allow sharing right after a tap).
let reportImg = null;   // { dataUrl, file }
function prepareReportImage() {
  try {
    const dataUrl = drawReportCard().toDataURL('image/png');
    const bin = atob(dataUrl.split(',')[1]), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    reportImg = { dataUrl, file: new File([bytes], 'pivni-zprava.png', { type: 'image/png' }) };
  } catch (e) { reportImg = null; }
}
function showImageToSave() {
  $('imgView').src = reportImg.dataUrl;
  $('imgMsg').textContent = '';
  $('imgModal').classList.remove('hidden');
}
$('imgDl').onclick = () => {
  if (reportImg) saveFile('pivni-zprava.png', reportImg.file, 'image/png', $('imgMsg'));
};

// ---------- Saving files ----------
// When the app is hosted on claude.ai, normal downloads are blocked and the page's
// "downloads" capability is used instead. As a local file, a normal download link is used.
let downloadsNS = null;
(async () => {
  try { if (window.claude && typeof window.claude.use === 'function') downloadsNS = await window.claude.use('downloads'); }
  catch (e) { downloadsNS = null; }
})();
async function saveFile(name, data, mime, msgEl) {
  const say = t => { if (msgEl) msgEl.textContent = t; };
  if (downloadsNS) {
    try { await downloadsNS.save({ filename: name, data }); say('Uloženo ✓'); }
    catch (e) {
      const c = e && e.code;
      say(c === 'declined' ? 'Neuloženo.' :
          c === 'rate_limited' ? 'Chvilku počkej a zkus to znovu.' :
          c === 'host_unavailable' ? 'Tahle aplikace neumí ukládat soubory — otevři stránku v prohlížeči, nebo použij Kopírovat.' :
          'Ukládání tu nejde — použij radši Kopírovat.');
    }
    return;
  }
  try {
    const a = document.createElement('a');
    a.href = typeof data === 'string' ? `data:${mime};charset=utf-8,` + encodeURIComponent(data) : URL.createObjectURL(data);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    say('Pokud se nic neuložilo, použij Kopírovat (nebo podrž prst na obrázku).');
  } catch (e) { say('Ukládání tu nejde — použij radši Kopírovat.'); }
}
// The picture opens in its own sheet with Share and Save. Some browsers (Opera for Android) claim they
// can share files but hand the share menu only empty text — then Save + sending from the gallery works.
const canShareImg = () => {
  try { return !!(reportImg && navigator.canShare && navigator.canShare({ files: [reportImg.file] })); } catch (e) { return false; }
};
$('shImg').onclick = () => {
  if (!reportImg) prepareReportImage();
  if (!reportImg) { shareMsg('Na tomhle zařízení se obrázek nepodařilo vytvořit.'); return; }
  const share = canShareImg();
  $('imgShare').classList.toggle('hidden', !share);
  $('imgHint').innerHTML = (share ? 'Pošli ho přes <b>Sdílet</b>. Když v nabídce sdílení obrázek chybí, dej ' : 'Dej ') +
    '<b>Uložit obrázek</b> (nebo podrž prst na obrázku) a pošli ho manželce z galerie.';
  showImageToSave();
};
$('imgShare').onclick = () => {
  navigator.share({ files: [reportImg.file] })            // called straight from the tap; no title, some apps then drop the file
    .catch(e => { if (e.name !== 'AbortError') $('imgMsg').textContent = 'Sdílení nevyšlo — dej Uložit obrázek.'; });
};
$('imgClose').onclick = () => $('imgModal').classList.add('hidden');

// Add sessions to the history, skipping ones that are already there (same start and end)
function mergeArchive(list) {
  const have = new Set(archive.map(x => x.start + '|' + x.end));
  let added = 0;
  list.forEach(x => { const k = x.start + '|' + x.end; if (!have.has(k)) { have.add(k); archive.push(x); added++; } });
  archive.sort((a, c) => a.start - c.start);
  return added;
}

// ---------- Settings sheet ----------
document.querySelectorAll('.set-open').forEach(b => b.onclick = () => {
  $('setKg').value = settings.kg; $('setSex').value = settings.sex;
  $('setDeg').value = String(settings.deg);
  $('setErr').textContent = '';
  $('setModal').classList.remove('hidden');
});
$('setCancel').onclick = () => $('setModal').classList.add('hidden');
$('setModal').onclick = e => { if (e.target.id === 'setModal') $('setModal').classList.add('hidden'); };
$('setOk').onclick = () => {
  const kg = Number($('setKg').value);
  if (!(kg >= 35 && kg <= 250)) { $('setErr').textContent = 'Zadej váhu mezi 35 a 250 kg.'; return; }
  settings = { kg: Math.round(kg), sex: $('setSex').value, deg: Number($('setDeg').value), set: true };
  try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch (e) {}
  $('setModal').classList.add('hidden');
  refresh();
  toast('Nastavení uloženo ✓');
};
