// Pure date maths, shared by the app and the tests. All times are epoch milliseconds.
(function (root) {
  const MIN = 60000, HOUR = 60 * MIN;
  // A gap longer than this means tracking stopped, not that someone ate for days.
  const MAX_WINDOW = 48 * HOUR;

  const sorted = fasts => [...fasts].sort((a, b) => a.start - b.start);

  // The eating window that follows a fast: from its end to the start of the next fast.
  // kind: 'done' (next fast began), 'live' (still open), 'gap' (too long to count), or null if still fasting.
  function eatingAfter(fast, next, now) {
    if (fast.end == null) return null;
    const to = next ? next.start : now;
    const ms = Math.max(0, to - fast.end);
    return { from: fast.end, to: next ? to : null, ms, kind: ms > MAX_WINDOW ? 'gap' : next ? 'done' : 'live' };
  }

  // Oldest first; each entry pairs a fast with the eating window after it.
  function cycles(fasts, now) {
    const list = sorted(fasts);
    return list.map((f, i) => ({
      fast: f, ms: (f.end == null ? now : f.end) - f.start, eating: eatingAfter(f, list[i + 1], now)
    }));
  }

  function stats(fasts, now) {
    const cs = cycles(fasts, now);
    const done = cs.filter(c => c.fast.end != null);
    const windows = done.filter(c => c.eating.kind === 'done');
    const avg = xs => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    let streak = 0;
    for (let i = done.length - 1; i >= 0 && done[i].ms >= done[i].fast.goal * HOUR; i--) streak++;
    return {
      count: done.length, streak, total: done.reduce((a, c) => a + c.ms, 0),
      avgFast: avg(done.map(c => c.ms)),
      avgEating: avg(windows.map(c => c.eating.ms)),
      longest: done.length ? Math.max(...done.map(c => c.ms)) : null
    };
  }

  // Returns an error message, or null when the fast can be saved.
  function check(fast, fasts, now) {
    if (!Number.isFinite(fast.start)) return 'Enter a start time.';
    if (fast.start > now) return 'The start time is in the future.';
    if (fast.end != null) {
      if (!Number.isFinite(fast.end)) return 'Enter an end time.';
      if (fast.end <= fast.start) return 'The end time must be after the start time.';
      if (fast.end > now) return 'The end time is in the future.';
    }
    const end = fast.end == null ? Infinity : fast.end;
    const clash = fasts.some(f => f.id !== fast.id && fast.start < (f.end == null ? Infinity : f.end) && f.start < end);
    return clash ? 'This overlaps another fast in your history.' : null;
  }

  function duration(ms) {
    const m = Math.floor(Math.max(0, ms) / MIN);
    return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm';
  }
  function clock(ms) {
    const s = Math.floor(Math.max(0, ms) / 1000), p = n => String(n).padStart(2, '0');
    return Math.floor(s / 3600) + ':' + p(Math.floor(s / 60) % 60) + ':' + p(s % 60);
  }

  function csv(fasts, now) {
    const h = ms => (ms / HOUR).toFixed(2), iso = t => new Date(t).toISOString();
    const rows = cycles(fasts, now).filter(c => c.fast.end != null).map(c => [
      iso(c.fast.start), iso(c.fast.end), h(c.ms), c.fast.goal, c.eating.kind === 'done' ? h(c.eating.ms) : ''
    ].join(','));
    return ['fast_start,fast_end,fast_hours,goal_hours,eating_window_hours', ...rows].join('\r\n');
  }


  // ---- Settings, weekly schedule and reminders
  const KG_PER_LB = 0.45359237;
  const okGoal = g => Number.isFinite(g) && g >= 1 && g <= 72;
  const okDay = d => !!d && /^([01]\d|2[0-3]):[0-5]\d$/.test(d.time) && Number.isFinite(d.hours) && d.hours >= 1 && d.hours <= 23;
  const okWeight = (w, now) => !!w && Number.isFinite(w.kg) && w.kg >= 20 && w.kg <= 500 && Number.isFinite(w.t) && w.t <= now;

  // Fills in anything an older save or backup does not have.
  function normalise(d) {
    const goal = okGoal(d.goal) ? d.goal : 16;
    const s = d.schedule && Array.isArray(d.schedule.days) && d.schedule.days.length === 7 && d.schedule.days.every(okDay) ? d.schedule : null;
    return {
      goal, fasts: d.fasts || [], weights: Array.isArray(d.weights) ? d.weights : [], unit: d.unit === 'lb' ? 'lb' : 'kg', remind: d.remind === true,
      schedule: s ? { on: s.on === true, days: s.days.map(x => ({ on: x.on === true, time: x.time, hours: x.hours })) }
        : { on: false, days: Array.from({ length: 7 }, () => ({ on: true, time: '20:00', hours: Math.min(goal, 23) })) }
    };
  }
  // Planned fasts whose start falls on the days around a time. Uses calendar days, so clock changes are safe.
  function planned(schedule, t, from, to) {
    const out = [];
    if (!schedule.on) return out;
    for (let i = from; i <= to; i++) {
      const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + i);
      const day = schedule.days[d.getDay()];
      if (!day.on) continue;
      const [h, m] = day.time.split(':').map(Number); d.setHours(h, m);
      out.push({ start: +d, hours: day.hours });
    }
    return out;
  }
  const nextPlanned = (schedule, t) => planned(schedule, t, 0, 7).find(p => p.start > t) || null;
  // A fast started now takes its goal from the closest planned fast, so starting a little early or late still counts.
  function goalFor(state, now) {
    const near = planned(state.schedule, now, -1, 1).filter(p => Math.abs(p.start - now) <= 12 * HOUR)
      .sort((a, b) => Math.abs(a.start - now) - Math.abs(b.start - now))[0];
    return near ? near.hours : state.goal;
  }
  // How long the eating window after a fast is meant to last, or null when the plan has none.
  function eatTarget(state, end) {
    if (state.schedule.on) {
      const n = nextPlanned(state.schedule, end + HOUR);
      return n && n.start - end <= MAX_WINDOW ? n.start - end : null;
    }
    return state.goal < 24 ? (24 - state.goal) * HOUR : null;
  }

  // Calendar file. events: [{ uid, start, title, weekly }]. Times have no zone, so they follow the phone's clock.
  function ics(events, now) {
    const p = n => String(n).padStart(2, '0');
    const local = t => { const d = new Date(t); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`; };
    const stamp = new Date(now).toISOString().replace(/[-:]|\.\d+/g, '');
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Halfday//EN', ...events.flatMap(e => [
      'BEGIN:VEVENT', `UID:${e.uid}@halfday`, `DTSTAMP:${stamp}`, `DTSTART:${local(e.start)}`, 'DURATION:PT5M', `SUMMARY:${e.title}`,
      ...(e.weekly ? ['RRULE:FREQ=WEEKLY'] : []), 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${e.title}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT'
    ]), 'END:VCALENDAR', ''].join('\r\n');
  }
  const scheduleEvents = (schedule, now) => planned(schedule, now, 0, 6).flatMap(p => {
    const day = new Date(p.start).getDay();
    return [{ uid: 'start-' + day, start: p.start, title: 'Start fasting', weekly: true },
      { uid: 'goal-' + day, start: p.start + p.hours * HOUR, title: `Fasting goal reached (${p.hours}h)`, weekly: true }];
  });

  // Checks a backup file completely before anything is replaced. Throws on bad data.
  function parseBackup(text, now) {
    const d = JSON.parse(text);
    if (!d || !Array.isArray(d.fasts) || !okGoal(d.goal)) throw new Error('Not a Halfday backup.');
    const out = [];
    d.fasts.forEach((f, i) => {
      if (!f) throw new Error('Not a Halfday backup.');
      const x = { id: 'i' + now + '-' + i, start: f.start, end: f.end == null ? null : f.end, goal: f.goal };
      const err = okGoal(x.goal) ? check(x, out, now) : 'Bad goal.';
      if (err) throw new Error('Entry ' + (i + 1) + ': ' + err);
      out.push(x);
    });
    const weights = (d.weights || []).map((w, i) => {
      if (!okWeight(w, now)) throw new Error('Bad weight entry ' + (i + 1) + '.');
      return { id: 'w' + now + '-' + i, t: w.t, kg: w.kg };
    });
    return normalise({ ...d, fasts: out, weights });
  }

  const api = { MIN, HOUR, MAX_WINDOW, sorted, cycles, stats, check, duration, clock, csv, parseBackup, KG_PER_LB, okGoal, okDay, okWeight, normalise, nextPlanned, planned, goalFor, eatTarget, ics, scheduleEvents };
  if (typeof module !== 'undefined') module.exports = api; else root.Logic = api;
})(typeof self !== 'undefined' ? self : this);
