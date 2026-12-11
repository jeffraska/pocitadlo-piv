// Počítadlo piv — Table with friends (ntfy.sh + Cloudflare store), table stats, QR scanner.
// Plain script (not a module): shares globals with the other js/*.js files; load order is in index.html.

// ---------- Table with friends (encrypted mailbox on ntfy.sh) ----------
// An invite link carries the table in the part after "#" (never sent to any server):
//   …/pocitadlo-piv/#stul=<roomId>.<password>
// Every change is one small message to the table's ntfy.sh topic, encrypted in the browser
// (AES-GCM, key derived from the password), so ntfy.sh only ever stores unreadable text.
// ntfy.sh keeps messages for 12 h, so opening the app shows everyone's latest state even when their
// phone has been locked the whole time (iPhones freeze web apps in the background).
// Anonymous limit on ntfy.sh: 250 messages a day per IP address (people on one Wi-Fi share it), so
// quick changes are grouped into one message and there is no background heartbeat.
const RKEY = 'beerCounter.room', PKEY = 'beerCounter.roomPeers', NKEY = 'beerCounter.name', UKEY = 'beerCounter.uid';
const NTFY = 'https://ntfy.sh/', KEEP = 12 * 3600000;
// Permanent store (Cloudflare Worker + D1, see worker/): keeps everyone's latest encrypted summary for
// good, so nothing depends on ntfy.sh's 12 h memory or its daily limit. ntfy.sh stays for instant updates.
const STORE = 'https://pocitadlo-piv.jeffraska.workers.dev';   // empty = ntfy.sh only
const WKEY = 'beerCounter.wkey';
let storeTimer = null;
let roomCfg = null;           // { id, key }
try { roomCfg = JSON.parse(localStorage.getItem(RKEY)); } catch (e) {}
let myName = '';
try { myName = localStorage.getItem(NKEY) || ''; } catch (e) {}
let peers = {};               // uid -> { ...shared summary, seen: ms of their message }
try { peers = JSON.parse(localStorage.getItem(PKEY)) || {}; } catch (e) {}
let es = null, esOpen = false, lastMsgId = null, retryTimer = null, pushTimer = null, lastPush = 0;
let roomStatus = '', sendErr = '', aesKey = null;

const ALPH = 'abcdefghjkmnpqrstuvwxyz23456789';
const randId = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => ALPH[b % ALPH.length]).join('');
let myUid = null;             // random id of this phone (travels only inside the encrypted message)
try { myUid = localStorage.getItem(UKEY); } catch (e) {}
if (!myUid) { myUid = randId(12); try { localStorage.setItem(UKEY, myUid); } catch (e) {} }
let myWriteKey = null;        // secret that lets only this phone overwrite its own row in the store
try { myWriteKey = localStorage.getItem(WKEY); } catch (e) {}
if (!myWriteKey) { myWriteKey = randId(24); try { localStorage.setItem(WKEY, myWriteKey); } catch (e) {} }
const roomLink = () => location.origin + location.pathname + '#stul=' + roomCfg.id + '.' + roomCfg.key;
const topicUrl = () => NTFY + 'pocitadlo-piv-' + roomCfg.id;
const lidi = n => pl(n, 'člověk', 'lidé', 'lidí');
function savePeers() { try { localStorage.setItem(PKEY, JSON.stringify(peers)); } catch (e) {} }

// What this phone shares: a small summary, not the full session
function myShare() {
  if (!state.active) return { v: 1, name: myName || 'Anonym', active: false, upd: Date.now() };
  const b = sorted();
  return { v: 1, name: myName || 'Anonym', active: true, n: b.length, cur: state.cur, start: sessionStart(),
           end: state.end ?? null, lastEnd: b.length ? b[b.length - 1].e : null,
           pees: (state.pees || []).length, upd: Date.now(),
           avg: b.length ? Math.round(b.reduce((a, x) => a + x.e - x.s, 0) / b.length) : null,
           fast: b.length ? Math.min(...b.map(x => x.e - x.s)) : null };
}
// Reject anything odd coming from other phones
const okNum = v => v == null || (typeof v === 'number' && isFinite(v));
function validShare(s) {
  return s && typeof s === 'object' && typeof s.name === 'string' && s.name.length <= 40 && typeof s.active === 'boolean' &&
    ['n', 'cur', 'start', 'end', 'lastEnd', 'pees', 'upd', 'avg', 'fast'].every(k => okNum(s[k])) && (s.n == null || (s.n >= 0 && s.n < 1000));
}

// ----- Encryption (Web Crypto) -----
const b64 = u8 => { let s = ''; u8.forEach(c => { s += String.fromCharCode(c); }); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function roomKey() {
  if (aesKey && aesKey.id === roomCfg.id) return aesKey.k;
  const enc = new TextEncoder(), id = roomCfg.id;
  const base = await crypto.subtle.importKey('raw', enc.encode(roomCfg.key), 'PBKDF2', false, ['deriveKey']);
  const k = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: enc.encode('pocitadlo-piv/' + id), iterations: 100000, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  aesKey = { id, k };
  return k;
}
async function seal(obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await roomKey(), new TextEncoder().encode(JSON.stringify(obj)));
  return 'v1.' + b64(iv) + '.' + b64(new Uint8Array(ct));
}
async function unseal(text) {
  const m = /^v1\.([A-Za-z0-9+/=]{16})\.([A-Za-z0-9+/=]{20,4000})$/.exec(text);
  if (!m) return null;
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(m[1]) }, await roomKey(), unb64(m[2]));
    return JSON.parse(new TextDecoder().decode(pt));
  } catch (e) { return null; }          // wrong password or junk on the topic
}

// ----- Receiving: one live stream (SSE) that first replays the last 12 h -----
function roomConnect() {
  if (!roomCfg || es) return;
  if (!window.EventSource || !(window.crypto && crypto.subtle)) { roomStatus = 'tenhle prohlížeč to neumí'; renderTable(); return; }
  clearTimeout(retryTimer);
  const src = new EventSource(topicUrl() + '/sse?since=' + encodeURIComponent(lastMsgId || '12h'));
  es = src; esOpen = false;
  roomStatus = 'připojuji…'; renderTable();
  let chain = Promise.resolve();        // decrypt in arrival order
  src.onopen = () => { if (es !== src) return; esOpen = true; roomStatus = ''; renderTable(); };
  src.onmessage = e => {
    let m; try { m = JSON.parse(e.data); } catch (err) { return; }
    if (!m || m.event !== 'message' || typeof m.message !== 'string') return;
    lastMsgId = m.id;
    const room0 = roomCfg && roomCfg.id;
    chain = chain.then(async () => {
      if (applyMsg(await unseal(m.message), room0, m.time ? m.time * 1000 : Date.now())) { savePeers(); renderTable(); }
    });
  };
  src.onerror = () => {
    if (es !== src) return;
    // EventSource would retry with the old "since"; reopen from the last message instead
    src.close(); es = null; esOpen = false;
    roomStatus = navigator.onLine === false ? 'offline' : 'spojení přerušeno, zkouším znovu…';
    renderTable();
    retryTimer = setTimeout(roomConnect, 5000);
  };
}
// One decrypted summary from ntfy.sh or the store; true when something changed
function applyMsg(s, room0, seen) {
  if (!s || !roomCfg || roomCfg.id !== room0 || typeof s.uid !== 'string' || s.uid === myUid) return false;
  if (s.left) { if (!peers[s.uid]) return false; delete peers[s.uid]; return true; }
  if (!validShare(s)) return false;
  const old = peers[s.uid];
  if (old && (old.upd || 0) > (s.upd || 0)) return false;
  if (old && old.upd === s.upd) { if (seen > (old.seen || 0)) old.seen = seen; return false; }
  peers[s.uid] = { ...s, seen };
  return true;
}

// ----- Permanent store: load everyone on start, on return to the app and every 30 s while open -----
async function storeLoad() {
  if (!STORE || !roomCfg) return;
  const room0 = roomCfg.id;
  try {
    const r = await fetch(`${STORE}/t/${room0}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    const rows = await r.json();
    let changed = false;
    for (const row of Array.isArray(rows) ? rows : []) {
      if (!row || typeof row.data !== 'string' || row.uid === myUid) continue;
      const msg = await unseal(row.data);
      if (msg && msg.uid !== row.uid) continue;        // a row must carry its own phone's data
      if (applyMsg(msg, room0, Number(row.upd) || Date.now())) changed = true;
    }
    if (roomStatus === 'spojení přerušeno, zkouším znovu…' || roomStatus === 'offline') roomStatus = '';
    if (changed) { savePeers(); renderTable(); }
  } catch (e) { /* offline: ntfy.sh or the next attempt will catch up */ }
}
function storePoll() {
  clearInterval(storeTimer); storeTimer = null;
  if (!STORE || !roomCfg) return;
  storeLoad();
  storeTimer = setInterval(() => { if (!document.hidden) storeLoad(); }, 30000);
}
async function storeSave(cfg, sealed, left) {
  if (!STORE || !cfg) return false;
  try {
    const r = await fetch(`${STORE}/t/${cfg.id}/${myUid}`, {
      method: left ? 'DELETE' : 'PUT', body: left ? undefined : sealed, keepalive: true,
      headers: { 'X-Key': myWriteKey, 'Content-Type': 'text/plain' } });
    return r.ok;
  } catch (e) { return false; }
}

function roomDisconnect() { clearTimeout(retryTimer); if (es) { es.close(); es = null; esOpen = false; } }

// ----- Sending: changes are grouped for 1,5 s; sent at once when the app goes to the background -----
async function publish(obj) {
  if (!roomCfg) return false;
  const cfg = roomCfg, sealed = await seal({ ...obj, uid: myUid });
  const saved = storeSave(cfg, sealed, !!obj.left);       // cfg: leaveTable() forgets the table meanwhile
  let err = '';
  try {
    const r = await fetch(NTFY + 'pocitadlo-piv-' + cfg.id, { method: 'POST', body: sealed, keepalive: true });
    if (r.status === 429) err = 'denní limit zpráv ntfy.sh je vyčerpaný';
    else if (!r.ok) throw new Error(r.status);
  } catch (e) { err = 'nepodařilo se odeslat, zkusím to znovu'; }
  // With the store, a full ntfy.sh limit only delays the others by up to 30 s
  if (await saved) err = '';
  if (!err) lastPush = Date.now();
  sendErr = err; renderTable();
  return !err;
}
function roomPush(now = false) {
  if (!roomCfg) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => { pushTimer = null; publish(myShare()); }, now ? 0 : 1500);
}
function flushPush() { if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; publish(myShare()); } }

function joinTable(id, key) {
  roomDisconnect();
  if (!roomCfg || roomCfg.id !== id) { peers = {}; savePeers(); lastMsgId = null; }
  roomCfg = { id, key };
  try { localStorage.setItem(RKEY, JSON.stringify(roomCfg)); } catch (e) {}
  roomConnect(); storePoll();
  roomPush(true);
  renderTable();
}
function leaveTable() {
  clearTimeout(pushTimer); pushTimer = null;
  roomDisconnect(); clearInterval(storeTimer); storeTimer = null;
  // Lets the others drop you from their list. publish() reads the table and key synchronously,
  // so forgetting the table right after the call is safe.
  if (roomCfg) publish({ left: true });
  roomCfg = null; peers = {}; lastMsgId = null; sendErr = '';
  try { localStorage.removeItem(RKEY); localStorage.removeItem(PKEY); } catch (e) {}
  renderTable();
}

// Live numbers for one person's summary
function personLine(s, isMe) {
  const now = s.end != null ? s.end : Date.now();
  if (!s.active) return { n: 0, txt: 'zatím bez sezení', bph: null, rule: null };
  const n = s.n || 0, ms = s.start != null ? Math.max(0, now - s.start) : 0;
  let txt;
  if (s.end != null) txt = `🏁 sezení ukončeno (${clock(s.end)})`;
  else if (s.cur != null) txt = `🍺 pije #${n + 1} · ${fmt(now - s.cur)}`;
  else if (n) txt = `🫗 pauza ${fmt(now - s.lastEnd)}`;
  else txt = `⏳ čeká na první pivo · ${fmt(ms)}`;
  // Pace only after 15 minutes; earlier it would show silly numbers like 120 beers/hour
  return { n, txt, bph: ms >= 15 * 60000 ? n / (ms / 3600000) : null, rule: s.start != null ? ruleCheck(n, ms) : null };
}

// Everyone at the table (me first), without people whose last message is older than 12 h
function tablePeople() {
  const people = [{ ...myShare(), me: true }];
  Object.entries(peers).forEach(([id, p]) => { if (id !== myUid && Date.now() - (p.seen || 0) < KEEP) people.push(p); });
  return people;
}

function renderTable() {
  const card = $('tableCard');
  // The card lives in the main view while a session runs, otherwise on the start screen
  const home = state.active ? $('mainView') : $('startView');
  if (!home.contains(card)) {
    if (state.active) $('peeCard').before(card); else home.querySelector('.start-links').before(card);
  }
  card.classList.toggle('hidden', !roomCfg);
  document.querySelectorAll('#startView .room-open').forEach(b => b.classList.toggle('hidden', !!roomCfg));
  if (!roomCfg) return;

  const people = tablePeople();
  const st = roomStatus || sendErr;
  $('tbStatus').innerHTML = st ? esc(st)
    : `<span class="dot ${esOpen ? 'on' : ''}"></span>${people.length} ${lidi(people.length)} u stolu`;

  const rows = people.map(p => ({ p, l: personLine(p) }))
    .sort((a, c) => c.l.n - a.l.n || (a.p.me ? -1 : c.p.me ? 1 : 0));
  const medal = ['🥇', '🥈', '🥉'];
  $('tbList').innerHTML = rows.map(({ p, l }, i) => {
    const r = l.rule, rb = !r ? '' : `<span class="badge" style="background:#1a1206;color:${RULE_COL[r.state]}">📐 ${r.state === 'match' ? '✓' : (r.diff > 0 ? '+' : '−') + dec(Math.abs(r.diff))}</span>`;
    // How fresh the other person's data is (phones send only when something changes)
    const age = p.me ? 0 : Date.now() - (p.seen || 0);
    const extra = [l.bph != null && p.active ? dec(l.bph, 1) + ' piv/h' : null, p.pees ? `🚽 ${p.pees}` : null,
                   age > 5 * 60000 ? 'zpráva před ' + (age < 3600000 ? Math.round(age / 60000) + ' min' : hm(age)) : null].filter(Boolean).join(' · ');
    return `<li class="${p.me ? 'me' : ''} ${age > 45 * 60000 ? 'off' : ''}">
      <span class="rk">${l.n && i < 3 ? medal[i] : ''}</span>
      <span class="t"><span class="nm">${esc(p.name)}${p.me ? ' (ty)' : ''}</span>${rb}
        <small>${esc(l.txt)}${extra ? ' · ' + esc(extra) : ''}</small></span>
      <span class="cnt">${l.n}</span></li>`;
  }).join('') + (people.length === 1 ? '<div class="empty" style="padding:6px">Zatím tu sedíš sám. Pozvi ostatní odkazem nebo QR kódem. 🍻</div>' : '');

  // One-line summary under the list
  const T = rows.reduce((a, r) => a + r.l.n, 0), drinking = people.filter(p => p.active && p.end == null && p.cur != null).length;
  $('tbSum').textContent = people.length > 1
    ? `Celkem ${T} ${piv(T)} · ⌀ ${dec(T / people.length)} na hlavu · 🍺 právě pije ${drinking} z ${people.length}` : '';
  $('tbStatsBtn').classList.toggle('hidden', people.length < 2);
  if (!$('tsModal').classList.contains('hidden')) renderTableStats();
}

// ----- Table statistics sheet -----
function renderTableStats() {
  const people = tablePeople().map(p => ({ p, l: personLine(p), name: p.name + (p.me ? ' (ty)' : '') }));
  const N = people.length, T = people.reduce((a, x) => a + x.l.n, 0);
  const active = people.filter(x => x.p.active && x.p.start != null);
  const now = Date.now();
  const durOf = x => Math.max(0, (x.p.end != null ? x.p.end : now) - x.p.start);
  const top = (list, val, better = (a, b) => a > b) => list.reduce((best, x) => {
    const v = val(x); return v == null ? best : !best || better(v, best.v) ? { x, v } : best; }, null);
  const most = top(people, x => x.l.n || null);
  const pace = top(active, x => x.l.bph);
  const fast = top(people, x => x.p.fast, (a, b) => a < b);
  const slowAvg = top(people, x => x.p.avg);
  const longest = top(active, durOf);
  const pees = people.reduce((a, x) => a + (x.p.pees || 0), 0), peeTop = top(people, x => x.p.pees || null);
  const ruleOk = active.filter(x => x.l.rule && x.l.rule.diff > -0.5).length;
  const drinking = people.filter(x => x.p.active && x.p.end == null && x.p.cur != null).length;
  const paces = active.map(x => x.l.bph).filter(v => v != null);
  const who = r => r ? esc(r.x.name) : '—';
  $('tsCap').textContent = `${N} ${lidi(N)} u stolu · ${drinking ? `právě pije ${drinking}` : 'nikdo zrovna nepije'}.`;
  $('tsTiles').innerHTML = [
    tile(`${T}`, `${piv(T)} celkem u stolu`),
    tile(N ? dec(T / N) : '—', 'piv na hlavu (průměr)'),
    tile(most ? `${most.v}` : '—', 'nejvíc piv', who(most)),
    tile(pace ? dec(pace.v, 2) : '—', 'nejrychlejší tempo (piv/h)', pace ? who(pace) : 'po 15 min sezení'),
    tile(fast ? fmt(fast.v) : '—', 'nejrychlejší pivo', fast ? who(fast) : 'až dopije první pivo'),
    tile(slowAvg ? fmt(slowAvg.v) : '—', 'nejpomalejší průměr na pivo', who(slowAvg)),
    tile(paces.length ? dec(paces.reduce((a, v) => a + v, 0) / paces.length, 2) : '—', 'průměrné tempo stolu (piv/h)'),
    tile(longest ? hm(longest.v) : '—', 'nejdéle v hospodě', who(longest)),
    tile(`${ruleOk}× z ${active.length}`, 'hospodské pravidlo plní'),
    tile(`${pees}`, `${navstev(pees)} záchodu celkem`, peeTop ? `nejvíc ${who(peeTop)} (${peeTop.v})` : ''),
  ].join('');

  // Horizontal bars: beers per person, coloured by the pub rule
  const el = $('tsChart'), W = chartWidth(el), rowH = 30, pL = 96, pR = 34, H = people.length * rowH + 6;
  const sortedP = people.slice().sort((a, c) => c.l.n - a.l.n), max = Math.max(1, ...sortedP.map(x => x.l.n));
  let sv = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Piva podle lidí">`;
  sortedP.forEach((x, i) => {
    const y = 3 + i * rowH, w = (W - pL - pR) * x.l.n / max, col = x.l.rule ? RULE_COL[x.l.rule.state] : C_NONE;
    const nm = x.name.length > 13 ? x.name.slice(0, 12) + '…' : x.name;
    sv += `<text x="${pL - 8}" y="${y + 18}" text-anchor="end" style="fill:${x.p.me ? 'var(--amber2)' : 'var(--foam)'};font-size:12px">${esc(nm)}</text>`;
    sv += `<rect x="${pL}" y="${y + 4}" width="${W - pL - pR}" height="20" rx="5" fill="#2a1e0c"/>`;
    if (w > 0) sv += `<rect x="${pL}" y="${y + 4}" width="${Math.max(6, w)}" height="20" rx="5" fill="${col}"/>`;
    sv += `<text x="${pL + Math.max(6, w) + 6}" y="${y + 18}" style="fill:var(--foam);font-weight:700;font-size:13px">${x.l.n}</text>`;
  });
  el.innerHTML = sv + '</svg>';
}
$('tbStatsBtn').onclick = () => { $('tsModal').classList.remove('hidden'); renderTableStats(); $('tsModal').querySelector('.sheet').scrollTop = 0; };
$('tsClose').onclick = () => $('tsModal').classList.add('hidden');
$('tsModal').onclick = e => { if (e.target.id === 'tsModal') $('tsModal').classList.add('hidden'); };

// ----- Sheet: create / manage / join -----
let rmMode = null, rmJoin = null;
// Load a bundled library on first use (kept out of the initial page load)
function loadScript(src, globalName) {
  if (window[globalName]) return Promise.resolve();
  return new Promise((ok, bad) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
}
const loadQrLib = () => loadScript('qrcode.js', 'qrcode');
function openRoomSheet(mode, join) {
  rmMode = mode; rmJoin = join || null;
  $('rmName').value = myName;
  $('rmMsg').textContent = ''; $('rmMsg').style.color = '';
  $('rmInvite').classList.toggle('hidden', mode !== 'manage');
  $('rmLeave').classList.toggle('hidden', mode !== 'manage');
  $('rmGo').classList.toggle('hidden', mode === 'manage');
  $('rmScan').classList.toggle('hidden', mode === 'join');
  if (mode === 'create') {
    $('rmTitle').textContent = '👥 Stůl s přáteli';
    $('rmText').textContent = 'Vytvoř stůl a pozvi kamarády. Uvidíte navzájem, kolik kdo vypil, kdo právě pije a kdo zaostává za pravidlem. ' +
      'Každý si dál počítá sám u sebe. Sdílí se jen zašifrovaný souhrn přes službu ntfy.sh, která ho drží 12 hodin — ' +
      'takže uvidíte aktuální stav i u těch, kdo mají telefon v kapse.';
    $('rmGo').textContent = 'Vytvořit stůl';
  } else if (mode === 'join') {
    $('rmTitle').textContent = '👥 Pozvánka ke stolu';
    $('rmText').textContent = (roomCfg && roomCfg.id !== join.id ? 'Tím odejdeš od svého současného stolu. ' : '') +
      'Přisedni a uvidíte navzájem svoje piva. Tvoje sezení zůstává jen u tebe, ostatní vidí jen souhrn.' +
      // iPhone: a scanned link opens in Safari, whose data is separate from the app on the home screen
      (isIOS && !isStandalone() ? ' 📲 Máš Počítadlo piv na ploše? Pak radši otevři aplikaci a naskenuj kód v ní ' +
        '(👥 Stůl → 📷) — Safari a aplikace na ploše mají na iPhonu oddělená data.' : '');
    $('rmGo').textContent = 'Přisednout';
  } else {
    $('rmTitle').textContent = '👥 Tvůj stůl';
    $('rmText').textContent = 'Odkaz platí, dokud stůl neopustíš. Kdo ho má, může přisednout — posílej ho jen kamarádům.';
    const link = roomLink();
    $('rmLink').value = link;
    $('rmShare').classList.toggle('hidden', !navigator.share);
    $('rmQr').innerHTML = '';
    loadQrLib().then(() => {
      const q = qrcode(0, 'M'); q.addData(link); q.make();
      $('rmQr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    }).catch(() => { $('rmQr').textContent = 'QR kód se nepodařilo načíst.'; });
  }
  $('roomModal').classList.remove('hidden');
}
const closeRoomSheet = () => $('roomModal').classList.add('hidden');
function takeName() {
  const v = $('rmName').value.trim().slice(0, 20);
  if (!v) { $('rmMsg').textContent = 'Napiš svoje jméno, ať tě ostatní poznají.'; $('rmName').focus(); return false; }
  myName = v;
  try { localStorage.setItem(NKEY, v); } catch (e) {}
  return true;
}
document.querySelectorAll('.room-open').forEach(b => b.onclick = () => openRoomSheet(roomCfg ? 'manage' : 'create'));
$('rmClose').onclick = closeRoomSheet;
$('roomModal').onclick = e => { if (e.target.id === 'roomModal') closeRoomSheet(); };
$('rmName').addEventListener('change', () => { if (rmMode === 'manage' && takeName()) { roomPush(true); renderTable(); $('rmMsg').style.color = 'var(--green)'; $('rmMsg').textContent = 'Jméno uloženo ✓'; } });
$('rmGo').onclick = () => {
  if (!takeName()) return;
  if (rmMode === 'join') { joinTable(rmJoin.id, rmJoin.key); closeRoomSheet(); toast('Sedíš u stolu 🍻'); }
  else { joinTable(randId(10), randId(16)); openRoomSheet('manage'); }
};
$('rmLeave').onclick = e => tapTwice(e.currentTarget, 'Jistě? Klepni znovu', () => { leaveTable(); closeRoomSheet(); toast('Stůl opuštěn'); });
$('rmShare').onclick = () => {
  navigator.share({ title: 'Počítadlo piv — stůl', text: 'Přisedni si ke mně v Počítadle piv 🍻', url: roomLink() })
    .catch(e => { if (e.name !== 'AbortError') $('rmMsg').textContent = 'Sdílení tu nejde — podrž prst na odkazu a zkopíruj ho.'; });
};

// Opened from an invite link?
const parseInvite = text => { const m = /[#&]stul=([a-z0-9]{6,32})\.([a-z0-9]{8,64})/.exec(text || ''); return m ? { id: m[1], key: m[2] } : null; };
function offerJoin(inv) {
  if (roomCfg && roomCfg.id === inv.id) { closeRoomSheet(); toast('U tohohle stolu už sedíš 🍻'); return; }
  openRoomSheet('join', inv);
}
function checkInviteLink() {
  const inv = parseInvite(location.hash);
  if (!inv) return;
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  offerJoin(inv);
}
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

// ----- In-app QR scanner -----
// Uses the browser's built-in BarcodeDetector where it exists (Android Chrome), otherwise the bundled
// jsQR decoder (iPhone). Scanning inside the app matters on iPhone: the Camera app always opens links in
// Safari, whose storage is separate from the app installed on the home screen.
let scanStream = null, scanTimer = null, scanBusy = false, detector = null;
async function openScanner() {
  $('scanMsg').textContent = '';
  $('scanModal').classList.remove('hidden');
  if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { $('scanMsg').textContent = 'Tenhle prohlížeč neumí použít fotoaparát.'; return; }
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
  } catch (e) {
    $('scanMsg').textContent = e && e.name === 'NotAllowedError'
      ? 'Přístup k fotoaparátu je zakázaný — povol ho v nastavení telefonu / prohlížeče.' : 'Fotoaparát se nepodařilo spustit.';
    return;
  }
  if ($('scanModal').classList.contains('hidden')) { stopScanner(); return; }   // closed while waiting for permission
  const v = $('scanVideo');
  v.srcObject = scanStream;
  try { await v.play(); } catch (e) {}
  if (!detector && 'BarcodeDetector' in window) {
    try { if ((await BarcodeDetector.getSupportedFormats()).includes('qr_code')) detector = new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) {}
  }
  if (!detector) {
    try { await loadScript('jsqr.js', 'jsQR'); } catch (e) { $('scanMsg').textContent = 'Čtečku QR kódů se nepodařilo načíst.'; return; }
  }
  scanTimer = setInterval(scanFrame, 250);
}
const scanCanvas = document.createElement('canvas');
async function scanFrame() {
  const v = $('scanVideo');
  if (scanBusy || !scanStream || v.readyState < 2) return;
  scanBusy = true;
  try {
    let text = null;
    if (detector) {
      const codes = await detector.detect(v);
      text = codes.length ? codes[0].rawValue : null;
    } else {
      const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
      const w = scanCanvas.width = Math.round(v.videoWidth * scale), h = scanCanvas.height = Math.round(v.videoHeight * scale);
      const g = scanCanvas.getContext('2d', { willReadFrequently: true });
      g.drawImage(v, 0, 0, w, h);
      const r = window.jsQR(g.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
      text = r ? r.data : null;
    }
    if (text) onScanned(text);
  } catch (e) {}
  scanBusy = false;
}
function onScanned(text) {
  const inv = parseInvite(text);
  if (!inv) { $('scanMsg').textContent = 'Tohle není pozvánka ke stolu z Počítadla piv.'; return; }
  vibrate(40);
  stopScanner();
  offerJoin(inv);
}
function stopScanner() {
  clearInterval(scanTimer); scanTimer = null;
  if (scanStream) { scanStream.getTracks().forEach(t => t.stop()); scanStream = null; }
  $('scanVideo').srcObject = null;
  $('scanModal').classList.add('hidden');
}
document.querySelectorAll('.scan-open').forEach(b => b.onclick = openScanner);
$('scanClose').onclick = stopScanner;
$('scanModal').onclick = e => { if (e.target.id === 'scanModal') stopScanner(); };
document.addEventListener('visibilitychange', () => { if (document.hidden && scanStream) stopScanner(); });
window.addEventListener('hashchange', checkInviteLink);
// Coming back to the app: reconnect if the connection was dropped while the phone slept
document.addEventListener('visibilitychange', () => {
  if (!roomCfg) return;
  if (document.hidden) { flushPush(); return; }           // a tap right before locking still gets out
  // The stream died while the phone slept: reopen it from the last message we have
  roomDisconnect(); roomConnect(); storeLoad();
  if (Date.now() - lastPush > 15 * 60000) roomPush(true); // lets the others see you're still here
});
window.addEventListener('pagehide', () => { if (roomCfg) flushPush(); });
window.addEventListener('online', () => { if (roomCfg) { roomDisconnect(); roomConnect(); } });
