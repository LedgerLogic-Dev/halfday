(() => {
  const L = Logic, H = L.HOUR, KEY = 'halfday';
  const $ = id => document.getElementById(id);
  const PLANS = [14, 16, 18, 20, 22, 23];
  let state = load(), view = 'timer', editing = null, undoState = null, toastTimer;

  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY));
      if (d && Array.isArray(d.fasts)) return d;
    } catch (e) { console.error('Could not read saved fasts', e); }
    return { goal: 16, fasts: [] };
  }
  function save(next, message) {
    const before = state;
    try { localStorage.setItem(KEY, JSON.stringify(next)); }
    catch (e) { toast('Could not save. This browser is blocking storage or is full.'); return false; }
    state = next;
    if (message) { undoState = before; toast(message, true); }
    else { undoState = null; $('toast').hidden = true; }
    render();
    return true;
  }
  function toast(text, undo = false) {
    $('toast').firstElementChild.textContent = text;
    $('toast').lastElementChild.hidden = !undo;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; undoState = null; }, 7000);
  }
  $('toast').lastElementChild.onclick = () => { if (undoState) save(undoState); };

  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const active = () => state.fasts.find(f => f.end == null);
  const day = t => new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const time = t => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '\u00a0');
  const when = t => (new Date(t).toDateString() === new Date().toDateString() ? 'today' : day(t)) + ' at ' + time(t);
  const hours = h => L.duration(h * H).replace(' 00m', '');

  // ---- Timer: one ring is one day, split into the fast and the eating window.
  function arc(el, from, len) {
    el.style.display = len > 0 ? '' : 'none';
    el.setAttribute('stroke-dasharray', `${len} ${360 - len}`);
    el.setAttribute('stroke-dashoffset', -from);
  }
  function tick() {
    const now = Date.now(), cs = L.cycles(state.fasts, now), last = cs[cs.length - 1];
    const fasting = !!last && last.fast.end == null;
    const eating = !!last && !fasting && last.eating.kind === 'live';
    const goal = fasting ? last.fast.goal : state.goal;
    const split = Math.min(goal, 24) * 15, eatGoal = goal < 24 ? 24 - goal : null;
    const text = (id, s) => { if ($(id).textContent !== s) $(id).textContent = s; };
    const left = (ms, target, word) => ms < target ? `${L.duration(target - ms + L.MIN - 1)} left` : `${L.duration(ms - target)} past ${word}`;

    arc($('fast-track'), 0, split); arc($('eat-track'), split, 360 - split);
    arc($('fast-fill'), 0, fasting ? split * Math.min(1, last.ms / (goal * H)) : eating ? split : 0);
    arc($('eat-fill'), split, eating && eatGoal ? (360 - split) * Math.min(1, last.eating.ms / (eatGoal * H)) : 0);

    if (fasting) {
      const prev = cs[cs.length - 2];
      text('phase', 'Fasting');
      text('phase-sub', `Began ${when(last.fast.start)}`);
      text('clock', L.clock(last.ms));
      text('remaining', left(last.ms, goal * H, 'goal'));
      text('fast-label', 'Fasting goal'); text('fast-value', hours(goal));
      text('eat-label', 'Last eating window');
      text('eat-value', prev && prev.eating.kind === 'done' ? L.duration(prev.eating.ms) : '–');
    } else {
      text('phase', eating ? 'Eating window' : 'Ready to fast');
      text('phase-sub', eating ? `Open since ${when(last.fast.end)}` : 'Start the timer after your last bite.');
      text('clock', eating ? L.clock(last.eating.ms) : '0:00:00');
      text('remaining', eating ? (eatGoal ? left(last.eating.ms, eatGoal * H, 'plan') : '') : `${hours(goal)} goal`);
      text('fast-label', eating ? 'Last fast' : 'Fasting goal'); text('fast-value', eating ? L.duration(last.ms) : hours(goal));
      text('eat-label', 'Planned window'); text('eat-value', eatGoal ? hours(eatGoal) : 'None');
    }
    text('toggle', fasting ? 'End fast' : 'Start fast');
    $('adjust').hidden = !fasting;
  }
  $('toggle').onclick = () => {
    const now = Date.now(), a = active();
    if (a) {
      const err = L.check({ ...a, end: now }, state.fasts, now);
      if (err) return toast(err);
      save({ ...state, fasts: state.fasts.map(f => f === a ? { ...f, end: now } : f) }, `Fast ended at ${L.duration(now - a.start)}.`);
    } else {
      const f = { id: newId(), start: now, end: null, goal: state.goal };
      const err = L.check(f, state.fasts, now);
      if (err) return toast(err);
      save({ ...state, fasts: [...state.fasts, f] }, 'Fast started.');
    }
  };
  $('adjust').onclick = () => openEditor(active());

  // ---- History
  function renderHistory() {
    const now = Date.now(), s = L.stats(state.fasts, now), d = ms => ms == null ? '–' : L.duration(ms);
    $('stats').hidden = !state.fasts.length;
    $('stats').innerHTML = [
      ['Average fast', d(s.avgFast), 'fast'], ['Average eating window', d(s.avgEating), 'eat'],
      ['Longest fast', d(s.longest)], ['Goals met in a row', s.streak]
    ].map(([k, v, c]) => `<div><dt>${c ? `<i class="key ${c}"></i>` : ''}${k}</dt><dd>${v}</dd></div>`).join('');

    if (!state.fasts.length) {
      $('history').innerHTML = '<div class="empty"><h2 style="margin:0">No fasts yet</h2><p>Start the timer or add a past fast. The eating window between two fasts is worked out for you.</p><button class="secondary" id="sample">Show me sample data</button></div>';
      $('sample').onclick = sample;
      return;
    }
    const rows = L.cycles(state.fasts, now).reverse().map(({ fast, ms, eating }) => {
      let eat = '–', note = 'After this fast', bar = '';
      if (eating && eating.kind === 'gap') { eat = '–'; note = 'Break in tracking'; }
      else if (eating) {
        const live = eating.kind === 'live';
        eat = L.duration(eating.ms);
        note = live ? `${time(eating.from)} to now` : `${time(eating.from)} to ${time(eating.to)}`;
        bar = `<i class="eat ${live ? 'live' : ''}" style="flex:${eating.ms / H} 0 0"></i>`;
      }
      return `<tbody><tr><td>${day(fast.start)}</td>
        <td>${L.duration(ms)}<small>${time(fast.start)} to ${fast.end == null ? 'now' : time(fast.end)}</small></td>
        <td>${eat}<small>${note}</small></td>
        <td><button class="text" data-edit="${fast.id}" aria-label="Edit fast from ${day(fast.start)}">Edit</button></td></tr>
        <tr aria-hidden="true"><td colspan="4" class="barcell"><div class="bar"><i class="fast ${fast.end == null ? 'live' : ''}" style="flex:${ms / H} 0 0"></i>${bar}</div></td></tr></tbody>`;
    }).join('');
    $('history').innerHTML = `<table><thead><tr><th>Started</th><th><i class="key fast"></i>Fasted</th><th><i class="key eat"></i>Eating window</th><th></th></tr></thead>${rows}</table>`;
  }
  $('history').onclick = e => {
    const id = e.target.dataset.edit;
    if (id) openEditor(state.fasts.find(f => f.id === id));
  };
  $('add').onclick = () => openEditor(null);

  function sample() {
    const base = new Date(); base.setHours(0, 0, 0, 0);
    // [days ago, start hour, fast length in hours]; the last fast ends just after noon, today if that has passed.
    const shift = Date.now() > +base + 12.2 * H ? 1 : 0;
    const fasts = [[7, 20, 16.2], [6, 19.5, 17.3], [5, 21, 14.6], [4, 18.75, 20.1], [3, 20.25, 16], [2, 19, 17.1]].map(([ago, h, len]) => {
      const s = new Date(base); s.setDate(s.getDate() - ago + shift); s.setMinutes(h * 60);
      return { id: newId(), start: +s, end: +s + Math.round(len * 60) * L.MIN, goal: 16 };
    });
    save({ ...state, fasts }, 'Sample data added.');
  }

  // ---- Editor
  const toInput = t => { const d = new Date(t); return new Date(t - d.getTimezoneOffset() * L.MIN).toISOString().slice(0, 16); };
  // Inputs only hold minutes, so keep the exact original time when the field was not changed.
  const fromInput = (el, original) => original != null && el.value === toInput(original) ? original : new Date(el.value).getTime();
  function openEditor(fast) {
    const now = Date.now();
    editing = fast || { id: newId(), start: now - (state.goal + 1) * H, end: now - H, goal: state.goal, isNew: true };
    const running = editing.end == null;
    $('editor-title').textContent = editing.isNew ? 'Add a fast' : running ? 'Change start time' : 'Edit fast';
    $('ed-start').value = toInput(editing.start);
    $('ed-end').value = running ? '' : toInput(editing.end);
    $('ed-end-row').hidden = running;
    $('ed-delete').hidden = !!editing.isNew;
    $('ed-error').textContent = '';
    summary();
    $('editor').showModal();
  }
  const draft = () => ({
    id: editing.id, goal: editing.goal, start: fromInput($('ed-start'), editing.start),
    end: editing.end == null ? null : fromInput($('ed-end'), editing.end)
  });
  function summary() {
    const now = Date.now(), d = draft();
    if (L.check(d, state.fasts, now)) { $('ed-summary').textContent = ''; return; }
    const cs = L.cycles([...state.fasts.filter(f => f.id !== d.id), d], now), i = cs.findIndex(c => c.fast.id === d.id);
    const parts = [`Fasted ${L.duration(cs[i].ms)}.`], before = cs[i - 1], after = cs[i].eating;
    if (before && before.eating.kind === 'done') parts.push(`Eating window before: ${L.duration(before.eating.ms)}.`);
    if (after && after.kind !== 'gap') parts.push(`After: ${L.duration(after.ms)}${after.kind === 'live' ? ' so far' : ''}.`);
    $('ed-summary').textContent = parts.join(' ');
  }
  $('ed-start').oninput = $('ed-end').oninput = () => { $('ed-error').textContent = ''; summary(); };
  $('editor-form').onsubmit = e => {
    e.preventDefault();
    const d = draft(), err = L.check(d, state.fasts, Date.now());
    if (err) { $('ed-error').textContent = err; return; }
    if (save({ ...state, fasts: [...state.fasts.filter(f => f.id !== d.id), d] }, 'Fast saved.')) $('editor').close();
  };
  $('ed-cancel').onclick = () => $('editor').close();
  $('ed-delete').onclick = () => {
    if (save({ ...state, fasts: state.fasts.filter(f => f.id !== editing.id) }, 'Fast deleted.')) $('editor').close();
  };

  // ---- Plan and data
  function renderPlan() {
    $('plans').innerHTML = PLANS.map(h => `<button data-goal="${h}" aria-pressed="${h === state.goal}">${h}:${24 - h}<small>${h}h fast, ${24 - h}h eating</small></button>`).join('');
    $('custom-hours').value = PLANS.includes(state.goal) ? '' : state.goal;
  }
  function setGoal(goal) {
    // A running fast follows the new plan; finished fasts keep the goal they had.
    save({ goal, fasts: state.fasts.map(f => f.end == null ? { ...f, goal } : f) }, `Goal set to ${hours(goal)}.`);
  }
  $('plans').onclick = e => { const b = e.target.closest('[data-goal]'); if (b) setGoal(+b.dataset.goal); };
  $('custom').onsubmit = e => { e.preventDefault(); setGoal(+$('custom-hours').value); };

  function download(name, text, type) {
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type }));
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  $('backup').onclick = () => download('halfday-backup.json', JSON.stringify(state, null, 2), 'application/json');
  $('export').onclick = () => download('halfday-history.csv', L.csv(state.fasts, Date.now()), 'text/csv');
  $('restore').onclick = () => $('file').click();
  $('file').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    try { const b = L.parseBackup(await file.text(), Date.now()); save(b, `Restored ${b.fasts.length} fasts.`); }
    catch (err) { toast('That file could not be restored. Nothing was changed.'); console.error(err); }
    e.target.value = '';
  };
  $('erase').onclick = () => { if (confirm('Erase every fast in your history?')) save({ ...state, fasts: [] }, 'History erased.'); };

  // ---- Shell
  function render() { tick(); renderHistory(); renderPlan(); }
  document.querySelector('nav').onclick = e => { if (e.target.dataset.view) show(e.target.dataset.view); };
  function show(v) {
    view = v;
    for (const n of ['timer', 'history', 'plan']) $('view-' + n).hidden = n !== v;
    document.querySelectorAll('nav button').forEach(b => b.dataset.view === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
    render(); scrollTo(0, 0);
  }
  addEventListener('storage', e => { if (e.key === KEY || e.key === null) { state = load(); undoState = null; $('toast').hidden = true; render(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  setInterval(tick, 1000);
  setInterval(() => { if (view === 'history') renderHistory(); }, 60000);
  show('timer');
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(console.error);
})();
