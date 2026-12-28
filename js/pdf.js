// v87 (Marshall, Dec 28): the PDF export, rebuilt. It used to photograph each page with html2canvas and paste the
// picture in, which took about a second a page, came out at 6 MB for nine races, went soft when zoomed and once lost
// the numbers behind every shaded cell. This walks the same laid-out print pages and draws them as real text and
// shapes: every box, border and line of type at the position the browser already worked out. Nothing here knows what
// a race is, so a column added to the grid shows up in the PDF by itself.
//
// The print pages are set in Helvetica/Arial while they are measured (see .print-root.capture in app.css), which is
// the PDF's own built-in font, so widths match and no font has to be embedded.

const PT = { w: 612, h: 792 }, MARGIN = 20;   // letter, points

function rgba(str) {
  const m = /rgba?\(([^)]+)\)/.exec(str || '');
  if (!m) return null;
  const v = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  return { r: v[0], g: v[1], b: v[2], a: v.length > 3 ? v[3] : 1 };
}
const WHITE = [255, 255, 255];
const over = (c, a, bg = WHITE) => [c.r, c.g, c.b].map((x, i) => Math.round(x * a + bg[i] * (1 - a)));   // see-through colour on what's behind it

// characters the PDF's built-in font has no glyph for are drawn as shapes
const SHAPES = '★☆✓→●';
const PLAIN = { '−': '-', '⟳': '', '⚠': '!', '\u00a0': ' ', '←': '<', '‑': '-', '″': '"' };

// does this browser have a font with Helvetica's widths (Helvetica, Arial, Liberation Sans)? 'n' is 0.556 em, 'W' 0.944
const SAME_METRICS = (() => {
  const c = document.createElement('canvas').getContext('2d'); c.font = '100px Helvetica, Arial, "Liberation Sans", sans-serif';
  return Math.abs(c.measureText('n').width - 55.6) < 0.5 && Math.abs(c.measureText('W').width - 94.4) < 0.6;
})();

function star(doc, x, y, r, solid) {
  const p = [];
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.42 : r; p.push([x + q * Math.cos(a), y + q * Math.sin(a)]); }
  doc.lines(p.slice(1).map((q, i) => [q[0] - p[i][0], q[1] - p[i][1]]), p[0][0], p[0][1], [1, 1], solid ? 'F' : 'S', true);
}
function shape(doc, ch, r, color, bold) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2, s = Math.min(r.w, r.h);
  doc.setFillColor(...color); doc.setDrawColor(...color);
  if (ch === '★' || ch === '☆') { doc.setLineWidth(s * 0.07); star(doc, cx, cy, s * 0.52, ch === '★'); return; }
  if (ch === '●') { doc.circle(cx, cy, s * 0.32, 'F'); return; }
  doc.setLineWidth(s * (bold ? 0.16 : 0.11));
  if (ch === '✓') { doc.lines([[s * 0.2, s * 0.22], [s * 0.4, -s * 0.55]], cx - s * 0.3, cy + s * 0.05); return; }
  const h = s * 0.2, x1 = r.x + r.w * 0.12, x2 = r.x + r.w * 0.88;   // →
  doc.line(x1, cy, x2, cy); doc.lines([[h, h], [-h, h]], x2 - h, cy - h);
}

export function drawPage(doc, page, fit) {
  const o = page.getBoundingClientRect(), k = fit.k;
  const R = (b) => ({ x: fit.x + (b.left - o.left) * k, y: fit.y + (b.top - o.top) * k, w: b.width * k, h: b.height * k });

  const box = (r, cs, alpha, bk) => {
    const bg = rgba(cs.backgroundColor), rad = Math.min((parseFloat(cs.borderTopLeftRadius) || 0) * k, r.w / 2, r.h / 2);
    if (bg && bg.a > 0 && r.w > 0 && r.h > 0) {
      doc.setFillColor(...over(bg, bg.a * alpha, bk));
      if (rad > 0.4) doc.roundedRect(r.x, r.y, r.w, r.h, rad, rad, 'F'); else doc.rect(r.x, r.y, r.w, r.h, 'F');
    }
    const side = ['Top', 'Right', 'Bottom', 'Left'].map((s) => ({ w: cs[`border${s}Style`] === 'none' ? 0 : (parseFloat(cs[`border${s}Width`]) || 0) * k, c: rgba(cs[`border${s}Color`]) }));
    const on = side.map((s) => s.w > 0 && s.c && s.c.a > 0);
    if (!on.some(Boolean)) return;
    const same = on.every(Boolean) && side.every((s) => Math.abs(s.w - side[0].w) < 0.01 && String(over(s.c, 1)) === String(over(side[0].c, 1)));
    if (same) {
      const w = side[0].w; doc.setDrawColor(...over(side[0].c, side[0].c.a * alpha, bk)); doc.setLineWidth(w);
      const q = Math.max(0, rad - w / 2);
      if (q > 0.4) doc.roundedRect(r.x + w / 2, r.y + w / 2, r.w - w, r.h - w, q, q, 'S'); else doc.rect(r.x + w / 2, r.y + w / 2, r.w - w, r.h - w, 'S');
      return;
    }
    side.forEach((s, i) => {
      if (!on[i]) return;
      doc.setFillColor(...over(s.c, s.c.a * alpha, bk));
      if (i === 0) doc.rect(r.x, r.y, r.w, s.w, 'F'); else if (i === 2) doc.rect(r.x, r.y + r.h - s.w, r.w, s.w, 'F');
      else doc.rect(i === 3 ? r.x : r.x + r.w - s.w, r.y, s.w, r.h, 'F');
    });
  };

  // small decorative ::before / ::after blocks (the gold bar beside a section title): placed by the flex row they sit in
  const pseudo = (el, r, cs, alpha) => {
    for (const w of ['::before', '::after']) {
      const p = getComputedStyle(el, w), pw = parseFloat(p.width) * k, ph = parseFloat(p.height) * k;
      if (p.content === 'none' || p.display === 'none' || p.position === 'absolute' || !(pw > 0 && ph > 0)) continue;
      const c = rgba(p.backgroundColor);
      if (!c || !c.a || !/flex/.test(cs.display) || w === '::after') continue;
      const inner = r.h - (parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth)) * k;
      doc.setFillColor(...over(c, c.a * alpha)); doc.rect(r.x + parseFloat(cs.paddingLeft) * k, r.y + (inner - ph) / 2, pw, ph, 'F');
    }
  };

  const range = document.createRange();
  const text = (node, cs, alpha, bk) => {
    const raw = node.nodeValue;
    if (!raw.trim()) return;
    const col = rgba(cs.color); if (!col) return;
    const color = over(col, col.a * alpha, bk), px = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 600, ital = cs.fontStyle === 'italic';
    const up = cs.textTransform === 'uppercase', runs = [];
    for (const m of raw.matchAll(/[★☆✓→●]|[^\s★☆✓→●]+/g)) {
      range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
      const b = range.getClientRects()[0];
      if (!b || !b.width) continue;
      const last = runs[runs.length - 1];
      if (!SHAPES.includes(m[0]) && last && !last.shape && Math.abs(last.top - b.top) < 1.5 && b.left >= last.right - 1) {
        last.t += (/\s/.test(raw.slice(last.end, m.index)) ? ' ' : '') + m[0]; last.right = b.right; last.end = m.index + m[0].length;
      } else runs.push({ t: m[0], shape: SHAPES.includes(m[0]), left: b.left, right: b.right, top: b.top, height: b.height, end: m.index + m[0].length });
    }
    for (const q of runs) {
      const r = R({ left: q.left, top: q.top, width: q.right - q.left, height: q.height });
      if (q.shape) { shape(doc, q.t, { ...r, y: r.y + r.h * 0.12, h: r.h * 0.76 }, color, bold); continue; }
      let t = [...q.t].map((c) => (c in PLAIN ? PLAIN[c] : c)).join('');
      if (up) t = t.toUpperCase();
      if (!t) continue;
      doc.setFont('helvetica', bold ? (ital ? 'bolditalic' : 'bold') : ital ? 'italic' : 'normal');
      doc.setFontSize(px * k); doc.setTextColor(...color);
      // the page was measured in a font with Helvetica's own widths, so only real letter-spacing has to be passed on; on
      // a device without one, spread the difference across the line so words still end where the browser ended them
      const charSpace = SAME_METRICS ? (parseFloat(cs.letterSpacing) || 0) * k : t.length > 1 ? (r.w - doc.getStringUnitWidth(t) * px * k) / t.length : 0;
      doc.text(t, r.x, r.y + r.h * 0.5 + px * k * 0.347, Math.abs(charSpace) > 0.004 ? { charSpace } : undefined);
    }
  };

  const walk = (el, alpha, bk) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || /^(INPUT|SELECT|TEXTAREA|SCRIPT|STYLE)$/.test(el.tagName)) return;
    const a = alpha * (parseFloat(cs.opacity) || 0);
    if (!a) return;
    const b = el.getBoundingClientRect(), r = R(b);
    if (cs.display !== 'inline' || el.getClientRects().length < 2) box(r, cs, a, bk);
    else for (const q of el.getClientRects()) box(R(q), cs, a, bk);
    const own = rgba(cs.backgroundColor), under = own && own.a ? over(own, own.a * a, bk) : bk;
    pseudo(el, r, cs, a);
    const clip = cs.overflowX !== 'visible' && b.width > 0 && b.height > 0;
    if (clip) {
      const rad = Math.min((parseFloat(cs.borderTopLeftRadius) || 0) * k, r.w / 2, r.h / 2);
      doc.saveGraphicsState();
      if (rad > 0.4) doc.roundedRect(r.x, r.y, r.w, r.h, rad, rad, null); else doc.rect(r.x, r.y, r.w, r.h, null);
      doc.clip(); doc.discardPath();
    }
    for (const c of el.childNodes) { if (c.nodeType === 3) text(c, cs, a, under); else if (c.nodeType === 1) walk(c, a, under); }
    if (clip) doc.restoreGraphicsState();
  };
  walk(page, 1, WHITE);
}

// The page width that lets the content print largest: wider means shorter, so there is a best trade against the paper.
function bestWidth(page, W, H) {
  let best = null;
  for (let w = 8.6; w <= 13.01; w += 0.4) {
    page.style.width = page.style.maxWidth = `${w}in`;
    const b = page.getBoundingClientRect(), k = Math.min(W / b.width, H / b.height);
    if (!best || k > best.k * 1.004) best = { w, k };
  }
  page.style.width = page.style.maxWidth = `${best.w}in`;
}

export async function pagesToPdf(jsPDF, pages, { title, progress = () => {} }) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter', compress: true });
  doc.setProperties({ title, creator: 'Harness Handicapper' });
  const W = PT.w - 2 * MARGIN, H = PT.h - 2 * MARGIN;
  for (let i = 0; i < pages.length; i++) {
    progress(`Page ${i + 1} of ${pages.length}`);
    await new Promise((r) => setTimeout(r, 0));   // let the progress line paint
    if (i) doc.addPage('letter', 'portrait');
    const pg = pages[i]; pg.style.zoom = '';
    bestWidth(pg, W, H);
    const b = pg.getBoundingClientRect(), k = Math.min(W / b.width, H / b.height);
    drawPage(doc, pg, { k, x: MARGIN + (W - b.width * k) / 2, y: MARGIN });
    pg.style.width = pg.style.maxWidth = '';
  }
  return doc.output('blob');
}
