// Harness program parsers — Trackmaster (standard + Platinum) and the standard USTA program — run on pdf.js text content.
// Port of parse_tm.py. Coordinates are in PDF points from the top-left, like pdfplumber.

export const TRACK_SIZE = { 'Á': 0.625, 'Â': 0.875, '½': 0.5, '1': 1.0 };

const isDigits = (s) => /^\d+$/.test(s || '');
// v61 (Marshall, Dec 19): coupled entries ("1" and "1A" — same owner/trainer, one betting interest) are rated as two
// horses. Internally 1A = 101, 1B = 201 … so they never collide with a real number; pgmLabel() shows them as "1A".
// betNum() folds an entry back to its betting interest (101 → 1) for grading tickets and payouts.
export const pgmFromText = (t) => { const m = String(t || '').trim().match(/^(\d{1,2})([A-Za-z]?)$/); return m ? +m[1] + (m[2] ? (m[2].toUpperCase().charCodeAt(0) - 64) * 100 : 0) : NaN; };
export const pgmLabel = (p) => (p >= 100 ? `${p % 100}${String.fromCharCode(64 + Math.floor(p / 100))}` : String(p ?? ''));
export const betNum = (p) => (p >= 100 ? p % 100 : p);
const isPgm = (s) => /^\d{1,2}[A-Za-z]?$/.test(s || '');
// v80 (Marshall, Dec 23): equipment changes the program flags between asterisks. This used to catch HOPPLES OFF
// but not HOPPLES BACK ON, so the only equipment note on the Dec 19 Yonkers card was dropped — and adding
// hopples matters as much as taking them off, especially on a trotter. Shoes, bridles and sulky changes are not
// in TrackMaster's text at all, so there is nothing to read for those.
const EQUIP_RE = /(HOPPLES?\s+(?:OFF|BACK ON|ON)|(?:1ST|FIRST) TIME HOPPLES|(?:1ST|FIRST) TIME LASIX|LASIX OFF)/gi;

// v121 (Dec 31): the small digit after a time is fifths of a second (27 and 4 = 27.8). It used to be added as tenths. Read as
// fifths, the winner's time plus the lengths behind gives each horse's own printed time on 98-100% of U.S. program lines;
// read as tenths, on about 60%.
export function tsec(main, fifth = null) {
  if (main == null) return null;
  const m = String(main).replace(/[^0-9]/g, '');
  if (!m) return null;
  const f = fifth && isDigits(fifth) ? parseInt(fifth, 10) : 0;
  if (m.length === 4) return +m[0] * 60 + +m.slice(1, 3) + +m[3] / 5;
  if (m.length === 3) {
    if ('12'.includes(m[0]) && +m.slice(1) < 60) return +m[0] * 60 + +m.slice(1) + f / 5;
    return +m.slice(0, 2) + +m[2] / 5;
  }
  if (m.length === 2) return +m + f / 5;
  if (m.length === 5) return +m[0] * 60 + +m.slice(1, 3) + +m[3] / 5;
  return null;
}

// Shown the way a program prints it: the digit after the point is fifths, so 112.6 seconds is 1:52.3
export function fmtTime(s) {
  if (s == null) return '—';
  const n = Math.round(s * 5), sec = Math.floor(n / 5), f = n - sec * 5;
  return sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}.${f}` : `${sec}.${f}`;
}

const FRAC = { '¼': 0.25, '½': 0.5, '¾': 0.75 };

export function parseMargin(tok) {
  const t = tok.replace(/º/g, '').replace(/x/g, '').replace(/i/g, '');
  if (!t) return null;
  if (t.startsWith('hd')) return 0.1;
  if (t.startsWith('ns')) return 0.05;
  if (t.startsWith('nk')) return 0.25;
  if (t.startsWith('ds')) return 25.0;
  const m = t.match(/^(\d*)([¼½¾]?)/);
  if (!m || (m[1] === '' && m[2] === '')) return null;
  const v = m[1] ? parseInt(m[1], 10) : 0;
  return v + (FRAC[m[2]] || 0);
}

export function parseCall(tokens, field) {
  const raw = tokens.join(' ');
  if (!raw.trim()) return null;
  const brk = raw.replace(/xp/g, 'x').includes('x');
  const parked = (raw.match(/º/g) || []).length;
  let s = raw.trim().replace(/^[^\d]+/, '').replace(/ /g, '');   // v121: any letters in front (im, ip, xip …), not just the common ones
  const m = s.match(/^(\d+)(.*)$/);
  if (!m) return { pos: null, margin: null, parked, brk, raw };
  const digits = m[1], rest = m[2];
  let pos, mar;
  if (tokens.length >= 2 && /^[^\d¼½¾]*\d{1,2}(p\d{1,2})?[^\d¼½¾]*$/.test(tokens[0].replace(/º/g, ''))) {
    pos = parseInt(tokens[0].match(/\d+/)[0], 10);   // "6p7" = crossed the line 6th, placed 7th: his 6th and his real margin
    mar = parseMargin(tokens.slice(1).join(''));
  } else {
    let rest2;
    if (digits.startsWith('10') && field && field >= 10 && digits.length >= 3) {
      pos = 10; rest2 = digits.slice(2) + rest;
    } else {
      pos = parseInt(digits[0], 10); rest2 = digits.slice(1) + rest;
    }
    mar = parseMargin(rest2);
  }
  return { pos, margin: pos === 1 ? 0.0 : mar, parked, brk, raw };
}

const wordsIn = (ws, x0, x1) => ws.filter((w) => w.x0 >= x0 && w.x0 < x1);

function numPair(ws) {
  ws = [...ws].sort((a, b) => a.x0 - b.x0);
  const nums = ws.map((w) => w.text);
  if (!nums.length) return [null, null];
  const last = nums[nums.length - 1];
  if (nums.length >= 2 && last.length === 1 && isDigits(last)) return [nums.slice(0, -1).join(''), last];
  return [nums[0], null];
}

function parsePPRow(ws) {
  ws = [...ws].sort((a, b) => a.x0 - b.x0);
  const txt = (a, b) => wordsIn(ws, a, b).map((w) => w.text).join(' ').trim();
  const row = { date: txt(55, 78), race_no: txt(78, 84) };
  const trk = wordsIn(ws, 83, 103).map((w) => w.text).join('').replace(/(ft|gd|sy|sl|my|wf|hy|fr)\d*$/, '');
  row.track = trk;
  row.size = TRACK_SIZE[trk.slice(-1)] ?? 0.625;
  row.cond = txt(103, 117).replace(/\d/g, '');
  row.purse = null;
  const p = txt(117, 135);
  if (isDigits(p)) row.purse = parseInt(p, 10);
  row.cls = txt(135, 172);
  const full = ws.map((w) => w.text).join(' ');
  row.scratched = full.includes('SCRATCHED');
  row.qua = row.cls.startsWith('QUA');
  if (row.scratched) return row;
  row.lead_q1 = tsec(...numPair(wordsIn(ws, 172, 189)));
  row.lead_q2 = tsec(...numPair(wordsIn(ws, 189, 201)));
  row.lead_q3 = tsec(...numPair(wordsIn(ws, 201, 215)));
  row.lead_fin = tsec(...numPair(wordsIn(ws, 215, 230)));
  const cr = txt(230, 241), sr = txt(241, 252);
  row.cr = isDigits(cr) ? parseInt(cr, 10) : null;
  row.sr = isDigits(sr) ? parseInt(sr, 10) : null;
  row.post_raw = txt(252, 272);
  const pm = row.post_raw.match(/\d+/);
  row.post = pm ? parseInt(pm[0], 10) : null;
  const fs = txt(588, 612);
  const field = isDigits(fs) ? parseInt(fs, 10) : null;
  row.field = field;
  const cols = [[272, 300], [300, 327], [327, 354], [354, 380], [380, 405]];
  const calls = cols.map(([a, b]) => {
    const toks = wordsIn(ws, a, b).map((w) => w.text);
    return toks.length ? parseCall(toks, field) : null;
  });
  row.calls = calls;
  const lq = numPair(wordsIn(ws, 405, 420));
  let ht = numPair(wordsIn(ws, 420, 434));
  let odds = txt(434, 449);
  const om0 = odds.match(/^(\d)(\d{3}\.\d)$/);
  if (om0 && ht[1] == null && ht[0] && ht[0].length === 3) { ht = [ht[0], om0[1]]; odds = om0[2]; }
  row.last_q = tsec(...lq);
  row.horse_time = tsec(...ht);
  row.odds_raw = odds;
  row.fav = odds.includes('*');
  const om = odds.match(/\d+\.\d/);
  row.odds = om ? parseFloat(om[0]) : null;
  const drvRaw = wordsIn(ws, 436, 500).filter((w) => !/^[*e]*\d+\.\d$/.test(w.text)).map((w) => w.text).join(' ');
  const dm = drvRaw.match(/([A-Z][\w'\-]*(?: [A-Z][\w'\-]*)?),\s*([A-Z][a-z]*\.?(?: [A-Z][a-z]*)?)/);
  if (dm) row.driver = `${dm[1]}, ${dm[2].replace(/(L|†)+$/, '').trim()}`;
  else { const d2 = drvRaw.match(/^([A-Z][\w'\-]+)/); row.driver = d2 ? d2[1] : ''; }
  const vm = txt(484, 500).replace(/†/g, '').match(/[+-]?\d+/g);
  row.var = vm ? parseInt(vm[vm.length - 1], 10) : null;
  row.brk = row.post_raw.includes('x') || calls.some((c) => c && c.brk) ||
    (full.split('Top')[0].includes('ds') && calls.some((c) => c && c.raw.includes('ds')));
  row.dnf = full.includes('dnf') || calls.filter(Boolean).map((c) => c.raw).join(' ').includes('pu');
  row.parked_calls = calls.slice(0, 4).filter((c) => c && c.parked >= 1).length;
  row.parked3w = calls.slice(0, 4).some((c) => c && c.parked >= 2);
  const f = calls[4];
  row.finish = f ? f.pos : null;
  row.beaten = f ? f.margin : null;
  const c1 = calls[0];
  if (c1 && row.lead_q1 != null && c1.pos) {
    const mar = c1.margin || 0;
    row.open_q = row.lead_q1 + 0.2 * (c1.pos > 1 ? mar : 0);
    row.open_pos = c1.pos;
  } else { row.open_q = null; row.open_pos = null; }
  // v43 (Marshall): "Middle Race" — the 1/4-pole-to-3/4-pole stretch (quarters 2+3 combined), computed as a
  // single elapsed span rather than two separately-approximated quarters summed (which would double-count a
  // margin the horse was already carrying at the first call). lead_q3 - lead_q1 is the leader's own elapsed
  // time over that stretch; adding 0.2s/length for the horse's margin CHANGE from the 1/4 call to the 3/4
  // call (not the raw margin at either call) nets out ground gained/lost specifically during that stretch.
  const c1b = calls[0], c3 = calls[2];
  row.midhalf_q = (c1b && c3 && row.lead_q1 != null && row.lead_q3 != null && c1b.pos && c3.pos)
    ? (row.lead_q3 - row.lead_q1) + 0.2 * ((c3.margin || 0) - (c1b.margin || 0))
    : null;
  return row;
}

function clusterRows(ws, anchors) {
  const out = new Map(anchors.map((a) => [a, []]));
  for (const w of ws) {
    let best = null, bd = Infinity;
    for (const a of anchors) {
      const d = w.top >= a - 1.6 ? Math.abs((w.top + 0.5) - (a + 3)) : 999;
      if (d < bd) { bd = d; best = a; }
    }
    if (best != null && w.top >= best - 1.6 && w.top < best + 7) out.get(best).push(w);
  }
  return out;
}

function parseStatsBox(ws) {
  const labels = ws.filter((w) => w.text === 'Life' || w.text === 'Off' || (w.text === 'Track' && w.x0 > 465 && w.x0 < 480) || (/^20\d\d$/.test(w.text) && w.x0 > 465 && w.x0 < 480))
    .sort((a, b) => a.top - b.top);
  const res = {};
  for (const lab of labels) {
    const t0 = lab.top;
    const band = ws.filter((w) => w.x0 >= 478 && w.top >= t0 - 1.8 && w.top <= t0 + 1.8 && w !== lab).sort((a, b) => a.x0 - b.x0);
    const nums = (band.filter((w) => w.x0 < 530 && !w.text.startsWith('$') && (w.text.includes('~') || isDigits(w.text))).sort((a, b) => a.x0 - b.x0)
      .map((w) => w.text).join(' ').match(/\d+/g) || []).map(Number);
    const st = {};
    if (nums.length >= 4) Object.assign(st, { starts: nums[0], wins: nums[1], places: nums[2], shows: nums[3] });
    const earn = band.filter((w) => w.text.startsWith('$')).map((w) => w.text);
    st.earnings = earn.length ? parseInt(earn[0].replace(/[$,]/g, ''), 10) : 0;
    // mark area: <time> [fifth] <track…> <age>[Q]   e.g. "154 3 YR ½ 5Q" or "150 3 PcD Á 9"
    const tail = band.filter((w) => w.x0 >= 545 && !w.text.startsWith('$') && w.text !== 'L5').sort((a, b) => a.x0 - b.x0).map((w) => w.text);
    const mm = tail.join(' ').match(/^(\d{3,4})(?:\s+(\d))?\s*([A-Za-z]+\s*[½ÁÂ1]?)\s*(\d+Q?)?/);
    if (mm && lab.text !== 'Off') {
      st.mark = tsec(mm[1], mm[1].length === 3 ? mm[2] || null : null);
      st.mark_track = mm[3].replace(/\s+/g, '');
      st.mark_size = TRACK_SIZE[st.mark_track.slice(-1)] ?? 0.625;
      st.mark_q = !!(mm[4] && mm[4].includes('Q'));
    }
    if (!(lab.text in res)) res[lab.text] = st;
  }
  return res;
}

const titleCase = (s) => s.toLowerCase().replace(/(^|[^a-z])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/'S\b/g, "'s");

// v62 (Marshall, Dec 19 — speed): every page's words are extracted once and kept. Format detection reads the
// first pages, then the real parser read them all over again — pages 1-12 were being text-extracted twice.
// cachePages() also warms them several at a time instead of strictly one after another: pdf.js does the work in
// a worker, so waiting for each page in turn left most of that time idle. Same words out, roughly half the wait.
const WORD_CACHE = new WeakMap();
export async function wordsOf(pdfDoc, pn) {
  let m = WORD_CACHE.get(pdfDoc);
  if (!m) { m = new Map(); WORD_CACHE.set(pdfDoc, m); }
  let v = m.get(pn);
  if (!v) { v = pageWords(await pdfDoc.getPage(pn)); m.set(pn, v); }   // store the promise: two callers share one read
  return v;
}
export async function cachePages(pdfDoc, upTo = pdfDoc.numPages, batch = 12) {
  for (let i = 1; i <= upTo; i += batch) {
    const jobs = [];
    for (let pn = i; pn < i + batch && pn <= upTo; pn++) jobs.push(wordsOf(pdfDoc, pn));
    await Promise.all(jobs);
  }
}
// Turn one pdf.js page into pdfplumber-like words.
export async function pageWords(page) {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const words = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const [, , c, d, e, f] = it.transform;
    const size = Math.hypot(c, d);
    const top = vp.height - f - 0.8 * size;
    const str = it.str;
    const n = str.length;
    const cw = n ? it.width / n : 0;
    const re = /\S+/g;
    let m;
    while ((m = re.exec(str))) {
      words.push({ text: m[0], x0: e + cw * m.index, top, size, font: it.fontName });
    }
  }
  return { words, height: vp.height };
}

// Which program is this? USTA "Race Page" programs (Crystal Reports, used by most tracks) vs Trackmaster.
export function isUSTA(ws) {
  return ws.some((w) => /^Tr-[A-Z]/.test(w.text)) && ws.some((w) => /^STARTS-\$/.test(w.text));
}

// Woodbine / Standardbred Canada program ("ASK FOR HORSE BY PROGRAM NUMBER", °C temps, Wbs7/8 track codes)
export function isWoodbine(ws) {
  const t = new Set(ws.map((w) => w.text));
  return t.has('ASK') && t.has('PROGRAM') && t.has('NUMBER') && ws.some((w) => w.text.includes('CCndVar'));
}

// v121: programs saved before times were read as fifths get the same correction, so nothing has to be loaded again
const toFifths = (t) => (t == null ? t : Math.floor(t + 1e-6) + Math.round((t - Math.floor(t + 1e-6)) * 10) / 5);
export function fixTimes(card) {
  if (!card || card.tv === 2 || !card.races) return false;
  for (const r of card.races) for (const h of r.horses || []) {
    for (const st of Object.values(h.stats || {})) if (st && st.mark != null) st.mark = toFifths(st.mark);
    for (const p of h.pp || []) {
      for (const k of ['lead_q1', 'lead_q2', 'lead_q3', 'lead_fin', 'last_q', 'horse_time']) if (p[k] != null) p[k] = toFifths(p[k]);
      if (p.ind_q) p.ind_q = p.ind_q.map(toFifths);
      const [c1, , c3] = p.calls || [], gap = (c) => (c.pos > 1 ? c.margin || 0 : 0);
      if (p.open_q != null) p.open_q = c1 && p.lead_q1 != null && c1.pos ? p.lead_q1 + 0.2 * gap(c1) : p.ind_q ? p.ind_q[0] : p.open_q;
      if (p.midhalf_q != null) p.midhalf_q = p.ind_q ? p.ind_q[1] + p.ind_q[2] : p.lead_q3 - p.lead_q1 + 0.2 * ((c3.margin || 0) - (c1.margin || 0));
      if (card.format !== 'trackmaster' && p.sr != null) p.sr = usaSR(p.horse_time, p.size, (p.var || 0) / 5);
    }
  }
  card.tv = 2;
  return true;
}

export async function parseProgram(pdfDoc, name = '') {
  const card = await readProgram(pdfDoc, name);
  if (card) card.tv = 2;
  return card;
}
async function readProgram(pdfDoc, name) {
  await cachePages(pdfDoc);
  // look past cover, ads and how-to-bet pages for the first race page
  for (let pn = 1; pn <= Math.min(12, pdfDoc.numPages); pn++) {
    const { words } = await wordsOf(pdfDoc, pn);
    if (isWoodbine(words)) return parseWoodbine(pdfDoc, name);
    if (isUSTA(words)) return parseUSTA(pdfDoc);
  }
  const card = { track: null, date: null, races: [], format: 'trackmaster' };
  for (let pn = 1; pn <= pdfDoc.numPages; pn++) {
    const { words: ws, height } = await wordsOf(pdfDoc, pn);
    if (!ws.length) continue;
    const head = ws.filter((w) => w.top < 28).sort((a, b) => a.x0 - b.x0).map((w) => w.text).join(' ');
    const hm = head.match(/([A-Z ]+?)\s+-\s+([A-Z]+DAY, [A-Z]+ \d+, \d{4})/);
    if (hm && !card.track) { card.track = titleCase(hm[1].trim()); card.date = titleCase(hm[2]); }
    if (!card.post_stats && ws.some((w) => w.text === 'POSITION') && ws.some((w) => w.text === 'STATISTICS')) {
      const hdr = ws.find((w) => w.text === 'STATISTICS');
      const stop = ws.find((w) => w.text === 'DRIVERS' && w.top > hdr.top);
      const rowsBy = {};
      for (const w of ws) if (w.x0 > 355 && w.x0 < 595 && w.top > hdr.top + 4 && (!stop || w.top < stop.top - 4) && /^-?\d+$/.test(w.text)) (rowsBy[Math.round(w.top)] ||= []).push(w);
      const rowsN = Object.keys(rowsBy).map(Number).sort((a, b) => a - b).map((t) => rowsBy[t].sort((a, b) => a.x0 - b.x0).map((w) => +w.text)).filter((r) => r.length >= 8);
      // first row of numbers is the post header 1..10, then win% / roi% / starts for fast, off and last-30 tracks
      const body = rowsN[0] && rowsN[0].every((x, i) => x === i + 1) ? rowsN.slice(1) : rowsN;
      const block = (i) => (body[i * 3] ? { win: body[i * 3], roi: body[i * 3 + 1] || null, starts: body[i * 3 + 2] || null } : null);
      card.post_stats = { fast: block(0), off: block(1), last30: block(2) };
    }
    const rn = ws.filter((w) => w.size > 33 && w.top < 45 && isDigits(w.text));
    const footTxt = ws.filter((w) => w.top > height - 40).sort((a, b) => a.x0 - b.x0).map((w) => w.text).join(' ');
    const fm = footTxt.match(/Race (\d+)\s*-\s*Page/);
    // Program-number digit box shrinks from size ~30.6 to ~20.4 when the number is two digits (e.g. "10"),
    // to keep it fitting the same fixed-width box as a single digit.
    const hasHorses = ws.some((w) => w.size > 18 && w.size < 33 && w.x0 < 40 && isDigits(w.text));
    let race;
    if (rn.length) {
      race = { number: parseInt(rn[0].text, 10) };
    } else if (hasHorses && card.races.length) {
      // continuation page: more horses for the race started on an earlier page
      const n = fm ? parseInt(fm[1], 10) : card.races[card.races.length - 1].number;
      race = card.races.find((r) => r.number === n);
      if (!race) continue;
      race._cont = true;
    } else continue;
    const isCont = !rn.length;
    if (!isCont) {
    const pm = head.match(/PURSE \$([\d,]+)/);
    race.purse = pm ? parseInt(pm[1].replace(/,/g, ''), 10) : null;
    const top = ws.filter((w) => w.top < 70);
    race.gait = (top.find((w) => w.text === 'PACE' || w.text === 'TROT') || {}).text || '';
    const byLine = [...top].sort((a, b) => (Math.round(a.top) - Math.round(b.top)) || (a.x0 - b.x0));
    race.conditions = byLine.filter((w) => w.x0 >= 150 && w.x0 < 462 && w.top > 30 && w.top < 62).map((w) => w.text).join(' ');
    race.wagers = byLine.filter((w) => w.x0 >= 455 && w.top > 30 && w.top < 62).map((w) => w.text).join(' ');
    const pt = byLine.filter((w) => w.top > 28).map((w) => w.text).join(' ');
    const m = pt.match(/POST\s*-\s*([\d:]+)\s+CR\s+(\d+)/);
    race.post_time = m ? m[1] : '';
    race.cr = m ? parseInt(m[2], 10) : null;
    race.horses = [];
    }
    const footTops = ws.filter((w) => w.text === 'Help' || w.text === '©').map((w) => w.top);
    const footer = footTops.length ? Math.min(...footTops) : height;
    const nums = ws.filter((w) => w.size > 18 && w.size < 33 && w.x0 < 40 && w.top > (isCont ? 10 : 60) && isPgm(w.text)).sort((a, b) => a.top - b.top);
    const horses = race.horses;
    nums.forEach((nw, i) => {
      const b0 = nw.top - 21;
      const b1 = i + 1 < nums.length ? nums[i + 1].top - 21 : footer;
      const bw = ws.filter((w) => w.top >= b0 && w.top < b1);
      const h = { pgm: pgmFromText(nw.text) };
      let namew = bw.filter((w) => w.size > 12 && w.size < 14).sort((a, b) => a.x0 - b.x0);
      // v70 (Marshall, Dec 21): TrackMaster shrinks the type for a long name, dropping it out of the 12-14pt
      // window above and leaving the horse with no name at all (Hurrikanekingjames, Calicojack Hanover). Fall
      // back to the largest type on the block's own top line, left of the pedigree column — the name is always
      // the biggest text there. Only runs when the window found nothing, so names that already parse are
      // untouched.
      const clean = (t) => t.replace(/[®Â†Ã]/g, '').replace(/\s+/g, ' ').trim();
      let name = namew.map((w) => w.text).join(' ');
      // A long name is set at 11pt instead of 13 (HURRIKANEKINGJAMES, CALICOJACK HANOVER) and so falls outside
      // the window above — but the ® / Â markers beside it are 13.1 and 12.95, so the filter still matched those
      // and the horse came out named nothing at all. When the cleaned name is empty, read the name line itself:
      // the name column only, above the Driver/Trainer line, over 10pt to leave out the 6.9pt owner and pedigree
      // text and the 9.2pt claiming price. The program number (20-30pt) sits left of the column at x0 ~22.
      if (!clean(name)) {
        const wide = bw.filter((w) => w.x0 >= 40 && w.x0 < 236 && w.size > 10 && w.top < nw.top + 6).sort((a, b) => a.x0 - b.x0);
        if (clean(wide.map((w) => w.text).join(' '))) { namew = wide; name = wide.map((w) => w.text).join(' '); }
      }
      h.lasix = name.includes('Â');
      h.name = clean(name);
      const ml = bw.find((w) => w.x0 < 40 && /^\d+\/\d+$/.test(w.text));
      h.ml = ml ? ml.text : '';
      if (h.ml) { const [a, b] = h.ml.split('/').map(Number); h.ml_dec = b ? a / b : null; } else h.ml_dec = null;
      const clm = bw.find((w) => w.x0 < 48 && w.text.startsWith('$'));
      h.claim = clm ? clm.text : '';
      const nameTop = namew.length ? namew[0].top + 1.5 : 0;
      const ped = bw.filter((w) => w.x0 >= 236 && w.x0 < 470 && w.size > 6.8 && w.size < 7.3 && Math.abs(w.top - nameTop) < 3)
        .sort((a, b) => a.x0 - b.x0);
      h.pedigree = ped.map((w) => w.text).join(' ');
      const sa = h.pedigree.match(/^(\w+) (\w) (\d+)/);
      h.sex = sa ? sa[2] : ''; h.age = sa ? parseInt(sa[3], 10) : null;
      h.driver = ''; h.trainer = ''; h.drv_w = null; h.trn_w = null; h.drv_udr = null; h.trn_st = null; h.earn_l5 = null;
      const dl = bw.find((w) => (w.text === 'Driver' || w.text === 'Driver:') && w.x0 < 60);
      let rowsStart = b0 + 25;
      if (dl && dl.text === 'Driver:') {
        // Platinum: "Driver: JIM TAGGART JR silks   Trainer: CHRIS LEFEBVRE", stats on "Last365" lines below
        const line = bw.filter((w) => Math.abs(w.top - dl.top) < 2.5).sort((a, b) => a.x0 - b.x0);
        const caps = (arr) => { const out = []; for (const w of arr) { const t = w.text; if ((t === t.toUpperCase() && /[A-Z]/.test(t)) || t === '(P)') out.push(t); else break; } return titleCase(out.join(' ').replace('(P)', '').trim()); };
        const trIdx = line.findIndex((w) => w.text === 'Trainer:');
        h.driver = caps(line.filter((w) => w.x0 > dl.x0 && (trIdx < 0 || w.x0 < line[trIdx].x0)));
        if (trIdx >= 0) h.trainer = caps(line.slice(trIdx + 1).filter((w) => w.x0 < 465));
        const statLine = (label, x0, x1) => {
          const l = bw.filter((w) => w.text.replace('*', '') === label && w.x0 >= x0 && w.x0 < x1 && w.top > dl.top)[0];
          if (!l) return null;
          return bw.filter((w) => Math.abs(w.top - l.top) < 2 && w.x0 >= x0 && w.x0 < x1 + 190).sort((a, b) => a.x0 - b.x0).map((w) => w.text).join(' ').replace(/~+/g, ' ');
        };
        const dS = statLine('Last365', 40, 60), tS = statLine('Last365', 230, 250);
        const num = (t, re) => { const x = t && t.match(re); return x ? parseFloat(x[1]) : null; };
        if (dS) { h.drv_st = num(dS, /St\s+(\d+)/); h.drv_w = num(dS, /W\s+(\d+)%/); h.drv_udr = num(dS, /UDR\s+([.\d]+)/); }
        if (tS) { h.trn_st = num(tS, /St\s+(\d+)/); h.trn_w = num(tS, /W\s+(\d+)%/); h.trn_utr = num(tS, /UTR\s+([.\d]+)/); }
        const pack = (t, key) => (t ? { st: num(t, /St\s+(\d+)/), w: num(t, /W\s+(\d+)%/), itm: num(t, /ITM\s+(\d+)%/), r: num(t, new RegExp(key + '\\s+([.\\d]+)')) } : null);
        h.drv30 = pack(statLine('Last30', 40, 60), 'UDR');
        h.trn30 = pack(statLine('Last30', 230, 250), 'UTR');
        h.drv_horse = pack(statLine('Horse', 40, 60), 'UDR');
        h.trn_horse = pack(statLine('Horse', 230, 250), 'UTR');
        h.drtr = pack(statLine('Dr/Tr', 425, 440), 'x');
        h.sire_off = pack(statLine('SireOff', 425, 440), 'x');
        h.dam_off = pack(statLine('DamOff', 425, 440), 'x');
        // trainer changes: "Trainer change from NAME (St 386 W 21% ... UTR .348) after 06Oct26"
        h.trainer_changes = bw.filter((w) => w.text === 'change' && w.x0 > 120 && w.x0 < 160).map((cw) => {
          const t = bw.filter((w) => Math.abs(w.top - cw.top) < 2).sort((a, b) => a.x0 - b.x0).map((w) => w.text).join(' ');
          const m = t.match(/from (.+?) \(St (\d+) W (\d+)%.*?UTR ([.\d]+)\) after (\d\d[A-Z][a-z]{2}\d\d)/);
          return m ? { top: cw.top, prev: titleCase(m[1]), prev_st: +m[2], prev_w: +m[3], prev_utr: parseFloat(m[4]), after: m[5] } : null;
        }).filter(Boolean).sort((a, b) => a.top - b.top);
        const l5 = bw.filter((w) => w.text.startsWith('$') && w.x0 > 560 && w.top > dl.top - 2 && w.top < dl.top + 12).map((w) => w.text);
        if (l5.length) h.earn_l5 = parseInt(l5[l5.length - 1].replace(/[$,]/g, ''), 10);
        const firstPP = bw.filter((w) => w.x0 >= 55 && w.x0 < 66 && /^\d\d[A-Z][a-z]{2}\d\d$/.test(w.text)).map((w) => w.top);
        rowsStart = firstPP.length ? Math.min(...firstPP) - 1 : dl.top + 4;
        // TrackMaster Platinum ratings
        const rat = (lab) => { const l = bw.find((w) => w.text === lab && w.x0 > 385 && w.x0 < 440); if (!l) return null; const v = bw.filter((w) => Math.abs(w.top - l.top) < 2.5 && w.x0 > l.x0 && w.x0 < l.x0 + 40 && /^\d+(\.\d)?$/.test(w.text)).sort((a, b) => a.x0 - b.x0)[0]; return v ? parseFloat(v.text) : null; };
        h.tm = { power: rat('POWER'), speed: rat('SPEED'), pace: rat('PACE'), class: rat('CLASS') };
      } else if (dl) {
        const line = bw.filter((w) => Math.abs(w.top - dl.top) < 2.5).sort((a, b) => a.x0 - b.x0);
        const lt = line.map((w) => w.text).join(' ');
        const dm = lt.match(/Driver - (.+?)\s+(?:[a-z(].*?)?\(\s*\*?St (\d+) W (\d+)% P (\d+)% S (\d+)% UDR ([.\d]+)/);
        if (dm) {
          const caps = [];
          for (const t of dm[1].split(/\s+/)) {
            if ((t === t.toUpperCase() && /[A-Z]/.test(t)) || t === '(P)' || t === 'JR' || t === 'GEO.') caps.push(t); else break;
          }
          h.driver = titleCase(caps.join(' ').replace('(P)', '').trim());
          h.drv_st = parseInt(dm[2], 10); h.drv_w = parseInt(dm[3], 10); h.drv_udr = parseFloat(dm[6]);
        }
        const tm = lt.match(/Trainer (.+?) \(\s*\*?St (\d+) W (\d+)% P (\d+)% S (\d+)%/);
        if (tm) { h.trainer = titleCase(tm[1]); h.trn_st = parseInt(tm[2], 10); h.trn_w = parseInt(tm[3], 10); }
        const l5 = line.filter((w) => w.text.startsWith('$') && w.x0 > 560).map((w) => w.text);
        if (l5.length) h.earn_l5 = parseInt(l5[l5.length - 1].replace(/[$,]/g, ''), 10);
        rowsStart = dl.top + 4;
      }
      h.stats = parseStatsBox(bw);
      h.post_rating = null;
      for (const w of bw.filter((w) => w.text.startsWith('PP') && w.x0 < 30)) {
        const pn = w.text.match(/^PP(\d+)/);
        if (pn) h.post_no = +pn[1];
        const nxt = bw.find((x) => Math.abs(x.top - w.top) < 1 && x.x0 > 30 && x.x0 < 45);
        if (nxt) { const r = nxt.text.match(/([+-]?\d+)/); if (r) h.post_rating = parseInt(r[1], 10); }
      }
      const allText = bw.map((w) => w.text).join(' ');
      h.equip_note = (allText.match(EQUIP_RE) || []).join(' ');
      const anchors = [...new Set(bw.filter((w) => w.x0 >= 55 && w.x0 < 66 && /^\d\d[A-Z][a-z]{2}\d\d$/.test(w.text))
        .map((w) => Math.round(w.top * 10) / 10))].sort((a, b) => a - b);
      const rows = anchors.length ? clusterRows(bw.filter((w) => w.top > rowsStart - 2 && w.x0 > 45), anchors) : new Map();
      h.pp = anchors.map((a) => parsePPRow(rows.get(a)));
      if (h.trainer_changes && h.trainer_changes.length) {
        const tc = h.trainer_changes[0];
        h.new_trainer = { ...tc, starts_since: anchors.filter((a) => a < tc.top).length };
      }
      horses.push(h);
    });
    if (!isCont) card.races.push(race);
  }
  card.races.sort((a, b) => a.number - b.number);
  if (card.post_stats) for (const r of card.races) r.post_stats = card.post_stats;
  return card;
}

// ---------------------------------------------------------------------------------------------
// Standard USTA program ("Race Page", printed by most tracks — Dayton, Scioto, Northfield, ...).
// One race per page; past lines: Date Trk Purse Tc Tmp FL U/D Det Med Class Dis | leader 1/4 1/2 3/4 Time |
// PP 1/4 1/2 3/4 Str Fin | Ind 1/4, Ind Time | Odds Drv Trn | First Second Third | Strs.
// No Trackmaster speed or class ratings, so speed figures are built from the time (see usaSR).

const USTA_GLYPH = { '⅝': 'Á', '⅞': 'Â', '½': '' };
const OFFSET = { 1: 0.0, 0.875: 0.4, 0.625: 1.0, 0.5: 2.0 };
const ustaSize = (trk) => { const c = trk.slice(-1); return c === 'Á' ? 0.625 : c === 'Â' ? 0.875 : c === '1' ? 1.0 : 0.5; };
const MONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Speed figure on the Trackmaster scale, fitted to Trackmaster ratings on the Pocono and Monticello programs
// (v121: 388 became 388.55 when times went to fifths, so the ratings keep their level.) (SR ≈ 388 − 2.75 × mile-adjusted seconds, after the track variant). About ±5 of the real rating.
export function usaSR(time, size, varSec = 0) {
  if (time == null) return null;
  return Math.round(388.55 - 2.75 * (time - (OFFSET[size] ?? 1.0) - varSec));
}

function parseUSTARow(ws, dateText, year) {
  ws = [...ws].sort((a, b) => a.x0 - b.x0);
  const inn = (a, b) => ws.filter((w) => w.x0 >= a && w.x0 < b);
  const txt = (a, b) => inn(a, b).map((w) => w.text).join(' ').trim();
  const [mo, dy] = dateText.split('-').map(Number);
  const row = { date: `${String(dy).padStart(2, '0')}${MONS[mo - 1] || 'Jan'}${year}`, race_no: txt(38, 47) };
  row.track = inn(46, 62).map((w) => w.text).join('');
  row.size = ustaSize(row.track);
  row.cond = txt(88, 96);
  const tv = txt(96, 108).match(/^(\d+)?(?:-(\d+))?/);
  row.temp = tv && tv[1] ? +tv[1] : null;
  const varSec = tv && tv[2] ? +tv[2] : 0;
  row.var = varSec * 5;                       // engine reads variant in fifths
  const p = txt(60, 88).replace(/,/g, '');
  row.purse = isDigits(p) ? parseInt(p, 10) : null;
  row.med = txt(108, 142);
  row.cls = txt(142, 207);
  const full = ws.map((w) => w.text).join(' ');
  row.scratched = /\bSCR(ATCHED)?\b/.test(full);
  row.qua = /^(QUA|Q\b|QUAL)/.test(row.cls);
  if (row.scratched) return row;
  row.lead_q1 = tsec(...numPair(inn(210, 226)));
  row.lead_q2 = tsec(...numPair(inn(226, 240)));
  row.lead_q3 = tsec(...numPair(inn(240, 257)));
  row.lead_fin = tsec(...numPair(inn(257, 273)));
  row.cr = null;
  row.post_raw = txt(273, 288);
  const pm = row.post_raw.match(/\d+/);
  row.post = pm ? parseInt(pm[0], 10) : null;
  const fs = txt(576, 600).replace(/[^\d]/g, '');
  row.field = fs ? parseInt(fs, 10) : null;
  const cols = [[288, 305], [305, 322], [322, 340], [340, 357], [357, 386]];
  row.calls = cols.map(([a, b]) => { const t = inn(a, b).map((w) => w.text.replace(/°/g, 'º')); return t.length ? parseCall(t, row.field) : null; });
  row.last_q = tsec(...numPair(inn(386, 400)));
  row.horse_time = tsec(...numPair(inn(400, 414).filter((w) => !w.text.includes('.') && w.text !== 'NB')));
  const ow = ws.find((w) => w.x0 >= 408 && w.x0 < 430 && (/\.\d\d$/.test(w.text) || w.text === 'NB'));
  row.odds_raw = ow ? ow.text : '';
  row.fav = row.odds_raw.includes('*');
  const om = row.odds_raw.match(/\d*\.\d+/);
  row.odds = om ? parseFloat(om[0]) : null;
  row.driver_abbr = txt(429, 462);
  row.trainer_abbr = txt(462, 495);
  row.driver = row.driver_abbr;
  row.order = txt(495, 576);
  row.brk = row.post_raw.includes('x') || row.calls.some((c) => c && c.brk);
  row.dnf = /\bdnf\b/.test(full) || row.calls.filter(Boolean).some((c) => /\b(pu|dnf|dis)\b/.test(c.raw));
  row.parked_calls = row.calls.slice(0, 4).filter((c) => c && c.parked >= 1).length;
  row.parked3w = row.calls.slice(0, 4).some((c) => c && c.parked >= 2);
  const f = row.calls[4];
  row.finish = f ? f.pos : null;
  row.beaten = f ? f.margin : null;
  const c1 = row.calls[0];
  if (c1 && row.lead_q1 != null && c1.pos) {
    row.open_q = row.lead_q1 + 0.2 * (c1.pos > 1 ? (c1.margin || 0) : 0);
    row.open_pos = c1.pos;
  } else { row.open_q = null; row.open_pos = null; }
  const c3 = row.calls[2];
  row.midhalf_q = (c1 && c3 && row.lead_q1 != null && row.lead_q3 != null && c1.pos && c3.pos)
    ? (row.lead_q3 - row.lead_q1) + 0.2 * ((c3.margin || 0) - (c1.margin || 0))
    : null;
  row.sr = row.qua || row.brk || row.dnf ? null : usaSR(row.horse_time, row.size, varSec);
  return row;
}

// "MaStLouisJr" / "BrtMiller" / "JaThmpsn" → the full name on today's card when it matches
const subseq = (a, b) => { let i = 0; for (const ch of b) if (ch === a[i]) i++; return i === a.length; };
function expandName(abbr, names) {
  const m = (abbr || '').match(/^([A-Z][a-z]*)([A-Z].*)$/);
  if (!m) return abbr || '';
  const fi = m[1].toLowerCase(), la = m[2].toLowerCase().replace(/(jr|sr|iii|ii)$/, '').replace(/[^a-z]/g, '');
  for (const n of names) {
    const parts = n.replace(/\./g, '').split(/\s+/).filter((x) => !/^(jr|sr|iii|ii)$/i.test(x));
    if (parts.length < 2) continue;
    const first = parts[0].toLowerCase(), last = parts.slice(1).join('').toLowerCase().replace(/[^a-z]/g, '');
    const p = Math.min(2, fi.length);   // "Tr" = Trevor, not Tyler: first two letters must match
    if (first.startsWith(fi.slice(0, p)) && subseq(fi, first) && last[0] === la[0] && subseq(la, last)) return n;
  }
  return `${m[2].replace(/(Jr|Sr|III|II)$/, '')}, ${m[1]}`;
}

function ustaStats(bw) {
  const res = {};
  const labels = bw.filter((w) => w.x0 > 436 && w.x0 < 452 && (w.text === 'Life' || /^20\d\d$/.test(w.text)));
  for (const lab of labels) {
    const band = bw.filter((w) => w !== lab && w.x0 > 452 && w.x0 < 600 && w.top > lab.top - 2.3 && w.top < lab.top + 1.8).sort((a, b) => a.x0 - b.x0);
    const nums = band.filter((w) => w.x0 < 507 && isDigits(w.text)).map((w) => +w.text);
    const st = {};
    if (nums.length >= 4) Object.assign(st, { starts: nums[0], wins: nums[1], places: nums[2], shows: nums[3] });
    const e = band.find((w) => w.text.startsWith('$'));
    st.earnings = e ? parseInt(e.text.replace(/[$,]/g, ''), 10) : 0;
    const tm = band.find((w) => /^\d:\d\d$/.test(w.text) && w.x0 > 535);
    if (tm) {
      const fifth = band.find((w) => w.x0 > tm.x0 + 6 && w.x0 < tm.x0 + 14 && /^\d$/.test(w.text));
      st.mark = tsec(tm.text, fifth ? fifth.text : null);
      const after = band.filter((w) => w.x0 > tm.x0 + 6 && w !== fifth && !/^(ft|gd|sy|sl|my|hy|fr|wf)$/.test(w.text));
      const code = after.map((w) => w.text).join('');
      const g = code.slice(-1);
      st.mark_track = g in USTA_GLYPH ? code.slice(0, -1) + USTA_GLYPH[g] : code;
      st.mark_size = ustaSize(st.mark_track);
      st.mark_q = band.some((w) => w.text === 'Q' && w.x0 < tm.x0);
    }
    if (!(lab.text in res)) res[lab.text] = st;
  }
  return res;
}

async function parseUSTA(pdfDoc) {
  const card = { track: null, date: null, races: [], format: 'usta' };
  const yy = (t) => (isDigits(t) && t.length === 2 ? t : null);
  for (let pn = 1; pn <= pdfDoc.numPages; pn++) {
    const { words: ws, height } = await wordsOf(pdfDoc, pn);
    if (!ws.length) continue;
    const rnW = ws.find((w) => w.size > 26 && w.top < 50 && w.x0 < 50 && isDigits(w.text));
    const nums = ws.filter((w) => w.size > 14 && w.size < 20 && w.x0 < 40 && w.top > 80 && /^\d+[A-Z]?$/.test(w.text)).sort((a, b) => a.top - b.top);
    if (!rnW && !nums.length) continue;
    let race;
    if (rnW) {
      race = { number: parseInt(rnW.text, 10), horses: [] };
      const line = (t0, t1, x0, x1) => ws.filter((w) => w.top >= t0 && w.top < t1 && w.x0 >= x0 && w.x0 < x1).sort((a, b) => (Math.round(a.top) - Math.round(b.top)) || (a.x0 - b.x0)).map((w) => w.text).join(' ');
      const hdr = line(10, 65, 60, 230);
      if (!card.track) {
        const tl = line(10, 26, 60, 230);
        card.track = titleCase(tl.trim());
        const dm = hdr.match(/([A-Z][a-z]+day), ([A-Z][a-z]+) (\d+), (\d{4})/);
        if (dm) card.date = `${dm[1]}, ${dm[2]} ${dm[3]}, ${dm[4]}`;
      }
      const pm = hdr.match(/PURSE \$([\d,]+)/);
      race.purse = pm ? parseInt(pm[1].replace(/,/g, ''), 10) : null;
      race.gait = (hdr.match(/\b(PACE|TROT)\b/) || [])[1] || '';
      race.distance = (hdr.match(/(\d+(?:\/\d+)?\s+MILES?|\d+ YARDS)/) || [])[1] || '';
      race.conditions = line(10, 65, 225, 462);
      race.wagers = line(10, 65, 462, 612);
      const ptm = line(10, 80, 0, 612).match(/POST(?: TIME)?\s*[-:]?\s*(\d{1,2}:\d\d)/);
      race.post_time = ptm ? ptm[1] : '';
      race.cr = null;
      card.races.push(race);
    } else {
      race = card.races[card.races.length - 1];
      if (!race) continue;
    }
    const footW = ws.filter((w) => (w.text === 'LINE:' && w.x0 < 90 && ws.some((x) => x.text === 'MORNING' && Math.abs(x.top - w.top) < 1.5)) || w.text.startsWith('©'));
    const footer = footW.length ? Math.min(...footW.map((w) => w.top)) : height - 30;
    const notes = ws.filter((w) => w.top >= footer - 1 && !w.text.startsWith('©') && w.top < height - 30);
    if (notes.length) {
      const byTop = {};
      for (const w of notes) (byTop[Math.round(w.top)] ||= []).push(w);
      // two columns of notes side by side: left (morning line / listed drivers) and right (eligibility, 2nd tier …)
      const left = [], right = [];
      for (const t of Object.keys(byTop).map(Number).sort((a, b) => a - b)) {
        const r = byTop[t].sort((a, b) => a.x0 - b.x0);
        const L = r.filter((w) => w.x0 < 250).map((w) => w.text).join(' '), M = r.filter((w) => w.x0 >= 250 && w.x0 < 440).map((w) => w.text).join(' '), R = r.filter((w) => w.x0 >= 440).map((w) => w.text).join(' ');
        if (L) left.push(L); if (M) left.push(M); if (R) right.push(R);
      }
      race.prog_notes = [...left, right.join(' ')].filter(Boolean);
      const ml = race.prog_notes.join(' ').match(/MORNING LINE:\s*([\d-]+)/);
      if (ml) race.ml_order = ml[1].split('-').map(Number);
      race.second_tier = (race.prog_notes.join(' ').match(/NO\. (\d+) STARTS FROM 2ND TIER/g) || []).map((x) => +x.match(/\d+/)[0]);
    }
    nums.forEach((nw, i) => {
      const b0 = nw.top - 4.5, b1 = i + 1 < nums.length ? nums[i + 1].top - 4.5 : footer - 1;
      const bw = ws.filter((w) => w.top >= b0 && w.top < b1);
      const h = { pgm: pgmFromText(nw.text), post_no: parseInt(nw.text, 10) };
      const namew = bw.filter((w) => w.size > 12 && w.size < 15).sort((a, b) => a.x0 - b.x0);
      h.name = namew.map((w) => w.text).join(' ').replace(/\((LA?|A|DE|DOB|†|\+)\)/g, '').replace(/\s+/g, ' ').trim();
      const nameTop = namew.length ? namew[0].top : nw.top + 6;
      const tags = bw.filter((w) => w.x0 > 100 && w.x0 < 245 && Math.abs(w.top - nameTop) < 7 && /^\(/.test(w.text)).map((w) => w.text).join('');
      h.lasix = /\(LA?\)/.test(tags) || /\(LA?\)/.test(namew.map((w) => w.text).join(''));
      const firstDate = bw.filter((w) => w.x0 < 24 && /^\d{1,2}-(\d{1,2})?$/.test(w.text)).map((w) => w.top);
      const ppTop = firstDate.length ? Math.min(...firstDate) : b1;
      const ml = bw.find((w) => w.x0 >= 22 && w.x0 < 42 && w.top < ppTop - 2 && /^\d+-\d+$/.test(w.text));
      h.ml = ml ? ml.text.replace('-', '/') : '';
      if (h.ml) { const [a, b] = h.ml.split('/').map(Number); h.ml_dec = b ? a / b : null; } else h.ml_dec = null;
      const clm = bw.find((w) => /^CLM-\$/.test(w.text));
      h.claim = clm ? clm.text.replace('CLM-', '') : '';
      const l4 = bw.find((w) => /^STARTS-\$/.test(w.text));
      h.earn_l5 = l4 ? parseInt(l4.text.replace(/[^\d]/g, ''), 10) : null;
      const byW = bw.find((w) => w.text === 'by' && w.x0 > 250 && w.x0 < 280 && w.top < ppTop);
      h.pedigree = byW ? bw.filter((w) => Math.abs(w.top - byW.top) < 2 && w.x0 >= 245 && w.x0 < 440).sort((a, b) => a.x0 - b.x0).map((w) => w.text).join(' ') : '';
      const sa = h.pedigree.match(/^(\S+) (\w) (\d+) by/);
      h.sex = sa ? sa[2] : ''; h.age = sa ? parseInt(sa[3], 10) : null;
      // driver: "MARC ST LOUIS JR. (38) r blu-b go (6-2-0-1-.389)"; trainer: "Tr-STACEY CURRIE (5-1-0-1-.267)"
      const top = bw.filter((w) => w.top < nw.top + 2.5).sort((a, b) => (Math.round(a.top) - Math.round(b.top)) || (a.x0 - b.x0));
      const dWords = top.filter((w) => w.x0 >= 44 && w.x0 < 245);
      const caps = [];
      for (const w of dWords.filter((w) => w.top < nw.top - 0.5).sort((a, b) => a.x0 - b.x0)) { if (/^[A-Z][A-Z.'\-]*$/.test(w.text)) caps.push(w.text); else break; }
      h.driver = titleCase(caps.join(' ').replace(/\.$/, ''));
      const stat = (arr) => { const t = arr.map((w) => w.text).join(' ').match(/\((\d+)-(\d+)-(\d+)-(\d+)-(\.\d+|1\.000)\)/); return t ? { st: +t[1], w: +t[2], p: +t[3], s: +t[4], r: parseFloat(t[5]) } : null; };
      const ds = stat(dWords);
      h.drv_st = ds ? ds.st : null; h.drv_w = ds && ds.st ? Math.round((100 * ds.w) / ds.st) : null; h.drv_udr = ds ? ds.r : null;
      const tW = top.filter((w) => w.x0 >= 245 && w.x0 < 440);
      const trw = tW.find((w) => w.text.startsWith('Tr-'));
      if (trw) {
        const tn = [];
        for (const w of tW.filter((w) => Math.abs(w.top - trw.top) < 1.5 && w.x0 >= trw.x0).sort((a, b) => a.x0 - b.x0)) { const t = w.text.replace(/^Tr-/, ''); if (/^[A-Z][A-Z.'\-]*$/.test(t)) tn.push(t); else break; }
        h.trainer = titleCase(tn.join(' '));
      } else h.trainer = '';
      const ts = stat(tW);
      h.trn_st = ts ? ts.st : null; h.trn_w = ts && ts.st ? Math.round((100 * ts.w) / ts.st) : null; h.trn_utr = ts ? ts.r : null;
      h.stats = ustaStats(bw);
      h.post_rating = null;
      h.equip_note = (bw.map((w) => w.text).join(' ').match(EQUIP_RE) || []).join(' ');
      // past performance lines: each starts with a date "10-29" (or "10-" + day) at the left edge
      const anchors = bw.filter((w) => w.x0 < 24 && /^\d{1,2}-(\d{1,2})?$/.test(w.text)).sort((a, b) => a.top - b.top);
      h.pp = anchors.map((a, k) => {
        const lo = a.top - 2.2, hi = k + 1 < anchors.length ? anchors[k + 1].top - 2.2 : b1;
        const rw = bw.filter((w) => w.top >= lo && w.top < hi && w !== a);
        let dt = a.text;
        if (dt.endsWith('-')) { const d = rw.find((w) => w.x0 >= 24 && w.x0 < 34 && isDigits(w.text) && Math.abs(w.top - a.top) < 1.5); dt += d ? d.text : '1'; }
        const yw = rw.find((w) => w.x0 >= 34 && w.x0 < 40 && yy(w.text));
        return parseUSTARow(rw.filter((w) => w.x0 >= 38), dt, yw ? yw.text : String(new Date().getFullYear()).slice(2));
      });
      race.horses.push(h);
    });
  }
  card.races.sort((a, b) => a.number - b.number);
  // home track = the most common track in everyone's last start
  const cnt = {};
  for (const r of card.races) for (const h of r.horses) { const p = h.pp.find((x) => !x.scratched && !x.qua) || h.pp[0]; if (p && p.track) cnt[p.track] = (cnt[p.track] || 0) + 1; }
  const home = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
  if (home) {
    card.track_code = home[0].replace(/[ÁÂ1]$/, '');
    card.track_size = ustaSize(home[0]);
    for (const r of card.races) { r.track_code = card.track_code; r.track_size = card.track_size; }
  }
  // USTA programs don't print post-position stats: the engine falls back to a saved table, your results, or a typical table for the size
  // expand "MaStLouisJr"-style past-line driver names to the full names on today's card
  const names = [...new Set(card.races.flatMap((r) => r.horses.flatMap((h) => [h.driver, h.trainer])).filter(Boolean))];
  for (const r of card.races) for (const h of r.horses) for (const p of h.pp) {
    p.driver = expandName(p.driver_abbr, names);
    p.trainer = expandName(p.trainer_abbr, names);
  }
  return card;
}

// ---------------------------------------------------------------------------------------------
// Woodbine / Standardbred Canada programs (Woodbine Mohawk Park, Georgian, Flamboro, Grand River …).
// Cover, ads and how-to-bet pages are skipped. Race pages: "ASK FOR HORSE BY PROGRAM NUMBER";
// a race can run onto a second page. Each past line is laid out on a 7-point grid: main line,
// fraction numerators +1, driver/trainer/finishers +2, variant +3, fraction denominators +4.
// Back pages give the meet's winning post positions (pace and trot) and "Who's hot" drivers;
// each race's facing page gives driver/trainer combination stats and late driver changes.
const WMONS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
const wbSize = (num, den) => (num === '7' && den === '8' ? 0.875 : num === '5' && den === '8' ? 0.625 : num === '1' && !den ? 1 : 0.5);
const wbGlyph = (sz) => (sz === 0.875 ? 'Â' : sz === 0.625 ? 'Á' : sz === 1 ? '1' : '');

function wbCall(ws, T, a, b) {
  const col = ws.filter((w) => w.x0 >= a && w.x0 < b);
  const main = col.filter((w) => Math.abs(w.top - T) < 0.6 && w.text !== '/').sort((p, q) => p.x0 - q.x0);
  if (!main.length) return null;
  const nums = col.filter((w) => w.top - T >= 0.6 && w.top - T < 2.2 && w.text !== '/' && isDigits(w.text));
  const dens = col.filter((w) => w.top - T >= 2.8 && w.top - T < 5.5 && isDigits(w.text));
  const raw = main.map((w) => w.text).join(' ').replace(/°/g, 'º');
  const brk = /x/.test(main[0].text);
  const parked = (raw.match(/º/g) || []).length;
  const pm = main[0].text.match(/(\d+)/);
  const pos = pm ? parseInt(pm[1], 10) : null;
  let margin = 0;
  const rest = main.slice(1).map((w) => w.text).join('');
  if (/^ns|^nse/.test(rest)) margin = 0.05; else if (/^hd|^h$/.test(rest)) margin = 0.1; else if (/^nk/.test(rest)) margin = 0.25;
  else if (isDigits(rest)) margin = parseInt(rest, 10);
  if (nums.length && dens.length && +dens[0].text) margin += +nums[0].text / +dens[0].text;
  return { pos, margin: pos === 1 ? 0 : margin, lead: pos === 1 ? margin : 0, parked, brk, raw };
}

function wbRow(ws, T, cardYear, cardMonth) {
  const at = (a, b, d0 = -0.6, d1 = 0.6) => ws.filter((w) => w.x0 >= a && w.x0 < b && w.top - T >= d0 && w.top - T < d1).sort((p, q) => p.x0 - q.x0);
  const txt = (a, b, d0, d1) => at(a, b, d0, d1).map((w) => w.text).join(' ').trim();
  const dw = at(14, 40)[0];
  const dm = dw ? dw.text.match(/^([A-Z][a-z]{2})(\d{1,2})$/) : null;
  const mo = dm ? WMONS[dm[1]] : 0, yr = mo > cardMonth ? cardYear - 1 : cardYear;
  const row = { date: dm ? `${dm[2].padStart(2, '0')}${dm[1]}${String(yr).slice(2)}` : '', race_no: txt(40, 47) };
  const tw = at(46, 66);
  const code = tw.filter((w) => !isDigits(w.text) && w.text !== '/').map((w) => w.text).join('');
  const num = (tw.find((w) => isDigits(w.text) && w.x0 > 52) || {}).text;
  const den = (at(56, 68, 2.8, 5.5).find((w) => isDigits(w.text)) || {}).text;
  row.size = wbSize(num, den);
  row.track = code + wbGlyph(row.size);
  row.temp = +(txt(64, 74).match(/-?\d+/) || [NaN])[0];
  row.cond = (txt(72, 82).match(/^(ft|gd|sy|sl|my|hy|fr|wf)/) || [''])[0];
  const vv = txt(78, 92, 2, 4.5).match(/^([+-]?\d+)$/);
  const varSec = vv ? Math.abs(+vv[1]) : 0;
  row.var = varSec * 5;
  row.cls = [txt(88, 137), txt(88, 137, 0.6, 2.2)].filter(Boolean).join(' ').replace(/(^|\s)-?\s*L\b/g, ' ').replace(/\s+/g, ' ').trim();
  row.med = /(^|\s)L(\s|$)/.test(txt(110, 137)) ? 'L' : '';
  const p = txt(134, 161).replace(/[^\d]/g, '');
  row.purse = p ? parseInt(p, 10) : null;
  const full = ws.filter((w) => w.top - T > -0.8 && w.top - T < 6.5).map((w) => w.text).join(' ');
  // "TO BE ANNOUNCED" = entered elsewhere, not raced yet — treat like a scratch so it doesn't count
  row.scratched = /\bscratched\b/i.test(full) || /TO BE ANNOUNCED/.test(full);
  row.qua = /^Qua/i.test(row.cls);
  row.lead_q1 = tsec(...numPair(at(160, 176)));
  row.lead_q2 = tsec(...numPair(at(176, 192)));
  row.lead_q3 = tsec(...numPair(at(192, 210)));
  row.lead_fin = tsec(...numPair(at(210, 232)));
  row.cr = null;
  const fl = txt(230, 248).replace(/[^\d]/g, '');
  row.field = fl ? parseInt(fl, 10) : null;
  row.post_raw = row.scratched ? '' : txt(248, 268);
  const pp = row.post_raw.match(/\d+/);
  row.post = pp ? parseInt(pp[0], 10) : null;
  if (row.scratched) return row;
  const cols = [[270, 292], [292, 314], [314, 336], [336, 357], [357, 385]];
  row.calls = cols.map(([a, b]) => wbCall(ws, T, a, b));
  const q = (a, b) => tsec(...numPair(at(a, b)));
  row.ind_q = [q(385, 398), q(398, 412), q(412, 426), q(426, 440)];
  row.last_q = row.ind_q[3];
  row.horse_time = tsec(...numPair(at(440, 458).filter((w) => !w.text.includes('.'))));
  const nb = /\bnb\b/i.test(txt(455, 474, -0.8, 2.2));
  // odds print as 8¹⁰ = 8.10; a favourite gets a diamond (comes through as "H") and ¹⁰ alone = .10
  const od = at(463, 474).find((w) => /^'?\d\d$/.test(w.text) && w.size < 6);
  const oi = at(453, 468, -0.6, 2.2).find((w) => isDigits(w.text) && w !== od && w.size > 6);
  row.odds = nb ? null : od ? (oi ? +oi.text : 0) + +od.text.replace("'", '') / 100 : oi ? +oi.text : null;
  row.odds_raw = nb ? 'nb' : row.odds != null ? row.odds.toFixed(2) : '';
  row.fav = at(456, 466).some((w) => w.text === 'H');
  row.driver_abbr = txt(470, 488, 1, 3.5);
  row.trainer_abbr = txt(488, 504, 1, 3.5);
  row.driver = row.driver_abbr;
  row.order = txt(504, 612, 1, 3.5);
  row.brk = row.calls.some((c) => c && c.brk);
  row.dnf = /\b(dnf|pu|dis)\b/i.test(full);
  row.parked_calls = row.calls.slice(0, 4).filter((c) => c && c.parked >= 1).length;
  row.parked3w = row.calls.slice(0, 4).some((c) => c && c.parked >= 2);
  const f = row.calls[4];
  row.finish = f ? f.pos : null;
  row.beaten = f ? f.margin : null;
  const c1 = row.calls[0];
  if (c1 && row.lead_q1 != null && c1.pos) { row.open_q = row.lead_q1 + 0.2 * (c1.pos > 1 ? c1.margin || 0 : 0); row.open_pos = c1.pos; }
  else { row.open_q = row.ind_q[0]; row.open_pos = c1 ? c1.pos : null; }
  // this format prints each horse's own individual quarter splits, so the 1/4-to-3/4 "Middle Race" stretch
  // is just the true 2nd+3rd quarter times added directly — no leader+margin approximation needed here.
  row.midhalf_q = (row.ind_q[1] != null && row.ind_q[2] != null) ? row.ind_q[1] + row.ind_q[2] : null;
  row.sr = row.qua || row.brk || row.dnf ? null : usaSR(row.horse_time, row.size, varSec);
  return row;
}

// "JamJ" (Jamieson, J) / "HuPa" (Hudon, Pa) / "MacM" → the full name on today's card
function expandWB(abbr, names) {
  const m = (abbr || '').match(/^([A-Z][a-z']+)([A-Z][a-z]?)$/);
  if (!m) return abbr || '';
  const lp = m[1].toLowerCase(), fp = m[2].toLowerCase();
  for (const n of names) {
    const parts = n.replace(/\./g, '').split(/\s+/).filter((x) => !/^(jr|sr|iii|ii)$/i.test(x));
    if (parts.length < 2) continue;
    const first = parts[0].toLowerCase(), last = parts.slice(1).join('').toLowerCase().replace(/[^a-z]/g, '');
    const last1 = parts[parts.length - 1].toLowerCase();
    if (first.startsWith(fp) && (last.startsWith(lp) || last1.startsWith(lp))) return n;
  }
  return `${m[1]}, ${m[2]}`;
}

function wbMarkFrom(row, x0, x1, ws, T) {
  // "ft 1:55 3 Wbs 7/8" or "gd Q2:00 1 Wbs 7/8" before the year label
  const w = row.filter((x) => x.x0 >= x0 && x.x0 < x1);
  const tm = w.find((x) => /^Q?\d:\d\d$/.test(x.text));
  if (!tm) return {};
  const trk = w.find((x) => x.x0 > tm.x0 && /^[A-Za-z]+\d?$/.test(x.text));
  const fifth = w.find((x) => x.x0 > tm.x0 + 5 && (!trk || x.x0 < trk.x0) && /^\d$/.test(x.text));
  const after = trk ? [trk] : [];
  const num = (w.find((x) => /^\d$/.test(x.text) && trk && x.x0 > trk.x0) || {}).text;
  const den = (ws.find((x) => x.x0 >= x0 && x.x0 < x1 && x.top - T > 2.5 && x.top - T < 5.5 && /^\d$/.test(x.text)) || {}).text;
  const size = wbSize(num, den);
  return { mark: tsec(tm.text.replace('Q', ''), fifth ? fifth.text : null), mark_q: tm.text.startsWith('Q'), mark_track: (after.map((x) => x.text).join('') || '') + wbGlyph(size), mark_size: size };
}

// v90 (Marshall, Dec 29): Western Fair programs never print their own race date. The only full date in them is on the
// results page for the card a week earlier, which used to be taken as the card's date. Now a results-page date is
// never used as the card's; the date comes from the file name ("Western1229.pdf") when it has one that falls after
// those results, otherwise a week after them, because the results page is for the same weekday the week before.
const DAY_MS = 864e5, WDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const LONG_MONS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function dateLabel(ms) { const d = new Date(ms); return `${WDAYS[d.getUTCDay()]}, ${LONG_MONS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`; }
export function inferDate(prev, name = '', now = Date.now()) {
  const t = new Date(now), today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
  const lo = prev != null ? prev + DAY_MS : today - 7 * DAY_MS, hi = prev != null ? prev + 35 * DAY_MS : today + 14 * DAY_MS;
  const y0 = new Date(lo).getUTCFullYear(), base = String(name).replace(/\.pdf$/i, ''), tries = [];
  for (const m of base.matchAll(/(?<!\d)(20\d\d)[-_. ]?(\d\d)[-_. ]?(\d\d)(?!\d)/g)) tries.push([+m[1], +m[2], +m[3]]);
  for (const m of base.matchAll(/(?<!\d)(\d{1,2})[-_.](\d{1,2})(?:[-_.](?:20)?(\d\d))?(?!\d)/g)) for (const y of m[3] ? [2000 + +m[3]] : [y0, y0 + 1]) tries.push([y, +m[1], +m[2]]);
  for (const m of base.matchAll(/(?<!\d)(\d\d)(\d\d)((?:20)?\d\d)?(?!\d)/g)) for (const y of m[3] ? [2000 + (+m[3] % 100)] : [y0, y0 + 1]) tries.push([y, +m[1], +m[2]]);
  for (const [y, mo, dd] of tries) {
    const ms = Date.UTC(y, mo - 1, dd), d = new Date(ms);
    if (d.getUTCMonth() === mo - 1 && d.getUTCDate() === dd && ms >= lo && ms <= hi) return { ms, from: 'file' };
  }
  return prev != null ? { ms: prev + 7 * DAY_MS, from: 'week' } : { ms: today, from: 'today' };
}

async function parseWoodbine(pdfDoc, name = '') {
  const card = { track: null, date: null, races: [], format: 'woodbine' };
  const pages = [];
  for (let pn = 1; pn <= pdfDoc.numPages; pn++) pages.push(await wordsOf(pdfDoc, pn));
  // card date + first post
  let prev = null;
  for (const { words } of pages) {
    const line = words.map((w) => w.text).join(' ');
    for (const dm of line.matchAll(/(MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY),?\s+([A-Z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/ig)) {
      if (/RESULTS\W*$/i.test(line.slice(0, dm.index))) { const mo = LONG_MONS.indexOf(titleCase(dm[2])); if (prev == null && mo >= 0) prev = Date.UTC(+dm[4], mo, +dm[3]); continue; }
      card.date = `${titleCase(dm[1])}, ${titleCase(dm[2])} ${+dm[3]}, ${dm[4]}`; const pt = line.match(/POST TIME\s+(\d{1,2}:\d\d)/i); card.first_post = pt ? pt[1] : ''; break;
    }
    if (card.date) break;
  }
  if (!card.date) { const d = inferDate(prev, name); card.date = dateLabel(d.ms); card.date_from = d.from; }
  const cd = card.date ? new Date(card.date) : new Date();
  const cardYear = cd.getFullYear(), cardMonth = cd.getMonth();
  let race = null;
  pages.forEach(({ words: ws, height }, idx) => {
    if (!isWoodbine(ws)) return;
    const rnW = ws.find((w) => w.size > 30 && w.top < 40 && w.x0 < 60 && isDigits(w.text));
    const line = (t0, t1, x0, x1) => ws.filter((w) => w.top >= t0 && w.top < t1 && w.x0 >= x0 && w.x0 < x1 && w.size < 20).sort((a, b) => (Math.round(a.top) - Math.round(b.top)) || (a.x0 - b.x0)).map((w) => w.text).join(' ');
    if (rnW) {
      race = { number: parseInt(rnW.text, 10), horses: [], cr: null, page: idx + 1 };
      const hdr = line(10, 60, 60, 612);
      race.gait = (hdr.match(/\b(PACE|TROT)\b/) || [])[1] || '';
      race.distance = (line(10, 60, 60, 125).match(/(\d+(?:\/\d+)?\s+MILES?)/) || [])[1] || '1 MILE';
      const pm = hdr.match(/PURSE \$([\d,]+)/);
      race.purse = pm ? parseInt(pm[1].replace(/,/g, ''), 10) : null;
      race.wagers = line(10, 34, 120, 612);
      race.conditions = line(34, 58, 120, 612).replace(/^PURSE \$[\d,]+\.\s*/, '');
      race.post_time = race.number === 1 ? card.first_post || '' : '';
      const fav = line(0, 80, 400, 612).match(/PROBABLE FAVOURITES:\s*([\d–-]+)/);
      race.prog_notes = fav ? [`Program picks: ${fav[1].replace(/–/g, '-')}`] : [];
      card.races.push(race);
    }
    if (!race) return;
    const nums = ws.filter((w) => w.size > 15 && w.size < 25 && w.x0 < 30 && w.top > 55 && isPgm(w.text)).sort((a, b) => a.top - b.top);
    nums.forEach((nw, i) => {
      const T = nw.top, b0 = T - 1.5, b1 = i + 1 < nums.length ? nums[i + 1].top - 1.5 : height;
      const bw = ws.filter((w) => w.top >= b0 && w.top < b1);
      const rowAt = (dt, tol = 1.2) => bw.filter((w) => Math.abs(w.top - (T + dt)) < tol).sort((a, b) => a.x0 - b.x0);
      const h = { pgm: pgmFromText(nw.text), post_no: parseInt(nw.text, 10) };
      const r1 = rowAt(1);
      const ml = r1.find((w) => w.x0 >= 40 && w.x0 < 70 && /^\d+-\d+$/.test(w.text));
      h.ml = ml ? ml.text.replace('-', '/') : '';
      if (h.ml) { const [a, b] = h.ml.split('/').map(Number); h.ml_dec = b ? a / b : null; } else h.ml_dec = null;
      const cl = r1.findIndex((w) => w.text === 'CL');
      h.claim = cl >= 0 && r1[cl + 1] ? r1[cl + 1].text : '';
      const trI = r1.findIndex((w) => w.text === 'Tr:');
      const left = r1.filter((w) => w.x0 >= 110 && (trI < 0 || w.x0 < r1[trI].x0));
      const dn = [];
      const COLORS = /^(red|blue|white|black|green|yellow|gold|orange|purple|maroon|grey|gray|silver|pink|brown|burgundy|navy|teal|lime|kelly|royal|light|dark|tan|beige|copper|bronze|aqua|turquoise|lavender|magenta|cream|ivory|charcoal|wine|scarlet|columbia|forest|hunter|sky|baby|emerald|cardinal|crimson|rust|mint|peach|plum|violet|indigo|khaki|olive|coral|salmon|fuchsia|hot|neon|lt|dk|blk|wh|wht)$/i;
      const isColor = (t) => t.split('-').every((x) => COLORS.test(x));
      for (const w of left) { if (/^\d/.test(w.text) || w.text.startsWith('(') || isColor(w.text)) break; dn.push(w.text); }
      h.driver = dn.join(' ');
      // UDR printed without leading zeros (".94" = .094, ".15" = .150), so work it out from the counts
      const stat = (arr) => { const t = arr.map((w) => w.text).join(' ').match(/\((\d+)-(\d+)-(\d+)-(\d+)-[\d.]+\)/); return t ? { st: +t[1], w: +t[2], r: +t[1] ? +((9 * t[2] + 5 * t[3] + 3 * t[4]) / (9 * t[1])).toFixed(3) : 0 } : null; };
      const ds = stat(left);
      h.drv_st = ds ? ds.st : null; h.drv_w = ds && ds.st ? Math.round((100 * ds.w) / ds.st) : null; h.drv_udr = ds ? ds.r : null;
      if (trI >= 0) {
        const tw = r1.filter((w) => w.x0 > r1[trI].x0), tn = [];
        for (const w of tw) { if (w.text.startsWith('(')) break; tn.push(w.text); }
        h.trainer = tn.join(' ');
        const ts = stat(tw);
        h.trn_st = ts ? ts.st : null; h.trn_w = ts && ts.st ? Math.round((100 * ts.w) / ts.st) : null; h.trn_utr = ts ? ts.r : null;
      } else h.trainer = '';
      // name + lifetime "(3, 7/8, 1:55 3, 2 $57,580)"
      const nameRow = bw.filter((w) => w.top - T > 5 && w.top - T < 9.5 && w.x0 >= 44 && w.x0 < 240).sort((a, b) => a.x0 - b.x0);
      const op = nameRow.findIndex((w) => w.text.startsWith('('));
      const nsz = nameRow.length ? nameRow[0].size : 9;
      h.name = (op >= 0 ? nameRow.slice(0, op) : nameRow).filter((w) => /^[A-Z0-9'.&-]+$/.test(w.text) && Math.abs(w.size - nsz) < 0.6).map((w) => w.text).join(' ');
      const life = (op >= 0 ? nameRow.slice(op) : []).map((w) => ({ ...w, text: w.text.replace(/,$/, '') }));
      const lt = life.map((w) => w.text).join(' ');
      const lifeAge = (lt.match(/^\((\d+),/) || [])[1];
      const lm = life.find((w) => /^\d:\d\d$/.test(w.text));
      const lf = lm ? life.find((w) => w.x0 > lm.x0 + 5 && w.x0 < lm.x0 + 14 && /^\d$/.test(w.text)) : null;
      const lsNum = (life.find((w) => /^\d$/.test(w.text) && lm && w.x0 < lm.x0) || {}).text;
      const lsNumW = life.find((w) => /^\d$/.test(w.text) && lm && w.x0 < lm.x0);
      const lsDen = lsNumW ? (bw.find((w) => w.top - lsNumW.top > 1.5 && w.top - lsNumW.top < 5.5 && Math.abs(w.x0 - lsNumW.x0 - 3) < 5 && /^\d$/.test(w.text)) || {}).text : undefined;
      const lwins = lt.match(/,\s*(\d+)\s+\$[\d,]+\)/);
      const learn = lt.match(/\$([\d,]+)\)/);
      h.lasix = bw.some((w) => w.text === 'L' && w.x0 > 95 && w.x0 < 135 && w.top - T > 6 && w.top - T < 12);
      // year rows (this year at T, last year at T+8): mark + starts wins 2nds 3rds $
      h.stats = {};
      for (const lab of bw.filter((w) => /^20\d\d$/.test(w.text) && w.x0 > 495 && w.x0 < 515)) {
        const row = bw.filter((w) => Math.abs(w.top - lab.top) < 1.3).sort((a, b) => a.x0 - b.x0);
        const n = row.filter((w) => w.x0 > lab.x0 + 10 && w.x0 < 565 && isDigits(w.text)).map((w) => +w.text);
        const e = row.find((w) => w.text.startsWith('$') && w.x0 > 560);
        const st = n.length >= 4 ? { starts: n[0], wins: n[1], places: n[2], shows: n[3] } : {};
        st.earnings = e ? parseInt(e.text.replace(/[$,]/g, ''), 10) : 0;
        Object.assign(st, wbMarkFrom(row, 440, 500, bw, lab.top));
        h.stats[lab.text] = st;
      }
      // the program only prints this year and last year; "Life" = those two seasons + the lifetime mark and earnings
      const ys = Object.values(h.stats);
      const sum = (k) => ys.reduce((a, s) => a + (s[k] || 0), 0);
      h.stats.Life = { starts: sum('starts'), wins: Math.max(sum('wins'), 0), places: sum('places'), shows: sum('shows'),
        earnings: learn ? parseInt(learn[1].replace(/,/g, ''), 10) : sum('earnings'), two_seasons: true,
        life_wins: lwins ? +lwins[1] : null, mark: lm ? tsec(lm.text, lf ? lf.text : null) : null, mark_q: /-Q/.test(lt),
        mark_size: lm ? wbSize(lsNum, lsDen) : null, mark_age: lifeAge ? +lifeAge : null };
      h.stats.Life.mark_track = h.stats.Life.mark_size != null ? wbGlyph(h.stats.Life.mark_size) : '';
      const ped = bw.find((w) => w.text === 'by' && w.x0 > 50 && w.x0 < 80 && w.top - T > 12);
      h.pedigree = ped ? bw.filter((w) => Math.abs(w.top - ped.top) < 1.2 && w.x0 >= 44 && w.x0 < 340 && !/^Breeder/.test(w.text)).sort((a, b) => a.x0 - b.x0).map((w) => w.text).join(' ').replace(/\s+Breeder:.*$/, '') : '';
      const sa = h.pedigree.match(/^(\S+) (\w) (\d+) by/);
      h.sex = sa ? sa[2] : ''; h.age = sa ? parseInt(sa[3], 10) : null;
      const l4 = bw.findIndex((w) => w.text === 'Last' && bw[bw.indexOf(w) + 1] && bw[bw.indexOf(w) + 1].text === '4');
      const l4w = bw.filter((w) => /^\$[\d,]+$/.test(w.text) && w.x0 > 470 && w.x0 < 500 && ped && Math.abs(w.top - ped.top) < 1.5);
      h.earn_l5 = l4w.length ? parseInt(l4w[0].text.replace(/[$,]/g, ''), 10) : null;
      void l4;
      h.post_rating = null;
      h.equip_note = (bw.map((w) => w.text).join(' ').match(EQUIP_RE) || []).join(' ');
      const anchors = bw.filter((w) => w.x0 < 30 && /^[A-Z][a-z]{2}\d{1,2}$/.test(w.text) && w.text.slice(0, 3) in WMONS).sort((a, b) => a.top - b.top);
      h.pp = anchors.map((a, k) => {
        const hi = k + 1 < anchors.length ? anchors[k + 1].top - 1 : b1;
        return wbRow(bw.filter((w) => w.top >= a.top - 1 && w.top < hi), a.top, cardYear, cardMonth);
      });
      race.horses.push(h);
    });
  });
  card.races.sort((a, b) => a.number - b.number);
  // facing pages: driver/trainer combos and late changes; back pages: post positions + who's hot
  pages.forEach(({ words: ws }) => {
    const hdr = ws.find((w) => w.text === 'Driver/Trainer');
    if (hdr) {
      const rn = (ws.filter((w) => Math.abs(w.top - hdr.top) < 1.5 && /^\d+:$/.test(w.text))[0] || {}).text;
      const r = rn && card.races.find((x) => x.number === parseInt(rn, 10));
      if (r) {
        const rows = {};
        for (const w of ws.filter((x) => x.top > hdr.top + 12 && x.top < hdr.top + 200 && x.x0 > 315)) (rows[Math.round(w.top)] ||= []).push(w);
        for (const row of Object.values(rows)) {
          row.sort((a, b) => a.x0 - b.x0);
          if (!isDigits(row[0].text) || row[0].x0 > 332) continue;
          const pg = +row[0].text, st = row.find((w) => w.x0 > 450 && w.x0 < 485 && isDigits(w.text)), wp = row.find((w) => /^\d+%$/.test(w.text));
          const h = r.horses.find((x) => x.pgm === pg);
          if (h && st && wp) h.drtr = { st: +st.text, w: parseInt(wp.text, 10), itm: null, r: null };
        }
        // late changes listed under "RACE n SCRATCH TIME CHANGES"
        const sc = ws.find((w) => w.text === 'SCRATCH' && w.x0 < 120);
        if (sc) {
          const lines = {};
          for (const w of ws.filter((x) => x.top > sc.top + 4 && x.top < sc.top + 130 && x.x0 < 290 && x.size < 11.5)) (lines[Math.round(w.top)] ||= []).push(w);
          const ch = Object.keys(lines).map(Number).sort((a, b) => a - b).map((t) => lines[t].sort((a, b) => a.x0 - b.x0).map((w) => w.text).join(' ')).filter((t) => t && !/^NO CHANGES$/.test(t) && !/^R\.O\.I/.test(t));
          if (ch.length) r.prog_notes = [...(r.prog_notes || []), `Changes: ${ch.join(' · ')}`];
        }
      }
    }
    const pw = ws.find((w) => w.text === 'Winning' && ws.some((x) => x.text === 'Positions' && Math.abs(x.top - w.top) < 1.5));
    if (pw && !card.post_stats) {
      const grab = (label) => {
        const lab = ws.find((w) => w.text === label && w.x0 < 40 && w.top > pw.top);
        if (!lab) return null;
        const rowOf = (name) => { const w = ws.find((x) => x.text === name && x.x0 < 40 && x.top > lab.top && x.top < lab.top + 50); return w ? ws.filter((x) => Math.abs(x.top - w.top) < 1.5 && x.x0 > 55 && x.x0 < 300).sort((a, b) => a.x0 - b.x0).map((x) => parseFloat(x.text)) : null; };
        const starts = rowOf('Starts'), wins = rowOf('Win');
        if (!starts || !wins || starts.length !== wins.length) return null;
        const S = starts.reduce((a, b) => a + b, 0), W = wins.reduce((a, b) => a + b, 0);
        return { win: starts.map((s, i) => (s ? 100 * ((wins[i] / s) / (W / S) - 1) : 0)), starts, pct: starts.map((s, i) => (s ? (100 * wins[i]) / s : 0)) };
      };
      const pace = grab('Pace'), trot = grab('Trot');
      if (pace) card.post_stats = { fast: pace, trot, off: null, last30: null, src: 'program (meet to date)' };
    }
    const hot = ws.find((w) => w.text === '20' && ws.some((x) => x.text === 'Days' && Math.abs(x.top - w.top) < 1.5 && x.x0 > w.x0) && ws.some((x) => x.text === 'Last' && Math.abs(x.top - w.top) < 1.5)
      && ws.some((x) => x.text === 'DRIVERS' && x.top > w.top && x.top < w.top + 25 && Math.abs(x.x0 - (w.x0 - 100)) < 90));
    if (hot) {
      const x0 = hot.x0 - 120, x1 = x0 + 300;
      const rows = {};
      for (const w of ws.filter((x) => x.top > hot.top + 20 && x.top < hot.top + 130 && x.x0 >= x0 && x.x0 < x1)) (rows[Math.round(w.top)] ||= []).push(w);
      card.hot_drivers = card.hot_drivers || {};
      for (const row of Object.values(rows)) {
        row.sort((a, b) => a.x0 - b.x0);
        const i = row.findIndex((w) => isDigits(w.text));
        if (i < 1) continue;
        const name = row.slice(0, i).map((w) => w.text).join(' ');
        const n = row.slice(i).map((w) => w.text);
        if (n.length >= 6 && !(name in card.hot_drivers)) card.hot_drivers[name] = { st: +n[0], w: +n[1], r: parseFloat(n[5]) };
      }
    }
  });
  // home track from everyone's last start
  const cnt = {};
  for (const r of card.races) for (const h of r.horses) { const p = h.pp.find((x) => !x.scratched && !x.qua) || h.pp[0]; if (p && p.track) cnt[p.track] = (cnt[p.track] || 0) + 1; }
  const home = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
  const NAMES = { Wbs: 'Woodbine Mohawk Park', GeoD: 'Georgian Downs', FlmD: 'Flamboro Downs', Grvr: 'Grand River Raceway', Lon: 'Western Fair Raceway', KD: 'Kawartha Downs', Rcdu: 'Rideau Carleton', Hnvr: 'Hanover Raceway', Clntn: 'Clinton Raceway', Trrvs: 'Hippodrome 3R' };
  if (home) {
    card.track_code = home[0].replace(/[ÁÂ1]$/, '');
    card.track_size = home[0].endsWith('Â') ? 0.875 : home[0].endsWith('Á') ? 0.625 : home[0].endsWith('1') ? 1 : 0.5;
    card.track = NAMES[card.track_code] || card.track_code;
    for (const r of card.races) { r.track_code = card.track_code; r.track_size = card.track_size; if (card.post_stats) r.post_stats = card.post_stats; }
  }
  // late driver changes ("SHADOW PRINCESS Tyler Borth to Louis Philippe Roy"): put the new driver on, with his stats from elsewhere on the card
  const dstats = {};
  for (const r of card.races) for (const h of r.horses) if (h.driver && h.drv_st != null) dstats[h.driver.toLowerCase().replace(/[^a-z]/g, '')] = { driver: h.driver, drv_st: h.drv_st, drv_w: h.drv_w, drv_udr: h.drv_udr };
  for (const r of card.races) {
    const ch = (r.prog_notes || []).find((n) => n.startsWith('Changes: '));
    if (!ch) continue;
    for (const part of ch.slice(9).split(' · ')) {
      const m = part.match(/^(.+?)\s+([A-Z][\w'.-]+(?:\s+[A-Z][\w'.-]+)+?)\s+to\s+(.+)$/);
      if (!m) continue;
      const h = r.horses.find((x) => part.startsWith(x.name + ' '));
      if (!h) continue;
      const newName = part.slice(part.indexOf(' to ') + 4).trim();
      const norm = (x) => (x || '').toLowerCase().replace(/[^a-z]/g, '');
      if (norm(h.driver) === norm(newName)) continue;   // program already shows the new driver
      const st = dstats[norm(newName)];
      h.listed_driver = h.driver;
      if (st) Object.assign(h, st); else { h.driver = newName; h.drv_st = null; h.drv_w = null; h.drv_udr = null; }
      h.drv30 = undefined;
      // v27-fix: append rather than overwrite — this used to wipe out a Lasix/hopples
      // equip note already parsed for this horse, silently dropping the v27 Lasix bump
      // for any horse that both had a late driver change and a printed Lasix note.
      h.equip_note = [h.equip_note, `Driver change: ${h.listed_driver} → ${h.driver}`].filter(Boolean).join(' · ');
    }
  }
  const names = [...new Set(card.races.flatMap((r) => r.horses.flatMap((h) => [h.driver, h.trainer, h.listed_driver])).filter(Boolean))];
  const hotKey = (n) => { const p = n.replace(/[^A-Za-z\s-]/g, '').split(/\s+/); return (p[0][0] + '|' + p[p.length - 1]).toLowerCase(); };
  const hotMap = {};
  for (const [n, v] of Object.entries(card.hot_drivers || {})) hotMap[hotKey(n)] = v;
  for (const r of card.races) for (const h of r.horses) {
    if (h.driver && hotMap[hotKey(h.driver)]) { const v = hotMap[hotKey(h.driver)]; h.drv30 = { st: v.st, w: v.st ? Math.round((100 * v.w) / v.st) : null, itm: null, r: v.r }; }
    for (const p of h.pp) { p.driver = expandWB(p.driver_abbr, names); p.trainer = expandWB(p.trainer_abbr, names); }
  }
  return card;
}
