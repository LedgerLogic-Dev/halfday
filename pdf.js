// Writes a small, plain PDF report. No library needed: text, lines and pages only.
(function (root) {
  const W = 595, HT = 842, M = 48;
  // The built-in PDF fonts only cover Latin text, so anything else becomes "?".
  const esc = s => String(s).replace(/[\u00a0\u202f]/g, ' ').replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, '\\$&');

  // blocks: { type:'title'|'heading'|'text', text } or { type:'table', cols:[{label,x}], rows:[[...]] }
  function build(blocks) {
    const pages = []; let out, y;
    const page = () => { out = []; pages.push(out); y = HT - M; };
    const text = (s, x, size, bold) => out.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${y} Td (${esc(s)}) Tj ET`);
    const need = h => { if (y - h < M) { page(); return true; } return false; };
    page();
    for (const b of blocks) {
      if (b.type === 'table') {
        const head = () => { y -= 16; b.cols.forEach(c => text(c.label, M + c.x, 10, true)); y -= 5; out.push(`0.7 G ${M} ${y} m ${W - M} ${y} l S`); };
        need(50); head();
        for (const r of b.rows) { if (need(16)) head(); y -= 15; r.forEach((v, i) => text(v, M + b.cols[i].x, 10)); }
        y -= 8;
      } else {
        const size = { title: 22, heading: 14, text: 11 }[b.type], gap = { title: 24, heading: 30, text: 16 }[b.type];
        need(b.type === 'heading' ? 90 : gap); y -= gap; text(b.text, M, size, b.type !== 'text');
      }
    }
    const objs = ['<< /Type /Catalog /Pages 2 0 R >>',
      `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'];
    pages.forEach((p, i) => {
      p.push(`BT /F1 9 Tf ${W - M - 50} 28 Td (Page ${i + 1} of ${pages.length}) Tj ET`);
      const s = p.join('\n');
      objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${HT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
        `<< /Length ${s.length} >>\nstream\n${s}\nendstream`);
    });
    let pdf = '%PDF-1.4\n'; const at = [];
    objs.forEach((o, i) => { at.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const x = pdf.length;
    return pdf + `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
  }
  if (typeof module !== 'undefined') module.exports = { build }; else root.Pdf = { build };
})(typeof self !== 'undefined' ? self : this);
