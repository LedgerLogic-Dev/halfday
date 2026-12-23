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
      count: done.length, streak,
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

  // Checks a backup file completely before anything is replaced. Throws on bad data.
  function parseBackup(text, now) {
    const d = JSON.parse(text);
    const okGoal = g => Number.isFinite(g) && g >= 1 && g <= 72;
    if (!d || !Array.isArray(d.fasts) || !okGoal(d.goal)) throw new Error('Not a Halfday backup.');
    const out = [];
    d.fasts.forEach((f, i) => {
      if (!f) throw new Error('Not a Halfday backup.');
      const x = { id: 'i' + now + '-' + i, start: f.start, end: f.end == null ? null : f.end, goal: f.goal };
      const err = okGoal(x.goal) ? check(x, out, now) : 'Bad goal.';
      if (err) throw new Error('Entry ' + (i + 1) + ': ' + err);
      out.push(x);
    });
    return { goal: d.goal, fasts: out };
  }

  const api = { MIN, HOUR, MAX_WINDOW, sorted, cycles, stats, check, duration, clock, csv, parseBackup };
  if (typeof module !== 'undefined') module.exports = api; else root.Logic = api;
})(typeof self !== 'undefined' ? self : this);
