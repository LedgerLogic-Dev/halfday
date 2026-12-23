// Small SVG charts. A line of text above each chart gives the values of the selected point;
// pointer, touch and arrow keys all move the selection.
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const el = (n, a, text) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (text != null) e.textContent = text; return e; };

  function frame(box, height, label, count, xAt, describe, mark) {
    const width = box.clientWidth || 340;
    const readout = document.createElement('p'); readout.className = 'readout'; readout.setAttribute('aria-live', 'polite');
    const svg = el('svg', { viewBox: `0 0 ${width} ${height}`, height, role: 'img', tabindex: 0, 'aria-label': label });
    box.replaceChildren(readout, svg);
    let sel = count - 1;
    const pick = i => { sel = Math.max(0, Math.min(count - 1, i)); readout.textContent = describe(sel); mark(sel); };
    const move = e => {
      const x = (e.clientX - svg.getBoundingClientRect().left) * width / svg.getBoundingClientRect().width;
      let best = 0; for (let i = 1; i < count; i++) if (Math.abs(xAt(i) - x) < Math.abs(xAt(best) - x)) best = i;
      pick(best);
    };
    svg.onpointermove = svg.onpointerdown = move;
    svg.onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); pick(sel + d); } };
    return { svg, width, start: () => pick(count - 1) };
  }
  function yAxis(svg, ticks, y, width, right, fmt) {
    for (const t of ticks) {
      svg.append(el('line', { x1: 0, x2: width - right, y1: y(t), y2: y(t), class: 'grid' }),
        el('text', { x: width, y: y(t) + 4, 'text-anchor': 'end' }, fmt(t)));
    }
  }
  const column = (x, y, w, h, r) => { r = Math.min(r, h, w / 2); return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`; };

  // items: [{ fast, eat (hours, or null), label, text }], oldest first
  function cycles(box, items, goal, height) {
    const R = 34, B = 20, T = 6, groups = [];
    const max = Math.max(goal, ...items.map(i => i.fast + (i.eat || 0)));
    const step = [6, 12, 24, 48, 96].find(s => max / s <= 5) || Math.ceil(max / 120) * 24;
    const top = Math.ceil(max / step) * step, y = v => T + (height - T - B) * (1 - v / top);
    const width = box.clientWidth || 340, band = (width - R) / items.length, w = Math.min(24, Math.max(1.5, band * .7));
    const xAt = i => band * (i + .5);
    const f = frame(box, height, `Fast and eating window lengths for the last ${items.length} fasts. The History tab lists every value.`,
      items.length, xAt, i => items[i].text, s => groups.forEach((g, i) => g.classList.toggle('selected', i === s)));
    const ticks = []; for (let t = 0; t <= top; t += step) ticks.push(t);
    yAxis(f.svg, ticks, y, width, R, t => t + 'h');
    items.forEach((it, i) => {
      const g = el('g', {}), x = xAt(i) - w / 2, yf = y(it.fast), h = y(0) - yf;
      if (it.eat) {
        g.append(el('rect', { x, y: yf, width: w, height: h, class: 'fast' }));
        const eh = yf - y(it.fast + it.eat) - 2;
        if (eh > 0) g.append(el('path', { d: column(x, y(it.fast + it.eat), w, eh, 4), class: 'eat' }));
      } else g.append(el('path', { d: column(x, yf, w, h, 4), class: 'fast' }));
      groups.push(g); f.svg.append(g);
      const edge = i === 0 || i === items.length - 1;
      if (items.length <= 7 || edge) f.svg.append(el('text', {
        x: items.length <= 7 ? xAt(i) : i ? width - R : 0, y: height - 4, 'text-anchor': items.length <= 7 ? 'middle' : i ? 'end' : 'start'
      }, it.label));
    });
    f.svg.append(el('line', { x1: 0, x2: width - R, y1: y(goal), y2: y(goal), class: 'goal' }));
    f.start();
  }

  // points: [{ t, v, label, text }], oldest first
  function line(box, points, height, label) {
    const R = 40, B = 20, T = 10, width = box.clientWidth || 340;
    const vs = points.map(p => p.v), lo0 = Math.min(...vs), hi0 = Math.max(...vs);
    const step = [1, 2, 5, 10, 20, 50, 100].find(s => (hi0 - lo0) / s <= 3) || 200;
    let lo = Math.floor(lo0 / step) * step, hi = Math.ceil(hi0 / step) * step; if (lo === hi) { lo -= step; hi += step; }
    const y = v => T + (height - T - B) * (1 - (v - lo) / (hi - lo));
    const t0 = points[0].t, span = points[points.length - 1].t - t0;
    const xAt = i => span ? 8 + (width - R - 16) * (points[i].t - t0) / span : (width - R) / 2;
    const dot = el('circle', { r: 5, class: 'dot' });
    const f = frame(box, height, label, points.length, xAt, i => points[i].text, i => { dot.setAttribute('cx', xAt(i)); dot.setAttribute('cy', y(points[i].v)); });
    const ticks = []; for (let t = lo; t <= hi; t += step) ticks.push(t);
    yAxis(f.svg, ticks, y, width, R, String);
    f.svg.append(el('polyline', { points: points.map((p, i) => `${xAt(i)},${y(p.v)}`).join(' '), class: 'trend' }), dot,
      el('text', { x: 0, y: height - 4 }, points[0].label));
    if (span) f.svg.append(el('text', { x: width - R, y: height - 4, 'text-anchor': 'end' }, points[points.length - 1].label));
    f.start();
  }
  window.Charts = { cycles, line };
})();
