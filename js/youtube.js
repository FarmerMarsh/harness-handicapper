// v91 (Marshall, Dec 29): the YouTube export. Two text files for one evening, made for another Claude project that
// keeps the public record in a Google Doc:
//   bets        only the bets he marked: on a race page with his own horses, on a tile, or on the Pick 3/4/5 tab (v93)
// He exports twice (Marshall, Dec 29): before the races, to make videos from the picks, and after, for the payouts. A
// track with no results yet is written as a plain list of picks; once it has results the same bets are graded.
//   every race  $2 to win, place and show on our top pick, as saved at post time (v92; v91 split it over picks 1, 2, 3)
// Money counts only where the race's payouts were imported, so a losing bet is never counted while a winning one
// with no price is left out. Nothing here changes a pick, a weight or the full record export.
import { pgmLabel, betNum } from './parse.js?v=127';
import { ticketReturn, legsCover, betKey } from './payouts.js?v=127';
import { wagerBase, high5Base, countCombos, top3Odds } from './engine.js?v=127';

// v93 (Marshall, Dec 29): a race holds a list of bets, any number of any type, each with the horses he chose and his note.
//   { id, kind, shape, o, nm, base, printed, sized, note, at, late, quick }
//   kind  best | win | place | show | exacta | trifecta | superfecta     shape  one | key | box
//   o     the horses: for a key the first is on top and the rest go underneath
export const YT_TYPES = [['best', 'one', 'Best bet'], ['atb', 'one', 'Across the board'], ['win', 'one', 'Win'], ['place', 'one', 'Place'], ['show', 'one', 'Show'],
  ['exacta', 'key', 'Exacta key'], ['exacta', 'box', 'Exacta box'], ['trifecta', 'key', 'Trifecta key'], ['trifecta', 'box', 'Trifecta box'],
  ['superfecta', 'key', 'Superfecta key'], ['superfecta', 'box', 'Superfecta box'], ['high5', 'key', 'Super High Five key'], ['high5', 'box', 'Super High Five box'],
  // v123 (Marshall, Dec 31): his own horses in every spot, like 1, 2 / 1, 2 / 6, 7. spots holds each one, o every horse used
  ['exacta', 'spot', 'Exacta by spot'], ['trifecta', 'spot', 'Trifecta by spot'], ['superfecta', 'spot', 'Superfecta by spot'], ['high5', 'spot', 'Super High Five by spot']];
export const YT_QUICK = [['best', 'Best bet'], ['atb', 'Across the board'], ['exacta', 'Exacta key'], ['trifecta', 'Trifecta key'], ['superfecta', 'Superfecta key']];
export const betName = (m) => (m.races ? m.name : YT_TYPES.find(([k, s]) => k === m.kind && s === m.shape)[2]);
const SPOTS = { exacta: 2, trifecta: 3, superfecta: 4, high5: 5 }, DEEP = { best: 1, atb: 1, exacta: 3, trifecta: 4, superfecta: 4 };
const PRINTED = { exacta: ['EXACTA'], trifecta: ['TRIFECTA', 'TRIPLE'], superfecta: ['SUPERFECTA'] };
const cents = (x) => Math.round(x * 100) / 100;
// v102 (Marshall, Dec 30): a best bet and an across the board bet are the same bet, win, place and show on one horse, at
// different sizes: 2 units and 1 unit. The bet size is the amount on each of the three, in whole dollars, $2 at least.
// With a $600 bankroll that is $4 across ($12) and $2 across ($6). Best bets marked before v102 keep their $2.
const ACROSS = { best: 2, atb: 1 };
export const isAcross = (m) => !!ACROSS[m.kind] && !m.races;
export const acrossBase = (kind, unit = 6) => Math.max(2, Math.round((ACROSS[kind] * unit) / 3));
export const usd = (x) => `${x < 0 ? '−' : ''}$${Math.abs(x).toFixed(2)}`;
// a race's bets. v91 and v92 kept one of each kind in an object, always on our own picks
export function ytList(st, n) {
  const v = (st.yt || {})[n];
  if (!v) return [];
  return Array.isArray(v) ? v : YT_QUICK.filter(([k]) => v[k]).map(([k]) => ({ id: k, kind: k, shape: k === 'best' ? 'one' : 'key', quick: true, base: 2, ...v[k] }));
}
export const ytCount = (st) => Object.keys(st.yt || {}).reduce((a, n) => a + ytList(st, n).length, 0) + (st.ytm || []).length;

// one entry per betting interest: 1 and 1A are the same bet
export function interests(order) { const seen = new Set(); return order.filter((p) => !seen.has(betNum(p)) && seen.add(betNum(p))); }
// the track's minimum for a bet: { base, printed }. null when the program lists its bets and this isn't one of them
export function trackBase(race, kind) {
  const w = race.wagers || '';
  if (!/EXACTA|TRIFECTA|TRIPLE|SUPERFECTA/.test(w)) return { base: (race.mins || {})[kind] || 1, printed: !!(race.mins || {})[kind] };
  if (kind === 'high5') return high5Base(race);
  for (const n of PRINTED[kind]) {
    const base = wagerBase(race, n);
    if (base != null && (race.mins || {})[kind]) return { base: race.mins[kind], printed: true };   // v94: known for the track
    if (base != null) return { base, printed: new RegExp(`(?:CENT|\\$[\\d.]+)\\s*-?\\s*${n}`).test(w) };
  }
  return null;
}
const betLegs = (m) => (m.shape === 'spot' ? m.spots : m.shape === 'box' ? Array(SPOTS[m.kind]).fill(m.o) : [[m.o[0]], ...Array(SPOTS[m.kind] - 1).fill(m.o.slice(1))]);
// how many horses a bet needs. A key needs one on top and enough underneath to fill the other spots; a box needs one per spot
export const betNeeds = (kind) => SPOTS[kind] || 1;
export const cutSpots = (m, gone) => ({ ...m, o: m.o.filter((p) => !gone.includes(p)), ...(m.shape === 'spot' ? { spots: m.spots.map((l) => l.filter((p) => !gone.includes(p))) } : {}) });
let SEQ = 0;
export const newId = () => `${Date.now().toString(36)}${(SEQ++).toString(36)}`;
// null until the bet is complete, or when the race doesn't offer it
export function makeBet(race, kind, shape, horses, nameOf, unit = 6, now = Date.now()) {
  if (shape === 'spot') {   // horses = one list for each spot
    const spots = horses.map(interests), o = interests(spots.flat()), b = trackBase(race, kind);
    if (!b || spots.length !== SPOTS[kind] || spots.some((l) => !l.length) || !countCombos(spots)) return null;
    return { id: newId(), kind, shape, spots, o, nm: Object.fromEntries(o.map((p) => [p, nameOf(p) || ''])), at: now, base: b.base, printed: b.printed };
  }
  const o = interests(horses);
  if (shape === 'one' ? o.length !== 1 : o.length < betNeeds(kind)) return null;
  const nm = Object.fromEntries(o.map((p) => [p, nameOf(p) || ''])), m = { id: newId(), kind, shape, o, nm, base: ACROSS[kind] ? acrossBase(kind, unit) : 2, at: now };
  if (shape === 'one') return m;
  const b = trackBase(race, kind);
  return b && { ...m, base: b.base, printed: b.printed };
}
// our own picks: top pick best bet, 1 over 2-3, 1 over 2-3-4
export const quickBet = (race, kind, order, nameOf, unit = 6) => { const o = interests(order).slice(0, DEEP[kind]); return o.length < DEEP[kind] ? null : makeBet(race, kind, DEEP[kind] === 1 ? 'one' : 'key', o, nameOf, unit); };
export function sameBet(a, b) {
  if (a.races || b.races) return !!a.races && !!b.races && a.name === b.name && a.legs.length === b.legs.length && a.legs.every((l, i) => l.n === b.legs[i].n && [...l.sel].sort().join() === [...b.legs[i].sel].sort().join());
  const k = (m) => [m.kind, m.shape, m.shape === 'key' ? m.o[0] : m.shape === 'spot' ? m.spots.map((l) => [...l].sort((x, y) => x - y).join('+')).join('/') : '', [...m.o].sort((x, y) => x - y).join()].join('|');
  return k(a) === k(b);
}
// ---------------- units, IDs and the picks export ----------------
// v95 (Marshall, Dec 29): 1 unit is 1% of the bankroll. $600 makes it $6, the same as $2 across the board.
export const unitFor = (bank) => cents((+bank > 0 ? +bank : 600) / 100);
export const units = (x, unit) => Math.round((x / unit) * 100) / 100;
const u4 = (x, unit) => Math.round((x / unit) * 1e4) / 1e4;   // files for the sheet: enough decimals that a long column still adds up
export const uText = (x) => `${x < 0 ? '−' : ''}${Math.abs(x)}u`;
// Every exported bet gets a permanent number within its race and type, so the record can match the picks file with the
// results file. st.ytSeq remembers the last one used; a removed bet's number is never handed out again.
const CODE = { best: 'BEST', atb: 'ATB', win: 'WIN', place: 'PLACE', show: 'SHOW', exacta: 'EX', trifecta: 'TRI', superfecta: 'SUPER', high5: 'HIGH5' };
const codeOf = (m, n) => `R${n}-${m.races ? (/Double/.test(m.name) ? 'DOUBLE' : m.name.toUpperCase().replace(/[^A-Z0-9]/g, '')) : CODE[m.kind] + (m.shape === 'one' ? '' : m.shape === 'key' ? 'KEY' : m.shape === 'spot' ? 'SPOT' : 'BOX')}`;
export const allBets = (st) => [...Object.keys(st.yt || {}).map(Number).sort((a, b) => a - b).flatMap((n) => ytList(st, n).map((m) => [n, m])), ...(st.ytm || []).map((m) => [m.races[0], m])];
export function stampBets(st) {
  const seq = st.ytSeq = { ...(st.ytSeq || {}) }, used = new Set();
  for (const g of st.ytGone || []) if (g.c) { used.add(g.c); if (g.fid) used.add(g.fid); }
  for (const [n] of allBets(st).filter(([, m]) => !m.races)) if (!Array.isArray(st.yt[n])) st.yt[n] = ytList(st, n);   // v91 and v92 marks
  for (const [n, m] of allBets(st)) {
    if (m.c && !used.has(m.fid || m.c)) { used.add(m.c); if (m.fid) used.add(m.fid); continue; }   // an ID already sent out never changes
    const k = codeOf(m, n); do { seq[k] = (seq[k] || 0) + 1; } while (used.has(`${k}-${seq[k]}`));
    m.c = `${k}-${seq[k]}`; delete m.fid; used.add(m.c);
  }
}
export const trackId = (t) => String(t || '').replace(/^The\s+/i, '').replace(/\s+(Raceway|Downs|Park|Racetrack|Racing|& Casino|Casino)\b.*$/i, '').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'TRACK';
const dayId = (d) => { const x = new Date(d); return isNaN(x) ? 'NODATE' : `${x.getFullYear()}${String(x.getMonth() + 1).padStart(2, '0')}${String(x.getDate()).padStart(2, '0')}`; };
export const idBase = (track, date) => `${dayId(date)}-${trackId(track)}`;
const baseOf = (t) => (t.st && t.st.ytBase) || idBase(t.track, t.date);
export const betId = (t, m) => m.fid || (m.c ? `${baseOf(t)}-${m.c}` : '');
// v100: the whole ID is saved at the first export. Correcting a card's date later changes its date, never its IDs
export function mintIds(st, base, fresh = true) {
  if (!st.ytBase) st.ytBase = base;
  if (fresh) stampBets(st);
  for (const m of [...allBets(st).map(([, x]) => x), ...(st.ytGone || [])]) if (m.c && !m.fid) m.fid = `${st.ytBase}-${m.c}`;
}
// one Pick of the Day per track: the best bet he chose, or the first one he marked
export function podOf(st) { const xs = allBets(st).filter(([, m]) => m.kind === 'best').map(([, m]) => m); return xs.find((m) => m.id === st.ytPod) || xs.sort((a, b) => (a.at || 0) - (b.at || 0))[0] || null; }
// what changed since the picks export
export const changeOf = (st, m) => (m.lock ? (m.lock.base !== m.base ? `bet size changed from ${usd(m.lock.base)} to ${usd(m.base)} after the picks export` : '') : m.out ? 'first exported after its post time' : st.ytLockAt ? 'added after the picks export' : '');
export const betCost = (m) => (m.races ? cents(m.legs.reduce((a, l) => a * l.sel.length, 1) * m.base) : isAcross(m) ? cents(3 * (m.base || 2)) : m.shape === 'one' ? 2 : cents(countCombos(betLegs(m)) * m.base));
export function betText(m, names = false) {
  if (m.races) return m.legs.map((l) => `R${l.n} ${l.sel.map((p) => `#${pgmLabel(p)}${names && l.nm && l.nm[p] ? ' ' + l.nm[p] : ''}`).join(', ')}`).join(' / ');
  const show = (x) => `#${pgmLabel(x)}${names && m.nm[x] ? ' ' + m.nm[x] : ''}`, p = m.o.map(show);
  if (m.shape === 'spot') return m.spots.map((l) => l.map(show).join(', ')).join(' / ');
  return m.shape === 'one' ? p[0] : m.shape === 'box' ? p.join(', ') : `${p[0]} over ${p.slice(1).join(', ')}`;
}
export const betWhere = (m, n) => (m.races ? `${m.races[0]}–${m.races[m.races.length - 1]}` : `${n}`);

// ---------------- grading ----------------
const POOL = { win: 1, place: 2, show: 3 };
// one win, place or show bet, $2 unless the stake says otherwise (pages list what $2 paid). status: 'paid' | 'lost' | 'refund' | 'noprice'
function straight(pgm, pool, fin, pay, out, stake = 2) {
  if (out.has(betNum(pgm))) return { cost: 0, back: 0, status: 'refund' };
  const i = POOL[pool], rows = pay.wps || [];
  if (!rows.some((w) => w[i] != null)) return { cost: 0, back: 0, status: 'noprice' };   // nobody was paid in this pool: not offered or not listed
  const w = rows.filter((x) => betNum(x[0]) === betNum(pgm) && x[i] != null);
  if (w.length) return { cost: stake, back: cents((Math.max(...w.map((x) => x[i])) * stake) / 2), status: 'paid' };
  const at = fin.findIndex((x) => betNum(x) === betNum(pgm));
  // finished where this bet pays but no price listed: the page left it out, so don't call it a loss
  return at >= 0 && at < i ? { cost: 0, back: 0, status: 'noprice' } : { cost: stake, back: 0, status: 'lost' };
}
function exoticBet(m, fin, pay, out) {
  const kind = m.kind;
  let legs = betLegs(m);
  const cut = m.o.filter((p) => out.has(betNum(p)));
  if (cut.length) legs = legs.map((l) => l.filter((p) => !out.has(betNum(p))));   // combinations with a scratched horse are refunded
  const combos = legs.every((l) => l.length) ? countCombos(legs) : 0;
  if (!combos) return { cost: 0, back: 0, status: 'refund', cut };
  const cost = cents(combos * m.base), back = ticketReturn(pay.ex, kind, legs, m.base), k = Math.min(legs.length, fin.length);
  // this bet's payout isn't on the page, and the finish we have fits the ticket: can't be priced
  const got = back == null && legsCover(legs.slice(0, k), fin.slice(0, k).map((x) => [betNum(x)]));
  if (back > 0) return { cost, back: cents(back), status: 'paid', cut };
  return got ? { cost: 0, back: 0, status: 'noprice', cut } : { cost, back: 0, status: 'lost', cut };
}
// v117: what is still at risk on a bet that hasn't been graded, once tonight's scratches are taken out. 0 = the whole bet is off
function leftOf(m, out) {
  if (m.shape === 'one') return out.has(betNum(m.o[0])) ? 0 : betCost(m);
  const legs = betLegs(m).map((l) => l.filter((p) => !out.has(betNum(p))));
  return legs.every((l) => l.length) ? cents(countCombos(legs) * m.base) : 0;
}
// a double or Pick 3-6. Lost as soon as one leg loses; a win needs the payout from the last race's results
function multiBet(st, card, m) {
  const last = m.races[m.races.length - 1], pay = (st.payouts || {})[last], firsts = m.legs.map((l) => ((st.results || {})[l.n] || []).find(Boolean)), notes = [];
  const gone = m.legs.map((l) => { const nm = new Map(Object.entries(l.nm || {}).map(([p, x]) => [+p, x])), out = scratched(card, st, l.n, nm); return l.sel.filter((p) => out.has(betNum(p))); });
  m.legs.forEach((l, i) => { if (gone[i].length) notes.push(`${gone[i].map((p) => `#${pgmLabel(p)}`).join(', ')} scratched in race ${l.n}`); });
  const won = m.legs.map((l, i) => (firsts[i] ? l.sel.some((p) => betNum(p) === betNum(+firsts[i])) : null)), cost = betCost(m), done = !!firsts[firsts.length - 1];
  const back = pay ? ticketReturn(pay.ex, betKey(m.name), m.legs.map((l) => l.sel), m.base) : null;
  const hit = won.filter(Boolean).length, res = { cost: 0, back: 0, notes, alive: !won.includes(false), hit };
  if (back > 0) return { ...res, state: 'ok', status: 'paid', cost, back: cents(back) };
  // every horse in a leg scratched: the bet counts as a refund (Marshall, Dec 29), unless another leg already lost it
  const void_ = m.legs.some((l, i) => gone[i].length === l.sel.length), lostAt = m.legs.find((l, i) => won[i] === false && gone[i].length < l.sel.length);
  if (lostAt && (!done || pay)) return { ...res, state: 'ok', status: 'lost', cost, notes: [...notes, `missed in race ${lostAt.n}`] };
  if (void_ && !lostAt && done) return { ...res, state: 'ok', status: 'refund' };
  if (!done) return { ...res, state: 'noresult', status: 'noresult', left: void_ ? 0 : cost };
  if (!pay) return { ...res, state: 'nopay', status: 'nopay' };
  return { ...res, state: 'ok', status: 'noprice', notes };
}
// scratched horses, by betting number: the ones entered on the site plus the ones the results page names
const plain = (s) => String(s || '').toLowerCase().replace(/\([a-z]+\)/g, '').replace(/[^a-z0-9]/g, '');
function scratched(card, st, n, names) {
  const gone = new Set(((st.scratches || {})[n] || []).map(Number)), pay = (st.payouts || {})[n];
  const listed = new Set(((pay || {}).scr || []).map(plain).filter(Boolean));
  for (const [p, nm] of names) if (nm && listed.has(plain(nm))) gone.add(+p);
  // half of an entry scratching doesn't scratch the bet
  const all = [...names.keys()].map(Number);
  return new Set([...gone].filter((p) => !all.some((q) => betNum(q) === betNum(p) && !gone.has(q))).map((p) => betNum(p)));
}
// v116: the results page names the finishers, the also-rans and the scratches. A horse in none of them probably scratched
// without being listed. Only asked when the page has an also-ran list, so an old or partial paste never raises it
function unlisted(pay, o, names) {
  if (!pay || !(pay.ran || []).length || (pay.fin || []).length > 4) return [];
  const seen = new Set([...Object.values(pay.names || {}), ...pay.ran, ...(pay.scr || [])].map(plain)), nums = new Set((pay.fin || []).map((p) => betNum(+p)));
  return o.filter((p) => names.get(p) && !nums.has(betNum(p)) && !seen.has(plain(names.get(p))));
}
const ORD = ['', '1st', '2nd', '3rd', '4th'];
const finText = (p, fin) => { const i = fin.findIndex((x) => betNum(x) === betNum(p)); return i < 0 ? `out of the top ${fin.length}` : ORD[i + 1] || `${i + 1}th`; };
const esc = (s) => String(s).replace(/\|/g, '/');
const money = (r) => (r.status === 'refund' ? 'refunded' : r.status === 'noprice' ? 'no price' : usd(r.back));

// top 3 chances of a saved pick. Picks from before v102 didn't keep them, but they follow from the win chances that are there
export function snapTop3(snap) { if (!snap) return []; if (snap.t3) return snap.t3; const w = snap.wp || []; if (w.length < 3) return []; const t = top3Odds(w.map(([, x]) => x)).t3; return w.map(([p], i) => [p, t[i]]); }
const snapOf = (st, n) => (st.snaps || {})[n] || ((st.locks || {})[n] || {}).snap;
// morning line and the win % the site shows, from the saved pick
function info(snap, p) {
  const get = (k) => ((snap || {})[k] || []).find(([x]) => x === p), ml = get('ml'), w = get('wpc'), t = get('t3') || snapTop3(snap).find(([x]) => x === p);
  return { ml: ml && ml[1] ? mlText(ml[1]) : '', win: w ? `${Math.round(w[1] * 100)}%` : '', top3: t ? `${Math.round(t[1] * 100)}%` : '' };
}
const mlText = (d) => { const x = +(+d).toFixed(2);   // saved as odds to 1: 4.5 is 9-2
  if (Number.isInteger(x)) return `${x}-1`; for (const q of [2, 5]) if (Math.abs(x * q - Math.round(x * q)) < 0.02) return `${Math.round(x * q)}-${q}`; return `${x}-1`; };
// one track's evening, graded. t = { track, date, st, card }
export function gradeTrack(t) {
  const { st, card } = t, unit = t.unit || unitFor(), pod = podOf(st), bets = [], picks = [], nums = card ? card.races.map((r) => r.number) : [...new Set([...Object.keys(st.snaps || {}), ...Object.keys(st.locks || {}), ...Object.keys(st.yt || {})])].map(Number).sort((a, b) => a - b);
  for (const n of nums) {
    const race = card && card.races.find((r) => r.number === n), names = new Map((race ? race.horses : []).map((h) => [h.pgm, t.tidy ? t.tidy(h.name) : h.name]));
    const marks = ytList(st, n);
    for (const m of marks) for (const [p, nm] of Object.entries(m.nm || {})) if (!names.has(+p)) names.set(+p, nm);
    const fin = ((st.results || {})[n] || []).filter(Boolean).map(Number), pay = (st.payouts || {})[n] || null;
    const state = !fin.length ? 'noresult' : !pay ? 'nopay' : 'ok', out = scratched(card, st, n, names);
    for (const m of marks) {
      const b = { n, m, fin, state, status: state, cost: 0, back: 0, notes: [], post: race ? race.post_time || '' : '' };
      if (state === 'ok') {
        if (m.shape === 'one') {
          const w = (isAcross(m) ? ['win', 'place', 'show'] : [m.kind]).map((p) => [p, straight(m.o[0], p, fin, pay, out, isAcross(m) ? m.base || 2 : 2)]);
          b.cost = w.reduce((a, [, x]) => a + x.cost, 0); b.back = cents(w.reduce((a, [, x]) => a + x.back, 0));
          b.status = w.every(([, x]) => x.status === 'refund') ? 'refund' : w.every(([, x]) => x.status === 'noprice') ? 'noprice' : b.back > 0 ? 'paid' : 'lost';
          if (b.status === 'refund') b.notes.push(`#${pgmLabel(m.o[0])} scratched`);
          const paid = w.filter(([, x]) => x.status === 'paid').map(([p, x]) => `${p} ${usd(x.back)}`), none = w.filter(([, x]) => x.status === 'noprice').map(([p]) => p);
          if (paid.length && isAcross(m)) b.notes.push(paid.join(', '));
          if (none.length && none.length < w.length) b.notes.push(`no ${none.join(' or ')} price listed, so that ${dol(m.base || 2)} is left out`);
        } else {
          const x = exoticBet(m, fin, pay, out); Object.assign(b, { cost: x.cost, back: x.back, status: x.status });
          if (x.cut.length) b.notes.push(`${x.cut.map((p) => `#${pgmLabel(p)}`).join(', ')} scratched${x.status === 'refund' ? '' : ', those combinations refunded'}`);
        }
      } else { const c = m.o.filter((p) => out.has(betNum(p))); if (c.length) b.notes.push(`${c.map((p) => `#${pgmLabel(p)}`).join(', ')} scratched`); b.left = leftOf(m, out); b.cutp = c; }
      b.unseen = state === 'ok' ? unlisted(pay, m.o, names).filter((p) => !out.has(betNum(p))) : [];
      if (b.unseen.length) b.notes.push(`${b.unseen.map((p) => `#${pgmLabel(p)}`).join(', ')} not on the results page, check for a scratch`);
      if (m.late) b.notes.push('marked after the result was in');
      bets.push(b);
    }
    const snap = snapOf(st, n), o = snap ? interests(snap.order || []).slice(0, 3) : [];
    if (o.length === 3) {
      const legs = ['win', 'place', 'show'].map((p) => ({ p: o[0], pool: p, ...(state === 'ok' ? straight(o[0], p, fin, pay, out) : { cost: 0, back: 0, status: state }) }));
      picks.push({ n, o, fin, state, legs, late: !!snap.late, cost: legs.reduce((a, x) => a + x.cost, 0), back: cents(legs.reduce((a, x) => a + x.back, 0)), names, post: race ? race.post_time || '' : '', info: o.map((p) => info(snap, p)) });
    }
  }
  for (const m of st.ytm || []) {
    const race = card && card.races.find((r) => r.number === m.races[0]), x = multiBet(st, card, m);
    bets.push({ n: m.races[0], m, fin: [], post: race ? race.post_time || '' : '', ...x, notes: [...x.notes, ...(m.late ? ['marked after its first race'] : [])] });
  }
  for (const b of bets) { b.dead = b.status === 'refund' || b.left === 0; b.unit = unit; b.pod = !!pod && pod.id === b.m.id; b.id = betId(t, b.m); b.changed = changeOf(st, b.m); }
  for (const r of picks) { r.unit = unit; r.id = `${baseOf(t)}-R${r.n}-EVERY`; for (const l of r.legs) l.unit = unit; }
  const gone = (st.ytGone || []).filter((m) => m.c).map((m) => ({ m, n: m.races ? m.races[0] : m.n, id: betId(t, m), unit }));
  return { ...t, unit, gone, bets, picks, ran: Object.values(st.results || {}).some((f) => (f || []).some(Boolean)) };
}

// ---------------- the files ----------------
export const counted = (x) => x.status === 'paid' || x.status === 'lost';
export function sum(xs) { const c = xs.filter(counted), cost = cents(c.reduce((a, x) => a + x.cost, 0)), back = cents(c.reduce((a, x) => a + x.back, 0)); return { n: c.length, hit: c.filter((x) => x.back > 0).length, cost, back, net: cents(back - cost), u: Math.round(c.reduce((a, x) => a + (x.back - x.cost) / (x.unit || unitFor()), 0) * 100) / 100, ub: Math.round(c.reduce((a, x) => a + x.back / (x.unit || unitFor()), 0) * 100) / 100 }; }
const sumRow = (l, s) => `| ${l} | ${s.n} | ${s.hit} | ${usd(s.cost)} | ${usd(s.back)} | ${usd(s.net)} | ${uText(s.ub)} | ${uText(s.u)} |`;
export const WHY = { noresult: 'no result entered', nopay: 'no payouts imported', refund: 'scratched, refunded', noprice: 'no price on the results page' };
// where the evening stands: 'picks' (nothing run yet), 'part' or 'results'
export function stageOf(ts) {
  if (ts.every((t) => !t.ran)) return 'picks';
  return ts.every((t) => t.picks.every((r) => r.state === 'ok') && t.bets.every((b) => b.state === 'ok')) ? 'results' : 'part';
}
const STAGE = {
  picks: 'Stage: PICKS, exported before the races. There are no results or money yet, so nothing here belongs in the win/loss record.',
  part: 'Stage: PARTIAL RESULTS. Some races have no result or no payouts yet and are not in the totals.',
  results: 'Stage: RESULTS, with payouts.',
};
const REST = (ts) => ((ts.rest || []).length ? [`This file is only part of the day. Bets at ${ts.rest.join(', ')} are in another export. Leave their rows alone.`] : []);
const LEAVE = (ts) => (stageOf(ts) === 'picks' ? 'A results file for this date will follow. It uses the same bet IDs.' : 'If a bet ID is already in the record, update that row. Only add a row for an ID that is not there yet.');
// v115 (Marshall, Dec 30): the time of each export is in every file, and each bet says when it was first locked before its
// race. Times are this computer's clock, written so a spreadsheet reads them as a date and time
const two = (x) => String(x).padStart(2, '0');
export const timeText = (ms) => { const d = new Date(ms); return !ms || isNaN(d) ? '' : `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`; };
export const calledAt = (m) => (m.lock ? m.lock.first || m.lock.at || 0 : 0);
const timeLong = (ms) => new Date(ms).toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
const head = (title, date, ts, lines, now) => [`# ${title}`, '', `- Date: ${date}`, `- Exported: ${timeLong(now)}`, `- Tracks: ${ts.map((t) => t.track).join(', ')}`, `- ${STAGE[stageOf(ts)]}`, ...(VER ? [`- Exported with site Version ${VER}.`] : []), ...lines.map((l) => `- ${l}`), ''];

const order = (m) => (m.races ? 100 + m.races.length : YT_TYPES.findIndex(([k, x]) => k === m.kind && x === m.shape));
const kindLabel = (m) => (m.races && /Double/.test(m.name) ? 'Doubles' : betName(m));
const statusOf = (b) => (counted(b) ? (b.back > 0 ? 'Cashed' : 'Lost') : { noresult: 'Pending', refund: 'Refunded' }[b.status] || 'Not counted');
const label = (b) => `${betName(b.m)}${b.pod ? ', Pick of the Day' : ''}`;
const unitLine = (ts) => { const u = [...new Set(ts.map((t) => t.unit))]; return [u.length === 1 ? `1 unit is ${usd(u[0])}, 1% of a ${usd(u[0] * 100).replace('.00', '')} bankroll.` : `1 unit is 1% of the bankroll: ${ts.map((t) => `${usd(t.unit)} at ${t.track}`).join(', ')}.`]; };
const dol = (x) => usd(x).replace('.00', '');
export const VER = (() => { try { return new URL(import.meta.url).searchParams.get('v') || ''; } catch { return ''; } })();
// v102 (Marshall, Dec 30): units risked, by track and in total. What was graded counts at its graded cost, what hasn't run
// at its planned cost, and a refunded bet at nothing
export function risked(bets) { const xs = bets.map((b) => [b, b.status === 'refund' ? 0 : counted(b) ? b.cost : b.left ?? betCost(b.m)]); return { n: bets.filter((b) => !b.dead).length, cost: cents(xs.reduce((a, [, c]) => a + c, 0)), u: Math.round(xs.reduce((a, [b, c]) => a + c / (b.unit || unitFor()), 0) * 100) / 100 }; }
const cell = (x) => esc(String(x ?? '').replace(/\s+/g, ' ').trim());
export function betsFile(date, tracks, now = Date.now()) {
  const all = tracks.flatMap((t) => t.bets), stage = stageOf(tracks), L = head('YouTube bets', date, tracks, [
    'Best bet and Across the board are both win, place and show on one horse, and the bet size is the amount on each: $4 costs $12. A best bet is normally 2 units and Across the board 1 unit. Win, Place and Show are $2 each.',
    'Key: the first horse must win, with the others underneath in any order. Box: the horses can finish in any order. By spot: a slash separates the horses used for 1st, 2nd, 3rd and so on. Each is priced at the bet size shown.',
    ...(all.some((b) => b.m.races) ? ['Doubles and Pick 3 to 6: one winner is needed from the horses listed in every race.'] : []),
    ...(stage === 'picks' ? [] : ['Cashed means the bet returned something. Net is returned minus cost.']),
    ...unitLine(tracks), 'Each bet ID is permanent: date, track, race, bet type and number.', LEAVE(tracks), ...REST(tracks),
    ...(tracks.some((t) => t.gone.length) ? ['Bets listed as removed were in an earlier picks file and taken off since. Mark those rows removed and do not count them.'] : [])], now);
  const by = (xs) => {
    const kinds = [...new Map([...xs].sort((a, b) => order(a.m) - order(b.m)).map((x) => [kindLabel(x.m), 1])).keys()];
    return ['| Bet | Bets | Cashed | Cost | Returned | Net | Units returned | Net units |', '|---|---|---|---|---|---|---|---|', ...kinds.map((l) => [l, xs.filter((x) => kindLabel(x.m) === l)]).filter(([, y]) => y.some(counted)).map(([l, y]) => sumRow(l, sum(y))), sumRow('**Total**', sum(xs))];
  };
  // v126 (Marshall, Dec 31): a track without a Pick of the Day is left out, and with none at all the section goes
  if (tracks.some((t) => t.bets.some((x) => x.pod))) {
  L.push('## Pick of the Day, by track', '', '| Track | Race | Post | Horse | Bet | Cost | Units | Result | Net | Net units | Bet ID |', '|---|---|---|---|---|---|---|---|---|---|---|');
  for (const t of tracks) { const b = t.bets.find((x) => x.pod); if (b) L.push(`| ${t.track} | ${b.n} | ${b.post || '—'} | ${cell(betText(b.m, true))} | ${dol(b.m.base || 2)} win, place and show | ${usd(betCost(b.m))} | ${uText(units(betCost(b.m), b.unit))} | ${statusOf(b)}${counted(b) ? `, ${usd(b.back)} back` : ''} | ${counted(b) ? usd(cents(b.back - b.cost)) : '—'} | ${counted(b) ? uText(units(b.back - b.cost, b.unit)) : '—'} | ${b.id} |`); }
  L.push(''); }
  const rk = tracks.map((t) => [t.track, risked(t.bets)]), rt = risked(all), rr = (l, r) => `| ${l} | ${r.n} | ${usd(r.cost)} | ${uText(r.u)} |`;
  L.push('## Units risked', '', '| Track | Bets | Cost | Units |', '|---|---|---|---|', ...rk.map(([l, r]) => rr(l, r)), rr('**Total**', rt), '');
  if (stage !== 'picks') L.push('## All tracks', '', ...by(all), '');
  for (const t of tracks) {
    L.push(`## ${t.track}`, '');
    if (t.gone.length) L.push(...t.gone.map((g) => `Removed after the picks export: ${betName(g.m)}, race ${betWhere(g.m, g.n)}, ${cell(betText(g.m, true))} (${g.id})`), '');
    if (!t.bets.length) { L.push('No bets marked at this track.', ''); continue; }
    if (!t.ran) {
      L.push('| Bet ID | Race | Post | Bet | Horses | Bet size | Cost | Units | Marshall\'s note | Watch |', '|---|---|---|---|---|---|---|---|---|---|');
      for (const b of t.bets) L.push(`| ${b.id} | ${betWhere(b.m, b.n)} | ${b.post || '—'} | ${label(b)} | ${cell(betText(b.m, true))} | ${usd(b.m.base)} | ${usd(betCost(b.m))} | ${uText(units(betCost(b.m), b.unit))} | ${cell(b.m.note)} | ${[...b.notes, b.changed].filter(Boolean).join('; ')} |`);
      L.push('', `Total to play at ${t.track}: ${usd(risked(t.bets).cost)} (${uText(risked(t.bets).u)})`, '');
      if (t.details && t.details.length) {
        L.push(`### ${t.track}: the horses`, '', 'Ranks are within the race, 1st is fastest. Finishes read newest, second, oldest.', '',
          '| Race | Horse | Used as | Morning line | Win chance | Top 3 chance | Opening quarter rank | Closing quarter rank | Adjusted average mile rank | Last three finishes | Pros | Cons |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
        for (const h of t.details) L.push(`| ${h.n} | #${pgmLabel(h.p)} ${cell(h.name)} | ${h.role} | ${h.ml || '—'} | ${h.win || '—'} | ${h.top3 || '—'} | ${h.open || '—'} | ${h.close || '—'} | ${h.mile || '—'} | ${h.last3 || '—'} | ${cell(h.pros.join('; '))} | ${cell(h.cons.join('; '))} |`);
        L.push('');
      }
      continue;
    }
    L.push('| Bet ID | Race | Bet | Horses | Bet size | Finish | Result | Cost | Returned | Net | Units returned | Net units | Marshall\'s note | Details |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const b of t.bets) {
      const ok = counted(b), why = WHY[b.state] || WHY[b.status];
      const fin = b.m.races ? b.m.races.map((n) => { const f = ((t.st.results || {})[n] || []).find(Boolean); return f ? pgmLabel(+f) : '?'; }).join(' / ') : b.fin.map((p) => pgmLabel(p)).join('-');
      L.push(`| ${b.id} | ${betWhere(b.m, b.n)} | ${label(b)} | ${cell(betText(b.m, true))} | ${usd(b.m.base)} | ${fin || '—'} | ${statusOf(b)} | ${ok ? usd(b.cost) : '—'} | ${ok ? usd(b.back) : '—'} | ${ok ? usd(cents(b.back - b.cost)) : '—'} | ${ok ? uText(units(b.back, b.unit)) : '—'} | ${ok ? uText(units(b.back - b.cost, b.unit)) : '—'} | ${cell(b.m.note)} | ${[ok ? '' : why, ...b.notes, b.changed].filter(Boolean).join('; ')} |`);
    }
    L.push('', `### ${t.track} totals`, '', ...by(t.bets), '');
  }
  return L.join('\n');
}
export function picksFile(date, tracks, now = Date.now()) {
  const stage = stageOf(tracks), L = head('YouTube every-race tracking', date, tracks, [
    'Every race: $2 to win, $2 to place and $2 to show on the top pick. $6 a race.',
    stage === 'picks' ? "Picks are the program's order when this was exported. A scratch or driver change before post can still change them." : "The top pick is the program's, saved when the race went off.",
    'Keep this separate from the marked bets file. A best bet can be the same horse and the same $6, so do not add the two totals together.',
    ...(stage === 'picks' ? [] : ['Cashed means the bet returned something. Net is returned minus cost.']), ...unitLine(tracks), LEAVE(tracks)], now);
  const raceOk = (r) => r.legs.some(counted), who = (r, p) => esc(`#${pgmLabel(p)}${r.names.get(p) ? ' ' + r.names.get(p) : ''}`);
  const by = (rs) => {
    const c = rs.filter(raceOk), up = c.filter((r) => r.back > r.cost).length;
    return ['| Bet on the top pick | Bets | Cashed | Cost | Returned | Net | Units returned | Net units |', '|---|---|---|---|---|---|---|---|', ...['win', 'place', 'show'].map((p, i) => sumRow(`$2 to ${p}`, sum(rs.map((r) => r.legs[i])))),
      sumRow('**Total, counted by race**', sum(c.map((r) => ({ status: 'paid', cost: r.cost, back: r.back, unit: r.unit })))), '', `Races that made a profit: ${up} of ${c.length}`];
  };
  if (stage !== 'picks') L.push('## All tracks', '', ...by(tracks.flatMap((t) => t.picks)), '');
  for (const t of tracks) {
    L.push(`## ${t.track}`, '');
    if (!t.picks.length) { L.push('No saved picks at this track.', ''); continue; }
    if (!t.ran) {
      L.push('| Race ID | Race | Post | Top pick, $2 across | Morning line | Win chance | Top 3 chance | 2nd pick (no bet) | 3rd pick (no bet) |', '|---|---|---|---|---|---|---|---|---|');
      for (const r of t.picks) L.push(`| ${r.id} | ${r.n} | ${r.post || '—'} | ${who(r, r.o[0])} | ${r.info[0].ml || '—'} | ${r.info[0].win || '—'} | ${r.info[0].top3 || '—'} | ${who(r, r.o[1])} | ${who(r, r.o[2])} |`);
      L.push('', `Total to play at ${t.track}: ${usd(6 * t.picks.length)}`, ''); continue;
    }
    L.push('| Race ID | Race | Finish | Top pick | He finished | Win | Place | Show | Cost | Returned | Net | Units returned | Net units | Notes |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const r of t.picks) {
      const ok = raceOk(r), refund = r.legs.every((x) => x.status === 'refund');
      const note = [WHY[r.state] ? `not counted: ${WHY[r.state]}` : refund ? WHY.refund : '', r.late ? 'program was first opened after this race went off' : ''].filter(Boolean).join('; ');
      L.push(`| ${r.id} | ${r.n} | ${r.fin.map((p) => pgmLabel(p)).join('-') || '—'} | ${who(r, r.o[0])} | ${r.fin.length && !refund ? finText(r.o[0], r.fin) : '—'} | ${r.legs.map((x) => (r.state === 'ok' ? money(x) : '—')).join(' | ')} | ${ok ? usd(r.cost) : '—'} | ${ok ? usd(r.back) : '—'} | ${ok ? usd(cents(r.back - r.cost)) : '—'} | ${ok ? uText(units(r.back, r.unit)) : '—'} | ${ok ? uText(units(r.back - r.cost, r.unit)) : '—'} | ${note} |`);
    }
    L.push('', `### ${t.track} totals`, '', ...by(t.picks), '');
  }
  return L.join('\n');
}

// ---------------- moving marked bets to another computer ----------------
// v98 (Marshall, Dec 29): bets marked on his work computer go home in a small file. Only the marks travel; results, notes
// and weights stay where they are.
export const marksOf = (st) => Object.fromEntries(['yt', 'ytm', 'ytGone', 'ytSeq', 'ytPod', 'ytLockAt', 'ytUnit', 'ytBase', 'ytv'].filter((k) => st[k] != null).map((k) => [k, st[k]]));
const isBet = (m) => !!m && m.id != null && +m.base > 0 && (m.races ? Array.isArray(m.races) && Array.isArray(m.legs) && m.legs.every((l) => l && Array.isArray(l.sel)) : Array.isArray(m.o) && m.o.length > 0 && !!CODE[m.kind] && (m.shape !== 'spot' || (Array.isArray(m.spots) && m.spots.length === SPOTS[m.kind])));
// Adds the file's bets to the ones already here. The same bet is never doubled: the newer size and note win unless it is
// locked here. A bet taken off here after an export stays off.
export function mergeMarks(st, inc) {
  let added = 0, had = 0; const off = new Set((st.ytGone || []).map((g) => g.fid || g.c).filter(Boolean)), when = (m) => m.ed || m.at || 0;
  const put = (list, m) => {
    if (!isBet(m)) return list;
    const x = list.find((y) => y.id === m.id || sameBet(y, m));
    if (!x) { if (m.c && off.has(m.fid || m.c)) return list; added++; return [...list, m]; }
    had++; const y = { ...x };
    if (when(m) > when(x)) { if (!x.lock) y.base = m.base; if (m.note != null) y.note = m.note; y.ed = when(m); } else if (!y.note && m.note) y.note = m.note;
    if (m.c && (!y.c || (m.lock && !y.lock))) { y.c = m.c; if (m.fid) y.fid = m.fid; else delete y.fid; }
    if (m.lock && !y.lock) y.lock = m.lock; if (m.out && !y.out) y.out = m.out;
    return list.map((z) => (z === x ? y : z));
  };
  st.yt = st.yt || {};
  for (const n of Object.keys(inc.yt || {})) if (+n > 0) { const l = ytList(inc, n).reduce(put, ytList(st, n)); if (l.length) st.yt[n] = l; }
  if ((inc.ytm || []).length) st.ytm = inc.ytm.reduce(put, st.ytm || []);
  if ((inc.ytGone || []).length) { const have = new Set([...allBets(st).map(([, m]) => m.fid || m.c), ...off]); st.ytGone = [...(st.ytGone || []), ...inc.ytGone.filter((g) => isBet(g) && g.c && !have.has(g.fid || g.c))]; }
  if (inc.ytSeq) { st.ytSeq = { ...(st.ytSeq || {}) }; for (const [k, v] of Object.entries(inc.ytSeq)) st.ytSeq[k] = Math.max(st.ytSeq[k] || 0, +v || 0); }
  if (!st.ytPod && inc.ytPod) st.ytPod = inc.ytPod;
  if (!st.ytBase && inc.ytBase) st.ytBase = inc.ytBase;
  if (inc.ytv && typeof inc.ytv === 'object') st.ytv = { ...inc.ytv, ...(st.ytv || {}) };   // what each video card shows; choices made here win
  if (inc.ytLockAt) st.ytLockAt = Math.max(st.ytLockAt || 0, inc.ytLockAt);
  if (!st.ytUnit && inc.ytUnit) st.ytUnit = inc.ytUnit;
  return { added, had };
}

// ---------------- spreadsheet versions ----------------
// One row per bet, same columns before and after the races. Nothing in here may look like a date to a spreadsheet:
// "3-5-1" and "6-9" would be turned into one, so finishes are written "#3, #5, #1" and legs "6 to 9".
const csvCell = (x) => { let v = x == null ? '' : String(x).replace(/\s+/g, ' ').trim(); if (typeof x === 'string' && /^[=+\-@]/.test(v)) v = `'${v}`; return /[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
const csv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
const iso = (d) => dayId(d).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3'), nums = (o) => o.map((p) => `#${pgmLabel(p)}`).join(', ');
export const BET_COLS = ['bet_id', 'date', 'track', 'race', 'post_time', 'pick_of_the_day', 'bet', 'horses', 'bet_size', 'cost', 'units', 'unit_value', 'status', 'finish', 'returned', 'net', 'returned_units', 'net_units', 'note', 'changed_since_picks', 'details', 'called_at', 'exported_at'];
export function betsCsv(date, tracks, now = Date.now()) {
  const rows = [BET_COLS], at = timeText(now), where = (m, n) => (m.races ? `${m.races[0]} to ${m.races[m.races.length - 1]}` : n);
  for (const t of tracks) {
    for (const b of [...t.bets].sort((x, y) => y.pod - x.pod)) {
      const ok = counted(b), zero = b.status === 'refund', cost = ok ? b.cost : zero ? 0 : b.status === 'noresult' ? betCost(b.m) : null, why = b.status === 'noresult' || ok || zero ? '' : WHY[b.status];
      const fin = b.m.races ? b.m.races.map((n) => ((t.st.results || {})[n] || []).find(Boolean)).filter(Boolean).map(Number) : b.fin;
      rows.push([b.id, iso(date), t.track, where(b.m, b.n), b.post || '', b.pod ? 'yes' : 'no', betName(b.m), betText(b.m, true), b.m.base, cost, cost == null ? null : u4(cost, b.unit), b.unit, statusOf(b), nums(fin), ok ? b.back : zero ? 0 : null, ok ? cents(b.back - b.cost) : zero ? 0 : null, ok ? u4(b.back, b.unit) : zero ? 0 : null, ok ? u4(b.back - b.cost, b.unit) : zero ? 0 : null, b.m.note || '', b.changed, [why, ...b.notes].filter(Boolean).join('; '), timeText(calledAt(b.m)), at]);
    }
    for (const g of t.gone) rows.push([g.id, iso(date), t.track, where(g.m, g.n), '', 'no', betName(g.m), betText(g.m, true), g.m.base, 0, 0, g.unit, 'Removed', '', 0, 0, 0, 0, g.m.note || '', 'removed after the picks export', '', timeText(calledAt(g.m)), at]);
  }
  return csv(rows);
}
export function picksCsv(date, tracks, now = Date.now()) {
  const rows = [['race_id', 'date', 'track', 'race', 'post_time', 'top_pick', 'win_chance', 'status', 'finish', 'win_returned', 'place_returned', 'show_returned', 'cost', 'units', 'unit_value', 'returned', 'net', 'returned_units', 'net_units', 'details', 'top3_chance', 'exported_at']];
  for (const t of tracks) for (const r of t.picks) {
    const ok = r.legs.some(counted), zero = r.legs.every((x) => x.status === 'refund'), cost = ok ? r.cost : zero ? 0 : r.state === 'noresult' ? 6 : null;
    rows.push([r.id, iso(date), t.track, r.n, r.post || '', `#${pgmLabel(r.o[0])}${r.names.get(r.o[0]) ? ' ' + r.names.get(r.o[0]) : ''}`, r.info[0].win, ok ? (r.back > 0 ? 'Cashed' : 'Lost') : zero ? 'Refunded' : r.state === 'noresult' ? 'Pending' : 'Not counted', nums(r.fin),
      ...r.legs.map((x) => (counted(x) ? x.back : null)), cost, cost == null ? null : u4(cost, r.unit), r.unit, ok ? r.back : zero ? 0 : null, ok ? cents(r.back - r.cost) : zero ? 0 : null, ok ? u4(r.back, r.unit) : zero ? 0 : null, ok ? u4(r.back - r.cost, r.unit) : zero ? 0 : null, [WHY[r.state], ok && r.legs.some((x) => x.status === 'noprice') ? `no ${r.legs.filter((x) => x.status === 'noprice').map((x) => x.pool).join(' or ')} price listed, so that $2 is left out` : '', r.late ? 'program was first opened after this race went off' : ''].filter((x) => x && r.state !== 'noresult').join('; '), r.info[0].top3, timeText(now)]);
  }
  return csv(rows);
}
