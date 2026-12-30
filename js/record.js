// v108 (Marshall, Dec 30): the recording view for the picks video. A 16:9 stage for viewers (green, yellow and black, with
// a space for his camera at the bottom right) and a private notes window for his second monitor. Order, his choice: each
// track's Pick of the Day, then every other race by number, then one page with every bet split into straights and exotics.
import { obsConnect } from './obs.js?v=111';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// the program's pros and cons, said the way you'd say them to a camera
const SAY = [
  [/^Top speed figures in field.*$/, 'Best speed figures in the field'],
  [/^2nd-best speed figures.*$/, '2nd-best speed figures in the field'],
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
];
export function say(t) {
  for (const [re, to] of SAY) if (re.test(t)) return t.replace(re, to);
  return t.replace(/ \((?:UDR|UTR|avg SR) [\d.]+\)/g, '').replace(/ \(0\.\d+\)/g, '').replace(/ — behind .*$/, '').replace(/last 1\/4/g, 'last quarter').replace(/\bavg\b/g, 'average');
}

// what a card shows before he changes anything: the three numbers the horse ranks best on, two reasons the numbers don't
// already say, and the biggest knock
const AUTO = ['mile', 'close', 'open', 'sr', 'data'];
const SAME = { mile: /avg mile/, close: /closer|finisher/i, open: /Gate speed|Opens slow/, sr: /^(Top|2nd-best) speed/, last3: /last 3/ };
export function suggested(o) {
  const best = AUTO.map((k) => o.stats.find((x) => x.k === k)).filter((x) => x && x.v && x.r && x.r <= 3).sort((a, b) => a.r - b.r).slice(0, 3).map((x) => x.k);
  const s = ['ml', 'win', ...(best.length ? best : ['last3'])], said = (t) => s.some((k) => SAME[k] && SAME[k].test(t));
  const p = [...o.pros.filter((t) => !said(t)), ...o.pros.filter(said)].slice(0, 2), minor = (t) => /^Broke stride in 1 of/.test(t);
  return { s, p, c: [...o.cons.filter((t) => !minor(t)), ...o.cons.filter(minor)].slice(0, 1) };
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
export function buildSlides(ts, { date, channel = '', total, news = [], recap = null }) {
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
  out.push({ t: 'start', name: "Today's tracks", sec: out.length ? "Today's tracks" : "Intro and today's tracks", date, channel, total, tracks: ts });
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
  if (x.t === 'start') return `<div class="rv-start"><p class="rv-ch">${esc(x.channel)}</p><h1>Today's picks</h1><p class="rv-date">${esc(x.date)}</p>
    <ul>${x.tracks.map((t) => `<li><b>${esc(t.track)}</b><span>${t.first ? `First post ${esc(t.first)}` : ''}</span><em>${esc(t.units)}</em></li>`).join('')}</ul></div>`;
  if (x.t === 'race') {
    const on = (k) => x.sel.s.includes(k), st = (k) => x.stats.find((y) => y.k === k), sub = [on('ml') && st('ml') && st('ml').v ? `${st('ml').v} morning line` : '', on('win') && st('win') && st('win').v ? `${st('win').v} to win` : '', on('top3') && st('top3') && st('top3').v ? `${st('top3').v} to finish top 3` : ''].filter(Boolean).join('  ·  ');
    const tiles = x.stats.filter((y) => on(y.k) && !['ml', 'win', 'top3'].includes(y.k) && y.v), pros = [...(x.sel.own ? [x.sel.own] : []), ...x.sel.p.map(say)];
    return `<div class="rv-top"><span>${esc(x.track)}  ·  Race ${x.n}${x.post ? `  ·  Post ${esc(x.post)}` : ''}</span>${x.pod ? '<mark>Pick of the Day</mark>' : ''}</div>
      <div class="rv-name"><i>${esc(x.num)}</i><h1>${esc(x.horse)}</h1></div>
      <p class="rv-sub">${x.scratched ? 'Scratched' : esc(sub)}</p>
      ${tiles.length ? `<div class="rv-tiles">${tiles.map((y) => `<div><span>${esc(y.l)}</span><b class="${y.v.length > 11 && tiles.length > 3 ? 'long' : ''}">${esc(y.v)}</b>${y.rk ? `<em class="${y.r === 1 ? 'one' : ''}">${esc(y.rk)}</em>` : ''}</div>`).join('')}</div>` : ''}
      <div class="rv-body">${pros.length ? `<h2>The case</h2><ul class="rv-pro">${pros.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${x.sel.c.length ? `<h2 class="risk">What could beat us</h2><ul class="rv-con">${x.sel.c.map((t) => `<li>${esc(say(t))}</li>`).join('')}</ul>` : ''}
      <h2>The bet${x.bets.length > 1 ? 's' : ''}</h2><ul class="rv-bets">${x.bets.map(betRow).join('')}</ul></div>${foot(`${x.track}: ${x.total} today`)}`;
  }
  if (x.t === 'ticket') return `<div class="rv-top"><span>${esc(x.track)}</span></div><div class="rv-name"><h1>${esc(x.title)}</h1></div><p class="rv-sub">${esc(x.cost)}</p>
    <div class="rv-body"><ul class="rv-legs">${x.legs.map((l) => `<li><b>Race ${l.n}</b><span>${esc(l.text)}</span></li>`).join('')}</ul></div>${foot(`${x.track}: ${x.total} today`)}`;
  const col = (t, k, h) => { const rs = t.rows.filter((r) => r.k === k); return `<div><h2>${h}</h2>${rs.length ? `<ul class="rv-bets">${rs.map(betRow).join('')}</ul>` : '<p class="rv-none">None today</p>'}</div>`; };
  return `<div class="rv-top"><span>Every bet today</span></div>${x.tracks.map((t) => `<div class="rv-trk"><h1>${esc(t.track)}<em>${esc(t.units)}</em></h1><div class="rv-cols">${col(t, 's', 'Straight bets')}${col(t, 'x', 'Exotics')}</div></div>`).join('')}
    ${x.last ? `<p class="rv-total">Total risked today: <b>${esc(x.total)}</b></p>` : ''}${foot('1 unit is 1% of the bankroll. Bet responsibly.')}`;
}
function notesHtml(x, next, i, n, secs, slides, on0, ob) {
  const li = (xs, on) => xs.map((t) => `<li class="${on.includes(t) ? 'on' : ''}">${esc(say(t))}${on.includes(t) ? ' <small>on screen</small>' : ''}</li>`).join('');
  let body = '';
  if (x.t === 'race') body = `<h1>#${esc(x.num)} ${esc(x.horse)}</h1><p class="sub">${esc(x.track)} Race ${x.n}${x.post ? `, post ${esc(x.post)}` : ''}${x.pod ? ', Pick of the Day' : ''}</p>
    ${x.notes.length ? `<div class="mine"><b>Your notes</b>${x.notes.map((t) => `<p>${esc(t)}</p>`).join('')}</div>` : ''}
    <div class="cols"><div><h2>The case</h2><ul>${x.sel.own ? `<li class="on">${esc(x.sel.own)} <small>on screen</small></li>` : ''}${li(x.pros, x.sel.p) || '<li>No pros listed</li>'}</ul></div><div><h2>What could beat us</h2><ul>${li(x.cons, x.sel.c) || '<li>Nothing stands out in the numbers</li>'}</ul></div></div>
    <h2>The numbers</h2><p class="nums">${x.stats.filter((y) => y.v).map((y) => `<span class="${x.sel.s.includes(y.k) ? 'on' : ''}">${esc(y.l)} <b>${esc(y.v)}</b>${y.rk ? ` ${esc(y.rk)}` : ''}</span>`).join('')}</p>
    <h2>The bets</h2><ul>${x.bets.map((b) => `<li><b>${esc(b.title)}</b> ${esc(b.text)}, ${esc(b.units)}</li>`).join('')}</ul>`;
  else if (x.t === 'ticket') body = `<h1>${esc(x.title)}</h1><p class="sub">${esc(x.track)}, ${esc(x.cost)}</p>${x.notes.length ? `<div class="mine"><b>Your notes</b>${x.notes.map((t) => `<p>${esc(t)}</p>`).join('')}</div>` : ''}<ul>${x.legs.map((l) => `<li><b>Race ${l.n}</b> ${esc(l.text)}</li>`).join('')}</ul>`;
  else if (x.t === 'news') body = `<h1>${esc(x.h)}</h1><p class="sub">${esc(x.src)}</p>${x.url ? `<p><a href="${esc(x.url)}" target="_blank" rel="noopener">Open the article</a> to read from it here. Keep this window off the recording.</p>` : ''}<ul>${x.pts.map((t) => `<li class="on">${esc(t)}</li>`).join('')}</ul>${x.note ? `<div class="mine"><b>Your notes</b><p>${esc(x.note)}</p></div>` : ''}`;
  else if (x.t === 'recap') body = `<h1>${esc(x.title)}</h1><p class="sub">Results from ${esc(x.date)}. ${esc(x.line)} ${esc(x.net)} for the day.</p><ul>${x.rows.map((r) => `<li class="on"><b>${esc(r.title)}</b> ${esc(r.text)}, ${esc(r.res)}, ${esc(r.units)}</li>`).join('')}</ul>`;
  else if (x.t === 'open') body = `<h1>Opening</h1><p class="sub">Say hello here. Move to the next screen when you start the news.</p>`;
  else if (x.t === 'start') body = `<h1>Today's tracks</h1><p class="sub">Introduce the tracks before the picks</p><ul>${x.tracks.map((t) => `<li><b>${esc(t.track)}</b> ${t.first ? `first post ${esc(t.first)}, ` : ''}${t.rows.length} bet${t.rows.length === 1 ? '' : 's'}, ${esc(t.units)}</li>`).join('')}</ul>`;
  else body = `<h1>${esc(x.name)}</h1><p class="sub">Leave this up for a few seconds so people can pause on it.</p><p>Total risked today: <b>${esc(x.total)}</b></p>`;
  return `<div class="bar"><button data-go="-1">← Back</button><button data-go="1">Next →</button><span>${i + 1} of ${n}</span><span class="clock" id="clock">${mmss(secs)}</span>${ob.live ? `<button data-rec class="${ob.rec ? 'live' : 'go'}">${ob.rec ? 'Stop recording (R twice)' : 'Start recording (R)'}</button>` : `<button data-reset class="${on0 ? '' : 'go'}">${on0 ? 'Restart clock' : 'Start clock (S)'}</button>`}</div>${ob.note ? `<p class="tip">${esc(ob.note)}</p>` : on0 ? '' : `<p class="tip">${ob.live ? 'Press R to start recording in OBS. The clock starts with it.' : 'Press S right when you start recording in OBS. Your chapter times count from there.'}</p>`}${body}<p class="next">${next ? `Next: <b>${esc(next.name)}${next.t === 'race' ? `, #${esc(next.num)} ${esc(next.horse)}` : next.t === 'news' ? `, ${esc(next.h)}` : ''}</b>` : 'That was the last screen.'}</p>
    <div class="jump">${slides.map((s, k) => `<button data-jump="${k}" class="${k === i ? 'on' : ''}">${esc(s.name)}</button>`).join('')}</div>`;
}
const NOTES_CSS = `body{margin:0;padding:18px 24px;background:#0c100c;color:#f3f6f0;font:18px/1.5 system-ui,sans-serif}h1{font-size:30px;margin:14px 0 0}h2{font-size:15px;color:#ffd42a;margin:18px 0 4px}.sub{color:#aab7a8;margin:0}ul{margin:0;padding-left:20px}li{margin:3px 0;color:#c4cec1}li.on,li b{color:#fff}small{color:#5fdc86}.cols{display:grid;grid-template-columns:1fr 1fr;gap:24px}.mine{border-left:4px solid #ffd42a;padding:4px 14px;margin:14px 0;font-size:21px}.mine b{font-size:14px;color:#ffd42a}.mine p{margin:2px 0}.nums{display:flex;flex-wrap:wrap;gap:4px 18px;margin:0;color:#aab7a8;font-size:16px}.nums .on{color:#5fdc86}.bar{display:flex;gap:10px;align-items:center}.clock{margin-left:auto;font-size:30px;font-variant-numeric:tabular-nums}a{color:#5fdc86}button{font:inherit;font-size:15px;background:#1b241b;color:#f3f6f0;border:1px solid #3a4a3a;border-radius:6px;padding:6px 14px;cursor:pointer}.next{margin:22px 0 10px;padding-top:12px;border-top:1px solid #2c382c;font-size:19px}.jump{display:flex;flex-wrap:wrap;gap:6px}.jump button{font-size:13px;padding:4px 10px}.go{background:#ffd42a;color:#111;border-color:#ffd42a;font-weight:700}.live{background:#d23b32;color:#fff;border-color:#d23b32;font-weight:700}.tip{background:#2b2a10;border-left:4px solid #ffd42a;padding:6px 14px;margin:12px 0}.jump .on{background:#2fbf5b;color:#06120a;border-color:#2fbf5b}`;

let R = null;
export const recording = () => !!R;
export function openRecording(slides, at = 0, { desk = false, look = 'green', done = null, obs = null } = {}) {
  closeRecording();
  const el = document.createElement('div'); el.className = `rv look-${look}`; el.tabIndex = -1; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Recording view');
  el.innerHTML = `<div class="rv-stage"><div class="rv-in"></div><div class="rv-cam" aria-hidden="true"></div></div>
    <div class="rv-ctl"><button data-rv="prev">← Back</button><button data-rv="next">Next →</button><button data-rv="notes">Open my notes</button><button data-rv="rec" hidden>Start or stop recording (R)</button><button data-rv="clock">Start clock (S)</button><button data-rv="cam">Camera space on or off (C)</button><button data-rv="full">Full screen (F)</button><button data-rv="close">Close</button><span class="rv-msg" role="status"></span></div>`;
  document.body.appendChild(el); document.body.style.overflow = 'hidden';
  R = { el, slides, i: Math.max(0, Math.min(at, slides.length - 1)), cam: true, t0: Date.now(), win: null, desk, done, on: false, log: [], cfg: obs, obs: null, note: '', rec: false, end: null, hold: null, scene: '' };
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-rv]'); if (b) act(b.dataset.rv); });
  el.addEventListener('mousemove', wake); document.addEventListener('keydown', key, true); addEventListener('resize', fit); addEventListener('pagehide', closeRecording);
  R.tick = setInterval(clock, 500); draw(); wake(); el.focus(); if (obs) link();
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
const finish = () => { if (R.done && R.slides.length > 1) R.done({ log: R.log, end: secs(), started: R.on }); };
const zero = (ms = 0) => { R.t0 = Date.now() - ms; R.on = true; R.end = null; R.hold = null; R.log = [[0, R.slides[R.i].sec]]; };
// ---- OBS (v111): it only ever starts or stops when he presses R, and scenes only follow the cards while this view is open ----
const tell = (t) => { if (R) { R.note = t; msg(t); notes(); } };
async function link() {
  const me = R; tell('Connecting to OBS. If Chrome asks about apps on this device, allow it.');
  let o; try {
    o = await obsConnect(me.cfg, { state: () => { if (R === me) { me.obs = null; me.el.querySelector('[data-rv="rec"]').hidden = true; tell('Lost the connection to OBS. If it was recording it may still be going, so check OBS and switch scenes there.'); } }, record: (s) => { if (R === me) recorded(s); } });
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
  const k = e.key;
  if (['ArrowRight', 'PageDown', ' '].includes(k)) go(R.i + 1); else if (['ArrowLeft', 'PageUp'].includes(k)) go(R.i - 1);
  else if (k === 'Home') go(0); else if (k === 'End') go(R.slides.length - 1); else if (/^f$/i.test(k)) act('full'); else if (/^c$/i.test(k)) act('cam'); else if (/^s$/i.test(k)) act('clock'); else if (/^r$/i.test(k)) { if (!e.repeat) act('rec'); }
  else if (k === 'Escape' && !document.fullscreenElement) act('close'); else return;
  e.preventDefault(); e.stopPropagation();
}
function act(a) {
  if (a === 'prev') go(R.i - 1); else if (a === 'next') go(R.i + 1); else if (a === 'close') closeRecording();
  else if (a === 'cam') { R.cam = !R.cam; draw(); }
  else if (a === 'full') { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else R.el.requestFullscreen().catch(() => msg('Full screen was blocked. Press F11 instead.')); }
  else if (a === 'notes') openNotes();
  else if (a === 'clock') { if (R.rec) { msg('The clock is running with OBS'); return; } zero(); notes(); msg('Clock started'); }
  else if (a === 'rec') record();
}
const msg = (t) => { R.el.querySelector('.rv-msg').textContent = t; };
// the controls and the mouse pointer go away after a moment so they aren't in the recording
function wake() { if (!R) return; R.el.classList.remove('idle'); clearTimeout(R.idle); R.idle = setTimeout(() => R && R.el.classList.add('idle'), 2500); }
function draw() {
  const { slides, i, el } = R, x = slides[i], cam = R.cam && !['open', 'start', 'close'].includes(x.t);
  if (R.end == null && (!R.log.length || R.log[R.log.length - 1][1] !== x.sec)) R.log.push([secs(), x.sec]);
  el.classList.toggle('nocam', !cam);
  el.querySelector('.rv-in').className = `rv-in ${x.t}`; el.querySelector('.rv-in').innerHTML = slideHtml(x, i, slides.length);
  fit(); notes(); scene();
}
// long cards shrink a step at a time until everything fits above the footer and clear of the camera
function fit() {
  if (!R) return;
  const box = R.el.querySelector('.rv-in'); let k = 1; box.style.setProperty('--k', k);
  while (box.scrollHeight > box.clientHeight + 1 && k > 0.5) { k -= 0.04; box.style.setProperty('--k', k.toFixed(2)); }
}
function openNotes() {
  if (R.win && !R.win.closed) { R.win.focus(); return; }
  let w = null; try { w = window.open('', 'hh-notes', 'width=980,height=820'); } catch { w = null; }
  if (!w || !w.document) { msg(R.desk ? "The Windows app can't open a second window. Use the website in Chrome to record." : 'Your browser blocked the notes window. Allow pop-ups for this site, then try again.'); return; }
  R.win = w; w.document.title = 'My notes'; w.document.head.innerHTML = `<meta charset="utf-8"><title>My notes</title><style>${NOTES_CSS}</style>`;
  w.document.addEventListener('keydown', key, true);
  w.document.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || !R) return; if (b.dataset.go) go(R.i + +b.dataset.go); else if (b.dataset.jump) go(+b.dataset.jump); else if (b.dataset.reset != null) act('clock'); else if (b.dataset.rec != null) act('rec'); b.blur(); });
  msg(''); notes();
}
function notes() { if (R.win && !R.win.closed) { R.win.document.body.innerHTML = notesHtml(R.slides[R.i], R.slides[R.i + 1], R.i, R.slides.length, secs(), R.slides, R.on, { live: !!R.obs, rec: R.rec, note: R.note }); R.win.scrollTo(0, 0); } }
function clock() { if (!R || !R.win || R.win.closed) return; const c = R.win.document.getElementById('clock'), s = secs(); if (c) c.textContent = mmss(s); }
