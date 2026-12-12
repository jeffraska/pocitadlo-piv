// Počítadlo piv — Validation, undo toast, tapTwice, time editor, beer and toilet actions.
// Plain script (not a module): shares globals with the other js/*.js files; load order is in index.html.

// ---------- Validation ----------
// Returns an error message or null. `ignore` = index (in sorted list) of the beer being edited.
function checkBeer(s, e, ignore = -1) {
  if (e <= s) return 'Konec musí být po začátku.';
  if (e > Date.now() + 60000) return 'Konec je v budoucnosti.';
  if (state.start != null && s < state.start) return beforeArrival();
  if (isEnded() && e > state.end) return `To je po konci sezení (${clock(state.end)}). Nejdřív použij „Upravit konec“.`;
  const b = sorted();
  for (let i = 0; i < b.length; i++) {
    if (i === ignore) continue;
    if (s < b[i].e && e > b[i].s) return `Překrývá se s pivem #${i + 1} (${clock(b[i].s)}–${clock(b[i].e)}).`;
  }
  if (state.cur != null && e > state.cur) return `Překrývá se s pivem, které právě piješ (od ${clock(state.cur)}).`;
  return null;
}
function checkCurStart(t) {
  if (t > Date.now() + 60000) return 'Ten čas je v budoucnosti.';
  if (state.start != null && t < state.start) return beforeArrival();
  const b = sorted();
  const clash = b.findIndex(x => t < x.e);
  if (clash >= 0) return `Musí být po dopití piva #${clash + 1} (${clock(b[clash].e)}).`;
  return null;
}
// The time box has minute precision, so 20:30 typed for a beer that follows one finished at
// 20:30:45 would clash with it. A time in the same minute as a neighbour's edge snaps onto that edge.
const sameMin = (a, c) => Math.floor(a / 60000) === Math.floor(c / 60000);
function snapBeer(s, e, ignore = -1) {
  if (state.start != null && s < state.start && sameMin(s, state.start)) s = state.start;
  if (isEnded() && e > state.end && sameMin(e, state.end)) e = state.end;
  sorted().forEach((x, i) => {
    if (i === ignore) return;
    if (s < x.e && s > x.s && sameMin(s, x.e)) s = x.e;
    if (e > x.s && e < x.e && sameMin(e, x.s)) e = x.s;
  });
  if (state.cur != null && e > state.cur && sameMin(e, state.cur)) e = state.cur;
  return { s, e };
}
function snapCur(t) {
  if (state.start != null && t < state.start && sameMin(t, state.start)) t = state.start;
  const b = sorted(), last = b.length ? b[b.length - 1].e : null;
  if (last != null && t < last && sameMin(t, last)) t = last;
  return t;
}
const beforeArrival = () => `To je před tvým příchodem (${clock(state.start)}). Nejdřív použij „Upravit čas příchodu“.`;

// ---------- Toast with undo ----------
let toastTimer, undoSnap;
function toast(msg, snap) {
  $('toastMsg').textContent = msg;
  undoSnap = snap;
  $('toastUndo').classList.toggle('hidden', !snap);
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 5000);
}
$('toastUndo').onclick = () => {
  if (undoSnap) { state = undoSnap.state; archive = undoSnap.archive; undoSnap = null; refresh(); }
  $('toast').classList.remove('show');
};
// Run a change with an undo snapshot taken first
function act(msg, fn) {
  const snap = snapshot();
  fn();
  refresh();
  toast(msg, snap);
}

// ---------- Tap-twice confirmation (browser confirm() is blocked in many mobile viewers) ----------
function tapTwice(btn, armedLabel, action) {
  if (btn.dataset.armed) {
    clearTimeout(btn._t);
    delete btn.dataset.armed;
    btn.textContent = btn._label;
    btn.classList.remove('armed');
    action();
    return;
  }
  btn.dataset.armed = '1';
  btn._label = btn.textContent;
  btn.textContent = armedLabel;
  btn.classList.add('armed');
  btn._t = setTimeout(() => {
    delete btn.dataset.armed;
    btn.textContent = btn._label;
    btn.classList.remove('armed');
  }, 3000);
}

// ---------- Time editor sheet ----------
// fields: [{ id, label, value }]; onSave(values{id:ms}) -> error string | undefined
let modalSave, modalFields;
function openTimeModal({ title, text, fields, onSave, extra = '' }) {
  $('mTitle').textContent = title;
  $('mText').textContent = text || '';
  $('mErr').textContent = '';
  modalFields = fields;
  $('mFields').innerHTML = extra + fields.map(f => `
    <div class="field">
      <label for="f_${f.id}">${f.label}</label>
      <div class="in">
        <input type="time" id="f_${f.id}" value="${toHM(f.value)}">
        <button class="q" data-f="${f.id}" data-m="-5">−5</button>
        <button class="q" data-f="${f.id}" data-m="0">Teď</button>
      </div>
      <div class="dayhint" id="fd_${f.id}"></div>
    </div>`).join('');
  // extra (e.g. checkboxes) goes below the time fields
  if (extra) { const box = $('mFields'); box.appendChild(box.firstElementChild); }
  modalSave = onSave;
  updateDayHints();
  $('modal').classList.remove('hidden');
}
// Resolve all fields of the sheet to timestamps (end first, start relative to it)
function resolveModalTimes() {
  const vals = {};
  let ref = Date.now();
  for (const f of [...modalFields].reverse()) {
    const v = $('f_' + f.id).value;
    let t = fromHM(v, ref);
    if (t == null) return null;
    // The time box has minute precision: "this minute" means exactly now,
    // and an untouched field keeps its exact stored time (with seconds)
    if (Math.abs(Date.now() - t) < 60000 && v === toHM(Date.now())) t = Date.now();
    else if (f.value != null && v === toHM(f.value)) t = f.value;
    vals[f.id] = t; ref = t;
  }
  return vals;
}
function dayName(t) {
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const d = new Date(t); d.setHours(0, 0, 0, 0);
  const diff = Math.round((d - d0) / 86400000);
  const wd = new Date(t).toLocaleDateString('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric' });
  return diff === 0 ? `Dnes (${wd})` : diff === -1 ? `Včera (${wd})` : diff === 1 ? `Zítra (${wd}) — v budoucnosti` : wd;
}
function updateDayHints() {
  const vals = resolveModalTimes() || {};
  modalFields.forEach(f => {
    const el = $('fd_' + f.id); if (!el) return;
    const t = vals[f.id];
    el.textContent = t == null ? '' : dayName(t) + (t > Date.now() + 60000 ? ' · později než teď' : '');
    el.classList.toggle('warn', t != null && (t > Date.now() + 60000 || new Date(t).toDateString() !== new Date().toDateString()));
  });
}
$('mFields').addEventListener('input', updateDayHints);
$('mFields').addEventListener('change', updateDayHints);
function closeModal() { $('modal').classList.add('hidden'); modalSave = null; }
$('mCancel').onclick = closeModal;
$('modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };
$('mFields').onclick = e => {
  const q = e.target.closest('button[data-f]'); if (!q) return;
  const inp = $('f_' + q.dataset.f), m = Number(q.dataset.m);
  inp.value = toHM(m === 0 ? Date.now() : (fromHM(inp.value) || Date.now()) + m * 60000);
  updateDayHints();
};
$('mOk').onclick = () => {
  // Parse fields in reverse so a start time is resolved relative to its finish time (handles midnight)
  const vals = resolveModalTimes();
  if (!vals) { $('mErr').textContent = 'Vyplň prosím všechny časy.'; return; }
  const err = modalSave(vals);
  if (err) { $('mErr').textContent = err; return; }
  closeModal();
};

// ---------- Actions ----------
$('startBtn').onclick = () => {
  const t = fromHM($('startTime').value) || Date.now();
  state = { active: true, start: t, cur: t, beers: [] };
  showTab('now');
  refresh();
};
$('arriveBtn').onclick = () => {
  const t = fromHM($('startTime').value) || Date.now();
  state = { active: true, start: t, cur: null, beers: [] };
  showTab('now');
  refresh();
};
$('editArriveBtn').onclick = () => openTimeModal({
  title: 'Čas příchodu', text: 'Kdy jsi dorazil (začátek sezení)?',
  fields: [{ id: 'a', label: 'Příchod', value: sessionStart() || Date.now() }],
  onSave: v => {
    if (v.a > Date.now() + 60000) return 'Ten čas je v budoucnosti.';
    const f = firstBeerStart();
    if (f != null && v.a > f && sameMin(v.a, f)) v.a = f;
    if (f != null && v.a > f) return `Musí být před začátkem prvního piva (${clock(f)}).`;
    act(`Příchod nastaven na ${clock(v.a)}`, () => { state.start = v.a; });
  }
});

function finishCurrent() {
  state.beers.push(withSize({ s: state.cur, e: Math.max(Date.now(), state.cur + 1000) }, state.curSm));
  state.cur = null; state.curSm = false;
}
function vibrate(ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} }

$('nextBtn').onclick = () => {
  vibrate(40);
  act(`Pivo #${state.beers.length + 1} dopito, další začalo`, () => { const sm = state.curSm; finishCurrent(); state.cur = Date.now(); state.curSm = sm; });
};
$('finishBtn').onclick = () => {
  vibrate(40);
  act(`Pivo #${state.beers.length + 1} dopito — pauza`, finishCurrent);
};
$('newBtn').onclick = () => {
  vibrate(20);
  act('Nové pivo začalo', () => { state.cur = Date.now(); state.curSm = lastSm(); });
};
$('newPastBtn').onclick = () => openTimeModal({
  title: 'Nové pivo', text: 'Kdy jsi ho dostal?',
  fields: [{ id: 's', label: 'Začátek', value: Date.now() }],
  onSave: v => {
    v.s = snapCur(v.s);
    const err = checkCurStart(v.s); if (err) return err;
    act(`Pivo začalo v ${clock(v.s)}`, () => { state.cur = v.s; state.curSm = lastSm(); });
  }
});
$('editCurBtn').onclick = () => openTimeModal({
  title: 'Aktuální pivo', text: 'Kdy jsi tohle pivo začal?',
  fields: [{ id: 's', label: 'Začátek', value: state.cur }],
  onSave: v => {
    v.s = snapCur(v.s);
    const err = checkCurStart(v.s); if (err) return err;
    act(`Začátek změněn na ${clock(v.s)}`, () => { state.cur = v.s; });
  }
});
$('cancelCurBtn').onclick = e => tapTwice(e.currentTarget, 'Jistě? Klepni znovu', () => {
  act('Aktuální pivo zrušeno', () => { state.cur = null; state.curSm = false; });
});
$('sizeBtn').onclick = () => {
  const sm = !state.curSm;
  act(sm ? 'Aktuální pivo je malé (0,3 l)' : 'Aktuální pivo je velké (0,5 l)', () => { state.curSm = sm; });
};

$('pastBtn').onclick = () => {
  const b = sorted();
  const lastEnd = b.length ? b[b.length - 1].e : null;
  const defEnd = state.cur != null ? state.cur : nowT();
  const defStart = lastEnd && defEnd - lastEnd >= 60000 ? lastEnd : defEnd - 20 * 60000;
  openTimeModal({
    title: 'Přidat dřívější pivo', text: 'Pivo, které už jsi dopil, ale nezapsal.',
    fields: [{ id: 's', label: 'Začátek', value: defStart }, { id: 'e', label: 'Dopito', value: defEnd }],
    extra: sizeBox(lastSm()),
    onSave: v => {
      Object.assign(v, snapBeer(v.s, v.e));
      const err = checkBeer(v.s, v.e); if (err) return err;
      const sm = $('smallChk').checked;
      act(`${sm ? 'Malé pivo' : 'Pivo'} přidáno (${clock(v.s)}–${clock(v.e)})`, () => { state.beers.push(withSize({ s: v.s, e: v.e }, sm)); });
    }
  });
};

$('undoBtn').onclick = () => {
  const b = sorted();
  // The newest beer is the one in hand: remove it, the finished ones stay finished
  if (state.cur != null) {
    act(`Pivo #${b.length + 1} (v ruce) smazáno`, () => { state.cur = null; state.curSm = false; });
    return;
  }
  if (!b.length) return;
  const last = b[b.length - 1];
  act(`Pivo #${b.length} smazáno`, () => { state.beers = state.beers.filter(x => x !== last); });
};

$('list').onclick = e => {
  const ed = e.target.closest('button[data-edit]');
  if (ed) {
    const i = Number(ed.dataset.edit), x = sorted()[i];
    return openTimeModal({
      title: `Upravit pivo #${i + 1}`, text: 'Oprav, kdy jsi pivo začal a dopil.',
      fields: [{ id: 's', label: 'Začátek', value: x.s }, { id: 'e', label: 'Dopito', value: x.e }],
      extra: sizeBox(x.sm),
      onSave: v => {
        Object.assign(v, snapBeer(v.s, v.e, i));
        const err = checkBeer(v.s, v.e, i); if (err) return err;
        const sm = $('smallChk').checked;
        act(`Pivo #${i + 1} upraveno`, () => {
          const t = state.beers.find(y => y.s === x.s && y.e === x.e);
          t.s = v.s; t.e = v.e;
          if (sm) t.sm = true; else delete t.sm;
        });
      }
    });
  }
  const del = e.target.closest('button[data-del]');
  if (del) {
    const i = Number(del.dataset.del), x = sorted()[i];
    tapTwice(del, 'Jistě?', () => act(`Pivo #${i + 1} smazáno`, () => {
      state.beers = state.beers.filter(y => !(y.s === x.s && y.e === x.e));
    }));
  }
};

// ---------- Toilet counter ----------
function checkPee(t) {
  const s = sessionStart();
  if (t > nowT() + 60000) return isEnded() ? `To je po konci sezení (${clock(state.end)}).` : 'Ten čas je v budoucnosti.';
  if (s != null && t < s) return `To je před začátkem sezení (${clock(s)}).`;
  return null;
}
$('peeBtn').onclick = () => {
  vibrate(30);
  act(`Návštěva záchodu #${(state.pees || []).length + 1} zapsána 💧`, () => { (state.pees = state.pees || []).push(Date.now()); });
};
$('peePastBtn').onclick = () => openTimeModal({
  title: 'Přidat návštěvu záchodu', text: 'Kdy jsi byl?',
  fields: [{ id: 'p', label: 'Čas', value: isEnded() ? state.end : Date.now() }],
  onSave: v => {
    const err = checkPee(v.p); if (err) return err;
    act(`Návštěva záchodu přidána v ${clock(v.p)}`, () => { (state.pees = state.pees || []).push(v.p); });
  }
});
$('peeUndoBtn').onclick = () => {
  const p = (state.pees || []).slice().sort((a, c) => a - c);
  if (!p.length) return;
  const last = p[p.length - 1];
  act('Poslední návštěva záchodu smazána', () => { state.pees = state.pees.filter(x => x !== last); });
};
