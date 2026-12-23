(() => {
  const L = Logic, H = L.HOUR, KEY = 'halfday';
  const $ = id => document.getElementById(id);
  const PLANS = [14, 16, 18, 20, 22, 23];
  let state = load(), view = 'timer', editing = null, weighing = null, range = 7, undoState = null, toastTimer;

  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY));
      if (d && Array.isArray(d.fasts)) return L.normalise(d);
    } catch (e) { console.error('Could not read saved fasts', e); }
    return L.normalise({});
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
    const goal = fasting ? last.fast.goal : L.goalFor(state, now);
    const next = fasting ? null : L.nextPlanned(state.schedule, now), nextText = next ? ` Next fast ${when(next.start)}.` : '';
    const split = Math.min(goal, 24) * 15, eatGoal = eating ? L.eatTarget(state, last.fast.end) : goal < 24 ? (24 - goal) * H : null;
    const text = (id, s) => { if ($(id).textContent !== s) $(id).textContent = s; };
    const left = (ms, target, word) => ms < target ? `${L.duration(target - ms + L.MIN - 1)} left` : `${L.duration(ms - target)} past ${word}`;

    arc($('fast-track'), 0, split); arc($('eat-track'), split, 360 - split);
    arc($('fast-fill'), 0, fasting ? split * Math.min(1, last.ms / (goal * H)) : eating ? split : 0);
    arc($('eat-fill'), split, eating && eatGoal ? (360 - split) * Math.min(1, last.eating.ms / eatGoal) : 0);

    if (fasting) {
      const prev = cs[cs.length - 2];
      text('phase', 'Fasting');
      text('phase-sub', `Began ${when(last.fast.start)}. Goal ${when(last.fast.start + goal * H)}.`);
      text('clock', L.clock(last.ms));
      text('remaining', left(last.ms, goal * H, 'goal'));
      text('fast-label', 'Fasting goal'); text('fast-value', hours(goal));
      text('eat-label', 'Last eating window');
      text('eat-value', prev && prev.eating.kind === 'done' ? L.duration(prev.eating.ms) : '–');
    } else {
      text('phase', eating ? 'Eating window' : 'Ready to fast');
      text('phase-sub', eating ? `Open since ${when(last.fast.end)}.${nextText}` : nextText.trim() || 'Start the timer after your last bite.');
      text('clock', eating ? L.clock(last.eating.ms) : '0:00:00');
      text('remaining', eating ? (eatGoal ? left(last.eating.ms, eatGoal, 'plan') : '') : `${hours(goal)} goal`);
      text('fast-label', eating ? 'Last fast' : 'Fasting goal'); text('fast-value', eating ? L.duration(last.ms) : hours(goal));
      text('eat-label', 'Planned window'); text('eat-value', eatGoal ? hours(eatGoal / H) : 'None');
    }
    text('toggle', fasting ? 'End fast' : 'Start fast');
    $('adjust').hidden = !fasting;
    remind(now, last, fasting);
  }
  $('toggle').onclick = toggle;
  function toggle() {
    const now = Date.now(), a = active();
    if (a) {
      const err = L.check({ ...a, end: now }, state.fasts, now);
      if (err) return toast(err);
      save({ ...state, fasts: state.fasts.map(f => f === a ? { ...f, end: now } : f) }, `Fast ended at ${L.duration(now - a.start)}.`);
    } else {
      const f = { id: newId(), start: now, end: null, goal: L.goalFor(state, now) };
      const err = L.check(f, state.fasts, now);
      if (err) return toast(err);
      save({ ...state, fasts: [...state.fasts, f] }, 'Fast started.');
    }
  }
  $('adjust').onclick = () => openEditor(active());

  // ---- History
  const tile = ([k, v, c]) => `<div><dt>${c ? `<i class="key ${c}"></i>` : ''}${k}</dt><dd>${v}</dd></div>`;
  function renderHistory() {
    const now = Date.now(), s = L.stats(state.fasts, now), d = ms => ms == null ? '–' : L.duration(ms);
    $('stats').hidden = !state.fasts.length;
    $('stats').innerHTML = [
      ['Average fast', d(s.avgFast), 'fast'], ['Average eating window', d(s.avgEating), 'eat']
    ].map(tile).join('');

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
    $('editor-title').textContent = editing.isNew ? 'Add a fast' : running ? 'Change this fast' : 'Edit fast';
    $('ed-start').value = toInput(editing.start);
    $('ed-end').value = running ? '' : toInput(editing.end);
    $('ed-goal').value = editing.goal;
    $('ed-end-row').hidden = running;
    $('ed-delete').hidden = !!editing.isNew;
    $('ed-error').textContent = '';
    summary();
    $('editor').showModal();
  }
  const draft = () => ({
    id: editing.id, goal: +$('ed-goal').value, start: fromInput($('ed-start'), editing.start),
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
    const d = draft(), err = L.check(d, state.fasts, Date.now()) || (L.okGoal(d.goal) ? null : 'Enter a goal from 1 to 72 hours.');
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
    renderSchedule();
  }
  function setGoal(goal) {
    // A running fast follows the new plan; finished fasts keep the goal they had.
    save({ ...state, goal, fasts: state.fasts.map(f => f.end == null ? { ...f, goal } : f) }, `Goal set to ${hours(goal)}.`);
  }
  $('plans').onclick = e => { const b = e.target.closest('[data-goal]'); if (b) setGoal(+b.dataset.goal); };
  $('custom').onsubmit = e => { e.preventDefault(); setGoal(+$('custom-hours').value); };

  function download(name, text, type) {
    // Phones handle the share sheet better than a download, especially from the Home Screen.
    const file = new File([text], name, { type });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file] }).catch(e => { if (e.name !== 'AbortError') toast('Could not share the file.'); });
      return;
    }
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
  $('erase').onclick = () => { if (confirm('Erase every fast and weight?')) save({ ...state, fasts: [], weights: [] }, 'Fasts and weights erased.'); };

  // ---- Charts and stats
  const shortDay = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const finished = () => L.cycles(state.fasts, Date.now()).filter(c => c.fast.end != null);
  const chartItems = cs => cs.map(({ fast, ms, eating }) => ({
    fast: ms / H, eat: eating.kind === 'gap' ? null : eating.ms / H, label: shortDay(fast.start),
    text: `${shortDay(fast.start)}: ${L.duration(ms)} fast${eating.kind === 'gap' ? '' : `, ${L.duration(eating.ms)} eating${eating.kind === 'live' ? ' so far' : ''}`}`
  }));
  const goalNow = () => L.goalFor(state, Date.now());
  function renderRecent() {
    const cs = finished().slice(-7);
    $('recent').hidden = !cs.length;
    if (cs.length && view === 'timer') Charts.cycles($('recent-chart'), chartItems(cs), goalNow(), 130);
  }
  function renderStats() {
    if (view !== 'stats') return;
    const now = Date.now(), all = finished(), cs = all.slice(-range), avg = xs => xs.length ? L.duration(xs.reduce((a, b) => a + b, 0) / xs.length) : '–';
    $('no-stats').hidden = !!all.length; $('fast-stats').hidden = !all.length;
    if (all.length) {
      document.querySelectorAll('#range button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.range === range));
      const windows = cs.filter(c => c.eating.kind === 'done').map(c => c.eating.ms), met = cs.filter(c => c.ms >= c.fast.goal * H).length;
      $('range-stats').innerHTML = [['Average fast', avg(cs.map(c => c.ms))], ['Average eating window', avg(windows)],
        ['Shortest eating window', windows.length ? L.duration(Math.min(...windows)) : '–'], ['Goals met', `${met} of ${cs.length}`]].map(tile).join('');
      $('goal-key').textContent = `Current goal ${hours(goalNow())}`;
      Charts.cycles($('chart'), chartItems(cs), goalNow(), 200);
      const s = L.stats(state.fasts, now);
      $('all-stats').innerHTML = [['Total fasted', L.duration(s.total)], ['Fasts completed', s.count], ['Longest fast', L.duration(s.longest)], ['Goals met in a row', s.streak]].map(tile).join('');
    }
    renderWeights();
  }
  $('range').onclick = e => { if (e.target.dataset.range) { range = +e.target.dataset.range; renderStats(); } };

  // ---- Weight. Stored in kg, shown in the chosen unit.
  const inUnit = kg => state.unit === 'lb' ? kg / L.KG_PER_LB : kg;
  const weight = kg => `${inUnit(kg).toFixed(1)} ${state.unit}`;
  const weightsByDate = () => [...state.weights].sort((a, b) => a.t - b.t);
  function renderWeights() {
    const ws = weightsByDate(), last = ws[ws.length - 1];
    $('weight-card').hidden = ws.length < 2;
    if (!last) { $('weight-summary').textContent = 'Log your weight now and then to see how it changes.'; $('weights').innerHTML = ''; return; }
    const change = last.kg - ws[0].kg;
    $('weight-summary').textContent = `Latest ${weight(last.kg)}.` + (ws.length > 1 ? ` ${Math.abs(inUnit(change)) < .05 ? 'No change' : `${change < 0 ? 'Down' : 'Up'} ${weight(Math.abs(change))}`} since ${shortDay(ws[0].t)}.` : '');
    if (ws.length > 1) Charts.line($('weight-chart'), ws.map(w => ({ t: w.t, v: inUnit(w.kg), label: shortDay(w.t), text: `${day(w.t)}: ${weight(w.kg)}` })), 160, `Weight over time in ${state.unit}. Every value is listed below.`);
    $('weights').innerHTML = ws.reverse().map(w => `<li><span><b>${weight(w.kg)}</b> &nbsp;${day(w.t)}</span><button class="text" data-weight="${w.id}" aria-label="Edit weight from ${day(w.t)}">Edit</button></li>`).join('');
  }
  function openWeigher(w) {
    weighing = w || { id: newId(), t: Date.now(), kg: null, isNew: true };
    $('weigher-title').textContent = weighing.isNew ? 'Add weight' : 'Edit weight';
    $('w-value').value = weighing.kg == null ? '' : inUnit(weighing.kg).toFixed(1);
    $('w-unit').value = state.unit; $('w-time').value = toInput(weighing.t);
    $('w-delete').hidden = !!weighing.isNew; $('w-error').textContent = '';
    $('weigher').showModal();
  }
  $('add-weight').onclick = () => openWeigher(null);
  $('weights').onclick = e => { const id = e.target.dataset.weight; if (id) openWeigher(state.weights.find(w => w.id === id)); };
  $('w-cancel').onclick = () => $('weigher').close();
  $('w-delete').onclick = () => { if (save({ ...state, weights: state.weights.filter(w => w.id !== weighing.id) }, 'Weight deleted.')) $('weigher').close(); };
  $('weigher-form').onsubmit = e => {
    e.preventDefault();
    const unit = $('w-unit').value, w = { id: weighing.id, t: fromInput($('w-time'), weighing.t), kg: $('w-value').value * (unit === 'lb' ? L.KG_PER_LB : 1) };
    if (!L.okWeight(w, Date.now())) { $('w-error').textContent = !Number.isFinite(w.t) || w.t > Date.now() ? 'Enter a date and time that is not in the future.' : 'Enter a weight from 20 to 500 kg (44 to 1,100 lb).'; return; }
    if (save({ ...state, unit, weights: [...state.weights.filter(x => x.id !== w.id), w] }, 'Weight saved.')) $('weigher').close();
  };

  // ---- Weekly schedule
  const WEEK = [1, 2, 3, 4, 5, 6, 0];
  const dayName = i => new Date(2026, 1, 1 + i).toLocaleDateString(undefined, { weekday: 'short' }); // 1 Feb 2026 was a Sunday
  function renderSchedule() {
    const s = state.schedule;
    $('schedule-on').checked = s.on; $('schedule').hidden = !s.on; $('remind').checked = state.remind;
    $('cal-week').disabled = !s.on || !s.days.some(d => d.on); $('cal-fast').disabled = !active();
    if ($('schedule').contains(document.activeElement)) return; // keep focus while someone is typing
    $('schedule').innerHTML = WEEK.map(i => { const d = s.days[i], n = dayName(i); return `<div class="day" data-day="${i}"><label><input type="checkbox" ${d.on ? 'checked' : ''}>${n}</label>
      <input type="time" value="${d.time}" aria-label="${n} start time" required><span class="hrs"><input type="number" min="1" max="23" step="0.5" value="${d.hours}" aria-label="${n} fast length in hours" required></span></div>`; }).join('');
  }
  $('schedule-on').onchange = e => save({ ...state, schedule: { ...state.schedule, on: e.target.checked } });
  $('schedule').onchange = e => {
    const row = e.target.closest('.day'), [on, time, hrs] = row.querySelectorAll('input');
    const d = { on: on.checked, time: time.value, hours: +hrs.value };
    if (!L.okDay(d)) { toast('Enter a start time and a length from 1 to 23 hours.'); return; }
    save({ ...state, schedule: { ...state.schedule, days: state.schedule.days.map((x, i) => i === +row.dataset.day ? d : x) } });
  };

  // ---- Reminders
  function remind(now, last, fasting) {
    if (!state.remind || !('Notification' in window) || Notification.permission !== 'granted') return;
    let key, text;
    if (fasting && now >= last.fast.start + last.fast.goal * H) { key = `goal-${last.fast.id}-${last.fast.goal}`; text = `You reached your ${hours(last.fast.goal)} goal.`; }
    else if (!fasting) {
      const due = L.planned(state.schedule, now, -1, 0).find(p => now >= p.start && now - p.start < 30 * L.MIN && !(last && last.fast.start > p.start - 3 * H));
      if (due) { key = `plan-${due.start}`; text = `Time to start your ${hours(due.hours)} fast.`; }
    }
    if (!key || localStorage.getItem('halfday-notified') === key) return;
    try { localStorage.setItem('halfday-notified', key); } catch (e) { return; }
    const opts = { body: text, icon: 'icons/icon-192.png', tag: key };
    navigator.serviceWorker.getRegistration().then(r => r ? r.showNotification('Halfday', opts) : new Notification('Halfday', opts)).catch(console.error);
  }
  $('remind').onchange = async e => {
    if (!e.target.checked) return save({ ...state, remind: false });
    const ok = 'Notification' in window && await Notification.requestPermission() === 'granted';
    if (ok) return save({ ...state, remind: true }, 'Notifications are on.');
    e.target.checked = false;
    toast('Notification' in window ? 'Notifications are blocked in your browser settings.' : 'Add Halfday to your Home Screen first, or use calendar reminders.');
  };
  $('cal-week').onclick = () => download('halfday-schedule.ics', L.ics(L.scheduleEvents(state.schedule, Date.now()), Date.now()), 'text/calendar');
  $('cal-fast').onclick = () => {
    const a = active(), goalAt = a.start + a.goal * H;
    if (goalAt <= Date.now()) return toast('This fast has already reached its goal.');
    download('halfday-goal.ics', L.ics([{ uid: 'fast-' + a.id, start: goalAt, title: `Fasting goal reached (${a.goal}h)` }], Date.now()), 'text/calendar');
  };

  // ---- PDF report. English dates, because the built-in PDF fonts only cover Latin letters.
  function report() {
    const now = Date.now(), s = L.stats(state.fasts, now), d = ms => ms == null ? '-' : L.duration(ms);
    const at = t => new Date(t).toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const blocks = [{ type: 'title', text: 'Halfday fasting report' }, { type: 'text', text: `Created ${at(now)}` }, { type: 'heading', text: 'Summary' },
      ...[`Fasts completed: ${s.count}`, `Total fasted: ${d(s.total)}`, `Average fast: ${d(s.avgFast)}`, `Average eating window: ${d(s.avgEating)}`, `Longest fast: ${d(s.longest)}`].map(text => ({ type: 'text', text }))];
    const cs = finished().reverse(), ws = weightsByDate().reverse();
    if (cs.length) blocks.push({ type: 'heading', text: 'Fasts and eating windows' }, {
      type: 'table', cols: [{ label: 'Fast began', x: 0 }, { label: 'Fast ended', x: 145 }, { label: 'Fasted', x: 290 }, { label: 'Goal', x: 350 }, { label: 'Eating window', x: 400 }],
      rows: cs.map(c => [at(c.fast.start), at(c.fast.end), d(c.ms), hours(c.fast.goal), c.eating.kind === 'done' ? d(c.eating.ms) : c.eating.kind === 'live' ? d(c.eating.ms) + ' so far' : 'Break'])
    });
    if (ws.length) blocks.push({ type: 'heading', text: 'Weight' }, { type: 'table', cols: [{ label: 'Measured', x: 0 }, { label: 'Weight', x: 145 }], rows: ws.map(w => [at(w.t), weight(w.kg)]) });
    return Pdf.build(blocks);
  }
  $('pdf').onclick = () => download('halfday-report.pdf', report(), 'application/pdf');

  // ---- Shell
  function render() { tick(); renderRecent(); renderHistory(); renderStats(); renderPlan(); }
  addEventListener('resize', () => { renderRecent(); renderStats(); });
  document.querySelector('nav').onclick = e => { if (e.target.dataset.view) show(e.target.dataset.view); };
  function show(v) {
    view = v;
    for (const n of ['timer', 'history', 'stats', 'plan']) $('view-' + n).hidden = n !== v;
    document.querySelectorAll('nav button').forEach(b => b.dataset.view === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
    render(); scrollTo(0, 0);
  }
  addEventListener('storage', e => { if (e.key === KEY || e.key === null) { state = load(); undoState = null; $('toast').hidden = true; render(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  setInterval(tick, 1000);
  setInterval(() => { if (view === 'history') renderHistory(); }, 60000);
  show('timer');
  // Quick actions from the app icon's long-press menu.
  const act = new URLSearchParams(location.search).get('do');
  if (act) {
    history.replaceState(null, '', location.pathname);
    if (act === 'start') active() ? toast('A fast is already running.') : toggle();
    if (act === 'end') active() ? toggle() : toast('No fast is running.');
  }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(console.error);
})();
