const test = require('node:test'), assert = require('node:assert');
const L = require('../logic.js');
const at = (d, h, m = 0) => new Date(2026, 9, d, h, m).getTime();
const f = (id, start, end, goal = 16) => ({ id, start, end, goal });

test('eating window runs from one fast ending to the next beginning', () => {
  const c = L.cycles([f('b', at(2, 20), at(3, 12)), f('a', at(1, 20), at(2, 12, 30))], at(3, 15));
  assert.equal(c[0].ms, 16.5 * L.HOUR);
  assert.equal(c[0].eating.ms, 7.5 * L.HOUR);
  assert.equal(c[0].eating.kind, 'done');
  assert.equal(c[1].eating.ms, 3 * L.HOUR);
  assert.equal(c[1].eating.kind, 'live');
});
test('an active fast closes the previous window and has none of its own', () => {
  const c = L.cycles([f('a', at(1, 20), at(2, 12)), f('b', at(2, 19), null)], at(2, 23));
  assert.equal(c[0].eating.ms, 7 * L.HOUR);
  assert.equal(c[1].eating, null);
  assert.equal(c[1].ms, 4 * L.HOUR);
});
test('long breaks are not counted as eating windows', () => {
  const list = [f('a', at(1, 20), at(2, 12)), f('b', at(2, 20), at(3, 12)), f('c', at(20, 20), at(21, 12))];
  assert.equal(L.cycles(list, at(21, 13))[1].eating.kind, 'gap');
  assert.equal(L.stats(list, at(21, 13)).avgEating, 8 * L.HOUR);
});
test('streak counts back from the latest finished fast', () => {
  const s = L.stats([f('a', at(1, 20), at(2, 8)), f('b', at(2, 20), at(3, 12)), f('c', at(3, 20), at(4, 13))], at(4, 14));
  assert.equal(s.streak, 2); assert.equal(s.longest, 17 * L.HOUR);
});
test('empty history', () => assert.deepEqual(L.stats([], 1), { count: 0, streak: 0, avgFast: null, avgEating: null, longest: null }));
test('validation', () => {
  const now = at(5, 0), list = [f('a', at(1, 20), at(2, 12))];
  assert.match(L.check(f('x', at(2, 11), at(2, 15)), list, now), /overlaps/);
  assert.match(L.check(f('x', at(1, 10), null), list, now), /overlaps/);
  assert.match(L.check(f('x', at(3, 5), at(3, 4)), list, now), /after/);
  assert.match(L.check(f('x', at(6, 5), null), list, now), /future/);
  assert.match(L.check(f('x', NaN, null), list, now), /start time/);
  assert.equal(L.check(f('x', at(2, 12), at(2, 15)), list, now), null);
  assert.equal(L.check(f('a', at(1, 19), at(2, 13)), list, now), null);
});
test('formatting', () => {
  assert.equal(L.duration(7.5 * L.HOUR), '7h 30m'); assert.equal(L.duration(59 * L.MIN), '59m');
  assert.equal(L.clock(26 * L.HOUR + 61000), '26:01:01');
});
test('backup round trip, and bad files are refused', () => {
  const list = [f('a', at(1, 20), at(2, 12)), f('b', at(2, 20), null)];
  const b = L.parseBackup(JSON.stringify({ goal: 18, fasts: list }), at(3, 0));
  assert.equal(b.goal, 18); assert.equal(b.fasts.length, 2); assert.equal(b.fasts[1].end, null);
  assert.throws(() => L.parseBackup('{}', 1));
  assert.throws(() => L.parseBackup(JSON.stringify({ goal: 16, fasts: [list[0], list[0]] }), at(3, 0)), /overlaps/);
});
test('csv includes the eating window', () => {
  const lines = L.csv([f('a', at(1, 20), at(2, 12)), f('b', at(2, 20), at(3, 12))], at(3, 13)).split('\r\n');
  assert.ok(lines[1].endsWith('16.00,16,8.00')); assert.ok(lines[2].endsWith('16.00,16,'));
});
