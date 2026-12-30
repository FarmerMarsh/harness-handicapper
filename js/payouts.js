// v60 (Marshall, Dec 19): read an OffTrackBetting.com results page (select all → copy → paste) — finish order plus
// every payout — and work out what our tickets would have returned. Payouts are quoted per base ($2 win, $2 exacta,
// $1 superfecta …); a ticket bought at a different base returns the payout × (our base / quoted base).

// coupled entries: "1A" → 101 (same encoding as parse.js); bet combos count an entry as its base number
const pgmOf = (t) => { const m = String(t || '').trim().match(/^(\d{1,2})([A-Za-z]?)$/); return m ? +m[1] + (m[2] ? (m[2].toUpperCase().charCodeAt(0) - 64) * 100 : 0) : NaN; };
const bn = (p) => (p >= 100 ? p % 100 : p);
const money = (s) => (s == null || s === '' ? null : +String(s).replace(/[$,\s]/g, '') || null);
// The row's trailing cells are the money columns the header listed, in order, padded out to [win, place, show].
// Empty cells survive the tab split, so a horse that only got show money still lines up.
function prices(cells, cols) {
  const tail = cols.length ? cells.slice(-cols.length).map(money) : [];
  const out = { Win: null, Place: null, Show: null };
  cols.forEach((c, i) => { out[c] = tail[i] ?? null; });
  return [out.Win, out.Place, out.Show];
}

// exotic name → key we use everywhere ('exacta', 'trifecta', 'superfecta', 'dd', 'pick3', …)
export function betKey(name) {
  const t = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (t.includes('superfecta')) return 'superfecta';
  if (t.includes('trifecta')) return 'trifecta';
  if (t.includes('exacta')) return 'exacta';
  if (t.includes('quinella')) return 'quinella';
  if (t.endsWith('double') || t === 'dd') return 'dd';   // daily / early / late double
  if (/hi(gh)?(5|five)|pentafecta/.test(t)) return 'high5';   // v95: also "Super Hi-5"
  const m = t.match(/pick(\d)/);
  return m ? `pick${m[1]}` : t;
}
// "4-6-2" → [[4],[6],[2]] · "5/1,8/4/5" → [[5],[1,8],[4],[5]] (a dead heat lists both horses in that leg)
export function comboLegs(combo) {
  const s = String(combo || '').trim();
  const parts = s.includes('/') ? s.split('/') : s.split('-');
  return parts.map((p) => p.split(',').map((x) => parseInt(x, 10)).filter(Number.isFinite)).filter((l) => l.length);
}

// Returns { races: { [raceNo]: { fin: [pgm…], wps: [[pgm, win, place, show]…], ex: [{ key, name, base, combo, legs, pay }…], scr: [name…], ran: [name…],
//                                 names: { [pgm]: horse name }, track, date } },
//           skipped: [raceNo…] }, or null when the text doesn't look like an OTB results page.
// v63 (Marshall, Dec 19): a race that hasn't gone off yet is listed on the same page as "# Horse M/L Odds" with the
// entries in program order and no payouts — pasting mid-card used to import that as a finish of 1-2-3-4. Now a race
// only counts when a real payout is attached to it (a win/place/show price or an exotic payout); everything else is
// left alone for you to enter yourself. The morning-line column is never read as money.
export function parseOtb(text) {
  const clean = String(text || '').replace(/\r/g, '');
  if (!/Bet Type/i.test(clean) || !/\bRace\s+\d{1,2}\s*\n/i.test(clean)) return null;
  const marks = [...clean.matchAll(/(?:^|\n)\s*Race\s+(\d{1,2})\s*\n/gi)];
  const out = {}, skipped = [];
  for (let i = 0; i < marks.length; i++) {
    const n = +marks[i][1];
    const block = clean.slice(marks[i].index, i + 1 < marks.length ? marks[i + 1].index : clean.length);
    const lines = block.split('\n');
    const fin = [], wps = [], ex = [];
    const names = {};
    let scr = [], ran = [];
    // v65 (Marshall, Dec 19): each block names its own track and date — "Woodbine (H) · ONE MILE · Purse $15,000 ·
    // Post 6:30 PM · 12/19/2026". Carried through so the app can check the paste against the card that's loaded:
    // pasting the right page onto the wrong card is the one way a correct finish still lands on the wrong horses.
    const meta = (lines.find((l) => /·/.test(l) && /\d{1,2}\/\d{1,2}\/\d{2,4}/.test(l)) || '').split('·').map((x) => x.trim());
    const track = meta[0] || null;
    const date = (meta.find((x) => /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(x))) || null;
    let inPay = false;
    // the column header tells us what this block is: a result ("Driver Win Place Show") or just the entries
    // with their morning line ("M/L Odds"), which is what an un-run race shows.
    const hdr = lines.find((l) => /^#\t|^#\s{2,}/.test(l.trim()) || /^#\s*Horse/i.test(l.trim())) || '';
    // v64 (Marshall, Dec 19): read the money columns off the header instead of assuming three. A race where only
    // two horses got a price prints "# Horse Driver Win Place" with no Show column (Woodbine does this a lot), and
    // slicing a fixed three cells off the end then read the driver's name as the win price. An un-run race has no
    // money column at all — it prints "M/L Odds" — which is what tells the two apart.
    const cols = ['Win', 'Place', 'Show'].filter((c) => new RegExp(`\\b${c}\\b`, 'i').test(hdr));
    const isResult = cols.length > 0 && !/M\/L/i.test(hdr);
    if (!isResult || /No results for[\s\S]*?yet/i.test(block)) { skipped.push(n); continue; }
    for (let j = 0; j < lines.length; j++) {
      const raw = lines[j], t = raw.trim();
      if (!t) continue;
      if (/^Bet Type\b/i.test(t)) { inPay = true; continue; }
      if (/^Scratches?\s*:/i.test(t)) { scr = t.replace(/^Scratches?\s*:\s*/i, '').split(/\s*,\s*/).filter(Boolean); continue; }
      if (/^(Also Ran|Watch|Conditions)\b/i.test(t)) { if (/^Also Ran\s*:/i.test(t)) ran = t.replace(/^Also Ran\s*:\s*/i, '').split(/\s*,\s*/).filter(Boolean); if (/^Also Ran/i.test(t)) inPay = false; continue; }
      if (inPay) {
        // "$2  Exacta\t4-6\t$39.70" — also tolerate runs of spaces instead of tabs
        const cells = raw.split(/\t+|\s{2,}/).map((x) => x.trim()).filter(Boolean);
        const m = cells.length >= 3 ? cells[0].match(/^\$(\d+(?:\.\d+)?)$/) : null;
        if (m && cells.length >= 4) {
          const pay = money(cells[cells.length - 1]);
          if (pay) ex.push({ key: betKey(cells[1]), name: cells[1], base: +m[1], combo: cells[2], legs: comboLegs(cells[2]), pay });
          continue;
        }
        const m2 = t.match(/^\$(\d+(?:\.\d+)?)\s+(.+?)\s+([\d,\/-]+)\s+\$([\d,]+\.\d{2})$/);
        if (m2) { ex.push({ key: betKey(m2[2]), name: m2[2], base: +m2[1], combo: m2[3], legs: comboLegs(m2[3]), pay: money(m2[4]) }); continue; }
        continue;
      }
      // finishers: a program number on its own line, then "Name\tDriver\t$win\t$place\t$show"
      if (/^\d{1,2}[A-Za-z]?$/.test(t) && fin.length < 5) {
        const next = (lines[j + 1] || '');
        const cells = next.split('\t').map((x) => x.trim());
        if (cells.filter(Boolean).length >= 1 && /[A-Za-z]/.test(next)) {
          const pgm = pgmOf(t), $ = prices(cells, cols);
          const nm = cells.find((c) => /[A-Za-z]/.test(c) && !/^\$/.test(c));
          if (nm) names[pgm] = nm;
          fin.push(pgm); wps.push([pgm, ...$]);
          j++;
          continue;
        }
      }
      // same row on one line: "4  Meetmeatthebar  Daniel Dube  $8.12 $4.34 $3.72"
      const one = raw.match(/^\s*(\d{1,2}[A-Za-z]?)\t+([^\t]*[A-Za-z][^\t]*)\t(.*)$/);
      if (one && fin.length < 5) {
        const $ = prices(one[3].split('\t').map((x) => x.trim()), cols);
        names[pgmOf(one[1])] = one[2].trim();
        fin.push(pgmOf(one[1])); wps.push([pgmOf(one[1]), ...$]);
      }
    }
    const paid = ex.length > 0 || wps.some((w) => w[1] != null || w[2] != null || w[3] != null);
    if (fin.length >= 2 && paid) out[n] = { fin, wps, ex, scr, ran, names, track, date };
    else skipped.push(n);
  }
  return Object.keys(out).length || skipped.length ? { races: out, skipped } : null;
}

// Does a ticket (legs = [[pgm…] per position or per race leg]) cover a winning combination? Any horse of a dead-heat
// leg counts.
export function legsCover(legs, winLegs) {
  if (!legs || !winLegs || legs.length !== winLegs.length) return false;
  legs = legs.map((l) => l.map(bn));   // a coupled entry (1 / 1A) is one betting interest
  if (winLegs.every((w) => w.length === 1)) {
    const seq = winLegs.map((w) => w[0]);
    if (new Set(seq).size === seq.length) return legs.every((l, i) => l.includes(seq[i]));   // same-race order: distinct horses
  }
  return legs.every((l, i) => winLegs[i].some((w) => l.includes(w)));
}

// What a ticket returned: payout × (our base / quoted base), summed over every listed payout it covers (dead heats
// can list two). key = 'exacta' | 'trifecta' | 'superfecta' | 'dd' | 'pick3' …; null when no payout of that kind was listed.
export function ticketReturn(rows, key, legs, base) {
  const list = (rows || []).filter((r) => r.key === key || (key === 'high5' && betKey(r.name) === key));
  if (!list.length || !legs || !(base > 0)) return null;
  return list.reduce((a, r) => a + (legsCover(legs, r.legs) ? (r.pay * base) / r.base : 0), 0);
}
// $2 win price for one horse (null if he didn't win or no price was listed)
export function winPrice(race, pgm) {
  if (!race || !race.fin || bn(race.fin[0]) !== bn(pgm)) return null;
  const row = (race.wps || []).find((x) => bn(x[0]) === bn(pgm));
  return row && row[1] != null ? row[1] : null;
}
