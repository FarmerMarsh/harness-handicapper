// v108 (Marshall, Dec 30): the recording view for the picks video. A 16:9 stage for viewers (green, yellow and black, with
// a space for his camera at the bottom right) and a private notes window for his second monitor. Order, his choice: each
// track's Pick of the Day, then every other race by number, then one page with every bet split into straights and exotics.
import { obsConnect } from './obs.js?v=127';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// the program's pros and cons, said the way you'd say them to a camera
const SAY = [
  [/^Top speed figures in field.*$/, 'Best speed figures in the field'],
  [/^(\d\w\w)-best speed figures.*$/, '$1-best speed figures in the field'],
  [/^(\d\w\w)-fastest avg mile in field \((.*?) adj\)$/, '$1-fastest average mile in the field ($2)'],
  [/^Tied for (\S+) speed figures.*$/, 'Tied for $1 speed figures in the field'], [/^Tied for (\S+) avg mile in field \((.*?) adj\)$/, 'Tied for $1 average mile in the field ($2)'], [/^Tied for (\S+) closing quarter: last 1\/4 avg ([\d.]+)$/, 'Tied for $1 closing quarter in the field, $2'],
  [/^(\d\w\w)-best closer: last 1\/4 avg ([\d.]+).*$/, '$1-best closer in the field, last quarter averages $2'],
  [/^Fastest avg mile in field \((.*?) adj\)$/, 'Fastest average mile in the field ($1)'],
  [/^Best closer: last 1\/4 avg ([\d.]+).*$/, 'Best closer in the field, last quarter averages $1'],
  [/^Strong closer: last 1\/4 avg ([\d.]+).*$/, 'Strong closer, last quarter averages $1'],
  [/^Gate speed: 1st.3rd at the 1\/4 in (\d+) of last (\d+).*$/, 'Leaves well: top 3 at the quarter in $1 of the last $2'],
  [/^Weakest finisher: last 1\/4 avg ([\d.]+).*$/, 'Weakest finisher, last quarter averages $1'],
  [/^Speed figures near the bottom.*$/, 'Speed figures near the bottom of the field'],
  [/^Good post: PP(\d+) .* on (an? .*)$/, 'Good draw: post $1 on $2'],
  [/^Tough post: PP(\d+) .* on (an? .*)$/, 'Tough draw: post $1 on $2'],
  [/^Projected leader — should make the front$/, 'Should make the front'],
  [/^Tough-trip credit: parked\/first-over (\S+) and still (.*)$/, 'Raced on the outside $1 and still $2'],
  [/^Opens slow: avg .* \(opens in ([\d.]+)\).*$/, 'Slow starter, opening quarter around $1'],
  [/^No win in last 3 \((.*)\)$/, 'No win in the last 3 ($1)'],
  [/^Broke stride in (\d+) of last (\d+)$/, 'Broke stride in $1 of the last $2'],
  // v125: the rest of them, so nothing on the page he reads from needs translating
  [/^Broke stride in 1 of last (\d+) \(last start\)$/, 'Broke stride last start'],
  [/^Broke in (\d+) of last (\d+)$/, 'Broke stride in $1 of the last $2'],
  [/^Breaker: broke in (\d+) of last (\d+)(, including last start)?$/, 'Broke stride in $1 of the last $2$3'],
  [/^Gate speed: avg ([\d.]+) at the 1\/4.*$/, 'Leaves well, usually around position $1 at the quarter'],
  [/^Leaver stuck with (post \d+|the second tier).*$/, 'Likes to leave but drew $1'],
  [/^Sharp form: (\S+) last 3$/, 'Sharp form: $1 in the last 3'],
  [/^Poor recent form: (\S+) last 3$/, 'Poor form lately: $1 in the last 3'],
  [/^Consistent: top 4 in each of last 3 \((.*)\)$/, 'Consistent: top 4 in all of the last 3 ($1)'],
  [/^(Class (?:drop|rise)): (\$[\d,]+) → (\$[\d,]+)$/, '$1: from $2 to $3'],
  [/^Has faced tougher: .*$/, 'Has been facing tougher'], [/^Faced softer: .*$/, 'Has been facing softer'],
  [/^Lone speed: .*$/, 'The only true early speed in the field'],
  [/^Projected pocket trip behind (#\S+)$/, 'Should sit the pocket behind $1'],
  [/^Likely has to come first-over — the hard trip$/, 'Likely has to come first-over, the hard trip'],
  [/^Driver upgrade: (.*?) \(UDR [\d.]+\) for (.*?) \([\d.]+\)$/, 'Driver upgrade: $1 for $2'],
  [/^Driver downgrade: (.*?) \([\d.]+\) for (.*?) \([\d.]+\)$/, 'Driver downgrade: $1 for $2'],
  [/^Picks up top driver (.*?) \(UDR [\d.]+, was (.*)\)$/, 'Picks up top driver $1, was $2'],
  [/^Clean-gaited: no breaks in last (\d+)$/, 'No breaks in the last $1'],
  [/^(Hot|Cold) (driver|barn): .*$/, '$1 $2 over the last 30 days'],
  [/^Driver\/trainer team wins (\d+)% together \((\d+) starts\)$/, 'Driver and trainer win $1% together, $2 starts'],
  [/^Driver\/trainer team (\d+)% together \((\d+) starts\)$/, 'Driver and trainer win only $1% together, $2 starts'],
  [/^Likes this track: (\d+) starts (\S+) here$/, 'Likes this track: $2 from $1 starts here'],
  [/^Poor record here: (\d+) starts (\S+)$/, 'Poor record here: $2 from $1 starts'],
  [/^(\S+ start for a (?:better|weaker) barn) .*$/, '$1'],
  [/^((?:Handles|Struggles on) off tracks): (\d+) starts (\S+)$/, '$1: $3 from $2 starts'],
  [/^Off (\d+) days since last race( \(qualified since\))?$/, '$1 days since the last race$2'],
  [/^Only (\d) clean line\(s\).*$/, 'Not much recent form to go on'],
  [/^Low-percentage driver.*$/, 'Low-percentage driver'],
  [/^(Better|Not as good) on (.*?) tracks: speed figures .*$/, '$1 on $2 tracks'],
  [/^First try on (an? .*?) track lately.*$/, 'First try on $1 track lately'],
  [/^Gains late: .*$/, 'Gains ground late'], [/^Fades late: .*$/, 'Fades late'],
  [/^(Improving|Declining): speed figures (.*)$/, (t, w, n) => `${w} speed figures: ${n.replace(/ → /g, ', ')}`],
];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const plainDate = (t) => t.replace(/\bfinished (\d+)(?=,|$)/, (x, n) => `finished ${n}${n === '1' ? 'st' : n === '2' ? 'nd' : n === '3' ? 'rd' : 'th'}`).replace(/\b(\d{1,2})[- ]?([A-Z][a-z]{2})\b/g, (x, d, m) => (MON.includes(m) ? `${m} ${+d}` : x)).replace(/\b(\d{2})\/(\d{2})\b/, (x, m, d) => (+m >= 1 && +m <= 12 ? `${MON[m - 1]} ${+d}` : x));
export function say(t) {
  for (const [re, to] of SAY) if (re.test(t)) return plainDate(t.replace(re, to));
  return t.replace(/ \((?:UDR|UTR|avg SR) [\d.]+\)/g, '').replace(/ \(0\.\d+\)/g, '').replace(/ — behind .*$/, '').replace(/last 1\/4/g, 'last quarter').replace(/\bavg\b/g, 'average');
}

// what a card shows before he changes anything: the three numbers the horse ranks best on, two reasons the numbers don't
// already say, and the biggest knock
const AUTO = ['mile', 'close', 'open', 'sr', 'data'];
const SAME = { mile: /avg mile/, close: /closer|finisher|closing quarter/i, open: /Gate speed|Opens slow/, sr: /^(Top|\d\w\w-best|Tied for \S+) speed/, last3: /last 3/ };
export function suggested(o) {
  const best = AUTO.map((k) => o.stats.find((x) => x.k === k)).filter((x) => x && x.v && x.r && x.r <= 3).sort((a, b) => a.r - b.r).slice(0, 3).map((x) => x.k);
  const s = ['ml', 'win', ...(best.length ? best : ['last3'])], said = (t) => s.some((k) => SAME[k] && SAME[k].test(t));
  const p = [...o.pros.filter((t) => !said(t)), ...o.pros.filter(said)].slice(0, 2), minor = (t) => /^Broke stride in 1 of/.test(t);
  return { s, p, c: [...o.cons.filter((t) => !minor(t)), ...o.cons.filter(minor)].slice(0, 1) };
}
// the reasons for a Short: his own point and the ones on the card, then the rest, starting with what the numbers don't already say
export function reasons(o, sel, n = 4) {
  const said = (t) => sel.s.some((k) => SAME[k] && SAME[k].test(t)), rest = o.pros.filter((t) => !sel.p.includes(t));
  return [...(sel.own ? [sel.own] : []), ...[...sel.p, ...rest.filter((t) => !said(t)), ...rest.filter(said)].map((t) => say(t).replace(/^(Fastest average mile in the field) \(.*\)$/, '$1'))].slice(0, n);
}
// his saved choices, minus anything that no longer applies (a scratch can change a horse's pros and cons)
export function chosen(o, saved) {
  const d = suggested(o), v = saved && saved.f === o.p ? saved : {};
  const keep = (xs, all, dflt) => { if (!xs) return dflt; const y = xs.filter((t) => all.includes(t)); return xs.length && !y.length ? dflt : y; };
  return { s: v.s ? v.s.filter((k) => o.stats.some((x) => x.k === k)) : d.s, p: keep(v.p, o.pros, d.p), c: keep(v.c, o.cons, d.c), own: v.own || '' };
}

// ts: [{ track, first, units, races: [race card], tickets: [ticket card], rows: [closing row] }] in the order they are covered
// news (v109, Marshall, Dec 30): [{ h, src, url, pts }] for the opening part, told in his own words with the article linked in
// the description. The article itself is never shown: DRF's terms don't allow republishing any part of it.
export function buildSlides(ts, { date, channel = '', total, news = [], recap = null, made = '', off = [] }) {
  // sec (v110) is the YouTube chapter a screen belongs to
  const out = news.length || recap ? [{ t: 'open', name: 'Opening', sec: 'Intro', date, channel, news: news.length, tracks: ts }] : [];
  news.forEach((x, i) => out.push({ t: 'news', name: `News ${i + 1}`, sec: `News: ${x.h}`, ...x }));
  // v111: how the last picks did. Each track's Pick of the Day first, then every other bet, winners and losers alike
  if (recap) {
    const add = (title, rows, sub) => { for (let i = 0; i < rows.length; i += 6) out.push({ t: 'recap', name: `Results, ${title}`, sec: `Results from ${recap.day}`, ...recap, title: i ? `${title}, continued` : title, sub, rows: rows.slice(i, i + 6) }); };
    if (recap.pods.length) add(recap.pods.length > 1 ? 'Picks of the Day' : 'Pick of the Day', recap.pods);
    for (const t of recap.tracks) add(t.track, t.rows);
  }
  if (!ts.length) return out;
  out.push({ t: 'start', name: "Today's tracks", sec: out.length ? "Today's tracks" : "Intro and today's tracks", date, channel, total, made, tracks: ts });
  // v118 (Marshall, Dec 30): a quick card for picks that scratched, before the ones that are still on
  if (off.length) out.push({ t: 'scr', name: 'Scratched', sec: "Today's tracks", rows: [...off].sort((a, b) => !!b.pod - !!a.pod).slice(0, 7), more: Math.max(0, off.length - 7) });
  for (const t of ts) for (const r of t.races) if (r.pod) out.push({ t: 'race', name: `${t.track}, Pick of the Day`, sec: `${t.track}: Pick of the Day`, ...r });
  for (const t of ts) {
    for (const r of [...t.races].sort((a, b) => a.n - b.n)) if (!r.pod) out.push({ t: 'race', name: `${t.track} Race ${r.n}`, sec: `${t.track}: all other picks`, ...r });
    for (const m of t.tickets) out.push({ t: 'ticket', name: `${t.track} ${m.title}`, sec: `${t.track}: all other picks`, ...m });
  }
  // closing: everything on one page when it fits, otherwise a page for each track
  const all = ts.reduce((a, t) => a + t.rows.length, 0), pages = all <= 12 || ts.length === 1 ? [ts] : ts.map((t) => [t]);
  pages.forEach((p, i) => out.push({ t: 'close', name: pages.length > 1 ? `All bets, ${p[0].track}` : 'All bets', sec: 'Every bet on one page', tracks: p, total, last: i === pages.length - 1 }));
  return out;
}

// ---- chapter times (v110, Marshall, Dec 30) ----
// log: [[seconds, chapter]] each time the chapter on screen changed. YouTube wants the first at 0:00, at least three, and
// 10 seconds or more each, so a quick flip past something isn't a chapter, and going back to one doesn't list it twice.
export function chaptersFrom(log, end) {
  const runs = [];
  log.forEach(([s, name], i) => { const e = i + 1 < log.length ? log[i + 1][0] : end; if (e - s >= 10) runs.push([s, name]); });
  const out = [], seen = new Set();
  for (const [s, name] of runs) if (!seen.has(name)) { seen.add(name); out.push([out.length ? s : 0, name]); }
  return out.filter((x, i) => !i || x[0] - out[i - 1][0] >= 10);
}
export const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

const betRow = (b) => `<li><div><b>${esc(b.title)}</b><span>${esc(b.text)}</span></div><em>${esc(b.units)}</em></li>`;
function slideHtml(x, i, n) {
  const foot = (l) => `<div class="rv-foot"><span>${esc(l)}</span><span>${i + 1} of ${n}</span></div>`;
  if (x.t === 'news') return `<div class="rv-news"><mark>Harness racing news</mark><h1>${esc(x.h)}</h1><p>Source: <b>${esc(x.src)}</b>. Full article linked in the description.</p></div>
    <div class="rv-body"><ul class="rv-pts">${x.pts.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>${foot('')}`;
  if (x.t === 'recap') return `<div class="rv-news"><mark>Results</mark><h1>${esc(x.date)}</h1><p>${esc(x.line)} <b>${esc(x.net)}</b> for the day.${x.wait ? ` ${esc(x.wait)}` : ''}</p></div>
    <div class="rv-body"><h2>${esc(x.title)}</h2><ul class="rv-bets rv-res">${x.rows.map((r) => `<li><div><b>${esc(r.title)}</b><span>${esc(r.text)}</span></div><i class="${r.c}">${esc(r.res)}</i><em>${esc(r.units)}</em></li>`).join('')}</ul></div>${foot('1 unit is 1% of the bankroll.')}`;
  if (x.t === 'open') return `<div class="rv-start"><p class="rv-ch">${esc(x.channel)}</p><h1>Harness racing ${x.news ? `news${x.tracks.length ? ' and picks' : ''}` : 'picks'}</h1><p class="rv-date">${esc(x.date)}</p>${x.tracks.length ? `<p class="rv-at">${x.tracks.map((t) => esc(t.track)).join('  ·  ')}</p>` : ''}</div>`;
  if (x.t === 'start') return `<div class="rv-start"><p class="rv-ch">${esc(x.channel)}</p><h1>Today's picks</h1><p class="rv-date">${esc(x.date)}</p>${x.made ? `<p class="rv-made">Picks locked in ${esc(x.made)}</p>` : ''}
    <ul>${x.tracks.map((t) => `<li><b>${esc(t.track)}</b><span>${t.first ? `First post ${esc(t.first)}` : ''}</span><em>${esc(t.units)}</em></li>`).join('')}</ul></div>`;
  if (x.t === 'scr') return `<div class="rv-top"><span>Late change</span></div><div class="rv-body"><h1 class="rv-scr">Scratched</h1><ul class="rv-bets rv-res">${x.rows.map((r) => `<li><div><b>${esc(r.track.replace(/\s+(Raceway|Downs|Park|Racetrack|Racing|& Casino|Casino)\b.*$/i, ''))} ${esc(r.where)} ${esc(r.title)}</b><span>${esc(r.text)}</span></div><em>${r.pod ? 'Pick of the Day' : ''}</em></li>`).join('')}</ul>${x.more ? `<p>and ${x.more} more</p>` : ''}<p class="rv-off">These bets are off and count as refunds.</p></div>${foot('')}`;
  if (x.t === 'race') {
    const on = (k) => x.sel.s.includes(k), st = (k) => x.stats.find((y) => y.k === k), sub = [on('ml') && st('ml') && st('ml').v ? `${st('ml').v} morning line` : '', on('win') && st('win') && st('win').v ? `${st('win').v} to win` : '', on('top3') && st('top3') && st('top3').v ? `${st('top3').v} to finish top 3` : ''].filter(Boolean).join('  ·  ');
    const tiles = x.stats.filter((y) => on(y.k) && !['ml', 'win', 'top3'].includes(y.k) && y.v), pros = [...(x.sel.own ? [x.sel.own] : []), ...x.sel.p.map(say)];
    return `<div class="rv-top"><span>${esc(x.track)}  ·  Race ${x.n}${x.post ? `  ·  Post ${esc(x.post)}` : ''}</span>${x.pod ? '<mark>Pick of the Day</mark>' : ''}</div>
      <div class="rv-name"><i>${esc(x.num)}</i><h1>${esc(x.horse)}</h1></div>
      <p class="rv-sub">${x.scratched ? 'Scratched' : esc(sub)}</p>
      ${tiles.length ? `<div class="rv-tiles">${tiles.map((y) => `<div><span>${esc(y.l)}</span><b class="${y.v.length > 11 && tiles.length > 3 ? 'long' : ''}">${esc(y.v)}</b>${y.rk ? `<em class="${y.r === 1 ? 'one' : ''}">${esc(y.rk)}</em>` : ''}</div>`).join('')}</div>` : ''}
      <div class="rv-body">${pros.length ? `<h2>The case</h2><ul class="rv-pro">${pros.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${x.sel.c.length ? `<h2 class="risk">What could beat us</h2><ul class="rv-con">${x.sel.c.map((t) => `<li>${esc(say(t))}</li>`).join('')}</ul>` : ''}
      ${x.under && x.under.on ? `<h2>${x.under.title}</h2><ul class="rv-und">${x.under.list.slice(0, 5).map((u) => `<li><b>#${esc(u.num)} ${esc(u.name)}</b><em>${esc(u.ml)}</em><span>${esc(u.why)}</span></li>`).join('')}</ul>` : ''}
      <h2>The bet${x.bets.length > 1 ? 's' : ''}</h2><ul class="rv-bets">${x.bets.map(betRow).join('')}</ul></div>${foot(`${x.track}: ${x.total} today`)}`;
  }
  if (x.t === 'ticket') return `<div class="rv-top"><span>${esc(x.track)}</span></div><div class="rv-name"><h1>${esc(x.title)}</h1></div><p class="rv-sub">${esc(x.cost)}</p>
    <div class="rv-body"><ul class="rv-legs">${x.legs.map((l) => `<li><b>Race ${l.n}</b><span>${esc(l.text)}</span></li>`).join('')}</ul></div>${foot(`${x.track}: ${x.total} today`)}`;
  const col = (t, k, h) => { const rs = t.rows.filter((r) => r.k === k); return `<div><h2>${h}</h2>${rs.length ? `<ul class="rv-bets">${rs.map(betRow).join('')}</ul>` : '<p class="rv-none">None today</p>'}</div>`; };
  // only one kind of bet: it gets the whole width, in two columns when it's long
  const cols = (t) => { const kinds = ['s', 'x'].filter((k) => t.rows.some((q) => q.k === k)), h = { s: 'Straight bets', x: 'Exotics' }; if (kinds.length !== 1) return col(t, 's', h.s) + col(t, 'x', h.x); const half = Math.ceil(t.rows.length / 2); return t.rows.length < 4 ? `<div class="wide"><h2>${h[kinds[0]]}</h2><ul class="rv-bets">${t.rows.map(betRow).join('')}</ul></div>` : [t.rows.slice(0, half), t.rows.slice(half)].map((xs, i) => `<div><h2>${i ? '&nbsp;' : h[kinds[0]]}</h2><ul class="rv-bets">${xs.map(betRow).join('')}</ul></div>`).join(''); };
  return `<div class="rv-top"><span>Every bet today</span></div>${x.tracks.map((t) => `<div class="rv-trk"><h1>${esc(t.track)}<em>${esc(t.units)}</em></h1><div class="rv-cols">${cols(t)}</div></div>`).join('')}
    ${x.last ? `<p class="rv-total">Total risked today: <b>${esc(x.total)}</b></p>` : ''}${foot('1 unit is 1% of the bankroll. Bet responsibly.')}`;
}
// ---- his notes: a copy of each card for the second screen, with a line to write on under every point (v112, Marshall, Dec 30) ----
const cardKey = (x) => ({ news: `n:${x.id}`, race: `r:${x.track}|${x.n}`, ticket: `m:${x.track}|${x.title}`, recap: `z:${x.title}`, start: 's', open: 'o' }[x.t] || `c:${x.name}`);
// what the short wording leaves out: the figures behind a point, for explaining it
const figs = (t) => t.replace(/\b[13]\/4\b/g, '').replace(/1st.3rd/, '').match(/\d+(?:[.:]\d+)?/g) || [], behind = (raw) => { const t = say(raw), has = new Set(figs(t)); return t === raw || figs(raw).every((n) => has.has(n)) ? '' : `<small>${esc(raw)}</small>`; };
const races = (xs) => (xs && xs.length ? `<ul class="races">${xs.map((q) => `<li><b>${esc(q.when)}:</b> ${esc(q.end)}<small>${esc(q.trip)}</small></li>`).join('')}</ul>` : '');
function notesMain(x, J, prep) {
  // while recording, a point shows its note only if he wrote one, so the card stays short enough to glance at
  const jot = (k, ph = 'Add a note') => (prep || k === '*' || J[k] ? `<textarea rows="1" data-jot="${esc(k)}" placeholder="${ph}" aria-label="${ph}">${esc(J[k] || '')}</textarea>` : '');
  const pt = (k, t, extra = '') => `<li><p>${t}${extra}</p>${jot(k)}</li>`, mine = (xs) => (xs.length ? `<div class="mine">${xs.map((t) => `<p>${esc(t)}</p>`).join('')}</div>` : '');
  const card = (tag, h, sub, body) => `<section class="card"><header>${tag ? `<mark>${esc(tag)}</mark>` : ''}<h1>${h}</h1>${sub ? `<p>${sub}</p>` : ''}</header><div class="in">${body}</div></section>`;
  let out = '';
  if (x.t === 'news') out = card('Harness racing news', esc(x.h), `Source: ${esc(x.src)}${x.url ? `. <a href="${esc(x.url)}" target="_blank" rel="noopener">Open the article</a>` : ''}`, `${mine(x.note ? [x.note] : [])}<ul>${x.pts.map((t) => pt(t, esc(t))).join('')}</ul>`);
  else if (x.t === 'race') {
    const st = x.stats.filter((y) => y.v), on = (y) => x.sel.s.includes(y.k), num = (y) => `<span>${esc(y.l)} <b>${esc(y.v)}</b>${y.rk ? ` ${esc(y.rk)}` : ''}</span>`, offP = x.pros.filter((t) => !x.sel.p.includes(t)), offC = x.cons.filter((t) => !x.sel.c.includes(t)), offS = st.filter((y) => !on(y));
    const more = [...offP.map((t) => `<li>${esc(say(t))}${behind(t)}</li>`), ...offC.map((t) => `<li class="risk">${esc(say(t))}${behind(t)}</li>`)].join('');
    const on1 = `${mine(x.notes)}<p class="nums">${st.filter(on).map(num).join('')}</p>
      <h2>The case</h2><ul>${x.sel.own ? pt('own', esc(x.sel.own)) : ''}${x.sel.p.map((t) => pt(`p:${t}`, esc(say(t)), behind(t))).join('')}</ul>
      ${x.sel.c.length ? `<h2 class="risk">What could beat us</h2><ul>${x.sel.c.map((t) => pt(`c:${t}`, esc(say(t)), behind(t))).join('')}</ul>` : ''}`, on2 = `${x.under && x.under.list.length ? `<h2>${x.under.title}</h2><ul>${x.under.list.map((u) => pt(`u:${u.num}`, `<b>#${esc(u.num)} ${esc(u.name)}</b> ${esc([u.ml, u.win ? `${u.win} to win` : ''].filter(Boolean).join(', '))}`, `<br>${esc(u.why)}${u.con ? `<small class="risk">${esc(say(u.con))}</small>` : ''}${u.last && u.last[0] ? `<small>${esc(`${u.last[0].when}: ${u.last[0].end}`)}</small>` : ''}`)).join('')}</ul>` : ''}
      <h2>The bet${x.bets.length > 1 ? 's' : ''}</h2><ul>${x.bets.map((b) => pt(`b:${b.title}`, `<b>${esc(b.title)}</b> ${esc(b.text)}, ${esc(b.units)}`)).join('')}</ul>`;
    const extra = `${x.last && x.last.length ? `<h2>His last ${x.last.length > 1 ? `${x.last.length} races` : 'race'}</h2>${races(x.last)}` : ''}${more ? `<h2>Also true</h2><ul class="more">${more}</ul>` : ''}`, more2 = offS.length ? `<h2>Other numbers</h2><p class="nums">${offS.map(num).join('')}</p>` : '';
    out = card(x.pod ? 'Pick of the Day' : '', `#${esc(x.num)} ${esc(x.horse)}`, `${esc(x.track)}, race ${x.n}${x.post ? `, post ${esc(x.post)}` : ''}`, `<div class="two"><div class="a"><h3>On the card</h3>${on1}</div><div class="b">${on2}</div><div class="c"><h3>More to say</h3>${extra.replace(/His last/, x.her ? 'Her last' : 'His last')}</div><div class="n">${more2}</div></div>`);
  } else if (x.t === 'ticket') out = card('', esc(x.title), `${esc(x.track)}, ${esc(x.cost)}`, `${mine(x.notes)}<ul>${x.legs.map((l) => pt(`l:${l.n}`, `<b>Race ${l.n}</b> ${esc(l.text)}`)).join('')}</ul>`);
  else if (x.t === 'recap') out = card('Results', esc(x.title), `${esc(x.date)}. ${esc(x.line)} ${esc(x.net)} for the day.`, `<ul>${x.rows.map((q) => pt(q.title, `<b>${esc(q.title)}</b> ${esc(q.text)}, ${esc(q.res)}${q.units ? `, ${esc(q.units)}` : ''}`)).join('')}</ul>`);
  else if (x.t === 'scr') out = card('Late change', 'Scratched', 'Say these are off, then move on', `<ul>${x.rows.map((q) => pt(`${q.track} ${q.where} ${q.title}`, `<b>${esc(q.track)} ${esc(q.where)} ${esc(q.title)}</b> ${esc(q.text)}${q.pod ? ', Pick of the Day' : ''}`)).join('')}</ul>`);
  else if (x.t === 'start') out = card('', "Today's tracks", 'Introduce the tracks before the picks', `<ul>${x.tracks.map((t) => pt(t.track, `<b>${esc(t.track)}</b> ${t.first ? `first post ${esc(t.first)}, ` : ''}${t.rows.length} bet${t.rows.length === 1 ? '' : 's'}, ${esc(t.units)}`)).join('')}</ul>`);
  else if (x.t === 'open') out = card('', 'Opening', 'Say hello here. Move to the next screen when you start.', '');
  else out = card('', esc(x.name), 'Leave this up for a few seconds so people can pause on it.', `<p>Total risked today: <b>${esc(x.total)}</b></p>`);
  return `${out}<div class="all">${jot('*', 'Anything else for this screen')}</div>`;
}
function notesBar() {
  const { slides, i, prep } = R, n = slides.length, live = !!R.obs;
  return `<div class="bar"><button data-go="-1" ${i ? '' : 'disabled'}>← Back</button><button data-go="1" ${i < n - 1 ? '' : 'disabled'}>Next →</button><span>${i + 1} of ${n}</span>${prep ? '<button data-done class="go right">Done</button>' : `<span class="card-t right" id="cardt"></span><span class="clock" id="clock">${mmss(secs())}</span>${live ? `<button data-rec class="${R.rec ? 'live' : 'go'}">${R.rec ? 'Stop recording (R twice)' : 'Start recording (R)'}</button>` : `<button data-reset class="${R.on ? '' : 'go'}">${R.on ? 'Restart clock' : 'Start clock (S)'}</button>`}`}</div>${prep ? '<p class="tip">Your notes save as you type and show beside each card while you record. Viewers never see them.</p>' : R.note ? `<p class="tip">${esc(R.note)}</p>` : R.on ? '' : `<p class="tip">${live ? 'Press R to start recording in OBS. The clock starts with it.' : 'Press S right when you start recording in OBS. Your chapter times count from there.'}</p>`}${nextUp()}`;
}
const nextUp = () => { const next = R.slides[R.i + 1]; return `<p class="next">${next ? `Next: <b>${esc(next.name)}${next.t === 'race' ? `, #${esc(next.num)} ${esc(next.horse)}` : next.t === 'news' ? `, ${esc(next.h)}` : ''}</b>` : 'This is the last screen.'}</p>`; };
const notesFoot = () => `<div class="jump">${R.slides.map((q, k) => `<button data-jump="${k}" class="${k === R.i ? 'on' : ''}">${esc(q.name)}</button>`).join('')}</div>`;
const NOTES_CSS = `*{box-sizing:border-box}body{margin:0;padding:14px 22px 40px;background:#10432a;color:#fff;font:20px/1.4 system-ui,"Segoe UI",sans-serif}body>div{max-width:2300px;margin:0 auto}.card{background:#072416;border-radius:10px;overflow:hidden;margin-top:14px}.card header{padding:16px 22px 14px;border-bottom:4px solid #ffd42a}.card header h1{font-size:33px;line-height:1.15;margin:8px 0 0}.card header p{margin:6px 0 0;color:#dcebe1;font-size:17px}.card .in{padding:6px 22px 16px}mark{background:#ffd42a;color:#111;font-weight:700;font-size:15px;padding:3px 10px;border-radius:5px}h2{font-size:16px;color:#9ff2bb;margin:16px 0 2px}h2.risk,li.risk{color:#ffdd4a}ul{margin:0;padding:0;list-style:none}.card li{padding:8px 0 4px;border-top:1px solid #2f6b49}.card li:first-child{border-top:0}.card li p{margin:0;font-weight:600;font-size:22px}
textarea{display:block;width:100%;margin:4px 0 2px;padding:5px 12px;font:inherit;font-size:21px;line-height:1.35;color:#ffe88a;background:transparent;border:0;border-left:4px solid #ffd42a;border-radius:0;resize:none;overflow:hidden;field-sizing:content;min-height:38px}textarea:placeholder-shown{border-left-color:#2f6b49;font-size:16px;min-height:32px}textarea::placeholder{color:#8fb59d;opacity:1}textarea:focus{outline:2px solid #ffd42a;background:#0c3520}.all{margin-top:14px;background:#072416;border-radius:10px;padding:8px 14px}.off{margin-top:14px;font-size:17px;color:#dcebe1}.off li{display:inline-block;margin-right:18px}.nums{display:flex;flex-wrap:wrap;gap:2px 18px;margin:8px 0 0;font-size:17px;color:#dcebe1}.mine{border-left:4px solid #ffd42a;padding:2px 12px;margin:10px 0;color:#ffe88a;font-size:21px}.mine p{margin:2px 0}small{display:block;font-size:17px;font-weight:400;color:#b9d3c3;line-height:1.35}small.risk{color:#ffdd4a}h3{font-size:15px;font-weight:600;color:#8fb59d;margin:12px 0 0}.two>div>h3+*{margin-top:4px}@media(min-width:900px){.two{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);grid-template-rows:auto 1fr;gap:0 32px}.b{grid-row:2/4}.n{grid-column:2;padding-left:28px;border-left:1px solid #2f6b49}.c{grid-column:2;grid-row:1/3;border-left:1px solid #2f6b49;padding-left:28px}}@media(min-width:1450px){.two{grid-template-columns:minmax(0,1fr) minmax(0,1.05fr) minmax(0,1.1fr);grid-template-rows:auto 1fr}.n{grid-column:1;grid-row:2;padding-left:0;border-left:0}.b{grid-column:2;grid-row:1/3;border-left:1px solid #2f6b49;padding-left:28px}.b h2:first-child{margin-top:12px}.c{grid-column:3;grid-row:1/3}}.races li,.more li{font-size:19px}.card-t{font-size:28px;font-variant-numeric:tabular-nums;padding:3px 12px;border-radius:6px}.card-t+.clock{margin-left:6px}.wrap{background:#3fd673;color:#06120a;font-weight:700}.over{background:#ffd42a;color:#111;font-weight:700}
.bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.right{margin-left:auto}.clock{font-size:32px;font-variant-numeric:tabular-nums}a{color:#9ff2bb}button{font:inherit;font-size:16px;background:#0c3520;color:#fff;border:1px solid #3c8258;border-radius:6px;padding:7px 15px;cursor:pointer}button:disabled{opacity:.4;cursor:default}.next{margin:10px 0 0;font-size:18px;color:#dcebe1}#foot{margin-top:16px}.jump{display:flex;flex-wrap:wrap;gap:6px}.jump button{font-size:14px;padding:5px 10px}.go{background:#ffd42a;color:#111;border-color:#ffd42a;font-weight:700}.live{background:#d23b32;border-color:#d23b32;font-weight:700}.tip{background:#072416;border-left:4px solid #ffd42a;padding:7px 14px;margin:12px 0 0;font-size:17px}.jump .on{background:#3fd673;color:#06120a;border-color:#3fd673}`;

let R = null;
export const recording = () => !!R;
export function openRecording(slides, at = 0, { desk = false, look = 'green', done = null, obs = null, jots = null, prep = false, pace = [30, 45] } = {}) {
  closeRecording();
  const el = document.createElement('div'); el.className = `rv look-${look}`; el.tabIndex = -1; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Recording view');
  // prep: only his notes, filling this window, to write them before recording
  el.innerHTML = prep ? '<iframe class="rv-prep" title="My notes"></iframe>' : `<div class="rv-stage"><div class="rv-in"></div><div class="rv-cam" aria-hidden="true"></div></div>
    <div class="rv-ctl"><button data-rv="prev">← Back</button><button data-rv="next">Next →</button><button data-rv="notes">Open my notes</button><button data-rv="rec" hidden>Start or stop recording (R)</button><button data-rv="clock">Start clock (S)</button><button data-rv="cam">Camera space on or off (C)</button><button data-rv="full">Full screen (F)</button><button data-rv="close">Close</button><span class="rv-msg" role="status"></span></div>`;
  document.body.appendChild(el); document.body.style.overflow = 'hidden';
  R = { el, slides, i: Math.max(0, Math.min(at, slides.length - 1)), cam: true, t0: Date.now(), win: null, desk, done, on: false, log: [], cfg: obs, pace, obs: null, note: '', rec: false, end: null, hold: null, scene: '', jots, prep, runs: [], shown: -1 };
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-rv]'); if (b) act(b.dataset.rv); });
  el.addEventListener('mousemove', wake); document.addEventListener('keydown', key, true); addEventListener('resize', fit); addEventListener('pagehide', closeRecording);
  if (prep) { const f = el.querySelector('iframe'); f.contentDocument.open(); f.contentDocument.write('<!DOCTYPE html><html><head></head><body></body></html>'); f.contentDocument.close(); notesIn(f.contentWindow); }
  R.tick = setInterval(clock, 500); draw(); wake(); el.focus(); if (obs && !prep) link();
}
export function closeRecording() {
  if (!R) return;
  if (R.end == null) finish();
  if (R.obs) R.obs.close();
  clearInterval(R.tick); clearTimeout(R.idle); document.removeEventListener('keydown', key, true); removeEventListener('resize', fit); removeEventListener('pagehide', closeRecording);
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  if (R.win && !R.win.closed) R.win.close();
  R.el.remove(); document.body.style.overflow = ''; R = null;
}
const secs = () => (R.end ?? R.hold ?? Math.max(0, Math.round((Date.now() - R.t0) / 1000)));
const finish = () => { if (R.done && R.slides.length > 1) R.done({ log: R.log, end: secs(), started: R.on, cuts: cutsOf(), rec: R.rec1 || null }); };
// when each screen was up, for cutting Shorts out of the long video (v112)
const cutsOf = () => R.runs.map(([a, i], k) => { const x = R.slides[i]; return { name: x.name, kind: x.t, track: x.track || '', race: x.n || null, pick_of_the_day: !!x.pod, start: a, end: k + 1 < R.runs.length ? R.runs[k + 1][0] : secs() }; }).filter((c) => c.end - c.start >= 8);
const zero = (ms = 0) => { R.t0 = Date.now() - ms; R.on = true; R.end = null; R.hold = null; R.log = [[0, R.slides[R.i].sec]]; R.runs = [[0, R.i]]; };
// ---- OBS (v111): it only ever starts or stops when he presses R, and scenes only follow the cards while this view is open ----
const tell = (t) => { if (R) { R.note = t; msg(t); notes(); } };
async function link() {
  const me = R; tell('Connecting to OBS. If Chrome asks about apps on this device, allow it.');
  let o; try {
    o = await obsConnect(me.cfg, { state: () => { if (R === me) { me.obs = null; me.el.querySelector('[data-rv="rec"]').hidden = true; tell('Lost the connection to OBS. If it was recording it may still be going, so check OBS and switch scenes there.'); } }, record: (s, file) => { if (R !== me) return; if (s === 'started') me.rec1 = { started_at: Date.now() }; if (me.rec1 && file) me.rec1.file = file; if (me.rec1 && s === 'stopped') me.rec1.stopped_at = Date.now(); recorded(s); } });
  } catch (e) { if (R === me) tell(e.message); return; }
  if (R !== me) { o.close(); return; }
  me.obs = o; me.el.querySelector('[data-rv="rec"]').hidden = false;
  try { const s = await o.ask('GetRecordStatus'); if (R === me && s.outputActive && !me.rec) { me.rec = true; zero(s.outputDuration || 0); if (s.outputPaused) me.hold = secs(); } } catch { /* the clock can still be started by hand */ }
  if (R === me) { tell(''); scene(); }
}
function recorded(s) {
  if (s === 'started') { R.rec = true; zero(); tell(''); }
  else if (s === 'paused') { R.hold = secs(); tell('Recording is paused in OBS. The clock is waiting with it.'); }
  else if (s === 'resumed') { if (R.hold != null) R.t0 = Date.now() - R.hold * 1000; R.hold = null; tell(''); }
  else { R.end = secs(); R.rec = false; finish(); tell('Recording stopped. Your chapter times are saved.'); }
}
function record() {
  if (!R.obs) { tell("OBS isn't connected. Start it in OBS, then press S here."); return; }
  if (!R.rec) { R.obs.ask('StartRecord').catch((e) => tell(`OBS couldn't start recording. ${e.message}`)); return; }
  if (Date.now() - (R.sure || 0) > 3000) { R.sure = Date.now(); const me = R; tell('Press R again to stop recording.'); setTimeout(() => { if (R === me && me.note.startsWith('Press R again')) tell(''); }, 3000); return; }
  R.sure = 0; R.obs.ask('StopRecord').catch((e) => tell(`OBS couldn't stop. ${e.message} Stop it in OBS.`));
}
function scene() {
  const x = R.slides[R.i], want = R.cfg && R.cfg[x.t === 'open' ? 'open' : R.el.classList.contains('nocam') ? 'plain' : 'card'];
  if (!R.obs || !want || want === R.scene) return;
  const me = R; me.scene = want; R.obs.ask('SetCurrentProgramScene', { sceneName: want }).catch((e) => { if (R === me) { me.scene = ''; tell(`OBS couldn't switch to "${want}". ${e.message}`); } });
}
function go(k) { const j = Math.max(0, Math.min(k, R.slides.length - 1)); if (j !== R.i) { R.i = j; draw(); } }
function key(e) {
  if (!R || e.ctrlKey || e.metaKey || e.altKey) return;
  // writing a note: the letters are his, not shortcuts. Esc steps out of the box
  if (e.target && /^(TEXTAREA|INPUT)$/.test(e.target.tagName)) { if (e.key === 'Escape') { e.target.blur(); e.preventDefault(); e.stopPropagation(); } return; }
  const k = e.key;
  if (['ArrowRight', 'PageDown', ' '].includes(k)) go(R.i + 1); else if (['ArrowLeft', 'PageUp'].includes(k)) go(R.i - 1);
  else if (k === 'Home') go(0); else if (k === 'End') go(R.slides.length - 1); else if (/^f$/i.test(k)) act('full'); else if (/^c$/i.test(k)) act('cam'); else if (/^s$/i.test(k)) act('clock'); else if (/^r$/i.test(k)) { if (!e.repeat) act('rec'); }
  else if (k === 'Escape' && !document.fullscreenElement) act('close'); else return;
  e.preventDefault(); e.stopPropagation();
}
function act(a) {
  if (R.prep && !['prev', 'next', 'close'].includes(a)) return;
  if (a === 'prev') go(R.i - 1); else if (a === 'next') go(R.i + 1); else if (a === 'close') closeRecording();
  else if (a === 'cam') { R.cam = !R.cam; draw(); }
  else if (a === 'full') { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else R.el.requestFullscreen().catch(() => msg('Full screen was blocked. Press F11 instead.')); }
  else if (a === 'notes') openNotes();
  else if (a === 'clock') { if (R.rec) { msg('The clock is running with OBS'); return; } zero(); notes(); msg('Clock started'); }
  else if (a === 'rec') record();
}
const msg = (t) => { const m = R.el.querySelector('.rv-msg'); if (m) m.textContent = t; };
// the controls and the mouse pointer go away after a moment so they aren't in the recording
function wake() { if (!R) return; R.el.classList.remove('idle'); clearTimeout(R.idle); R.idle = setTimeout(() => R && R.el.classList.add('idle'), 2500); }
function draw() {
  if (R.prep) { notes(); return; }
  if (R.end == null && (!R.runs.length || R.runs[R.runs.length - 1][1] !== R.i)) R.runs.push([secs(), R.i]);
  const { slides, i, el } = R, x = slides[i], cam = R.cam && !['open', 'start', 'scr', 'close'].includes(x.t);
  if (R.end == null && (!R.log.length || R.log[R.log.length - 1][1] !== x.sec)) R.log.push([secs(), x.sec]);
  el.classList.toggle('nocam', !cam);
  el.querySelector('.rv-in').className = `rv-in ${x.t}`; el.querySelector('.rv-in').innerHTML = slideHtml(x, i, slides.length);
  fit(); notes(); scene();
}
// long cards shrink a step at a time until everything fits above the footer and clear of the camera
function fit() {
  if (!R || R.prep) return;
  const box = R.el.querySelector('.rv-in'); let k = 1; box.style.setProperty('--k', k);
  while (box.scrollHeight > box.clientHeight + 1 && k > 0.5) { k -= 0.02; box.style.setProperty('--k', k.toFixed(2)); }
}
function openNotes() {
  if (R.win && !R.win.closed) { R.win.focus(); return; }
  let w = null; try { w = window.open('', 'hh-notes', 'width=1600,height=900'); } catch { w = null; }
  if (!w || !w.document) { msg(R.desk ? "The Windows app can't open a second window. Use the website in Chrome to record." : 'Your browser blocked the notes window. Allow pop-ups for this site, then try again.'); return; }
  notesIn(w); msg('');
}
function notesIn(w) {
  R.win = w; R.shown = -1; const d = w.document; d.title = 'My notes'; d.head.innerHTML = `<meta charset="utf-8"><title>My notes</title><style>${NOTES_CSS}</style>`; d.body.innerHTML = '<div id="bar"></div><div id="main"></div><div id="foot"></div>';
  d.addEventListener('keydown', key, true); w.addEventListener('resize', fitNotes);
  d.addEventListener('input', (e) => { const k = e.target.dataset && e.target.dataset.jot; if (!R || k == null) return; if (R.jots) R.jots.set(cardKey(R.slides[R.shown]), k, e.target.value); grow(e.target); });
  d.addEventListener('change', fitNotes);
  d.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || !R) return; b.blur(); if (b.dataset.go) go(R.i + +b.dataset.go); else if (b.dataset.jump) go(+b.dataset.jump); else if (b.dataset.reset != null) act('clock'); else if (b.dataset.rec != null) act('rec'); else if (b.dataset.done != null) closeRecording(); });
  notes();
}
const grow = (t) => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; };
// the card is only redrawn when the screen changes, so a message from OBS can't interrupt his typing
function notes() {
  if (!R.win || R.win.closed) return;
  const d = R.win.document; d.getElementById('bar').innerHTML = notesBar(); if (!R.prep) cardTime(secs()); if (R.shown === R.i) return;
  R.shown = R.i; const x = R.slides[R.i]; d.getElementById('main').innerHTML = notesMain(x, R.jots ? R.jots.get(cardKey(x)) : {}, R.prep); d.getElementById('foot').innerHTML = notesFoot(); d.querySelectorAll('textarea').forEach(grow); fitNotes(); R.win.scrollTo(0, 0);
}
// v127 (Marshall, Dec 31: a 24 to 27 inch second screen at desk distance): the notes grow until the card and what's next just fill the window
function fitNotes() {
  if (!R || R.prep || !R.win || R.win.closed) return;
  const d = R.win.document, m = d.getElementById('main'), c = m && m.querySelector('.card'); if (!c) return;
  let z = 1.7; do { z -= 0.05; m.style.zoom = z.toFixed(2); d.querySelectorAll('#main textarea').forEach(grow); } while (z > 0.851 && c.getBoundingClientRect().bottom + R.win.scrollY > R.win.innerHeight - 8);
}
function clock() { if (!R || !R.win || R.win.closed) return; const c = R.win.document.getElementById('clock'), s = secs(); if (c) c.textContent = mmss(s); cardTime(s); }
// v126 (Marshall, Dec 31): how long this card has been up. On a race it turns green when it's time to wrap up and yellow once it has run over
function cardTime(s) {
  const c = R.win.document.getElementById('cardt'), run = R.runs[R.runs.length - 1]; if (!c || !run) return;
  const t = Math.max(0, s - run[0]), [a, b] = R.pace, x = R.slides[R.i], race = x.t === 'race' || x.t === 'ticket';
  c.textContent = `This card ${mmss(t)}`; c.className = `card-t right${race && t > b ? ' over' : race && t >= a ? ' wrap' : ''}`;
}
