// Počítadlo piv — End / resume, Back button, PWA install, startup.
// Plain script (not a module): shares globals with the other js/*.js files; load order is in index.html.

// ---------- End / resume session ----------
function lastActivity() {
  const ends = state.beers.map(x => x.e);
  if (state.cur != null) ends.push(state.cur);
  const s = sessionStart();
  if (s != null) ends.push(s);
  return Math.max(...ends);
}
$('endBtn').onclick = () => {
  const drinking = state.cur != null;
  openTimeModal({
    title: 'Ukončit sezení',
    text: 'Zastaví všechny časy. Piva můžeš dál upravovat, pokračovat nebo později začít nové sezení.',
    fields: [{ id: 'end', label: 'Konec', value: Date.now() }],
    extra: drinking ? `<label class="check"><input type="checkbox" id="countCur" checked>
                       Započítat aktuální pivo (#${state.beers.length + 1}) jako dopité</label>` : '',
    onSave: v => {
      const countCur = drinking && $('countCur').checked;
      // When the current beer is dropped, the end only has to be after the last finished beer
      const minT = countCur ? state.cur : Math.max(...state.beers.map(x => x.e), sessionStart());
      if (v.end > Date.now() + 60000) return 'Ten čas je v budoucnosti.';
      if (v.end <= minT) return `Musí být po ${clock(minT)}.`;
      act('Sezení ukončeno 🏁', () => {
        if (drinking) { if (countCur) state.beers.push(withSize({ s: state.cur, e: v.end }, state.curSm)); state.cur = null; state.curSm = false; }
        state.end = v.end;
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
};
$('editEndBtn').onclick = () => openTimeModal({
  title: 'Upravit konec', text: 'Kdy sezení skončilo?',
  fields: [{ id: 'end', label: 'Konec', value: state.end }],
  onSave: v => {
    if (v.end > Date.now() + 60000) return 'Ten čas je v budoucnosti.';
    const minT = lastActivity();
    if (v.end < minT) return `Musí být po tvém posledním pivu (${clock(minT)}).`;
    act(`Konec nastaven na ${clock(v.end)}`, () => { state.end = v.end; });
  }
});
$('resumeBtn').onclick = () => act('Sezení pokračuje', () => { state.end = null; });
$('newSessionBtn').onclick = () => {
  const keep = canArchive();
  act(keep ? 'Sezení uloženo do historie 📚' : 'Připraveno na nové sezení',
      () => { if (keep) archiveCurrent(); state = { active: false, start: null, cur: null, beers: [] }; });
  $('startTime').value = toHM(Date.now());
  window.scrollTo({ top: 0 });
};

$('resetBtn').onclick = e => tapTwice(e.currentTarget, 'Klepni znovu pro smazání', () => {
  act('Sezení smazáno', () => { state = { active: false, start: null, cur: null, beers: [] }; });
  $('startTime').value = toHM(Date.now());
});

$('startTime').value = toHM(Date.now());
// ---------- Back button / gesture: close dialogs and leave tabs before leaving the app ----------
// Every open dialog gets its own history entry and Back closes the topmost one. A dialog closed with its
// own button drops its entry again (history.go(-n), whose popstate is ignored). A tab other than "Teď"
// also has one entry, so Back returns to "Teď" first. Only then does Back leave the app.
const CLOSERS = {
  modal: closeModal,
  setModal: () => $('setModal').classList.add('hidden'),
  shareModal: () => $('shareModal').classList.add('hidden'),
  imgModal: () => $('imgModal').classList.add('hidden'),
  roomModal: closeRoomSheet,
  tsModal: () => $('tsModal').classList.add('hidden'),
  scanModal: stopScanner,                                  // also turns the camera off
  // in a session's detail, Back first returns to the list (false = still open)
  histModal: () => { if (histOpen != null && histOpen >= 0) { openHistory(-1); return false; } closeHistory(); },
};
const openStack = [];          // ids of open dialogs, oldest first
let ignorePops = 0;
function tabHistory(t) {
  const st = history.state || {};
  if (st.pivModal) return;                                 // tabs don't change under an open dialog
  if (t === 'now') { if (st.pivTab) { ignorePops++; history.back(); } }
  else if (st.pivTab) history.replaceState({ pivTab: t }, '');
  else history.pushState({ pivTab: t }, '');
}
const dialogObserver = new MutationObserver(() => {
  const opened = [], closed = [];
  document.querySelectorAll('.modal').forEach(el => {
    const open = !el.classList.contains('hidden'), i = openStack.indexOf(el.id);
    if (open && i < 0) opened.push(el.id);
    else if (!open && i >= 0) closed.push(el.id);
  });
  closed.forEach(id => openStack.splice(openStack.indexOf(id), 1));
  // One closed and another opened at the same moment (e.g. scanner → join sheet): reuse the entry
  let swap = Math.min(opened.length, closed.length);
  opened.forEach(id => {
    openStack.push(id);
    if (swap > 0) { swap--; history.replaceState({ pivModal: id }, ''); }
    else history.pushState({ pivModal: id }, '');
  });
  const drop = closed.length - Math.min(opened.length, closed.length);
  if (drop > 0) { ignorePops++; history.go(-drop); }
});
document.querySelectorAll('.modal').forEach(el => dialogObserver.observe(el, { attributes: true, attributeFilter: ['class'] }));
window.addEventListener('popstate', () => {
  if (ignorePops > 0) { ignorePops--; return; }
  const id = openStack[openStack.length - 1];
  if (id) {
    openStack.pop();                                       // so the observer doesn't drop another entry
    if (CLOSERS[id]() === false) { openStack.push(id); history.pushState({ pivModal: id }, ''); }
    return;
  }
  if (state.active && tab !== 'now') showTab('now', true);
});
// Entries left over from before a reload mean nothing now
if (history.state && (history.state.pivModal || history.state.pivTab)) history.replaceState(null, '');

render(); renderList(); renderCharts(); renderTable();
setInterval(() => { render(); if (roomCfg) renderTable(); }, 1000);
if (roomCfg) { roomConnect(); storePoll(); roomPush(true); }   // opening the app re-sends the current state
checkInviteLink();

// ---------- Version / update check ----------
// BUILD comes from js/version.js. Online, the app asks for the deployed js/version.js (bypassing caches)
// and offers a reload when its number is higher than the running one.
const buildTxt = b => 'Verze ' + b.v + ' · ' + new Date(b.date).toLocaleString('cs-CZ',
  { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
function renderBuild(newer) {
  document.querySelectorAll('.build').forEach(el => {
    el.innerHTML = esc(buildTxt(BUILD)) + (newer ? ` <button class="upd">🔄 Aktualizovat na verzi ${newer.v}</button>` : ' · aktuální');
  });
}
let lastUpdCheck = 0;
async function checkUpdate() {
  if (!/^https?:$/.test(location.protocol) || navigator.onLine === false) { renderBuild(); return; }
  lastUpdCheck = Date.now();
  try {
    const t = await (await fetch('js/version.js', { cache: 'no-store' })).text();
    const m = /\bv:\s*(\d+)/.exec(t);
    renderBuild(m && Number(m[1]) > BUILD.v ? { v: Number(m[1]) } : null);
  } catch (e) { renderBuild(); }
}
document.addEventListener('click', async e => {
  if (!e.target.closest('.build .upd')) return;
  try { const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (reg) await reg.update(); } catch (er) {}
  location.reload();                                         // page and js/ are network-first, so this loads the new version
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastUpdCheck > 10 * 60000) checkUpdate(); });
document.querySelectorAll('.build').forEach(el => { el.textContent = buildTxt(BUILD); });
checkUpdate();

// ---------- Installable app (PWA) ----------
// Works when the app is served from its own https site (with manifest.webmanifest and sw.js beside it).
// As a local file or inside a sandboxed viewer this quietly does nothing.
try {
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && window.top === window.self) {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  }
} catch (e) {}
let installPrompt = null;
const installBtns = () => document.querySelectorAll('.install-btn');
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();                 // show our own button instead of the browser's mini-bar
  installPrompt = e;
  installBtns().forEach(b => b.classList.remove('hidden'));
});
installBtns().forEach(b => b.onclick = async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  try { await installPrompt.userChoice; } catch (e) {}
  installPrompt = null;
  installBtns().forEach(x => x.classList.add('hidden'));
});
window.addEventListener('appinstalled', () => {
  installBtns().forEach(x => x.classList.add('hidden'));
  toast('Aplikace nainstalována 🍺');
});
setInterval(() => { renderList(); if ($('tip').classList.contains('hidden')) renderCharts(); }, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
