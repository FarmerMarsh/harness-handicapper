// v91 (Marshall, Dec 29): the YouTube export. Two text files for one evening, made for another Claude project that
// keeps the public record in a Google Doc:
//   bets        only the bets he ticked on the race tiles (best bet, exacta / trifecta / superfecta key)
// He exports twice (Marshall, Dec 29): before the races, to make videos from the picks, and after, for the payouts. A
// track with no results yet is written as a plain list of picks; once it has results the same bets are graded.
//   every race  $2 to win, place and show on our top pick, as saved at post time (v92; v91 split it over picks 1, 2, 3)
// Money counts only where the race's payouts were imported, so a losing bet is never counted while a winning one
// with no price is left out. Nothing here changes a pick, a weight or the full record export.
import { pgmLabel, betNum } from './parse.js?v=92';
import { ticketReturn, legsCover } from './payouts.js?v=92';
import { wagerBase, countCombos } from './engine.js?v=92';

export const YT_KINDS = [['best', 'Best bet'], ['exacta', 'Exacta key'], ['trifecta', 'Trifecta key'], ['superfecta', 'Superfecta key']];
const NAME = Object.fromEntries(YT_KINDS), DEEP = { exacta: 3, trifecta: 4, superfecta: 4 };
const PRINTED = { exacta: ['EXACTA'], trifecta: ['TRIFECTA', 'TRIPLE'], superfecta: ['SUPERFECTA'] };
const cents = (x) => Math.round(x * 100) / 100;
export const usd = (x) => `${x < 0 ? '−' : ''}$${Math.abs(x).toFixed(2)}`;

// one entry per betting interest: 1 and 1A are the same bet
export function interests(order) { const seen = new Set(); return order.filter((p) => !seen.has(betNum(p)) && seen.add(betNum(p))); }
// the track's minimum for a bet: { base, printed }. null when the program lists its bets and this isn't one of them
export function trackBase(race, kind) {
  const w = race.wagers || '';
  if (!/EXACTA|TRIFECTA|TRIPLE|SUPERFECTA/.test(w)) return { base: 1, printed: false };
  for (const n of PRINTED[kind]) {
    const base = wagerBase(race, n);
    if (base != null) return { base, printed: new RegExp(`(?:CENT|\\$[\\d.]+)\\s*-?\\s*${n}`).test(w) };
  }
  return null;
}
export function keyLegs(kind, o) {
  if (kind === 'exacta') return [[o[0]], o.slice(1, 3)];
  const under = o.slice(1, 4);
  return [[o[0]], ...Array(kind === 'trifecta' ? 2 : 3).fill(under)];
}
// what ticking a box saves: the horses as they stand now. null when the bet can't be made in this race
export function makeMark(race, kind, order, nameOf, now = Date.now()) {
  const o = interests(order).slice(0, kind === 'best' ? 1 : DEEP[kind]), nm = Object.fromEntries(o.map((p) => [p, nameOf(p) || '']));
  if (!o.length || (kind !== 'best' && o.length < DEEP[kind])) return null;
  if (kind === 'best') return { o, nm, base: 2, at: now };
  const b = trackBase(race, kind);
  return b && { o, nm, base: b.base, printed: b.printed, at: now };
}
export const markCost = (kind, m) => (kind === 'best' ? 6 : cents(countCombos(keyLegs(kind, m.o)) * m.base));
export const markText = (kind, m) => { const p = m.o.map((x) => `#${pgmLabel(x)}`); return kind === 'best' ? p[0] : `${p[0]} over ${p.slice(1).join(', ')}`; };

// ---------------- grading ----------------
const POOL = { win: 1, place: 2, show: 3 };
// one $2 win, place or show bet. status: 'paid' | 'lost' | 'refund' | 'noprice'
function straight(pgm, pool, fin, pay, out) {
  if (out.has(betNum(pgm))) return { cost: 0, back: 0, status: 'refund' };
  const i = POOL[pool], rows = pay.wps || [];
  if (!rows.some((w) => w[i] != null)) return { cost: 0, back: 0, status: 'noprice' };   // nobody was paid in this pool: not offered or not listed
  const w = rows.filter((x) => betNum(x[0]) === betNum(pgm) && x[i] != null);
  if (w.length) return { cost: 2, back: Math.max(...w.map((x) => x[i])), status: 'paid' };
  const at = fin.findIndex((x) => betNum(x) === betNum(pgm));
  // finished where this bet pays but no price listed: the page left it out, so don't call it a loss
  return at >= 0 && at < i ? { cost: 0, back: 0, status: 'noprice' } : { cost: 2, back: 0, status: 'lost' };
}
function keyBet(kind, m, fin, pay, out) {
  let legs = keyLegs(kind, m.o);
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
const ORD = ['', '1st', '2nd', '3rd', '4th'];
const finText = (p, fin) => { const i = fin.findIndex((x) => betNum(x) === betNum(p)); return i < 0 ? `out of the top ${fin.length}` : ORD[i + 1] || `${i + 1}th`; };
const esc = (s) => String(s).replace(/\|/g, '/');
const money = (r) => (r.status === 'refund' ? 'refunded' : r.status === 'noprice' ? 'no price' : usd(r.back));

const snapOf = (st, n) => (st.snaps || {})[n] || ((st.locks || {})[n] || {}).snap;
// morning line and the win % the site shows, from the saved pick
function info(snap, p) {
  const get = (k) => ((snap || {})[k] || []).find(([x]) => x === p), ml = get('ml'), w = get('wpc');
  return { ml: ml && ml[1] ? mlText(ml[1]) : '', win: w ? `${Math.round(w[1] * 100)}%` : '' };
}
const mlText = (d) => { const x = +(+d).toFixed(2);   // saved as odds to 1: 4.5 is 9-2
  if (Number.isInteger(x)) return `${x}-1`; for (const q of [2, 5]) if (Math.abs(x * q - Math.round(x * q)) < 0.02) return `${Math.round(x * q)}-${q}`; return `${x}-1`; };
// one track's evening, graded. t = { track, date, st, card }
export function gradeTrack(t) {
  const { st, card } = t, bets = [], picks = [], nums = card ? card.races.map((r) => r.number) : [...new Set([...Object.keys(st.snaps || {}), ...Object.keys(st.locks || {}), ...Object.keys(st.yt || {})])].map(Number).sort((a, b) => a - b);
  for (const n of nums) {
    const race = card && card.races.find((r) => r.number === n), names = new Map((race ? race.horses : []).map((h) => [h.pgm, t.tidy ? t.tidy(h.name) : h.name]));
    const marks = (st.yt || {})[n] || {};
    for (const m of Object.values(marks)) for (const [p, nm] of Object.entries(m.nm || {})) if (!names.has(+p)) names.set(+p, nm);
    const fin = ((st.results || {})[n] || []).filter(Boolean).map(Number), pay = (st.payouts || {})[n] || null;
    const state = !fin.length ? 'noresult' : !pay ? 'nopay' : 'ok', out = scratched(card, st, n, names);
    for (const [kind] of YT_KINDS) {
      const m = marks[kind]; if (!m) continue;
      const b = { n, kind, m, fin, state, cost: 0, back: 0, notes: [] };
      if (state === 'ok') {
        if (kind === 'best') {
          const w = ['win', 'place', 'show'].map((p) => [p, straight(m.o[0], p, fin, pay, out)]);
          b.cost = w.reduce((a, [, x]) => a + x.cost, 0); b.back = cents(w.reduce((a, [, x]) => a + x.back, 0));
          b.status = w.every(([, x]) => x.status === 'refund') ? 'refund' : w.every(([, x]) => x.status === 'noprice') ? 'noprice' : b.back > 0 ? 'paid' : 'lost';
          const paid = w.filter(([, x]) => x.status === 'paid').map(([p, x]) => `${p} ${usd(x.back)}`), none = w.filter(([, x]) => x.status === 'noprice').map(([p]) => p);
          if (paid.length) b.notes.push(paid.join(', '));
          if (none.length && none.length < 3) b.notes.push(`no ${none.join(' or ')} price listed, so that $2 is left out`);
        } else {
          const x = keyBet(kind, m, fin, pay, out); Object.assign(b, { cost: x.cost, back: x.back, status: x.status });
          if (x.cut.length) b.notes.push(`${x.cut.map((p) => `#${pgmLabel(p)}`).join(', ')} scratched${x.status === 'refund' ? '' : ', those combinations refunded'}`);
        }
      }
      if (m.late) b.notes.push('marked after the result was in');
      b.info = info(snapOf(st, n), m.o[0]); b.post = race ? race.post_time || '' : ''; bets.push(b);
    }
    const snap = snapOf(st, n), o = snap ? interests(snap.order || []).slice(0, 3) : [];
    if (o.length === 3) {
      const legs = ['win', 'place', 'show'].map((p) => ({ p: o[0], pool: p, ...(state === 'ok' ? straight(o[0], p, fin, pay, out) : { cost: 0, back: 0, status: state }) }));
      picks.push({ n, o, fin, state, legs, late: !!snap.late, cost: legs.reduce((a, x) => a + x.cost, 0), back: cents(legs.reduce((a, x) => a + x.back, 0)), names, post: race ? race.post_time || '' : '', info: o.map((p) => info(snap, p)) });
    }
  }
  return { ...t, bets, picks, ran: Object.values(st.results || {}).some((f) => (f || []).some(Boolean)) };
}

// ---------------- the files ----------------
const counted = (x) => x.status === 'paid' || x.status === 'lost';
function sum(xs) { const c = xs.filter(counted), cost = cents(c.reduce((a, x) => a + x.cost, 0)), back = cents(c.reduce((a, x) => a + x.back, 0)); return { n: c.length, hit: c.filter((x) => x.back > 0).length, cost, back, net: cents(back - cost) }; }
const sumRow = (l, s) => `| ${l} | ${s.n} | ${s.hit} | ${usd(s.cost)} | ${usd(s.back)} | ${usd(s.net)} |`;
const WHY = { noresult: 'no result entered', nopay: 'no payouts imported', refund: 'scratched, refunded', noprice: 'no price on the results page' };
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
const LEAVE = (ts) => (stageOf(ts) === 'picks' ? 'A results file for this date will follow and replaces this one.' : 'If this date is already in the record for these tracks, replace those entries with this file. Do not add them again.');
const head = (title, date, ts, lines) => [`# ${title}`, '', `- Date: ${date}`, `- Tracks: ${ts.map((t) => t.track).join(', ')}`, `- ${STAGE[stageOf(ts)]}`, ...lines.map((l) => `- ${l}`), ''];

export function betsFile(date, tracks) {
  const all = tracks.flatMap((t) => t.bets), L = head('YouTube bets', date, tracks, [
    'Best bet: $2 to win, $2 to place and $2 to show on one horse, $6 in total.',
    'Exacta key: pick 1 over picks 2 and 3. Trifecta and superfecta key: pick 1 over picks 2, 3 and 4. Each is priced at the bet size shown.',
    ...(stageOf(tracks) === 'picks' ? [] : ['Cashed means the bet returned something. Net is returned minus cost.']),
    LEAVE(tracks)]);
  const stage = stageOf(tracks), by = (xs) => ['| Bet | Bets | Cashed | Cost | Returned | Net |', '|---|---|---|---|---|---|', ...YT_KINDS.map(([k, l]) => [l, xs.filter((x) => x.kind === k)]).filter(([, y]) => y.some(counted)).map(([l, y]) => sumRow(l, sum(y))), sumRow('**Total**', sum(xs))];
  if (stage !== 'picks') L.push('## All tracks', '', ...by(all), '');
  for (const t of tracks) {
    L.push(`## ${t.track}`, '');
    if (!t.bets.length) { L.push('No bets marked at this track.', ''); continue; }
    if (!t.ran) {
      L.push('| Race | Post | Bet | Horses | Bet size | Cost | Key horse morning line | Key horse win chance |', '|---|---|---|---|---|---|---|---|');
      for (const b of t.bets) { const hs = b.m.o.map((p) => `#${pgmLabel(p)}${b.m.nm[p] ? ' ' + b.m.nm[p] : ''}`); L.push(`| ${b.n} | ${b.post || '—'} | ${NAME[b.kind]} | ${esc(b.kind === 'best' ? `${hs[0]}, win, place and show` : `${hs[0]} over ${hs.slice(1).join(', ')}`)} | ${usd(b.m.base)} | ${usd(markCost(b.kind, b.m))} | ${b.info.ml || '—'} | ${b.info.win || '—'} |`); }
      L.push('', `Total to play at ${t.track}: ${usd(cents(t.bets.reduce((a, b) => a + markCost(b.kind, b.m), 0)))}`, ''); continue;
    }
    L.push('| Race | Bet | Horses | Bet size | Finish | Result | Cost | Returned | Net | Notes |', '|---|---|---|---|---|---|---|---|---|---|');
    for (const b of t.bets) {
      const hs = b.m.o.map((p) => `#${pgmLabel(p)}${b.m.nm[p] ? ' ' + b.m.nm[p] : ''}`), ok = counted(b), why = WHY[b.state] || WHY[b.status];
      L.push(`| ${b.n} | ${NAME[b.kind]} | ${esc(b.kind === 'best' ? hs[0] : `${hs[0]} over ${hs.slice(1).join(', ')}`)} | ${usd(b.m.base)} | ${b.fin.map((p) => pgmLabel(p)).join('-') || '—'} | ${ok ? (b.back > 0 ? 'Cashed' : 'Lost') : 'Not counted'} | ${ok ? usd(b.cost) : '—'} | ${ok ? usd(b.back) : '—'} | ${ok ? usd(cents(b.back - b.cost)) : '—'} | ${[ok ? '' : why, ...b.notes].filter(Boolean).join('; ')} |`);
    }
    L.push('', `### ${t.track} totals`, '', ...by(t.bets), '');
  }
  return L.join('\n');
}
export function picksFile(date, tracks) {
  const stage = stageOf(tracks), L = head('YouTube every-race tracking', date, tracks, [
    'Every race: $2 to win, $2 to place and $2 to show on the top pick. $6 a race.',
    stage === 'picks' ? "Picks are the program's order when this was exported. A scratch or driver change before post can still change them." : "The top pick is the program's, saved when the race went off.",
    'Keep this separate from the marked bets file. A best bet can be the same horse and the same $6, so do not add the two totals together.',
    ...(stage === 'picks' ? [] : ['Cashed means the bet returned something. Net is returned minus cost.']), LEAVE(tracks)]);
  const raceOk = (r) => r.legs.some(counted), who = (r, p) => esc(`#${pgmLabel(p)}${r.names.get(p) ? ' ' + r.names.get(p) : ''}`);
  const by = (rs) => {
    const c = rs.filter(raceOk), up = c.filter((r) => r.back > r.cost).length;
    return ['| Bet on the top pick | Bets | Cashed | Cost | Returned | Net |', '|---|---|---|---|---|---|', ...['win', 'place', 'show'].map((p, i) => sumRow(`$2 to ${p}`, sum(rs.map((r) => r.legs[i])))),
      sumRow('**Total, counted by race**', sum(c.map((r) => ({ status: 'paid', cost: r.cost, back: r.back })))), '', `Races that made a profit: ${up} of ${c.length}`];
  };
  if (stage !== 'picks') L.push('## All tracks', '', ...by(tracks.flatMap((t) => t.picks)), '');
  for (const t of tracks) {
    L.push(`## ${t.track}`, '');
    if (!t.picks.length) { L.push('No saved picks at this track.', ''); continue; }
    if (!t.ran) {
      L.push('| Race | Post | Top pick, $2 across | Morning line | Win chance | 2nd pick (no bet) | 3rd pick (no bet) |', '|---|---|---|---|---|---|---|');
      for (const r of t.picks) L.push(`| ${r.n} | ${r.post || '—'} | ${who(r, r.o[0])} | ${r.info[0].ml || '—'} | ${r.info[0].win || '—'} | ${who(r, r.o[1])} | ${who(r, r.o[2])} |`);
      L.push('', `Total to play at ${t.track}: ${usd(6 * t.picks.length)}`, ''); continue;
    }
    L.push('| Race | Finish | Top pick | He finished | Win | Place | Show | Cost | Returned | Net | Notes |', '|---|---|---|---|---|---|---|---|---|---|---|');
    for (const r of t.picks) {
      const ok = raceOk(r), refund = r.legs.every((x) => x.status === 'refund');
      const note = [WHY[r.state] ? `not counted: ${WHY[r.state]}` : refund ? WHY.refund : '', r.late ? 'program was first opened after this race went off' : ''].filter(Boolean).join('; ');
      L.push(`| ${r.n} | ${r.fin.map((p) => pgmLabel(p)).join('-') || '—'} | ${who(r, r.o[0])} | ${r.fin.length && !refund ? finText(r.o[0], r.fin) : '—'} | ${r.legs.map((x) => (r.state === 'ok' ? money(x) : '—')).join(' | ')} | ${ok ? usd(r.cost) : '—'} | ${ok ? usd(r.back) : '—'} | ${ok ? usd(cents(r.back - r.cost)) : '—'} | ${note} |`);
    }
    L.push('', `### ${t.track} totals`, '', ...by(t.picks), '');
  }
  return L.join('\n');
}
