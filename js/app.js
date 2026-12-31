import * as pdfjsLib from '../vendor/pdf.min.mjs';
import { parseProgram, fixTimes, dateLabel, fmtTime, pgmLabel, pgmFromText, betNum } from './parse.js?v=127';
// v61: program numbers on screen — coupled entries are stored as 101 (1A), 201 (1B) … and shown as "1A"
const PL = (p) => (Number.isFinite(+p) ? pgmLabel(+p) : p);
const pgmOrd = (p) => betNum(p) + (p >= 100 ? Math.floor(p / 100) / 100 : 0);   // 1, 1A, 2 … in program order
import {
  scoreRace, cardDate, cardDriverTable, DEFAULT_WEIGHTS, WEIGHT_LABELS, ADJ, FACTORS, DEFAULT_MULT, PRESETS,
  multiRaceBets, setHome, trackSizeOf, trackCodeOf, ML_BLEND, ML_SHARP, top3Odds, trackMins, buildMultiTicket, linearScore, underFlags, scoredWith, legsHit, legsText, TEMP,
  SIZE_MULT, SIZE_LABEL, GAIT_MULT, PLAYS_MULT, COLD_MULT, TRACK_INFO, GENERIC_POST, isCold, TREND_RAW,
  bestBetOfCard, bestExoticOfCard, countCombos, CAL_GAMMA, bigPools, racePools, isBigPool, KEY_AT, KEY_AT_EXOTIC, WIN_MAX, BASE_V, CAL,
} from './engine.js?v=127';
import { fitCardAdjust, CARD_MIN, CARD_GROUP_LABEL } from './learn.js?v=127';
import { openRecording, recording, buildSlides, chosen, say, reasons, chaptersFrom, mmss } from './record.js?v=127';
import { zip } from './kit.js?v=127';
import { rawFacts } from './raw.js?v=127';
import { readTyped } from './typed.js?v=127';
import { matchResults, applyResults } from './fill.js?v=127';
import { obsConnect, obsScenes } from './obs.js?v=127';
import { thumbnail, shortCard, picksCard, endCard, png } from './thumb.js?v=127';
import { cardCalls } from './calls.js?v=127';
import { pagesToPdf } from './pdf.js?v=127';
import { parseOtb, ticketReturn, winPrice, betKey } from './payouts.js?v=127';
import { YT_QUICK, ytList, ytCount, makeBet, quickBet, sameBet, betName, betCost, betText, betWhere, betNeeds, cutSpots, newId, trackBase, interests, gradeTrack, betsFile, picksFile, betsCsv, picksCsv, calledAt, timeText, allBets, stampBets, mintIds, idBase, marksOf, mergeMarks, podOf, unitFor, units, uText, isAcross, risked, snapTop3, stageOf, counted, sum as sumBets, WHY as YT_WHY } from './youtube.js?v=127';
import { pushToPool, pullPool, poolRowToLearnRow, poolKeyFor, normKey, ymd, firstRun, poolStatus as poolStatusRaw } from './sync.js?v=127';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;

// ---------------- storage ----------------
// Everything lives in IndexedDB (hundreds of MB available) with an in-memory copy so reads stay instant.
// Falls back to localStorage if IndexedDB is blocked. In the desktop app this folder sits next to the .exe.
const MEM = new Map();
let IDB = null;
const clone = (v) => (v == null || typeof v !== 'object' ? v : structuredClone(v));
function idbOpen() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('harness-handicapper', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
function idbAll(db) {
  return new Promise((res, rej) => {
    const upTo = IDBKeyRange.upperBound('raw:', true), st = db.transaction('kv').objectStore('kv'), ks = st.getAllKeys(upTo), vs = st.getAll(upTo);   // v88: one read, not one per key
    vs.onsuccess = () => res(new Map(ks.result.map((k, i) => [k, vs.result[i]])));
    ks.onerror = () => rej(ks.error); vs.onerror = () => rej(vs.error);
  });
}
function idbWrite(k, v) {
  if (!IDB) { try { if (v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } return; }
  try { const st = IDB.transaction('kv', 'readwrite').objectStore('kv'); if (v === undefined) st.delete(k); else st.put(v, k); } catch (e) { console.error(e); }
}
// v121 (Marshall, Dec 31): every horse's raw facts, kept with the graded races so new ideas can be tested on old ones. Saved
// under raw:<card>, which is never read when the site opens; only the full export looks at them
const RAW_PREFIX = 'raw:', RAW_DONE = new Set();
function rawAll() {
  if (!IDB) return Promise.resolve(new Map());
  return new Promise((res) => {
    try {
      const range = IDBKeyRange.bound(RAW_PREFIX, `${RAW_PREFIX}\uffff`), st = IDB.transaction('kv').objectStore('kv'), ks = st.getAllKeys(range), vs = st.getAll(range);
      vs.onsuccess = () => res(new Map(ks.result.map((k, i) => [k.slice(RAW_PREFIX.length), vs.result[i]]))); vs.onerror = ks.onerror = () => res(new Map());
    } catch { res(new Map()); }
  });
}
function keepRaw(key, card, st) {
  if (!IDB || !card || RAW_DONE.has(key) || !Object.values((st || {}).results || {}).some((f) => (f || []).some(Boolean))) return;
  RAW_DONE.add(key); idbWrite(RAW_PREFIX + key, rawFacts(card));
}
// v125 (Marshall, Dec 31: "when i export i can have the PPs rather than losing them"): every program is kept, packed to about
// an eighth of its size, under zprog:<card>. Like the raw facts it is never read when the site opens. The working copy still
// leaves after a few days so the site stays quick; Record > Cards opens it again, and the full export carries recent ones
const PROG_PREFIX = 'zprog:', PROGS = new Set(), PROG_DAYS = 14;
const pipe = async (x, how) => new Response(new Blob([x]).stream().pipeThrough(how));
async function progKeep(key, card) {
  if (!IDB || !card || !window.CompressionStream) return;
  try { const z = new Uint8Array(await (await pipe(JSON.stringify(card), new CompressionStream('gzip'))).arrayBuffer()); idbWrite(PROG_PREFIX + key, z); PROGS.add(key); } catch (e) { console.error(e); }
}
const progBody = async (z) => JSON.parse(await (await pipe(z, new DecompressionStream('gzip'))).text());
const progGet = (key) => new Promise((res) => { try { const q = IDB.transaction('kv').objectStore('kv').get(PROG_PREFIX + key); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch { res(null); } });
const b64 = (z) => { let t = ''; for (let i = 0; i < z.length; i += 32768) t += String.fromCharCode.apply(null, z.subarray(i, i + 32768)); return btoa(t); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
async function progInit() {   // what is already kept, then any program that isn't yet
  if (!IDB) return;
  await new Promise((res) => { try { const q = IDB.transaction('kv').objectStore('kv').getAllKeys(IDBKeyRange.bound(PROG_PREFIX, `${PROG_PREFIX}\uffff`)); q.onsuccess = () => { for (const k of q.result) PROGS.add(k.slice(PROG_PREFIX.length)); res(); }; q.onerror = () => res(); } catch { res(); } });
  for (const k of LS.keys(CARD_PREFIX)) { const key = k.slice(CARD_PREFIX.length); if (!PROGS.has(key)) await progKeep(key, peekCard(key)); }
}
const daysOld = (key) => (Date.now() - cardMs({ date: key.split('|')[1] })) / 864e5;
// put a kept program back on the shelf, as if it had just been loaded
async function progOpen(key, z) {
  try {
    const card = await progBody(z || await progGet(key)); if (!card || !card.races) return false; fixTimes(card);
    const cards = LS.get(CARDS_KEY, {}); S._savedAt = Math.max(Date.now(), (S._savedAt || 0) + 1);
    cards[key] = { track: card.track, date: card.date, iso: cardDate(card), savedAt: S._savedAt, races: card.races.length }; LS.set(CARD_PREFIX + key, card); LS.set(CARDS_KEY, cards); return true;
  } catch (e) { console.error(e); return false; }
}
async function storageInit() {
  try {
    IDB = await idbOpen();
    for (const [k, v] of await idbAll(IDB)) MEM.set(k, v);
    if (!MEM.has('hh:migrated')) {   // one-time move from the old localStorage
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('hh:') && !MEM.has(k)) { try { const v = JSON.parse(localStorage.getItem(k)); MEM.set(k, v); idbWrite(k, v); } catch { /* skip */ } }
      }
      MEM.set('hh:migrated', 1); idbWrite('hh:migrated', 1);
    }
  } catch {
    IDB = null;
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('hh:')) MEM.set(k, JSON.parse(localStorage.getItem(k))); } } catch { /* blocked */ }
  }
  migrateCards();
  for (const k of LS.keys(CARD_PREFIX)) { const c = getCard(k.slice(CARD_PREFIX.length)); if (fixTimes(c)) LS.set(k, c); }   // v121: times in fifths
  for (const k of LS.keys(CARD_PREFIX)) { const key = k.slice(CARD_PREFIX.length); keepRaw(key, LS.peek(k, null), LS.peek(stateKey(key), null)); }
}
// v88: goes up whenever anything a pick could depend on is saved; what's remembered between pages is keyed on it
let REV = 0;
const bump = (k) => { if (!/^hh:(open|prefs|learned|migrated)$/.test(k)) REV++; };
const LS = {
  peek(k, d) { return MEM.has(k) ? MEM.get(k) : d; },   // read-only: no copy, so never change what it returns
  get(k, d) { return MEM.has(k) ? clone(MEM.get(k)) : d; },
  set(k, v) { const c = clone(v); MEM.set(k, c); idbWrite(k, c); bump(k); return true; },
  del(k) { MEM.delete(k); idbWrite(k, undefined); bump(k); },
  keys(prefix) { return [...MEM.keys()].filter((k) => k.startsWith(prefix)); },
};
const CARDS_KEY = 'hh:cards';            // { key: { track, date, iso, savedAt, races } } — program bodies at hh:card:<key>
const CARD_PREFIX = 'hh:card:';
// old format kept the whole program inside hh:cards
function migrateCards() {
  const cards = LS.get(CARDS_KEY, {});
  let changed = false;
  for (const [k, v] of Object.entries(cards)) {
    if (v && v.card) { LS.set(CARD_PREFIX + k, v.card); cards[k] = { track: v.track, date: v.date, iso: cardDate(v.card), savedAt: v.savedAt, races: v.card.races.length }; changed = true; }
  }
  if (changed) LS.set(CARDS_KEY, cards);
}
const getCard = (k) => LS.get(CARD_PREFIX + k, null);
// v117: read-only looks at a saved program. Copying a whole program just to ask whether it is there was most of the wait on YT Picks
const peekCard = (k) => LS.peek(CARD_PREFIX + k, null), hasCard = (k) => MEM.has(CARD_PREFIX + k);
const BASES = new Map();   // key -> [saved program, the same as text], so opening it again skips the slow part
function baseText(key, card) {
  const cur = peekCard(key), b = BASES.get(key); if (b && b[0] === cur && card === cur) return b[1];
  const t = JSON.stringify(card); if (card === cur) { if (BASES.size > 11) BASES.delete(BASES.keys().next().value); BASES.set(key, [cur, t]); }
  return t;
}
const STATE_PREFIX = 'hh:state:';
// v77 (Marshall, Dec 23): picks-only. Over 180 races with real payouts every bet the program called lost money
// — trifecta box -33%, exacta box -22%, win -29%, trifecta key -62%, good value -48%, -38.6% overall — and no
// price band or confidence band was profitable. The model picks winners at a steady 33-36% and its quoted line
// is honest; it is the betting layer that leaks. So the program shows the ranking, the line and the payouts and
// stops printing suggested tickets and card plans. Marshall bets off his own read.
//
// A flag rather than a deletion on purpose: the tickets are still computed, so the Record and the Payouts page
// can keep grading what the program WOULD have called, which is how we find out whether this was right. One
// line puts them back on screen.
const PICKS_ONLY = true;
// v87: the build this pick was made with (the ?v= every file is loaded under), saved on each stored pick
const APP_VER = +(new URL(import.meta.url).searchParams.get('v') || 0) || null;
const stateKey = (k) => STATE_PREFIX + k;   // { scratches, notes, results, snaps, picks }
const MULT_KEY = 'hh:mult';
const PREF_KEY = 'hh:prefs';

// dark mode (v22, Marshall): Light / Dark / Auto, default Auto. 'Auto' follows the device's
// prefers-color-scheme and keeps listening so it flips live if that changes mid-session.
let _themeMQ = null;
function applyTheme() {
  const mode = S.prefs.theme || 'auto';
  const eff = mode === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : mode;
  document.documentElement.dataset.theme = eff;
  if (mode === 'auto' && !_themeMQ) {
    try {
      _themeMQ = matchMedia('(prefers-color-scheme: dark)');
      _themeMQ.addEventListener('change', () => { if ((S.prefs.theme || 'auto') === 'auto') applyTheme(); });
    } catch { /* matchMedia unsupported — Auto just behaves like Light */ }
  }
}

const S = {
  key: null, base: null, card: null, st: null,
  mult: { ...DEFAULT_MULT, ...LS.get(MULT_KEY, {}) },
  wtOpen: false, hOpen: {}, dirty: false, pasted: null, suggestion: null, cmp: null,
  prefs: { sort: 'pgm', view: 'auto', pickBudget: 5, emailTo: '', ...LS.get(PREF_KEY, {}) },
  driverTable: [], today: null, year: null, bets: [],
};

// ---------------- helpers ----------------
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
const money = (x) => '$' + Number(x).toLocaleString('en-US');
const dollars = (x) => '$' + Number(x || 0).toFixed(2);
const pct0 = (x) => (x == null ? '—' : `${Math.round(x)}%`);
const pctP = (p, d = 0) => `${(p * 100).toFixed(d)}%`;
const ord = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
const KEEP = new Set(['MR', 'MS', 'DR', 'ST']);
function tc(name) {
  return (name || '').split(/\s+/).map((tok) => {
    const core = tok.replace(/[^A-Za-z]/g, '');
    if (core && !/[AEIOUY]/i.test(core) && !KEEP.has(core.toUpperCase())) return tok.toUpperCase();
    if (['II', 'III', 'IV'].includes(core.toUpperCase())) return tok.toUpperCase();
    return tok.toLowerCase().replace(/[a-z]/, (c) => c.toUpperCase());
  }).join(' ');
}
function oddsStr(x) {
  if (x == null || !isFinite(x)) return '—';
  if (x < 1) {
    for (const [a, b] of [[1, 9], [1, 5], [2, 5], [1, 2], [3, 5], [4, 5], [1, 1]]) if (x <= a / b + 0.05) return `${a}-${b}`;
  }
  if (x >= 99) return '99-1+';
  return x < 10 ? `${x.toFixed(1)}-1` : `${Math.round(x)}-1`;
}
const baseLabel = (b) => (b == null ? '' : b === 0.5 ? '50¢' : b >= 1 ? `$${b.toFixed(0)}` : `${Math.round(b * 100)}¢`);
const trk = (t) => esc((t || '').replace('Á', '⅝').replace('Â', '⅞'));
const kind = (t) => (t.type === 'KEY' ? 'key' : t.type === 'BOX' ? 'box' : 'pass');
const raceOf = (n) => S.card && S.card.races.find((r) => r.number === n);
const horseOf = (r, pgm) => r.horses.find((h) => h.pgm === pgm);
const curRace = () => +(location.hash.match(/race\/(\d+)/) || [])[1];

// ---------------- weights ----------------
const multText = (x) => (x === 0 ? 'Off' : x === 1 ? 'Normal' : `${+x.toFixed(2)}×`);
function customList(mult = S.mult) {
  return FACTORS.filter((f) => (mult[f.key] ?? 1) !== 1).map((f) => [f.label, mult[f.key]]);
}
function presetName(mult = S.mult) {
  for (const [k, p] of Object.entries(PRESETS)) {
    const m = { ...DEFAULT_MULT, ...p.mult };
    if (FACTORS.every((f) => (mult[f.key] ?? 1) === m[f.key])) return k;
  }
  return null;
}
function weightsText(mult = S.mult) {
  const pk = presetName(mult);
  if (pk === 'normal') return 'Normal weights';
  if (pk) return `Preset: ${PRESETS[pk].label}`;
  return 'Custom weights: ' + customList(mult).map(([l, x]) => `${l} ${multText(x)}`).join(', ');
}
function weightsBadge() {
  const pk = presetName();
  if (pk === 'normal') return `<a class="pill" href="#/settings">Weights: Normal</a>`;
  if (pk) return `<a class="pill key" href="#/settings">Weights: ${esc(PRESETS[pk].label)}</a>`;
  const c = customList();
  return `<a class="pill key" href="#/settings" title="${esc(c.map(([l, x]) => `${l} ${multText(x)}`).join(', '))}">Custom weights: ${esc(c.slice(0, 2).map(([l, x]) => `${l} ${multText(x)}`).join(', '))}${c.length > 2 ? ` +${c.length - 2} more` : ''}</a>`;
}
// Six main sliders; each moves a group of factors. Advanced shows every factor.
const GROUPS = [
  { id: 'speed', label: 'Speed', keys: ['speed', 'trend', 'sizefit'], help: 'Speed ratings and adjusted mile times (last 4 clean), speed trend, track-size fit' },
  { id: 'pace', label: 'Pace style', pace: true, help: 'Slide toward closers or toward early speed — on top of what the track size already does' },
  { id: 'form', label: 'Form', keys: ['form', 'beaten', 'year', 'fresh'], help: 'Last 3 finishes, beaten lengths, this-year record, days since last start' },
  { id: 'class', label: 'Class', keys: ['class', 'odds'], help: 'Class faced, circuit and purse moves, last-start odds' },
  { id: 'conn', label: 'Driver / trainer', keys: ['driver', 'trainer', 'hot', 'conn', 'driver_change'], help: 'Driver UDR, trainer win %, hot/cold, team and barn moves, driver changes' },
  { id: 'post', label: 'Post & trip', keys: ['post', 'tough_trip'], help: 'Post-position win rate at this track, credit for tough trips' },
];
const PACE_STEP = 1.4;
const PACE_UP = ['early', 'pace'], PACE_DN = ['close', 'late'];
function paceValue(m = S.mult) {
  const u = PACE_UP.map((k) => m[k] ?? 1), d = PACE_DN.map((k) => m[k] ?? 1);
  if (u.some((x) => Math.abs(x - u[0]) > 1e-6) || d.some((x) => Math.abs(x - d[0]) > 1e-6) || !(u[0] > 0) || Math.abs(u[0] * d[0] - 1) > 0.02) return null;
  return Math.round((Math.log(u[0]) / Math.log(PACE_STEP)) * 2) / 2;
}
const paceText = (v) => (v == null ? 'Mixed' : v === 0 ? 'Track normal' : v > 0 ? `Speed +${v}` : `Closers +${-v}`);
function groupValue(g, m = S.mult) {
  const xs = g.keys.map((k) => m[k] ?? 1);
  return xs.every((x) => x === xs[0]) ? xs[0] : null;
}
function setGroup(id, x) {
  const g = GROUPS.find((q) => q.id === id);
  if (g.pace) { const f = PACE_STEP ** x; for (const k of PACE_UP) S.mult[k] = +f.toFixed(3); for (const k of PACE_DN) S.mult[k] = +(1 / f).toFixed(3); }
  else for (const k of g.keys) S.mult[k] = x;
}
function baseHtml() {
  if (!S.card) return '<p class="note">Load a program to see how Normal adjusts for its track.</p>';
  const r0 = S.card.races[0] || {};
  const sz = r0.track_size, on = S.prefs.baseAuto !== false;
  const fmt = (o) => Object.entries(o || {}).map(([k, v]) => `${k === 'pace' ? 'pace setup' : k === 'tough_trip' ? 'tough trip' : k === 'early' ? 'early speed' : k === 'close' ? 'closing ¼' : k === 'late' ? 'late move' : k} ×${v}`).join(', ');
  const trots = S.card.races.filter((r) => r.gait === 'TROT').map((r) => r.number);
  const plays = r0.plays;
  const parts = [`<b>${esc(SIZE_LABEL[sz] || 'unknown size')}</b>${SIZE_MULT[sz] ? `: ${fmt(SIZE_MULT[sz])}` : ''}`];
  if (trots.length) parts.push(`<b>trotters</b> (R${trots.join(', R')}): ${fmt(GAIT_MULT.TROT)}`);
  if (plays) parts.push(`<b>${plays === 'speed' ? 'plays fast' : 'plays fair to closers'}</b>: ${fmt(PLAYS_MULT[plays])}`);
  if (S.prefs.season !== false && S.today && isCold(S.today)) parts.push(`<b>cold-weather</b>: ${fmt(COLD_MULT)}`);
  return `<div class="basebox"><div><b>Track normal for ${esc(S.card.track)}</b> <a class="note" href="#/tracks">Track book →</a></div>
    <p class="note">${on ? parts.join(' · ') : 'Off — every track uses the same Normal.'}</p>
    <label class="row note"><input type="checkbox" data-act="toggle-base" ${on ? 'checked' : ''}> Normal adjusts for track size, trotters vs pacers and how the track plays</label>
    <label class="row note"><input type="checkbox" data-act="toggle-season" ${S.prefs.season !== false ? 'checked' : ''}> Cold-weather adjust (Dec–Mar: a little less early speed, a little more closing)</label>
    <p class="note" id="tuneDiff">${diffText()}</p></div>`;
}
function tuneHtml() {
  const pk = presetName();
  const row = (id, label, help, val, min, max, step, txt, data) => `<div class="w"><label for="m-${id}">${esc(label)}</label><output id="mo-${id}" class="${val == null ? '' : (data === 'g-pace' ? val > 0 : val > 1) ? 'up' : (data === 'g-pace' ? val < 0 : val < 1) ? 'down' : ''}">${txt}</output>
      <input type="range" id="m-${id}" min="${min}" max="${max}" step="${step}" value="${val ?? (data === 'g-pace' ? 0 : 1)}" ${data.startsWith('g-') ? `data-g="${data.slice(2)}"` : `data-m="${id}"`}>
      <div class="wh">${esc(help)}</div></div>`;
  const main = GROUPS.map((g) => {
    if (g.pace) { const v = paceValue(); return row('g-pace', g.label + ' (closers ← → speed)', g.help, v, -2, 2, 0.5, paceText(v), 'g-pace'); }
    const v = groupValue(g); return row('g-' + g.id, g.label, g.help, v, 0, 3, 0.25, v == null ? 'Mixed' : multText(v), 'g-' + g.id);
  }).join('');
  const group = (g, title) => `<h3>${title}</h3><div class="weights">${FACTORS.filter((f) => f.group === g).map((f) => { const x = S.mult[f.key] ?? 1; return row(f.key, f.label, f.help, x, 0, 3, 0.25, multText(x), f.key); }).join('')}</div>`;
  return `<div class="panel tune">
    <div class="presets"><span class="note">Start from:</span>${Object.entries(PRESETS).map(([k, p]) => `<button class="btn small ${pk === k ? 'primary' : ''}" data-preset="${k}">${esc(p.label)}</button>`).join('')}</div>
    ${baseHtml()}
    <h3>Main weights</h3><div class="weights">${main}</div>
    <details class="adv" ${S.advOpen ? 'open' : ''}><summary data-act="adv">Advanced — every factor</summary>
      ${group('weight', 'Ranking factors')}${group('adj', 'Race-shape bonuses')}${group('pen', 'Penalties')}</details>
    <p class="note">Normal = the track normal above. 2× counts a factor twice as much, 0.5× half as much, Off ignores it. Your settings multiply on top of the track normal and stay in this browser.</p>
  </div>`;
}
// how many top picks your weights change vs the plain track normal
function normalTops() {
  const ck = `${S.key}|${S.st.cond || 'fast'}|${JSON.stringify(S.st.scratches)}|${S.prefs.baseAuto !== false}|${S.prefs.season !== false}`;
  if (S._nt && S._nt.k === ck) return S._nt.v;
  const raw = JSON.parse(S.base), v = {};
  for (const r of raw.races) {
    if (!r.horses.length) continue;
    scoreRace(r, { ...scoreOpts(r), mult: cardAdjFor(r) || {}, sim: false });   // track normal + tonight's in-card adjustment, without your sliders
    v[r.number] = r.ranked.length ? r.ranked[0].pgm : null;
  }
  S._nt = { k: ck, v };
  return v;
}
function diffText() {
  if (!S.card) return '';
  const nt = normalTops(), races = S.card.races.filter((r) => r.ranked && r.ranked.length);
  const d = races.filter((r) => nt[r.number] != null && nt[r.number] !== r.ranked[0].pgm);
  return d.length ? `Your weights change the top pick in <b>${d.length}</b> of ${races.length} races vs the track normal${S.cardAdj && S.cardAdj.mult ? " + tonight's adjustment" : ''} (R${d.map((r) => r.number).join(', R')}).` : `Your weights pick the same winners as the track normal in all ${races.length} races.`;
}
function syncTune() {
  for (const f of FACTORS) { const i = $('#m-' + f.key), o = $('#mo-' + f.key), x = S.mult[f.key] ?? 1; if (i) i.value = x; if (o) { o.textContent = multText(x); o.className = x > 1 ? 'up' : x < 1 ? 'down' : ''; } }
  for (const g of GROUPS) {
    const i = $('#m-g-' + g.id), o = $('#mo-g-' + g.id); if (!i) continue;
    if (g.pace) { const v = paceValue(); i.value = v ?? 0; o.textContent = paceText(v); o.className = v > 0 ? 'up' : v < 0 ? 'down' : ''; }
    else { const v = groupValue(g); i.value = v ?? 1; o.textContent = v == null ? 'Mixed' : multText(v); o.className = v > 1 ? 'up' : v < 1 && v != null ? 'down' : ''; }
  }
  document.querySelectorAll('[data-preset]').forEach((b) => b.classList.toggle('primary', b.dataset.preset === presetName()));
  const wb = $('#wbadge2'); if (wb) wb.innerHTML = weightsBadge();
}

function setStatus(msg, err = false) {
  const el = $('#status');
  el.textContent = msg || '';
  el.classList.toggle('err', !!err);
}

// ---------------- loading ----------------
async function parseOne(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const task = pdfjsLib.getDocument({ data: buf }), card = await parseProgram(await task.promise, file.name);
  task.destroy();   // v88: hand the PDF's memory back once it has been read
  if (!card.races.length || !card.races.some((r) => r.horses.length)) return null;
  return card;
}
function saveCard(card, fname) {
  const key = `${card.track || 'Track'}|${card.date || fname}`;
  const cards = LS.get(CARDS_KEY, {});
  S._savedAt = Math.max(Date.now(), (S._savedAt || 0) + 1);   // tabs sort on this, so two saved in the same millisecond keep their order
  cards[key] = { track: card.track, date: card.date, iso: cardDate(card), savedAt: S._savedAt, races: card.races.length };
  LS.set(CARD_PREFIX + key, card); progKeep(key, card);
  LS.set(CARDS_KEY, cards);
  return key;
}
// ---------------- moving a card to its right date ----------------
// v90 (Marshall, Dec 29): Western Fair cards were filed under the date of last week's results page. Moves everything
// saved for a card (program, results, picks, tickets, payouts, track book) to the right date. Picks that were only
// marked "late" because the wrong date made the card look finished are checked again against the right one.
const cardCut = (ms) => { const d = new Date(ms); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 28).getTime(); };   // 4 AM the next morning
function mergeState(a, b) {
  const out = { ...a, ...b };
  for (const k of ['results', 'snaps', 'payouts', 'played', 'tix', 'locks', 'scratches', 'posts', 'notes', 'picks', 'drivers', 'live', 'liveOpen', 'yt']) if (a[k] || b[k]) out[k] = { ...a[k], ...b[k] };
  if (a.ytm || b.ytm) out.ytm = ytmMerge(a.ytm, b.ytm);
  return { ...out, ...ytExtras(a, b) };
}
// v118 (Marshall, Dec 30): bringing in the record from his other computer. Race by race, what is already here wins and the
// file fills in the rest. Scratches from both are kept: they used to be taken from here only, so a card opened here first
// lost the ones he marked at work and a refunded bet would have counted as a loss
function addSaved(cur, inc) {
  const ran = (f) => (f || []).some(Boolean), fresh = Object.entries(inc.results || {}).filter(([n, f]) => ran(f) && !ran(((cur || {}).results || {})[n])).map(([n]) => n);
  if (!cur) return { st: inc, added: fresh.length, clash: [] };
  const st = { ...inc, ...cur };
  for (const k of ['results', 'snaps', 'payouts', 'played', 'tix', 'locks', 'posts', 'notes', 'picks', 'drivers', 'live', 'liveOpen', 'yt']) if (inc[k] || cur[k]) st[k] = { ...inc[k], ...cur[k] };
  for (const n of fresh) { st.results[n] = inc.results[n]; if ((inc.snaps || {})[n]) st.snaps[n] = inc.snaps[n]; if ((inc.payouts || {})[n]) st.payouts[n] = inc.payouts[n]; }
  st.scratches = Object.fromEntries([...new Set([...Object.keys(inc.scratches || {}), ...Object.keys(cur.scratches || {})])].map((n) => [n, [...new Set([...((cur.scratches || {})[n] || []), ...((inc.scratches || {})[n] || [])])]]));
  if (inc.ytm || cur.ytm) st.ytm = ytmMerge(inc.ytm, cur.ytm);
  const three = (f) => (f || []).filter(Boolean).slice(0, 3).join('-'), clash = Object.keys(inc.results || {}).filter((n) => ran(inc.results[n]) && ran((cur.results || {})[n]) && three(inc.results[n]) !== three(cur.results[n])).map((n) => `${n}: here ${three(cur.results[n])}, file ${three(inc.results[n])}`);
  return { st: { ...st, ...ytExtras(inc, cur) }, added: fresh.length, clash };
}
// v124 (Dec 31): what an import brought in besides results. It used to say "nothing new" over a file that had just added his bets
function newIn(cur, st) {
  const c = cur || {}, ran = (n) => ((st.results || {})[n] || []).some(Boolean), keys = (o) => Object.keys(o || {}), ids = (x) => allBets(x).map(([, m]) => m.id), had = new Set(ids(c));
  return { bets: ids(st).filter((i) => !had.has(i)).length, picks: keys(st.locks).filter((n) => !ran(n) && !(c.locks || {})[n]).length, pays: keys(st.payouts).filter((n) => !(c.payouts || {})[n]).length };
}
// v95: removed bets stay listed, and the bet numbers never go backwards
const ytExtras = (a, b) => ({ ...(a.ytGone || b.ytGone ? { ytGone: ytmMerge(a.ytGone, b.ytGone) } : {}),
  ...(a.ytv || b.ytv ? { ytv: { ...a.ytv, ...b.ytv } } : {}),
  ...(a.ytSeq || b.ytSeq ? { ytSeq: Object.fromEntries([...new Set([...Object.keys(a.ytSeq || {}), ...Object.keys(b.ytSeq || {})])].map((k) => [k, Math.max((a.ytSeq || {})[k] || 0, (b.ytSeq || {})[k] || 0)])) } : {}) });
const ytmMerge = (a, b) => [...new Map([...(a || []), ...(b || [])].map((m) => [m.id, m])).values()];
// v101: saved races with no track size, or one that isn't their track's, get the right one. The old value stays beside it as
// size_was: those picks were made with it, and that can't be redone without the program.
function repairSizes() {
  for (const [key, st] of allStates()) {
    const name = key.split('|')[0], size = trackSizeOf(name); if (size == null) continue;
    let hit = false;
    for (const s of [...Object.values(st.snaps || {}), ...Object.values(st.locks || {}).map((l) => l && l.snap)]) {
      if (!s || !s.feat) continue;
      // Picks saved before track details were kept (Nov 2026). They were scored with a size and a gait, just not labelled:
      // size_filled marks them, size_scored is the size their weights show (null if no weights were kept), size_was is only
      // filled when that size was wrong. Version 101 had already labelled some with nothing but size_was: null.
      if (!s.meta || (s.meta.size_was === null && !s.meta.size_filled)) {
        const u = scoredWith((((s.feat[0] || [])[1]) || {}).b);
        s.meta = { ...(s.meta || {}), track: name, size, code: trackCodeOf(name), size_filled: true, size_scored: u.size, size_was: u.size != null && u.size !== size ? u.size : null };
        if (!s.meta.gait && u.gait) { s.meta.gait = u.gait; s.meta.gait_from = 'weights'; }
        hit = true; continue;
      }
      if (s.meta.size === size) continue;
      if (!('size_was' in s.meta)) { s.meta.size_was = s.meta.size ?? null; if (s.meta.size != null) { s.meta.code_was = s.meta.code ?? null; s.meta.code = trackCodeOf(name, s.meta.code); } }
      s.meta.size = size; hit = true;
    }
    if (hit) LS.set(stateKey(key), st);
  }
}
function moveCard(oldKey, date, from) {
  const [track, oldDate] = oldKey.split('|'), key = `${track}|${date}`, iso = cardDate({ date }), cut = cardCut(iso);
  if (key === oldKey) return key;
  const body = getCard(oldKey), cards = LS.get(CARDS_KEY, {}), old = LS.get(stateKey(oldKey), null);
  if (body) {
    LS.set(CARD_PREFIX + key, { ...body, date, date_from: from }); LS.del(CARD_PREFIX + oldKey); progKeep(key, peekCard(key)); idbWrite(PROG_PREFIX + oldKey, undefined); PROGS.delete(oldKey);
    cards[key] = { ...cards[oldKey], date, iso }; delete cards[oldKey]; LS.set(CARDS_KEY, cards);
  }
  if (old) {
    const st = JSON.parse(JSON.stringify(old)), ran = (n) => ((st.results || {})[n] || []).some(Boolean);
    for (const s of Object.values(st.snaps || {})) { if (s && s.meta) s.meta.date = iso; if (s && s.late && s.at && s.at < cut) delete s.late; }
    for (const [n, l] of Object.entries(st.locks || {})) if (body && !ran(n)) delete st.locks[n]; else if (l.snap) { if (l.snap.meta) l.snap.meta.date = iso; if (l.at < cut) delete l.snap.late; }
    for (const [id, x] of Object.entries(st.tix || {})) if (body && !x.races.some(ran)) delete st.tix[id]; else if (x.at < cut) delete x.late;
    if (st.warnOk) st.warnOk = st.warnOk.filter((k) => !k.startsWith('date:'));
    if (st.ytBase || st.ytLockAt || Object.values(st.yt || {}).some((l) => Array.isArray(l) && l.some((m) => m.c)) || (st.ytm || []).some((m) => m.c)) mintIds(st, st.ytBase || idBase(track, oldDate), false);   // v100: bets already exported keep the ID they went out with
    const cur = LS.get(stateKey(key), null);
    LS.set(stateKey(key), cur ? mergeState(st, cur) : st); LS.del(stateKey(oldKey));
    movePool(old, track, ymd(cardDate({ date: oldDate })), ymd(iso));
  }
  const books = LS.get(TRACKS_KEY, {}), b = books[track];
  if (b && b.cards && b.cards[oldDate] != null) { b.cards[date] = b.cards[oldDate]; delete b.cards[oldDate]; LS.set(TRACKS_KEY, books); }
  if (LS.get('hh:open', null) === oldKey) LS.set('hh:open', key);
  return key;
}
// the shared pool files races by track and date too: send them under the right date, and empty the wrong-date copy so
// the same race isn't counted twice. Only a copy with our own finishing order is touched.
async function movePool(st, track, was, now) {
  const mine = Object.entries(st.results || {}).filter(([n, f]) => (f || [])[0] && ((st.snaps || {})[n] || {}).feat);
  if (!mine.length || was === now) return;
  const pool = await pullPool(true);
  for (const [n, f] of mine) {
    const row = pool.find((r) => r.race_date === was && r.race_no === +n && r.track_key === normKey(track) && (r.finish || []).join() === firstRun(f).join());
    if (!row) continue;
    if (await pushToPool({ ...row, race_date: now })) await pushToPool({ ...row, entries: [], finish: [] });
  }
}
// cards saved before v90, and old record files brought back in
function repairDates() {
  // newest first, so a card never lands on another one that still has to move
  const list = Object.entries(LS.get(CARDS_KEY, {})).sort((x, y) => cardDate(y[1]) - cardDate(x[1]));
  for (const [k, c] of list) {
    if (!/^Western Fair/i.test(c.track || '')) continue;
    const body = peekCard(k);
    if (!body || body.format !== 'woodbine' || body.date_from) continue;
    // a program can't be from before its own horses' last races
    const last = Math.max(0, ...body.races.flatMap((r) => r.horses.flatMap((h) => (h.pp || h.lines || []).map((p) => Date.parse(`${(p.date || '').slice(2, 5)} ${(p.date || '').slice(0, 2)}, 20${(p.date || '').slice(5)} UTC`) || 0))));
    const d = cardDate(body);
    if (last && d <= last) moveCard(k, dateLabel(d + 7 * 864e5), 'week');
  }
  // the one graded before this was found: its finishing orders are the Dec 15 card's, printed in the Dec 29 program
  const k = 'Western Fair Raceway|Tuesday, December 8, 2026', st = LS.get(stateKey(k), null);
  if (st && !getCard(k) && ((st.results || {})[3] || []).slice(0, 3).join() === '4,1,6') moveCard(k, 'Tuesday, December 15, 2026', 'week');
}
// programs are only kept a few days — every new program carries each horse's recent lines. Results stay forever.
function pruneCards() {
  const keep = S.prefs.keepDays ?? 3;
  const cards = LS.get(CARDS_KEY, {});
  const newest = Math.max(...Object.values(cards).map((c) => Date.parse(c.iso || 0) || 0), Date.now() - 864e5 * 0);
  for (const [k, c] of Object.entries(cards)) {
    const d = Date.parse(c.iso || 0) || 0;
    const loaded = c.savedAt || 0;
    if (d && newest - d > keep * 864e5 && Date.now() - loaded > keep * 864e5 && k !== S.key) { if (!PROGS.has(k)) progKeep(k, peekCard(k)); delete cards[k]; LS.del(CARD_PREFIX + k); }
  }
  LS.set(CARDS_KEY, cards);
}
async function loadFiles(files) {
  files = [...(files || [])].filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
  if (!files.length) return;
  const opened = [], failed = [];
  // v88 (speed): several programs are read side by side, three at a time, each by its own PDF reader; they are still
  // saved in the order you picked them, so the track tabs come out the same
  const cards = new Array(files.length), many = files.length > 1;
  let next = 0, done = 0;
  const say = () => { const t = `Reading ${many ? `programs, ${done} of ${files.length} done` : 'program'}…`; setStatus(t); showBusy(many ? t : `Reading ${files[0].name}…`); };
  say();
  await Promise.all(Array.from({ length: Math.min(3, files.length) }, async () => {
    while (next < files.length) {
      const i = next++;
      try { cards[i] = await parseOne(files[i]); } catch (e) { console.error(e); }
      done++; say();
    }
  }));
  files.forEach((f, i) => { if (cards[i]) opened.push(saveCard(cards[i], f.name)); else failed.push(f.name); });
  showBusy('');
  pruneCards();
  if (failed.length) setStatus(`Couldn't find race pages in ${failed.join(', ')}. It reads the standard USTA program (Dayton, Scioto, Northfield…), Woodbine / Standardbred Canada programs (Mohawk, Georgian, Flamboro…) and Trackmaster programs.`, true);
  else setStatus('');
  if (opened.length) { switchTo(opened[0], '#/'); }
}
function showBusy(msg) {
  let el = $('#busy');
  if (!el) { el = document.createElement('div'); el.id = 'busy'; el.className = 'busy'; document.body.appendChild(el); }
  el.textContent = msg; el.hidden = !msg;
}
// switch programs, coming back to the same page (race 5 → race 5) when it exists
function switchTo(key, hash) {
  const card = peekCard(key);
  if (!card) return;
  openCard(key, card);
  schedulePool(800);   // v22: refresh the pool for this track (post-index + cross-night Trends), even with 0 local results yet
  const m = (hash || '').match(/race\/(\d+)/);
  // v66 (Marshall, Dec 19): switching tracks lands on the card page every time. It used to reopen whatever page
  // you were last on for that track, which meant hopping tracks mid-card dropped you on a race or the Record.
  // A link that names its own destination (an undercard race link) still goes there.
  let to = hash ?? '#/';
  if (m && !card.races.some((r) => r.number === +m[1])) to = '#/';
  if (location.hash === to) render(); else location.hash = to;
}
// programs for the same day as the open one, by track
function dayCards() {
  if (!S.key) return [];
  const cards = LS.peek(CARDS_KEY, {}), mine = cards[S.key];
  if (!mine) return [[S.key, { track: S.card.track }]];
  return Object.entries(cards).filter(([, c]) => c.date === mine.date).sort((a, b) => (a[1].savedAt || 0) - (b[1].savedAt || 0));
}
// v90: only for programs that don't print their own date
const DATE_FROM = { file: "This program doesn't print its race date, so this came from the file name.", week: "This program doesn't print its race date. This is a week after the results page inside it.", today: "This program doesn't print its race date, so this is the day you loaded it.", you: 'You set this date.' };
const shortTrack = (t) => (t || '').replace(/\s+(Raceway|Downs|Park|Racetrack|Racing|& Casino|Casino)\b.*$/i, '');
function daybarHtml() {
  if (!S.key) return '';
  const cards = LS.peek(CARDS_KEY, {});
  const today = dayCards(), yt = /^#\/yt/.test(location.hash), nyt = ytDayCount();
  const others = Object.entries(cards).filter(([k]) => !today.some(([t]) => t === k)).sort((a, b) => (Date.parse(b[1].iso || 0) || 0) - (Date.parse(a[1].iso || 0) || 0));
  return `<div class="daybar-in"><span class="note">${esc((cards[S.key] || {}).date || S.card.date || '')}</span>${S.card.date_from ? (S._chgDate ? `<input type="date" data-chgdate value="${ymd(cardDate(S.card))}" aria-label="Race date"><button class="btn small" data-act="savedate">Save</button>` : `<button class="chgdate" data-act="chgdate" title="${esc(DATE_FROM[S.card.date_from] || '')}">Change date</button>`) : ''}
    <div class="dtabs" role="tablist">${today.map(([k, c]) => { const on = k === S.key && !yt; return `<button role="tab" aria-selected="${on}" class="${on ? 'on' : ''}" data-switch="${esc(k)}">${esc(shortTrack(c.track))}</button>`; }).join('')}<button role="tab" aria-selected="${yt}" class="yttab ${yt ? 'on' : ''}" data-ytday>YT Picks<span class="n" ${nyt ? '' : 'hidden'}>${nyt || ''}</span></button></div>
    <label class="btn small add">+ Add program<input type="file" accept="application/pdf,.pdf" multiple data-act="addfiles" hidden></label>
    ${others.length ? `<select class="other" data-other aria-label="Other saved programs"><option value="">Other days…</option>${others.map(([k, c]) => `<option value="${esc(k)}">${esc(c.track)} · ${esc(c.date)}</option>`).join('')}</select>` : ''}</div>`;
}

function openCard(key, card, quiet = false) {
  S.key = key;
  if (!quiet) LS.set('hh:open', key);
  S.base = baseText(key, card);
  S.st = { scratches: {}, notes: {}, results: {}, snaps: {}, picks: {}, played: {}, drivers: {}, live: {}, liveOpen: {}, ...LS.get(stateKey(key), {}) };
  S.st.picks = S.st.picks || {};
  rescoreAll();
}

function rescoreAll() {
  S.card = JSON.parse(S.base);
  // v59 (Marshall, Dec 19): one odds format everywhere — dash (5-2), same as Our Line. ml_dec is already parsed.
  for (const r of S.card.races) { r.mins = trackMins(S.card.track); for (const h of r.horses) if (h.ml) h.ml = h.ml.replace('/', '-'); }
  for (const [n, t] of Object.entries(S.st.posts || {})) { const r = S.card.races.find((x) => x.number === +n); if (r && t) r.post_time = t; }   // v125: typed on YT Picks, for programs that don't print them
  S.today = cardDate(S.card);
  S.year = new Date(S.today).getUTCFullYear();
  S.driverTable = cardDriverTable(S.card);
  S.book = bookFor(S.card.track);
  S.postAt = postTimes(S.card);
  setHome(S.card);
  updateCardAdj();
  S._bulk = true; try { for (const r of S.card.races) scoreOne(r); } finally { S._bulk = false; }
  applyCalls();
  if (!S._noted || S._noted !== S.key) {
    S._noted = S.key; const had = S.book && S.book.size != null; noteTrack(S.card); S.book = bookFor(S.card.track);
    
  }
  S.bets = multiRaceBets(S.card).filter((b) => b.races.every((n) => raceOf(n)));
}
// ---------------- locked picks ----------------
// v87 (Marshall, Dec 28): the pick the Record grades is fixed at post time. It used to be taken when the result was
// entered, so a later paste, a new version or a changed weight could swap in a pick nobody saw before the race (on a
// test card a second paste rewrote the order in 2 of 9 races). Now the current pick is kept up to date until the
// printed post time and then left alone; entering a result hands that locked pick to the Record, and entering it
// again never replaces it. A scratch, a driver change or the track going off is news from before the race, so those
// still re-lock. Programs that print no post times lock when the result goes in, or at 4 AM the next morning.
function postTimes(card) {
  const d = new Date(cardDate(card)), at = {};
  const hm = card.races.map((r) => { const m = /^(\d{1,2}):(\d{2})/.exec(r.post_time || ''); return m ? [+m[1], +m[2]] : null; });
  const first = hm.find(Boolean);
  // a card that starts at 9–11 and later prints 12 or 1–8 is a morning start; otherwise times are PM
  const am = card.races.some((r) => /a/i.test(r.post_time || '')) || first && first[0] >= 9 && first[0] <= 11 && hm.some((x) => x && (x[0] === 12 || x[0] <= 8));
  let prev = null;
  card.races.forEach((r, i) => {
    let mins = 28 * 60;   // 4 AM the next day
    if (hm[i]) {
      mins = (hm[i][0] % 12) * 60 + hm[i][1];
      if (prev == null) { if (!am) mins += 720; } else while (mins < prev) mins += 720;
      prev = mins;
    }
    at[r.number] = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, mins).getTime();
  });
  return at;
}
const hasPost = (r) => /^\d{1,2}:\d{2}/.test(r.post_time || '');
const pastPost = (r, now = Date.now()) => now >= ((S.postAt || {})[r.number] ?? Infinity);
const pickSig = (r) => `${r.ranked.map((h) => `${h.pgm}:${h.win_prob.toFixed(4)}`).join(' ')} ${r.call ? ['ex', 'tri', 'sf'].map((k) => (r.call[k] ? 1 : 0)).join('') : ''}`;
function lockPicks(only = null, force = false) {
  if (!S.key || !S.card || !S.st) return;
  const L = S.st.locks = S.st.locks || {}, now = Date.now();
  let changed = false;
  for (const r of S.card.races) {
    const n = r.number, cur = L[n];
    if ((only != null && n !== only) || hasResult(n) || !r.ranked || r.ranked.length < 2) continue;
    const past = pastPost(r, now);
    if (cur && past && !force) continue;
    const sig = pickSig(r);
    if (cur && cur.sig === sig && cur.snap.ver === APP_VER) continue;
    L[n] = { at: now, sig, snap: snapshot(r) };
    if (past && !cur) L[n].snap.late = true;   // first scored after post: honest to grade, but nobody saw it beforehand
    changed = true;
  }
  if (lockTix(only, force) || changed) LS.set(stateKey(S.key), S.st);
}
// v89 (Marshall, Dec 28): multi-race tickets are fixed the same way, when the first leg goes off. They used to be
// rebuilt from the current numbers every time, so a ticket could change after its first race had run and be graded as
// a hit on horses nobody was shown. Until then the saved ticket follows the numbers. News before the first leg runs
// (scratch, driver change, track going off, or your own change to the ticket) still updates it.
const tixRan = (b) => b.races.some((n) => hasResult(n));
const tixStarted = (b) => tixRan(b) || pastPost(raceOf(b.races[0]));
function lockTix(only = null, force = false, id = null) {
  const T = S.st.tix = S.st.tix || {};
  let changed = false;
  for (const b of S.bets) {
    if (id != null && b.id !== id) continue;
    const cur = T[b.id], started = tixStarted(b);
    if (cur && started && !(force && !tixRan(b) && (only == null || b.races.includes(only)))) continue;
    const t = freshPlan(b).t;
    const sig = `${APP_VER}|${t.base}|${t.verdict}|${t.hit.toFixed(5)}|${ticketLine(t)}`;
    if (cur && cur.sig === sig) continue;
    T[b.id] = { sig, at: Date.now(), ver: APP_VER, name: b.name, races: b.races, base: t.base, budget: t.budget, combos: t.combos, cost: t.cost,
      hit: t.hit, chance: t.chance, verdict: t.verdict, why: t.why, edited: t.edited, legs: t.legs.map((l) => ({ n: l.n, sel: l.sel, cover: l.cover, cov: l.cov, custom: l.custom })) };
    if (started && (!cur || cur.late)) T[b.id].late = true;   // first built after the start: shown, but left out of the running score
    changed = true;
  }
  return changed;
}
// hand the locked pick over to the Record when a result goes in; a race already graded keeps the pick it has
function gradePick(n) {
  const L = S.st.locks || {};
  if (!S.st.snaps[n]) S.st.snaps[n] = L[n] ? L[n].snap : snapshot(raceOf(n));
  delete L[n];
}
// and back again when a result is cleared, so re-entering it grades the same pick
function ungradePick(n) {
  const snap = S.st.snaps[n];
  if (snap) { (S.st.locks = S.st.locks || {})[n] = { at: snap.at || null, sig: '', snap }; delete S.st.snaps[n]; }
}
const seqText = (o, k = 4) => o.slice(0, k).map((p) => `#${PL(p)}`).join('-');
function lockNoteHtml(r) {
  const run = hasResult(r.number), snap = run ? S.st.snaps[r.number] : ((S.st.locks || {})[r.number] || {}).snap;
  if (!snap || (!run && !(hasPost(r) && pastPost(r)))) return '';
  const same = snap.order.slice(0, 4).join() === r.ranked.slice(0, 4).map((h) => h.pgm).join();
  if (same) return run || snap.late ? '' : '<div class="locknote">Pick locked at post time</div>';
  return `<div class="locknote diff">${run ? 'Graded on the pick saved for this race' : snap.late ? 'Pick saved when this program was first opened' : 'Pick locked at post time'}: <b>${seqText(snap.order)}</b>${snap.ver ? ` <span>(Version ${snap.ver})</span>` : ''}. The ranking below has moved since then.</div>`;
}
function effMult() { return S.mult; }
// The default weights stay fixed from card to card and only change when we re-set them from a results review. Within a
// card, see cardAdjFor() below.
// v56 (Marshall, Dec 19): in-card adjustment — fitted from THIS card's graded races only (fitCardAdjust in
// learn.js), applied only to this card's races that don't have a result yet. Each card is independent; a new card
// starts on plain defaults until CARD_MIN of its own races are graded.
function cardGradedRows() {
  const rows = [];
  for (const [rn, fin] of Object.entries(S.st.results || {})) {
    const snap = S.st.snaps && S.st.snaps[rn], w = (fin || [])[0];
    if (!snap || !snap.feat || !w || !snap.feat.some(([p]) => p === w)) continue;
    rows.push({ race: +rn, feat: snap.feat, win: w, size: trackSizeOf(S.card.track, (snap.meta || {}).size) });
  }
  return rows;
}
const ADJ_FIT = new Map();
function updateCardAdj() {
  if (!S.key) { S.cardAdj = null; return; }
  const rows = cardGradedRows();
  const ck = `${S.key}|${rows.map((r) => `${r.race}:${r.win}`).join(',')}|${JSON.stringify(S.mult)}`;
  if (S._cak === ck) return;
  S._cak = ck;
  // v117: remembered for each card, not only the last one, so going back and forth between tracks doesn't fit it again
  if (!ADJ_FIT.has(ck)) { if (ADJ_FIT.size > 40) ADJ_FIT.clear(); ADJ_FIT.set(ck, rows.length >= CARD_MIN ? fitCardAdjust(rows, S.mult) : { n: rows.length, g: null, mult: null }); }
  S.cardAdj = ADJ_FIT.get(ck);
}
const hasResult = (n) => (S.st.results[n] || []).some(Boolean);
function cardAdjFor(r) {
  const A = S.cardAdj;
  return A && A.mult && !hasResult(r.number) ? A.mult : null;
}
function scoreOpts(r, { adj = true } = {}) {
  const m = { ...S.mult };
  const ca = adj ? cardAdjFor(r) : null;
  if (ca) for (const [k, v] of Object.entries(ca)) m[k] = (m[k] ?? 1) * v;
  // v57 (Marshall, Dec 19): the manual "lean toward speed/closers tonight" button is gone — the in-card adjustment's
  // early-speed-vs-closers tilt does the same job from the results, so a saved S.st.tonight is ignored.
  return { today: S.today, year: S.year, mult: m, driverTable: S.driverTable, scratched: S.st.scratches[r.number] || [], cond: S.st.cond || 'fast',
    book: S.book, base: S.prefs.baseAuto !== false, season: S.prefs.season !== false, temp: 1,
    blend: (S.prefs.mlBlend ?? ML_BLEND * 100) / 100, live: (S.st.live || {})[r.number] || null,
    // v22 (#52): the first live-odds reading entered for each horse, kept alongside the current one so the
    // engine can flag real drift between them. Off entirely when the pref is off, or nothing's been typed twice.
    liveOpen: S.prefs.liveDrift === false ? null : (S.st.liveOpen || {})[r.number] || null, drivers: driverOverrides(r.number) };
}

// ---------------- results: rescore the card, refresh the shared pool ----------------
// v56: after a result goes in, re-fit this card's in-card adjustment and rescore its remaining races.
// v62 (speed): only when the adjustment actually moved — below 3 graded races there is no adjustment yet, so
// entering the first results used to rescore and re-simulate the whole card for nothing.
function scheduleCardRescore() {
  clearTimeout(S._crt);
  S._crt = setTimeout(() => {
    if (!S.key) return;
    const before = JSON.stringify((S.cardAdj || {}).mult ?? null);
    updateCardAdj();
    if (JSON.stringify((S.cardAdj || {}).mult ?? null) !== before) rescoreAll();
    render();
  }, 400);
}
// v106 (Marshall, Dec 30): the "Learning from your results" report is gone; nothing used it. What stays is the refresh of the
// shared results pool a moment after results change: it feeds the track's post index and the all-nights half of Trends.
function schedulePool(delay = 2500) {
  clearTimeout(S._lt);
  S._lt = setTimeout(refreshPool, delay);
}
async function refreshPool() {
  let raw = [];
  try { raw = await pullPool(); } catch { raw = []; }   // best effort: never blocks on a slow or offline pool
  S._poolRaw = raw; S.poolRows = raw.map(poolRowToLearnRow).filter(Boolean).length;
  // only the pooled track book can move a score, so rescore the card only when that book changed
  const sig = `${poolStatusRaw}|${JSON.stringify(raw).length}`, moved = S.key && S.card && JSON.stringify(bookFor(S.card.track)) !== JSON.stringify(S.book), fresh = sig !== S._poolSig;
  S._poolSig = sig; if (moved) rescoreAll();
  // v117: this used to redraw the page about a second after every track change, even with nothing new, which could close a
  // menu or drop you out of a note
  if (moved || (fresh && /^#\/(trends|settings|tracks)/.test(location.hash))) calmRender();
}
// redraw once nobody is typing or has a menu open
function calmRender(tries = 40) {
  const a = document.activeElement, busy = (a && a.matches && a.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea,select')) || document.querySelector('#view details.yt[open],details.exportmenu[open],dialog[open]') || recording();
  if (busy && tries > 0) { clearTimeout(S._calm); S._calm = setTimeout(() => calmRender(tries - 1), 1500); return; }
  render();
}
function poolStatusLine() {
  const n = S.poolRows || 0;
  if (poolStatusRaw === 'ok') return n ? `Shared pool: synced — ${n} race${n === 1 ? '' : 's'} in the pool.` : 'Shared pool: synced (nothing in the pool yet).';
  if (poolStatusRaw === 'error') return "Shared pool: couldn't reach it just now — using this browser's own results only; it'll pick back up next time it can reach the pool.";
  return 'Shared pool: not checked yet.';
}
// ---------------- tonight: how the card is playing so far ----------------
function tonightInfo() {
  if (!S.key) return null;
  let n = 0, early = 0, close = 0, inside = 0;
  const posts = [];
  for (const [rn, fin] of Object.entries(S.st.results || {})) {
    const snap = S.st.snaps && S.st.snaps[rn], w = (fin || [])[0];
    if (!snap || !snap.feat || !w || !snap.feat.some(([p]) => p === w)) continue;
    n++;
    const rank = (k) => { const v = snap.feat.map(([p, f]) => [p, (f && f.c && f.c[k]) ?? 0.5]).sort((a, b) => b[1] - a[1]); return v.findIndex(([p]) => p === w) + 1; };
    if (rank('early') <= 3) early++;
    if (rank('close') <= 3) close++;
    if (w <= 3) inside++;
    posts.push(w);
  }
  if (n < 3) return { n };
  let lean = 0, why = '';
  if (early / n >= 0.7 && early - close >= 2) { lean = n >= 5 ? 1 : 0.5; why = 'Speed is holding'; }
  else if (close / n >= 0.7 && close - early >= 2) { lean = n >= 5 ? -1 : -0.5; why = 'Closers are getting there'; }
  return { n, early, close, inside, posts, lean, why };
}
// v59 (Marshall, Dec 19): the in-card adjustment banner and the "Tonight so far" banner merged into one slim strip.
function tonightHtml() {
  const A = S.cardAdj, t = tonightInfo();
  if (!S.card || !A || !A.n) return '';
  const pc = (v) => Math.round(Math.abs(v - 1) * 100);
  let adj;
  if (!A.mult) adj = `<span class="ns-faint">In-card adjustment starts after ${CARD_MIN} graded races (${A.n} so far)</span>`;
  else {
    const moved = Object.entries(A.g).filter(([, v]) => Math.abs(Math.log(v)) >= 0.02).sort((a, b) => Math.abs(Math.log(b[1])) - Math.abs(Math.log(a[1])))
      .map(([k, v]) => `<span class="ns-chip ${v > 1 ? 'up' : 'dn'}">${k === 'pace' ? (v > 1 ? `Early speed +${pc(v)}%` : `Closers +${pc(1 / v)}%`) : `${esc(CARD_GROUP_LABEL[k])} ${v > 1 ? '+' : '−'}${pc(v)}%`}</span>`);
    const ch = S.card.races.filter((r) => r.adj && r.adj.changed).map((r) => `<a href="#/race/${r.number}">R${r.number}</a>`);
    adj = `<span class="ns-lbl">Adjusting from tonight</span> ${moved.length ? moved.join('') : '<span class="ns-faint">no meaningful change yet</span>'}${ch.length ? ` <span class="ns-faint">· changed ${ch.join(', ')} ⟳</span>` : ''}`;
  }
  const facts = t && t.n >= 3 ? `<span class="ns-facts"><b>${t.n} run:</b> ${t.early} won with top-3 early speed · ${t.close} top-3 closers · winning posts ${t.posts.map(PL).join(', ')}</span>` : '';
  return `<div class="nightstrip">${adj}${facts}</div>`;
}
// ---------------- trends: what tonight's graded races are actually showing ----------------
function gradedRaces() {
  const out = [];
  for (const [rn, fin] of Object.entries(S.st.results || {})) {
    const snap = S.st.snaps && S.st.snaps[rn], w = (fin || [])[0];
    if (!snap || !snap.feat || !w || !snap.feat.some(([p]) => p === w)) continue;
    out.push({ rn: +rn, snap, fin, w });
  }
  out.sort((a, b) => a.rn - b.rn);
  return out;
}
function postNoMap(snap) {
  return snap.pn ? new Map(snap.pn) : new Map((snap.order || []).map((p) => [p, p]));
}
// v25 (Marshall): same top-3 idea already used for early/closing speed, generalized to every
// scored factor — which other stats do tonight's winners also tend to rank top-3 in, for their race.
const TREND_FACTOR_KEYS = FACTORS.filter((f) => f.group === 'weight').map((f) => f.key);
function trendsInfo() {
  if (!S.key) return null;
  const races = gradedRaces();
  if (races.length < 3) return { n: races.length };
  let early = 0, close = 0, both = 0, topWon = 0, top3 = 0;
  const postRows = new Map();   // post -> { starts, wins, idxSum, idxN }
  const gaitRows = {};          // gait -> { n, early, close }
  const factorHits = Object.fromEntries(TREND_FACTOR_KEYS.map((k) => [k, 0]));
  // v27 (Marshall): the range of each factor's raw value actually seen among tonight's winners —
  // "no winner has opened slower than X", generalized to every scored factor.
  const rawRange = Object.fromEntries(Object.keys(TREND_RAW).map((k) => [k, { lo: null, hi: null, n: 0 }]));
  for (const g of races) {
    const { snap, w } = g;
    const rank = (k) => { const v = snap.feat.map(([p, f]) => [p, (f && f.c && f.c[k]) ?? 0.5]).sort((a, b) => b[1] - a[1]); return v.findIndex(([p]) => p === w) + 1; };
    const isEarly = rank('early') <= 3, isClose = rank('close') <= 3;
    if (isEarly) early++;
    if (isClose) close++;
    if (isEarly && isClose) both++;
    if (snap.order && snap.order[0] === w) topWon++;
    if (snap.order && snap.order.slice(0, 3).includes(w)) top3++;
    for (const k of TREND_FACTOR_KEYS) if (rank(k) <= 3) factorHits[k]++;
    const winFeat = (snap.feat.find(([p]) => p === w) || [])[1];
    if (winFeat && winFeat.raw) {
      for (const k of Object.keys(TREND_RAW)) {
        const v = winFeat.raw[k];
        if (v == null) continue;
        const r = rawRange[k];
        r.n++; r.lo = r.lo == null ? v : Math.min(r.lo, v); r.hi = r.hi == null ? v : Math.max(r.hi, v);
      }
    }
    const gait = (snap.meta && snap.meta.gait) || '?';
    const gr = gaitRows[gait] || (gaitRows[gait] = { n: 0, early: 0, close: 0 });
    gr.n++; if (isEarly) gr.early++; if (isClose) gr.close++;
    const pn = postNoMap(snap);
    for (const [pgm, feat] of snap.feat) {
      const p = pn.get(pgm) ?? pgm;
      const row = postRows.get(p) || { starts: 0, wins: 0, idxSum: 0, idxN: 0 };
      row.starts++;
      if (pgm === w) row.wins++;
      if (feat && feat.c && feat.c.post != null) { row.idxSum += feat.c.post; row.idxN++; }
      postRows.set(p, row);
    }
  }
  const n = races.length;
  let lean = 0, why = '';
  if (early / n >= 0.7 && early - close >= 2) { lean = n >= 5 ? 1 : 0.5; why = 'Speed is holding'; }
  else if (close / n >= 0.7 && close - early >= 2) { lean = n >= 5 ? -1 : -0.5; why = 'Closers are getting there'; }
  const totalStarts = [...postRows.values()].reduce((a, r) => a + r.starts, 0);
  const avgWin = totalStarts ? n / totalStarts : null;   // baseline win rate across every starter graded so far
  const posts = [...postRows.entries()]
    .map(([post, r]) => {
      // comp.post (0..1, centered 0.5) is 0.5 + idx/130 where idx is a % deviation from the track's average post win rate (see postIndex() in engine.js) —
      // convert the night's average composite back into that same deviation, then project it onto tonight's own average win rate so it lands on the
      // same win% scale as the "Wins" column, instead of comparing a relative index against an absolute percentage.
      const idx = r.idxN ? (r.idxSum / r.idxN - 0.5) * 130 : null;
      const modelPct = idx != null && avgWin != null ? Math.max(0, avgWin * (1 + idx / 100)) : null;
      return { post, ...r, modelPct };
    })
    .filter((p) => p.post >= 1 && p.post <= 20)
    .sort((a, b) => a.post - b.post);
  // rank the other factors by how often tonight's winners also placed top-3 in them (early/close excluded — already their own row)
  // v59 (Marshall, Dec 19): only factors that are actually scored — late move has weight 0, and off-track only
  // counts when the track is set to Off.
  const scored = (k) => DEFAULT_WEIGHTS[k] > 0 && (k !== 'offtrack' || S.st.cond === 'off');
  const factorRows = TREND_FACTOR_KEYS.filter((k) => k !== 'early' && k !== 'close' && scored(k))
    .map((k) => ({ key: k, label: WEIGHT_LABELS[k] || k, hits: factorHits[k], n }))
    .sort((a, b) => b.hits / b.n - a.hits / a.n || a.label.localeCompare(b.label));
  // v27: the raw lowest/highest value seen among tonight's winners for every scored factor (needs 3+ winners
  // with that raw value recorded — older snapshots from before v27 won't have .raw, so n can lag behind the card's n).
  // v59: real-unit stats only — the unitless "score" composites (connections, hot/cold, this-year, off-track) meant nothing as a range
  const rangeRows = Object.keys(TREND_RAW).filter((k) => scored(k) && TREND_RAW[k].unit !== 'score')
    .map((k) => ({ key: k, label: WEIGHT_LABELS[k] || k, unit: TREND_RAW[k].unit, ...rawRange[k] }))
    .filter((r) => r.n >= 3)
    .sort((a, b) => a.label.localeCompare(b.label));
  return { n, early, close, both, lean, why, topWon, top3, posts, gaitRows, factorRows, rangeRows };
}
// v22 (#51): the same pace/post picture as trendsInfo(), but pooled across every graded race at this
// track from every night anyone's used the site — not just tonight's card. Needs a real sample before
// it's worth showing; under TRACK_TREND_MIN races it stays quiet rather than drawing conclusions from noise.
const TRACK_TREND_MIN = 10;
function trackTrendsInfo(name) {
  const rows = trackPoolMerge(name);
  const n = rows.length;
  if (n < TRACK_TREND_MIN) return { n };
  let early = 0, close = 0;
  const postRows = new Map();
  for (const r of rows) {
    const rank = (k) => { const v = r.feat.map(([p, f]) => [p, (f && f.c && f.c[k]) ?? 0.5]).sort((a, b) => b[1] - a[1]); return v.findIndex(([p]) => p === r.win) + 1; };
    if (rank('early') <= 3) early++;
    if (rank('close') <= 3) close++;
    const pn = r.pn ? new Map(r.pn) : null;
    for (const e of r.feat) {
      const pgm = e[0], p = pn ? (pn.get(pgm) ?? pgm) : entryPost(e);
      if (!(p >= 1)) continue;
      const row = postRows.get(p) || { starts: 0, wins: 0, idxSum: 0, idxN: 0 };
      row.starts++;
      if (pgm === r.win) row.wins++;
      if (e[1] && e[1].c && e[1].c.post != null) { row.idxSum += e[1].c.post; row.idxN++; }
      postRows.set(p, row);
    }
  }
  const totalStarts = [...postRows.values()].reduce((a, r) => a + r.starts, 0);
  const avgWin = totalStarts ? n / totalStarts : null;
  const posts = [...postRows.entries()].map(([post, r]) => {
    const idx = r.idxN ? (r.idxSum / r.idxN - 0.5) * 130 : null;
    const modelPct = idx != null && avgWin != null ? Math.max(0, avgWin * (1 + idx / 100)) : null;
    return { post, ...r, modelPct };
  }).filter((p) => p.post >= 1 && p.post <= 20).sort((a, b) => a.post - b.post);
  const { hits } = evalMult(rows, {});   // today's default weights vs. the field, same proxy the weight-suggestion tool uses
  return { n, early, close, posts, hits };
}
// v107 (Marshall, Dec 30): this lived on Trends, for the open track only. Trends is tonight now; every track's history is on
// Tracks, worked out when its line is opened.
function trackHistoryHtml(name) {
  const tt = trackTrendsInfo(name), pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '—');
  if (tt.n < TRACK_TREND_MIN) return '<p class="note">Not enough graded races here yet.</p>';
  const postHtml = `<table class="rec"><thead><tr><th>Post</th><th>Starts</th><th>Wins</th><th>Win%</th><th>Model expected</th></tr></thead><tbody>
    ${tt.posts.map((p) => {
      const actualPct = p.starts ? (100 * p.wins) / p.starts : null;
      const modelPct = p.modelPct != null ? 100 * p.modelPct : null;
      const hot = p.starts >= 4 && actualPct != null && modelPct != null && actualPct - modelPct >= 12;
      const cold = p.starts >= 4 && actualPct != null && modelPct != null && modelPct - actualPct >= 12;
      return `<tr${hot ? ' style="background:var(--row-hot)"' : cold ? ' style="background:var(--row-cold)"' : ''}><td>${p.post}</td><td>${p.starts}</td><td>${p.wins}</td><td>${actualPct != null ? Math.round(actualPct) + '%' : '—'}</td><td>${modelPct != null ? Math.round(modelPct) + '%' : '—'}</td></tr>`;
    }).join('')}
  </tbody></table>`;
  return `<p class="note">${tt.n} graded races: the shared pool plus this browser's own results. Our top pick at today's weights won <b>${tt.hits}/${tt.n}</b> (${pct(tt.hits, tt.n)}).</p>${postHtml}
    <p class="note">A post is shaded when it wins at least 12 points more or less often than the program expects, with 4 or more starts.</p>`;
}
function renderTrends() {
  const t = trendsInfo();
  const head = `<div class="cardhead"><div><h1>Trends</h1><div class="sub">${esc(S.card.track)} · ${esc(S.card.date)} · How tonight's graded races are actually running — fills in as you enter more results.</div></div></div>`;
  const pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '—');
  const poolBlock = `<p class="note" style="margin-top:12px">How ${esc(S.card.track)} plays over time is on <a href="#/tracks">Tracks</a>.</p>`;
  if (!t || t.n < 3) return `${head}<div class="panel"><p class="note">Enter a few official results (${t ? t.n : 0} graded so far — need at least 3) and tonight's pace, post and pick trends will show up here.</p></div>${poolBlock}`;
  const paceRow = `<div class="row note" style="gap:16px;flex-wrap:wrap">
    <span><b>${t.early}/${t.n}</b> winners (${pct(t.early, t.n)}) were top-3 on early speed</span>
    <span><b>${t.close}/${t.n}</b> winners (${pct(t.close, t.n)}) were top-3 closers</span>
    <span><b>${t.both}/${t.n}</b> winners (${pct(t.both, t.n)}) were top-3 on <b>both</b></span>
  </div>`;
  const leanP = t.why
    ? `<p class="note" style="margin-top:6px"><b>${esc(t.why)}.</b> ${t.n < 5 ? "Still a small sample." : "The in-card adjustment picks this up automatically for the races still to run."}</p>`
    : `<p class="note" style="margin-top:6px">No clear speed-vs-closer lean yet.</p>`;
  const gaits = Object.entries(t.gaitRows);
  const gaitHtml = gaits.length > 1 ? `<table class="rec" style="margin-top:8px"><thead><tr><th>Gait</th><th>Races</th><th>Early top-3</th><th>Close top-3</th></tr></thead><tbody>
    ${gaits.map(([g, r]) => `<tr><td>${esc(g === 'TROT' ? 'Trot' : g === 'PACE' ? 'Pace' : g)}</td><td>${r.n}</td><td>${pct(r.early, r.n)}</td><td>${pct(r.close, r.n)}</td></tr>`).join('')}
  </tbody></table>` : '';
  const postHtml = `<table class="rec"><thead><tr><th>Post</th><th>Starts</th><th>Wins</th><th>Win%</th><th>Model expected</th></tr></thead><tbody>
    ${t.posts.map((p) => {
      const actualPct = p.starts ? (100 * p.wins) / p.starts : null;
      const modelPct = p.modelPct != null ? 100 * p.modelPct : null;
      const hot = p.starts >= 3 && actualPct != null && modelPct != null && actualPct - modelPct >= 12;
      const cold = p.starts >= 3 && actualPct != null && modelPct != null && modelPct - actualPct >= 12;
      return `<tr${hot ? ' style="background:var(--row-hot)"' : cold ? ' style="background:var(--row-cold)"' : ''}><td>${p.post}</td><td>${p.starts}</td><td>${p.wins}</td><td>${actualPct != null ? Math.round(actualPct) + '%' : '—'}</td><td>${modelPct != null ? Math.round(modelPct) + '%' : '—'}</td></tr>`;
    }).join('')}
  </tbody></table>`;
  const pickP = `<p class="note">Our top pick has won <b>${t.topWon}/${t.n}</b> (${pct(t.topWon, t.n)}) and landed in the top 3 of <b>${t.top3}/${t.n}</b> (${pct(t.top3, t.n)}) graded races so far tonight.</p>`;
  // v25 (Marshall): beyond early/closing, what else do tonight's winners have in common — ranked by how
  // often the winner also placed top-3 in that stat for their own race.
  const factorHtml = `<table class="rec" style="margin-top:8px"><thead><tr><th>Stat</th><th>Winner also top-3</th></tr></thead><tbody>
    ${t.factorRows.map((f) => `<tr><td>${esc(f.label)}</td><td><b>${f.hits}/${f.n}</b> (${pct(f.hits, f.n)})</td></tr>`).join('')}
  </tbody></table>`;
  // v27 (Marshall): "no winner has opened slower than X" generalized to every scored factor — the actual
  // lowest/highest raw value seen among tonight's winners, not a rank-based hit-rate like the table above.
  const fmtRaw = (v, unit) => v == null ? '—' : unit === 'win%' ? `${Math.round(v)}%` : unit === 'days' ? `${Math.round(v)}` : unit === 'UDR' || unit === 'score' ? v.toFixed(3) : unit === 'sec' ? fmtTime(v) : `${Math.round(v * 10) / 10}`;
  const rangeHtml = t.rangeRows.length ? `<table class="rec" style="margin-top:8px"><thead><tr><th>Stat</th><th>Lowest (winner)</th><th>Highest (winner)</th><th>Unit</th><th>n</th></tr></thead><tbody>
    ${t.rangeRows.map((r) => `<tr><td>${esc(r.label)}</td><td>${fmtRaw(r.lo, r.unit)}</td><td>${fmtRaw(r.hi, r.unit)}</td><td class="muted">${esc(r.unit)}</td><td>${r.n}</td></tr>`).join('')}
  </tbody></table>` : `<p class="note">Needs 3+ graded races entered since this update before a range shows up here.</p>`;
  return `${head}
  <div class="panel"><h3>Pace tonight</h3>${paceRow}${leanP}${gaitHtml}</div>
  <div class="panel" style="margin-top:12px"><h3>What else winners have in common</h3><p class="note">Every scored stat, ranked by how often tonight's winner also placed top-3 in it for their race — not just early/closing speed. Small sample tonight, so take the order loosely until it fills in.</p>${factorHtml}</div>
  <div class="panel" style="margin-top:12px"><h3>Winners' performance range</h3><p class="note">The actual lowest and highest value tonight's winners have shown in each stat — e.g. "no winner has opened slower than X." Needs 3+ winners with that stat recorded; the n column can lag the card's graded-race count for stats that aren't always available (e.g. a horse with no recent off-track line).</p>${rangeHtml}</div>
  <div class="panel" style="margin-top:12px"><h3>Posts tonight</h3><p class="note">Every horse that started, not just winners. "Model expected" is the usual post edge for this track/size; green rows are running hotter than that, pink rows colder. Under 3 starts isn't marked either way.</p>${postHtml}</div>
  <div class="panel" style="margin-top:12px"><h3>How our picks are doing</h3>${pickP}</div>${poolBlock}
  <p class="note" id="poolStatus" style="margin-top:10px">${poolStatusLine()}</p>`;
}
// ---------------- floating header for the horse table ----------------
// A true CSS `position: sticky` th can't be used on table.ht: its wrapper also needs native
// horizontal scrolling on narrower desktop widths, and giving an ancestor `overflow-x: auto`
// makes it the scroll container sticky positions against, which breaks the intended
// viewport-relative stickiness. So instead we float a measured clone of the header over the
// page once the real header scrolls above the fixed topbar+daybar, kept in horizontal sync.
// v87 (Marshall, Dec 28): now drives the Full Race Grid too, so on an iPad you slide the grid sideways with the horse
// names locked on the left and scroll the page with the column headings locked on top. The clone is a real copy of the
// header row (same classes, so its first three columns pin the same way) at the measured column widths.
const stuckTop = () => [...document.querySelectorAll('.topbar, #daybar, .minibar.show')].reduce((a, el) => { const p = getComputedStyle(el).position; return p === 'sticky' || p === 'fixed' ? Math.max(a, el.getBoundingClientRect().bottom) : a; }, 0);
function floatHeadSync() {
  if (!S._floatHeadBar) {
    const bar = document.createElement('div');
    bar.className = 'floathead'; bar.setAttribute('aria-hidden', 'true');
    document.body.appendChild(bar);
    S._floatHeadBar = bar;
    window.addEventListener('scroll', () => floatHeadSync(), { passive: true });
    window.addEventListener('resize', () => { bar.dataset.src = ''; floatHeadSync(); });
    document.addEventListener('scroll', (e) => { if (e.target && e.target.classList && e.target.classList.contains('slide')) { slideHint(e.target); floatHeadSync(); } }, true);
  }
  const bar = S._floatHeadBar;
  const wrap = document.querySelector('#view .grid-wrap.slide');
  const table = wrap && wrap.querySelector('table'), thead = table && table.querySelector('thead');
  if (!thead || wrap.offsetParent === null) { bar.classList.remove('show'); return; }
  slideHint(wrap);
  const top = stuckTop(), box = table.getBoundingClientRect();
  if (box.top < top && box.bottom > top + thead.offsetHeight + 40) {
    const src = `${S.key}|${curRace()}|${Math.round(box.width)}`;
    if (bar.dataset.src !== src) {
      const t = table.cloneNode(false); t.appendChild(thead.cloneNode(true)); t.style.width = `${box.width}px`; t.style.tableLayout = 'fixed';
      const from = thead.querySelectorAll('th');
      t.querySelectorAll('th').forEach((th, k) => { th.style.width = `${from[k].getBoundingClientRect().width}px`; });
      bar.replaceChildren(t); bar.dataset.src = src;
    }
    const w = wrap.getBoundingClientRect();
    bar.style.top = `${top}px`; bar.style.left = `${w.left}px`; bar.style.width = `${w.width}px`;
    bar.classList.add('show');
    bar.scrollLeft = wrap.scrollLeft;
  } else bar.classList.remove('show');
}
// a soft edge on whichever side still has columns to slide to
function slideHint(wrap) {
  const more = wrap.scrollWidth - wrap.clientWidth - wrap.scrollLeft > 4;
  wrap.parentElement.classList.toggle('more', more);
}

// v22: a small sticky bar (race #, winner stars, top pick) while scrolling down a race page past its
// banner — desktop/tablet only (<720px already has the bottom .pinbar from v18, so this would duplicate it).
function miniBarSync() {
  if (!S._miniBar) {
    const bar = document.createElement('div');
    bar.className = 'minibar';
    document.body.appendChild(bar);
    S._miniBar = bar;
    const onScroll = () => miniBarSync();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
  }
  const bar = S._miniBar;
  const banner = document.querySelector('#raceTop .banner');
  const r = banner && raceOf(curRace());
  if (!banner || !r || !r.ranked.length || window.innerWidth < 720) { bar.classList.remove('show'); return; }
  const db = $('#daybar'), dt = db && !db.hidden ? Math.round(db.getBoundingClientRect().bottom) : 100;
  if (banner.getBoundingClientRect().bottom < dt) {
    bar.style.top = `${dt}px`;
    const srcKey = `${S.key}|${r.number}`;
    if (bar.dataset.src !== srcKey) {
      const h = r.ranked[0];
      bar.innerHTML = `<b>R${r.number}</b> <span class="stars">${stars(r.confidence)}</span> <span class="mb-pick"><b>#${PL(h.pgm)}</b> ${esc(tc(h.name))}</span> <span class="mb-pct">${wpct(h)}%</span><span class="mb-jumps">${jumpsHtml()}</span>`;
      bar.dataset.src = srcKey;
    }
    bar.classList.add('show');
  } else bar.classList.remove('show');
}
// v114: Play or Pass is decided for the whole card at once. A race that has gone off keeps the call it had
const heldCall = (n) => { const L = (S.st.locks || {})[n], sn = (S.st.snaps || {})[n]; return hasResult(n) && sn ? sn.call || null : pastPost({ number: n }) && L && L.snap ? L.snap.call || null : null; };
function applyCalls() {
  const held = {}; for (const r of S.card.races) { const c = heldCall(r.number); if (c) held[r.number] = c; }
  const all = cardCalls(S.card.races, held); for (const r of S.card.races) r.call = all[r.number] || null;
}
function scoreOne(r) { scoreRaceNow(r); if (!S._bulk) applyCalls(); }
function scoreRaceNow(r) {
  // v56: when the in-card adjustment applies, score once on plain defaults first so the page can mark races
  // whose picks it changed
  r.adj = null;
  if (cardAdjFor(r)) {
    scoreRace(r, { ...scoreOpts(r, { adj: false }), sim: false });
    const before = r.ranked.slice(0, 3).map((h) => h.pgm);
    scoreRace(r, scoreOpts(r));
    const after = r.ranked.slice(0, 3).map((h) => h.pgm);
    r.adj = { n: S.cardAdj.n, before, after, top: before[0] !== after[0], changed: before.join() !== after.join() };
    return;
  }
  scoreRace(r, scoreOpts(r));
}
// every driver on tonight's card with his printed stats — for late driver changes
function cardDrivers() {
  if (S._drvKey === S.key && S._drv) return S._drv;
  const map = new Map();
  for (const r of S.card.races) for (const h of r.horses) {
    const o = h._d0 || h; if (!o.driver) continue;
    const k = normName(o.driver);
    if (!map.has(k) || (map.get(k).udr == null && o.drv_udr != null)) map.set(k, { name: o.driver, udr: o.drv_udr ?? null, st: o.drv_st ?? null, w: o.drv_w ?? null, drv30: o.drv30 ?? null });
  }
  S._drvKey = S.key; S._drv = [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  return S._drv;
}
function driverOverrides(n) {
  const d = (S.st.drivers || {})[n];
  if (!d || !Object.keys(d).length) return null;
  const all = cardDrivers(), out = {};
  for (const [pgm, name] of Object.entries(d)) out[pgm] = all.find((x) => x.name === name) || { name };
  return out;
}

// ---------------- track book: what we know and learn about each track ----------------
const TRACKS_KEY = 'hh:tracks';   // { trackName: { code, size, plays, post_tm, cards: { date: races } } }
// v22 (#50/#51): every graded race at this track — the shared pool (everyone, every night) plus this browser's
// own local results not yet reflected there, deduped by race key so a race pushed to the pool isn't double-counted
// from the local copy too. Falls back to local-only automatically whenever the pool is empty/unreachable.
function trackPoolMerge(name) {
  const trackKey = normKey(name);
  const pool = (S._poolRaw || []).filter((r) => r.track_key === trackKey && r.entries && r.finish && r.finish.length && r.entries.some((e) => e[0] === r.finish[0]));
  const poolKeys = new Set(pool.map((r) => poolKeyFor(r.track_key, r.race_date, r.race_no)));
  const local = trainingRows(name).filter((r) => !r.key || !poolKeys.has(r.key));
  return [...pool.map((r) => ({ feat: r.entries, win: r.finish[0] })), ...local.map((r) => ({ feat: r.feat, win: r.win, pn: r.pn }))];
}
// wins by post, and whether winners had early or late speed — pool ∪ local (see trackPoolMerge)
function trackLearn(name) {
  const rows = trackPoolMerge(name);
  const wins = [], starts = [];
  let n = 0, early3 = 0, close3 = 0;
  for (const r of rows) {
    n++;
    const pn = r.pn ? new Map(r.pn) : null;
    for (const e of r.feat) {
      const pgm = e[0], p = pn ? (pn.get(pgm) ?? pgm) : entryPost(e);
      if (p >= 1) { starts[p - 1] = (starts[p - 1] || 0) + 1; if (pgm === r.win) wins[p - 1] = (wins[p - 1] || 0) + 1; }
    }
    const rankBy = (k) => { const vals = r.feat.map(([p, f]) => [p, (f && f.c && f.c[k]) ?? 0.5]).sort((a, b) => b[1] - a[1]); return vals.findIndex(([p]) => p === r.win) + 1; };
    if (rankBy('early') <= 3) early3++;
    if (rankBy('close') <= 3) close3++;
  }
  const len = Math.max(wins.length, starts.length);
  for (let i = 0; i < len; i++) { wins[i] = wins[i] || 0; starts[i] = starts[i] || 0; }
  const e = n ? early3 / n : null, c = n ? close3 / n : null;
  let suggest = null;
  if (n >= 30) suggest = e - c >= 0.15 ? 'speed' : c - e >= 0.05 ? 'closers' : 'size';
  return { n, res_post: { wins, starts }, early3: e, close3: c, suggest };
}
function bookFor(name) {
  const b = clone(LS.peek(TRACKS_KEY, {})[name]) || {};
  return { ...b, ...trackLearn(name) };
}
// remember the track when a program loads: size, code, and the program's own post table if it prints one
function noteTrack(card) {
  const books = LS.get(TRACKS_KEY, {}), name = card.track;
  if (!name) return;
  const r0 = card.races.find((r) => r.track_code) || {};
  const b = books[name] || { plays: 'auto', cards: {} }, was = JSON.stringify(books[name]);
  b.code = r0.track_code || b.code; b.size = r0.track_size ?? b.size;
  b.cards = b.cards || {}; b.cards[card.date || '?'] = card.races.length;
  b.has_rating = card.races.some((r) => r.horses.some((h) => h.post_rating != null));
  const ps = card.post_stats;
  if (ps && !ps.generic && ps.fast && ps.fast.win && (!b.post_tm || !b.post_tm.date || new Date(card.date) >= new Date(b.post_tm.date))) b.post_tm = { ...ps, date: card.date };
  books[name] = b;
  if (JSON.stringify(b) !== was) LS.set(TRACKS_KEY, books);   // re-opening a program usually teaches nothing new
}
const saveState = () => { LS.set(stateKey(S.key), S.st); keepRaw(S.key, S.card, S.st); scheduleBackup(); };
async function buildExport({ progs = true } = {}) {
  const raw = await rawAll(), prog = async (k) => (progs && PROGS.has(k) && daysOld(k) <= PROG_DAYS ? { prog: b64(await progGet(k)) } : {});
  const cards = LS.get(CARDS_KEY, {});
  const out = { exported: new Date().toISOString(), cards: {}, tracks: LS.get(TRACKS_KEY, {}) };
  for (const [k, st] of allStates()) {
    const { ytUnit: _, ...state } = st;   // v97 (Marshall, Dec 29): units belong to the YouTube export only
    out.cards[k] = { track: cards[k]?.track || k.split('|')[0], date: cards[k]?.date || k.split('|')[1] || '', state, ...(raw.has(k) ? { raw: raw.get(k) } : {}), ...(await prog(k)) };
  }
  if (progs) for (const k of PROGS) if (!out.cards[k] && daysOld(k) <= PROG_DAYS) out.cards[k] = { track: k.split('|')[0], date: k.split('|')[1] || '', ...(await prog(k)) };
  return new Blob([JSON.stringify(out)], { type: 'application/json' });   // v119: no line breaks, about half the size
}
// every program kept, in a file of its own: together they would make the full export too big to send
async function buildPrograms() {
  const out = { exported: new Date().toISOString(), kind: 'programs', cards: {} };
  for (const k of PROGS) { const z = await progGet(k); if (z) out.cards[k] = { track: k.split('|')[0], date: k.split('|')[1] || '', prog: b64(z) }; }
  return new Blob([JSON.stringify(out)], { type: 'application/json' });
}
// v119 (Marshall, Dec 30: "full export button isn't working"): it used to hand the file to the browser and say nothing, so a
// download that was held back or failed looked like a dead button. Now it says what it made and gives two more ways to save it
async function fullExport() {
  const ov = overlay('Full export'), box = (h) => ov.html(`<b>Full export</b>${h}`), shut = '<button type="button" class="btn small" data-fxclose>Close</button>';
  ov.el.addEventListener('click', async (e) => { if (e.target.closest('[data-fxprog]')) { const d = new Date(); await saveBlob(await buildPrograms(), `harness-programs-${d.getFullYear()}-${two2(d.getMonth() + 1)}-${two2(d.getDate())}.json`, 'export'); return; } if (e.target.closest('[data-fxclose]')) { ov.close(); if (url) setTimeout(() => URL.revokeObjectURL(url), 60000); } });
  let url = null; await new Promise((r) => setTimeout(r, 30));
  try {
    const blob = await buildExport(), d = new Date(), name = `harness-record-${d.getFullYear()}-${two2(d.getMonth() + 1)}-${two2(d.getDate())}.json`, n = resultCount(), inc = [...PROGS].filter((k) => daysOld(k) <= PROG_DAYS).length, size = `${(blob.size / 1048576).toFixed(1)} MB`;
    const what = `<p class="note">${n.toLocaleString('en-US')} graded races${inc ? ` and ${inc} program${inc === 1 ? '' : 's'}` : ''}, ${size}. File name: <b>${esc(name)}</b></p>${PROGS.size > inc ? `<p class="note">It carries programs from the last ${PROG_DAYS} days. <button type="button" class="btn small" data-fxprog>Save all ${PROGS.size} programs in their own file</button></p>` : ''}`, done = () => { Object.assign(S.prefs, { bkAt: Date.now(), bkN: n, bkSnooze: 0 }); LS.set(PREF_KEY, S.prefs); render(); };
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});   // ask the browser not to clear this site's storage on its own
    if (DESK) { const path = await saveBlob(blob, name, 'export'); done(); box(`${what}<p class="note">Saved to ${esc(path)}</p><div class="row">${shut}</div>`); return; }
    url = URL.createObjectURL(blob); saveBlob(blob, name); done();
    box(`${what}<p class="note">It should be in your downloads now. If it isn't, use one of these:</p><div class="row">${window.showSaveFilePicker ? '<button type="button" class="btn small primary" data-fxpick>Choose where to save it</button>' : ''}<a class="btn small" href="${url}" download="${esc(name)}">Download again</a>${shut}</div><p class="note" data-fxmsg role="status"></p>`);
    const pick = ov.el.querySelector('[data-fxpick]'), msg = ov.el.querySelector('[data-fxmsg]');
    if (pick) pick.onclick = async () => {
      try { const h = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: 'Harness Handicapper record', accept: { 'application/json': ['.json'] } }] }), w = await h.createWritable(); await w.write(blob); await w.close(); msg.textContent = `Saved as ${h.name}.`; }
      catch (e) { if (e.name !== 'AbortError') msg.textContent = `That didn't save: ${e.message}`; }
    };
  } catch (e) { console.error(e); box(`<p class="note no">The export couldn't be made. Send this to Claude: <b>${esc(`${e.name}: ${e.message}`)}</b></p><div class="row">${shut}</div>`); }
}
const two2 = (x) => String(x).padStart(2, '0');
// Windows app: keep a backup of the whole record in the data folder, refreshed a few seconds after any change
function scheduleBackup() {
  if (!(window.__TAURI__ && window.__TAURI__.core)) return;
  clearTimeout(S._bk);
  S._bk = setTimeout(async () => { deskSave(await buildExport({ progs: false }), 'harness-record-backup.json', 'export').catch(() => {}); }, 8000);
}

// ---------------- grading ----------------
function playOf(t) {
  return { type: t.type, text: t.text, combos: t.combos, cost: t.cost, legs: t.legs || null };
}
function snapshot(r) {
  return {
    v: 2, ver: APP_VER, at: Date.now(),
    order: r.ranked.map((h) => h.pgm), conf: r.confidence, under: r.undercard,
    plays: { exacta: playOf(r.exacta), trifecta: playOf(r.trifecta), superfecta: playOf(r.superfecta) },
    call: r.call || null,   // v114: Play or Pass, with the tickets it called
    // v102 (Marshall, Dec 30): value goes by the top 3 now (vv 2). vw keeps the old win-price flags for studies.
    // the morning line's share of the pick and the win % sharpening it was made with (v103), so eras can be told apart
    blend: r.blend ?? null, sharpen: CAL_GAMMA,
    vv: 2, value: { good: [...(r.value?.good || [])], bad: [...(r.value?.bad || [])] }, vw: { good: [...(r.value_win?.good || [])], bad: [...(r.value_win?.bad || [])] },
    // every horse's chance to finish in the top 3: [number, ours as shown, what the odds alone say]; and the chance that two
    // of our 2nd, 3rd and 4th picks do, which is what the undercard stars show
    t3: r.ranked.map((h) => [h.pgm, h.top3 != null ? +h.top3.toFixed(4) : null, h.ml_t3 != null ? +h.ml_t3.toFixed(4) : null]), ut: r.under_p != null ? +r.under_p.toFixed(4) : null, uv: 2,
    vdet: r.ranked.filter((h) => h.value).map((h) => [h.pgm, h.value, h.ml_prob ?? null, h.win_prob, h.ml, h.line]),
    feat: r.ranked.map((h) => [h.pgm, h.feat]),
    pn: r.ranked.map((h) => [h.pgm, h.m.post_no ?? h.pgm]),
    wp: r.ranked.map((h) => [h.pgm, +h.win_prob.toFixed(4)]),
    wpc: r.ranked.map((h) => [h.pgm, +(h.win_cal ?? h.win_prob).toFixed(4)]),
    // v78 (Marshall, Dec 23): the morning line for EVERY horse, not just the value-flagged ones. Until now it
    // was stored only in vdet, which covers the horses our line disagrees most with the market about — 28% of
    // the record, and the most biased 28% possible for the question it is needed to answer. Whether our number
    // beats the public's is the question that decides whether any bet strategy could ever win, and it was not
    // askable. Two numbers a horse: the morning line as decimal odds, and the probability it implies.
    ml: r.ranked.map((h) => [h.pgm, h.ml_dec ?? null, h.ml_prob != null ? +h.ml_prob.toFixed(4) : null]),
    // v81 (Marshall, Dec 23): equipment changes, so the question "does a hopple change matter?" becomes
    // answerable. Asked of the 724-race record it could not be: hopples never reached the snapshot at all, and
    // first-time Lasix — the only equipment note that scores — appeared on 17 horses out of 6,318. Recorded
    // only; it carries no weight, and should not until there are enough of them to measure.
    equip: r.ranked.filter((h) => h.equip_note).map((h) => [h.pgm, h.equip_note]),
    // v61: p is the betting interest's chance (a coupled entry's two horses share one bet), which is what the
    // key bar and the calibration check are about; the per-horse chances stay in feat/wp.
    top: { ml: r.ranked[0].ml_dec ?? null, p: ((r.betRanked || r.ranked).find((h) => betNum(h.pgm) === betNum(r.ranked[0].pgm)) || r.ranked[0]).win_prob, own: r.ranked[0].own_rank === 1 },
    meta: { track: S.card ? S.card.track : null, size: r.track_size ?? null, gait: r.gait || '', code: r.track_code || null, date: S.today || null },
  };
}
// grading for snapshots saved before tickets carried legs
function oldPlayHit(kindName, play, top, fin) {
  const t = play.type;
  if (t === 'PASS' || t === 'N/A') return null;
  const sub = (a, b) => a.every((x) => b.includes(x));
  if (kindName === 'exacta') {
    if (fin.length < 2) return null;
    return t === 'KEY' ? fin[0] === top[0] && top.slice(1, 3).includes(fin[1]) : sub(fin.slice(0, 2), top.slice(0, 3));
  }
  if (kindName === 'trifecta') {
    if (fin.length < 3) return null;
    if (t === 'KEY') return fin[0] === top[0] && sub(fin.slice(1, 3), top.slice(1, 4));
    return sub(fin.slice(0, 3), top.slice(0, t === 'BOX 4' ? 4 : 3));
  }
  if (fin.length < 4) return null;
  if (t === 'KEY') return fin[0] === top[0] && sub(fin.slice(1, 4), top.slice(1, 5));
  return sub(fin.slice(0, 4), top.slice(0, 4));
}
// v83 (Marshall, Dec 28): how the Record counts the exotics — the exacta is our top pick keyed over our 2nd and 3rd,
// the trifecta our top pick keyed over our 2nd, 3rd and 4th — for every race, whatever shape the program itself
// called at the time (that ticket stays in the snapshot untouched, and "Only bets I played" still grades it).
// Built from the stored order, one entry per betting interest, at the track's base for that bet.
function recordTicket(snap, kindName) {
  const o = [], seen = new Set();
  for (const p of snap.order) if (!seen.has(betNum(p))) { seen.add(betNum(p)); o.push(p); }
  if (o.length < 3) return null;
  const pl = (snap.plays || {})[kindName] || {}, cb = snap.call && snap.call.base && snap.call.base[kindName === 'exacta' ? 'ex' : 'tri'], base = cb || (pl.combos ? pl.cost / pl.combos : 1);
  const legs = kindName === 'exacta' ? [[o[0]], o.slice(1, 3)] : [[o[0]], o.slice(1, 4), o.slice(1, 4)];
  const combos = countCombos(legs);
  return { type: 'KEY', legs, combos, cost: combos * base };
}
// v85 (Marshall, Dec 28): the Record splits the trifecta by how strong our top pick was, on the win % the site shows.
// Rebuilt from the stored raw chances at today's display setting, so every race sits on the same scale. Only races
// scored by the current model (v55, Dec 19 on) — the chances before that were on a different scale. 40% is where the
// first 288 payout races divided: about even at or above it, about −74% below.
const TRI_SPLIT = 0.40;
function shownTop(snap) {
  if (!snap.wp || !snap.wp.length || !(snap.feat && snap.feat[0] && snap.feat[0][1].b && snap.feat[0][1].b._v >= BASE_V)) return null;
  const v = snap.wp.map(([, p]) => Math.pow(Math.max(p, 1e-12), CAL_GAMMA)), t = v.reduce((a, b) => a + b, 0);
  const i = snap.wp.findIndex(([p]) => p === snap.order[0]);
  return i < 0 ? null : v[i] / t;
}
// v102: the value tags of a saved race. Before v102 they went by the win price, so older races get today's tags worked out
// from their saved numbers. That needs every horse's morning line, kept from v78 (Dec 23) on; null when it isn't there.
function snapUnder(snap) {
  if (snap.vv === 2) return { good: snap.value.good, bad: snap.value.bad, mt3: new Map((snap.t3 || []).map((x) => [x[0], x[2]])) };
  const ml = new Map((snap.ml || []).map((x) => [x[0], x])), w = snap.wp || [];
  if (w.length < 4 || !snap.feat || !w.every(([p]) => (ml.get(p) || [])[2] != null)) return null;
  const sc = new Map(snap.feat.map(([p, f]) => [p, linearScore(f, null, (snap.meta || {}).size) / TEMP])), norm = (xs) => { const m = Math.max(...xs), e = xs.map((x) => Math.exp(x - m)), t = e.reduce((a, x) => a + x, 0); return e.map((x) => x / t); };
  if (!w.every(([p]) => sc.has(p))) return null;
  const own = norm(w.map(([p]) => sc.get(p))), mk = w.map(([p]) => ml.get(p)[2]), mix = norm(own.map((x, i) => (1 - ML_BLEND) * Math.log(Math.max(x, 1e-9)) + ML_BLEND * ML_SHARP * Math.log(Math.max(mk[i], 1e-9)))), t3 = top3Odds(mix).t3;
  const u = underFlags(w.map(([p], i) => ({ pgm: p, own: own[i], mkt: mk[i], dec: ml.get(p)[1], t3: t3[i], mix: mix[i] })).sort((a, b) => b.mix - a.mix));
  return { good: u.good, bad: u.bad, mt3: new Map([...u.info].map(([p, x]) => [p, x.mt3])) };
}
// v114: how the calls did, and what the same keys would have done in the races we passed
const PP_KEY = { ex: 'exacta', tri: 'trifecta', sf: 'superfecta' };
function playPass(snap, fin, pay) {
  const c = snap.call, o = [], seen = new Set(), out = [];
  for (const p of snap.order) if (!seen.has(betNum(p))) { seen.add(betNum(p)); o.push(p); }
  const add = (id, k, legs, base) => { const need = legs.length, hit = fin.length >= need ? legsHit(legs, fin) : null; if (hit == null || base == null) return; const cost = countCombos(legs) * base; if (!cost) return; out.push({ id, hit, cost, ret: pay && pay.fin ? ticketReturn(pay.ex, PP_KEY[k], legs, base) : null }); };
  if (c.ex) add('ex', 'ex', c.ex.legs, c.ex.base); else if (o.length >= 3) add('exPass', 'ex', [o.slice(0, 1), o.slice(1, 3)], c.base.ex);
  if (c.tri) add('tri', 'tri', c.tri.legs, c.tri.base); else if (o.length >= 4) add('triPass', 'tri', [o.slice(0, 1), o.slice(1, 4), o.slice(1, 4)], c.base.tri);
  if (c.sf) add('sf', 'sf', c.sf.legs, c.sf.base);
  // the lead from the same review, tracked without betting it: our pick over a good-value horse ranked 2nd to 5th
  const g = o.slice(1, 5).filter((p) => ((snap.value || {}).good || []).includes(p)); if (c.stars >= 4 && g.length && snap.vv === 2) add('val', 'ex', [o.slice(0, 1), g], c.base.ex);
  return out;
}
function gradeRace(snap, fin, played = null, pay = null) {
  const o = snap.order;
  // v61: a win bet on one half of a coupled entry (1 / 1A) cashes when either wins, so the bet counts as a win;
  // `exact` records whether the horse we actually named came first, so the Record can tell the two apart.
  const exact = fin[0] === o[0], win = betNum(fin[0]) === betNum(o[0]);
  const row = { conf: snap.conf, under: snap.under, win, exact, entry_win: win && !exact, itm: fin.slice(0, 3).some((p) => betNum(p) === betNum(o[0])) };
  row.called = {};   // the ticket the program called that night, for "Only bets I played"
  const tix = {};
  for (const k of ['exacta', 'trifecta', 'superfecta']) {
    const pl = k === 'superfecta' && snap.call ? (snap.call.sf ? { type: 'KEY', legs: snap.call.sf.legs, combos: countCombos(snap.call.sf.legs), cost: snap.call.sf.cost } : { type: 'PASS' }) : snap.plays[k];
    const hit = pl.type === 'PASS' || pl.type === 'N/A' ? null : pl.legs ? legsHit(pl.legs, fin) : oldPlayHit(k, pl, o, fin);
    row.called[k] = { hit, cost: hit == null ? 0 : pl.cost, ret: null };
    tix[k] = k === 'superfecta' ? pl : recordTicket(snap, k);
    row[k] = k === 'superfecta' ? hit : tix[k] ? legsHit(tix[k].legs, fin) : null;
    row[k + '_cost'] = row[k] == null ? 0 : tix[k].cost;
  }
  row.pl = { exacta: !!(played && played.exacta), trifecta: !!(played && played.trifecta), superfecta: !!(played && played.superfecta) };
  // v35 (Marshall, Nov 29): longshot straight tickets removed site-wide — row.lsT/ls/ls_cost dropped along
  // with them. Snapshots saved before this change may still carry a `longshots` array; it's simply never
  // read now, so old Record data stays intact but no longer contributes anything to the summary.
  row.pp = snap.call ? playPass(snap, fin, pay) : null;
  const uf = snapUnder(snap), v = uf || { good: [], bad: [] };
  row.good = v.good.length; row.good_w = v.good.filter((p) => p === fin[0]).length; row.good_itm = v.good.filter((p) => fin.slice(0, 3).includes(p)).length;
  row.bad = v.bad.length; row.bad_w = v.bad.filter((p) => p === fin[0]).length; row.bad_itm = v.bad.filter((p) => fin.slice(0, 3).includes(p)).length;
  const exp = (ps) => ps.reduce((a, p) => a + (uf.mt3.get(p) || 0), 0);   // top 3 finishes his odds alone would give
  row.good_mlexp = exp(v.good); row.bad_mlexp = exp(v.bad);
  row.top = snap.top || null;
  row.shown = shownTop(snap);
  // v87: for the Record's "Where we do well" table. Favorite = shortest morning line, ties share it; only snapshots
  // from v78 on (Dec 23) kept every horse's morning line.
  // the oldest snapshots carry no meta: the card supplies the track, and the trotters' own form multiplier the gait
  const b0 = (((snap.feat || [])[0] || [])[1] || {}).b;
  row.track = (snap.meta || {}).track || null; row.gait = (snap.meta || {}).gait || (b0 && b0.form != null ? 'TROT' : b0 && b0.close != null ? 'PACE' : '');
  const mls = (snap.ml || []).filter((x) => x[1] != null);
  if (mls.length > 1) {
    const lo = Math.min(...mls.map((x) => x[1])), fv = mls.filter((x) => x[1] === lo).map((x) => betNum(x[0]));
    row.agree = fv.includes(betNum(o[0])); row.favWon = fv.includes(betNum(fin[0]));
  }
  row.cal = ((snap.wpc || snap.wp) || []).map(([pg, pr]) => [pr, pg === fin[0]]);
  // v104: did our top 3 chances come true? Needs the first three finishers
  if (fin.slice(0, 3).filter(Boolean).length === 3) row.cal3 = snapTop3(snap).filter((x) => x[1] != null).map(([pg, pr]) => [pr, fin.slice(0, 3).includes(pg)]);
  row.gv = v.good.map((p) => ({ ml: ((snap.ml || []).find((x) => x[0] === p) || [])[1] ?? null, w: p === fin[0], itm: fin.slice(0, 3).includes(p) }));
  // v60: what the bets returned, when the race's payouts were imported (OTB paste). Returns are per our own
  // base; a win bet is $2. Null = payouts not known for that bet.
  if (pay && pay.fin) {
    row.paid = true;
    const wp = winPrice(pay, o[0]);
    row.win_ret = betNum(fin[0]) === betNum(o[0]) ? (winPrice(pay, fin[0]) ?? wp) : 0;   // v61: coupled entry pays as one interest
    // null when the results page listed no payout for that bet, hit or miss — a pool that wasn't offered can't lose
    const back = (k, t, hit) => (hit == null ? null : ticketReturn(pay.ex, k, t.legs, t.combos ? t.cost / t.combos : null));
    for (const k of ['exacta', 'trifecta', 'superfecta']) {
      row[k + '_ret'] = back(k, tix[k], row[k]);
      row.called[k].ret = back(k, k === 'superfecta' ? tix[k] : snap.plays[k], row.called[k].hit);
    }
    row.good_ret = v.good.reduce((a, p) => a + (p === fin[0] ? (winPrice(pay, p) || 0) : 0), 0);
    row.good_cost = v.good.length * 2;
  }
  return row;
}
// v87: how our top pick did, in plain words. The old "no play" / "win (no play)" wording belonged to the win bets the
// program no longer suggests.
function pickResultHtml(snap, fin) {
  const top = snap.order[0], at = fin.indexOf(top);
  if (at === 0) return '<span class="ok">won</span>';
  if (betNum(fin[0]) === betNum(top)) return '<span class="ok">won as the entry</span>';
  return at > 0 ? `<span class="muted">${ORD[at]}</span>` : '<span class="no">out</span>';
}
const GRADED = new WeakMap();   // v117: a saved card's grades, until it is saved again. The open card is always graded fresh
function gradedRows(st) {
  if (st !== S.st && GRADED.has(st)) return GRADED.get(st);
  const rows = gradeAll(st); if (st !== S.st) GRADED.set(st, rows);
  return rows;
}
function gradeAll(st) {
  const rows = [];
  for (const [rn, fin] of Object.entries(st.results || {})) {
    const f = (fin || []).filter((x) => x);
    if (f.length >= 1 && st.snaps && st.snaps[rn]) rows.push({ race: +rn, ...gradeRace(st.snaps[rn], f, (st.played || {})[rn], (st.payouts || {})[rn]) });
  }
  return rows.sort((a, b) => a.race - b.race);
}
function allStates() {
  return LS.keys(STATE_PREFIX).map((k) => [k.slice(STATE_PREFIX.length), MEM.get(k)]).filter(([, st]) => st);
}

// ---------------- best / worst highlights ----------------
const HL = {
  life: [(m) => m.life_mark_adj, -1], yr: [(m) => m.yr_mark_adj, -1], avg: [(m) => m.avg_mark, -1],
  open: [(m) => m.open_q, -1], close: [(m) => m.close_q, -1], late: [(m) => m.late_gain, 1], fin: [(m) => m.avg_fin3, -1],
  // v31 (Marshall), fixed same version: colored by fresh_disp, the 7–21-day sweet-spot score computed from
  // days_real (days since the last REAL start) — not raw days, and NOT fresh_val (that one is based on
  // days_any, which counts a recent qualifier as freshness and was wrongly banding long-real-layoff horses
  // green if they'd qualified recently). The displayed text is still the raw real-start day count.
  fresh: [(m) => m.fresh_disp, 1],
  lw: [(m) => (m.life_starts >= 5 ? m.life_win : null), 1], lt: [(m) => (m.life_starts >= 5 ? m.life_top3 : null), 1],
  yw: [(m) => (m.yr_starts >= 3 ? m.yr_win : null), 1], yt: [(m) => (m.yr_starts >= 3 ? m.yr_top3 : null), 1],
  cls: [(m) => m.cr_avg3, 1],
  // v31 (Marshall): same 15+ start reliability bar the existing "Strong/Weak barn" pro/con already uses — a trainer
  // with too few recorded starts (and a known count) doesn't get colored at all, rather than banding an unreliable %.
  trn: [(m, h) => ((h.trn_st == null || h.trn_st >= 15) ? h.trn_w : null), 1],
  tmp: [(m, h) => h.tm?.power, 1], tms: [(m, h) => h.tm?.speed, 1], tmc: [(m, h) => h.tm?.pace, 1], tmk: [(m, h) => h.tm?.class, 1],
};
function highlights(r) {
  const out = {};
  const act = (r.active || []).filter((h) => h.m);
  for (const [key, [f, dir]] of Object.entries(HL)) {
    const vals = act.map((h) => [h.pgm, f(h.m, h)]).filter(([, v]) => v != null && isFinite(v)).map(([p, v]) => [p, Math.round(v * 100) / 100]);
    if (vals.length < 3) continue;
    const nums = vals.map(([, v]) => v);
    if (Math.max(...nums) === Math.min(...nums)) continue;
    // Marshall (Nov 17, v24): best = bright green, 2nd-3rd = yellow, 4th-6th = neutral, 7th+ = red. Ties share a band.
    const m = new Map();
    for (const [p, v] of vals) {
      const ahead = nums.filter((x) => (dir > 0 ? x > v : x < v)).length;
      m.set(p, ahead === 0 ? 'best' : ahead <= 2 ? 'mid' : ahead <= 5 ? '' : 'worst');
    }
    out[key] = m;
  }
  return out;
}
const hlClass = (hl, key, pgm) => (!hl || !hl[key] ? '' : hl[key].get(pgm) || '');
const hv = (cls, html) => (cls ? `<span class="hv ${cls}">${html}</span>` : html);

// ---------------- render: card ----------------
// v86 (Marshall, Dec 28): mark the races where our top pick is not the morning-line favorite. Over the 238 races from
// Dec 19 to 27 with a known morning line those picks won 20%, against 44% when we agreed with the favorite.
// v101: still so over 317 races to Dec 29 (19 of 97, against 99 of 220). Also shown on the YouTube bets panel.
// Information only: it reads the finished ranking and changes nothing in it. Morning line, not live odds, because that
// is what the finding was measured on; a tie for favorite, or the favorite's coupled mate, counts as agreeing.
function mlFavorites(r) {
  const hs = (r.ranked || []).filter((h) => h.ml_dec != null);
  if (hs.length < 2) return [];
  const lo = Math.min(...hs.map((h) => h.ml_dec));
  return hs.filter((h) => h.ml_dec === lo);
}
function offFavHtml(r, short = false) {
  const fav = mlFavorites(r), top = (r.ranked || [])[0];
  if (!fav.length || !top || top.ml_dec == null || fav.some((h) => betNum(h.pgm) === betNum(top.pgm))) return '';
  const who = fav.map((h) => `#${PL(h.pgm)}`).join(' & ');
  const tip = `Our top pick is not the morning-line favorite (${who}, ${fav[0].ml})`;
  return `<span class="offfav" title="${esc(tip)}">${short ? 'not the favorite' : `Not the ML favorite · ${who} is ${esc(fav[0].ml)}`}</span>`;
}
// v87 (Marshall, Dec 28): green is kept for the big gaps — our line 4-1 or shorter and the morning line at least three
// times longer (ML 20-1 where we make him 7-2). On 1,075 flagged horses those 117 won 16% against 9% on their morning
// line; every other flag won 7%, so the rest are plain grey information.
// v102 (Marshall, Dec 30): value is about using a horse underneath or in a box, so the tags compare top 3 chances and say so.
const bigValue = (h) => !!(h && h.value_big);
const t3pct = (h) => (h && h.top3 != null ? Math.round(h.top3 * 100) : null), t3odds = (h) => (h && h.ml_t3 != null ? Math.round(h.ml_t3 * 100) : null);
const underTip = (h) => `${t3pct(h)}% to finish in the top 3. His odds alone say ${t3odds(h)}%. ${h.value === 'good' ? 'Worth using in a box or under a key.' : 'Weaker than his price in a box or under a key.'}`;
const underWord = (h) => (h.value === 'good' ? (h.value_big ? 'Big value under' : 'Good value under') : 'Poor value under');
const valuePill = (r, p) => { const h = horseOf(r, p); return `<span class="pill ${h.value === 'bad' ? 'badv' : bigValue(h) ? 'value' : 'valn'}" title="${esc(underTip(h))}">${underWord(h)} #${PL(p)} · ${t3pct(h)}% top 3</span>`; };
const valueOrder = (r) => [...r.value.good].sort((a, b) => bigValue(horseOf(r, b)) - bigValue(horseOf(r, a)));
// ---- Play or Pass (v114) ----
const PP_NAME = { ex: 'Exacta key', tri: 'Trifecta key', sf: 'Superfecta key' }, ppText = (t) => `#${PL(t.legs[0][0])} over ${t.legs[1].map((p) => `#${PL(p)}`).join(', ')}`;
const ppPill = (r) => { const c = r.call; if (!c) return ''; return c.play ? `<span class="pill ppl">Play ${[c.ex ? 'exacta' : '', c.tri ? 'trifecta' : ''].filter(Boolean).join(' + ')}</span>` : `<span class="pill ppx" title="${esc(c.why)}">Pass${c.sf ? ', superfecta shot' : ''}</span>`; };
const ppSettle = (r, k) => settleChip(r.number, k, r.call[k]);
const YT_OF = { ex: 'exacta', tri: 'trifecta', sf: 'superfecta' };
function playPassHtml(r) {
  const c = r.call; if (!c) return '';
  const mark = (k) => { const m = quickBet(r, YT_OF[k], ytOrder(r), ytName(r), stUnit(S.st)); if (!m || finOf(r.number).length) return ''; return ytList(S.st, r.number).some((x) => sameBet(x, m)) ? '<span class="note">On your YT Picks</span>' : `<button type="button" class="btn small" data-act="pp-yt" data-k="${k}" data-n="${r.number}">Add to YT Picks</button>`; };
  const line = (k) => (c[k] ? `<div class="pp-l"><b>${PP_NAME[k]}</b><span>${ppText(c[k])}</span><span class="muted">${dollars(c[k].cost)}</span>${ppSettle(r, k)}${mark(k)}</div>` : '');
  return `<section class="panel ppass ${c.play ? 'play' : 'pass'}" aria-label="Play or pass"><div class="pp-t">${c.play ? 'Play' : 'Pass'}</div><div class="pp-b">${c.play ? line('ex') + line('tri') : `<div>${esc(c.why)}</div>`}${c.sf ? `${line('sf')}<div class="note">The card's one superfecta, for a small shot. These rarely hit.</div>` : ''}</div></section>`;
}
function tonightPlaysHtml() {
  const rs = S.card.races.filter((r) => r.call && (r.call.play || r.call.sf)); if (!S.card.races.some((r) => r.call)) return '';
  const cell = (r, k) => (r.call[k] ? `${ppText(r.call[k])} <span class="muted">${dollars(r.call[k].cost)}</span>${ppSettle(r, k)}` : '');
  const pl = rs.filter((r) => r.call.play), sf = rs.find((r) => r.call.sf), sum = (k) => rs.reduce((a, r) => a + (r.call[k] ? r.call[k].cost : 0), 0), pass = S.card.races.filter((r) => r.call && !r.call.play).map((r) => r.number);
  return `<section class="panel plays tplays" aria-label="Tonight's plays"><div class="sum-head"><h2>Tonight's Plays</h2><span class="note">${pl.length ? `${dollars(sum('ex') + sum('tri'))} for all of them${sf ? `, plus ${dollars(sum('sf'))} for the superfecta` : ''}` : ''}</span></div>
    ${pl.length ? `<div class="htable-wrap"><table class="rec pptab"><thead><tr><th>Race</th><th>Our pick</th><th>Exacta key</th><th>Trifecta key</th></tr></thead><tbody>${pl.map((r) => { const h = r.ranked[0]; return `<tr class="${finOf(r.number).length ? 'run' : ''}"><td><a href="#/race/${r.number}"><b>R${r.number}</b></a></td><td>#${PL(h.pgm)} ${esc(tc(h.name))} <span class="stars">${stars(r.confidence)}</span></td><td>${cell(r, 'ex')}</td><td>${cell(r, 'tri')}</td></tr>`; }).join('')}</tbody></table></div>` : '<p>No race is strong enough for an exacta or trifecta tonight.</p>'}
    ${sf ? `<p class="pp-sf"><b>Superfecta shot:</b> <a href="#/race/${sf.number}">R${sf.number}</a> ${cell(sf, 'sf')}</p>` : ''}${pass.length ? `<p class="note">Pass: ${pass.map((n) => `R${n}`).join(', ')}</p>` : ''}</section>`;
}
function racePlaysHtml(r) {
  const t = r.trifecta;
  // v77: the ticket chips are a suggested bet, so they go with the rest of them under PICKS_ONLY. The value
  // flags stay — Marshall keeps those as information about where our line and the market disagree.
  const bits = PICKS_ONLY ? [] : [`<span class="pill ${kind(t)}">TRI ${t.type === 'N/A' ? 'n/a' : esc(t.type.toLowerCase() + ' ' + t.text)}${t.conf ? ` · ${t.conf}/5` : ''}</span>`];
  if (!PICKS_ONLY && r.exacta.conf) bits.push(`<span class="pill ${kind(t)}">EX ${esc(r.exacta.type.toLowerCase() + ' ' + r.exacta.text)} · ${r.exacta.conf}/5</span>`);
  for (const p of valueOrder(r).slice(0, 2)) bits.push(valuePill(r, p));
  for (const p of r.value.bad.slice(0, 1)) bits.push(valuePill(r, p));
  return ppPill(r) + bits.join('');
}

// v61 (Marshall, Dec 19): the three richest races on the card get a highlighted card (ties at 3rd included)
function topPurseRaces(card) {
  const rs = card.races.filter((r) => r.ranked && r.ranked.length && r.purse > 0).sort((a, b) => b.purse - a.purse);
  const out = new Map();
  if (rs.length < 4) return out;   // with 3 or fewer races there's nothing to single out
  const cut = rs[Math.min(2, rs.length - 1)].purse, top = rs[0].purse;
  for (const r of rs) if (r.purse >= cut) out.set(r.number, r.purse >= top ? 1 : 2);   // 1 = richest (ties share it)
  return out;
}
// ---------------- YouTube bets ----------------
// v91 (Marshall, Dec 29): a tick box on every race tile marks our own picks in one tap. v93: the race page marks any
// horses he likes, any number of bets, and the YT Picks tab gathers every bet for that race date across the tracks.
// A bet keeps the horses it was marked with; a later change in our picks doesn't move it (his call).
const ytOrder = (r) => (hasResult(r.number) && S.st.snaps[r.number] ? S.st.snaps[r.number].order : r.ranked.map((h) => h.pgm));
const ytName = (r) => (p) => { const h = r.horses.find((x) => x.pgm === p); return h ? tc(h.name) : ''; };
// change a card's saved bets, whether or not it's the one that is open
function ytEdit(key, fn) {
  if (key === S.key) { fn(S.st); saveState(); return; }
  const st = LS.get(stateKey(key), null); if (!st) return;
  fn(st); LS.set(stateKey(key), st);
}
function ytPut(st, n, list) { st.yt = st.yt || {}; if (list.length) st.yt[n] = list; else delete st.yt[n]; }
function ytAdd(r, m) {
  if (hasResult(r.number)) m.late = true;
  const b = m.shape !== 'one' && !m.printed && (S.st.ytSize || {})[m.kind]; if (b && !m.sized) { m.base = b; m.sized = true; }   // the size he last set at this track
  m = ytBack(S.st, m);
  ytPut(S.st, r.number, [...ytList(S.st, r.number), m]); saveState();
}
// v95: a bet that was already exported keeps its ID. Taking it off lists it as removed; marking it again brings it back
function ytDrop(st, n, m) { if (m.c) st.ytGone = [...(st.ytGone || []), { ...m, n: m.races ? undefined : n, gone: Date.now() }]; }
function ytBack(st, m) {
  const g = (st.ytGone || []).find((x) => sameBet(x, m)); if (!g) return m;
  st.ytGone = st.ytGone.filter((x) => x !== g);
  return { ...m, c: g.c, ...(g.fid ? { fid: g.fid } : {}), ...(g.lock ? { lock: g.lock } : {}), ...(g.out ? { out: g.out } : {}), note: m.note || g.note };
}
const ytUnit = () => unitFor(S.prefs.ytBank), stUnit = (st) => st.ytUnit || ytUnit();
// Run on the open card when the marked bets are exported. Bets get their IDs, and a picks export (nothing run yet) locks
// each bet whose race hasn't gone off, so anything changed after that shows in both files.
// v100: what this card's IDs start with, saved at its first export. A letter is added in the rare case that another card
// already used it, such as last week's card after a wrong date was corrected
function ytMint(key, st) {
  if (!st.ytBase) {
    const [track, date] = key.split('|'), b = idBase(track, date), taken = new Set(allStates().filter(([k]) => k !== key).map(([, s]) => s.ytBase).filter(Boolean));
    st.ytBase = b; for (let i = 66; taken.has(st.ytBase) && i < 91; i++) st.ytBase = b + String.fromCharCode(i);
  }
  return st.ytBase;
}
function ytSeal() {
  const st = S.st, now = Date.now(), pre = !Object.values(st.results || {}).some((f) => (f || []).some(Boolean)); let any = false;
  mintIds(st, ytMint(S.key, st));
  const pod = podOf(st); if (pod) st.ytPod = pod.id;
  const lock = (n) => (m) => { const r = raceOf(n(m)); if (!pre || !r) return m; if (pastPost(r, now)) return m.lock || m.out ? m : { ...m, out: now }; any = true; return { ...m, lock: { at: now, base: m.base, first: m.lock && m.lock.base === m.base ? calledAt(m) : now } }; };   // first: when this bet, at this size, first went out
  for (const n of Object.keys(st.yt || {})) st.yt[n] = ytList(st, n).map(lock(() => +n));
  if (st.ytm) st.ytm = st.ytm.map(lock((m) => m.races[0]));
  if (any) st.ytLockAt = now;
  if (!st.ytUnit) st.ytUnit = ytUnit();   // fixed at the first export, so a new bankroll never restates a day already sent out
  S._ytFree = new Set(); saveState();
}
const ytHeld = (m) => !!m.lock && !(S._ytFree && S._ytFree.has(m.id));
const ytSizes = (cur, m) => [...new Set([...(m && isAcross(m) ? [2, 4, 6, 8, 10] : [0.1, 0.2, 0.5, 1, 2]), cur])].sort((a, b) => a - b).map((v) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${m && isAcross(m) ? `$${v} each` : baseLabel(v)}</option>`).join('');
const ytDayCount = () => dayCards().reduce((a, [k]) => a + ytCount(k === S.key ? S.st : LS.peek(stateKey(k), {})), 0);
const ytBarSync = () => { const b = $('[data-ytday] .n'); if (b) { const n = ytDayCount(); b.textContent = n || ''; b.hidden = !n; } };

// the menu on a race tile
function ytCtl(r) {
  const n = r.number, list = ytList(S.st, n), seen = new Set();
  const rows = YT_QUICK.map(([k, l]) => {
    const now = quickBet(r, k, ytOrder(r), ytName(r), stUnit(S.st)), m = list.find((x) => x.quick && x.kind === k) || (now && list.find((x) => sameBet(x, now))), x = m || now;
    if (m) seen.add(m.id);
    if (!x) return `<div class="yt-row off"><span class="yt-box"></span><span><b>${l}</b><small>${isAcross({ kind: k }) || trackBase(r, k) ? 'Too few horses' : 'Not offered in this race'}</small></span></div>`;
    const moved = m && now && !sameBet(m, now);
    return `<div class="yt-row"><label><input type="checkbox" data-yt="${n}|${k}" ${m ? 'checked' : ''} ${m && ytHeld(m) ? 'disabled' : ''}><span><b>${l}</b><small>${esc(betText(x))}${isAcross(x) ? ` · $${x.base || 2} win, place, show` : ''} · ${dollars(betCost(x))} · ${uText(units(betCost(x), stUnit(S.st)))}</small>${m && ytHeld(m) ? '<small>Locked by your picks export. Unlock it on the race page.</small>' : ''}${moved ? `<small class="yt-moved">Our picks are now ${esc(betText(now))}.${ytHeld(m) ? '' : ' Untick and tick again to switch.'}</small>` : ''}</span></label>
      ${m && !ytHeld(m) ? `<select data-ytsize="${esc(m.id)}" data-ytn="${n}" aria-label="${l} bet size">${ytSizes(m.base || 2, m)}</select>` : ''}</div>${!isAcross({ kind: k }) && m && !m.printed && !m.sized ? '<div class="yt-hint">The program doesn\'t print this minimum. Set the size if it isn\'t $1.</div>' : ''}`;
  }).join('');
  const own = list.filter((m) => !seen.has(m.id)), names = [...new Set(list.map(betName))];
  return `<details class="yt ${list.length ? 'on' : ''}" data-ytmenu="${n}" ${S._ytOpen === n ? 'open' : ''}><summary><span class="yt-box">${list.length ? '✓' : ''}</span> <span>${!list.length ? 'YouTube bet' : list.length > 2 ? `${list.length} YouTube bets` : names.join(' + ')}</span> <span class="yt-ar">▾</span></summary>
    <div class="yt-menu"><div class="yt-mh">Our picks</div>${rows}${own.length ? `<div class="yt-mh">Your bets</div>${own.map((m) => `<div class="yt-own"><b>${esc(betName(m))}</b> ${esc(betText(m))}</div>`).join('')}` : ''}<a class="yt-go" href="#/race/${n}">Choose your own horses</a></div></details>`;
}
function ytRedraw(n) {
  const el = $(`[data-ytmenu="${n}"]`), r = raceOf(n); ytBarSync(); if (!el || !r) return;
  const t = document.createElement('div'); t.innerHTML = ytCtl(r); el.replaceWith(t.firstElementChild);
}
function ytMark(n, kind, on) {
  const r = raceOf(n), now = quickBet(r, kind, ytOrder(r), ytName(r), stUnit(S.st)), list = ytList(S.st, n), m = list.find((x) => x.quick && x.kind === kind) || (now && list.find((x) => sameBet(x, now)));
  if (on && now && !m) ytAdd(r, { ...now, quick: true });
  if (!on && m && !ytHeld(m)) { ytDrop(S.st, n, m); ytPut(S.st, n, list.filter((x) => x.id !== m.id)); saveState(); }
  S._ytOpen = n; ytRedraw(n);
}

// one marked bet, on the race page and on the YT Picks tab. b comes graded from gradeTrack()
function ytBetHtml(b, r, tab = false) {
  const held = ytHeld(b.m), nBest = b.m.kind === 'best' ? allBetsOf('best') : 0;
  const m = b.m, id = esc(m.id), scr = b.status === 'noresult' && b.notes.some((x) => /scratched/.test(x));
  const res = b.status === 'noresult' ? (m.races && b.hit ? `<b class="gv">Alive</b> · ${b.hit} of ${m.legs.length}` : '')
    : counted(b) ? `${b.back > 0 ? '<span class="ok">Cashed</span>' : '<span class="no">Lost</span>'} · ${b.back > 0 ? `${dollars(b.back)} back, ` : ''}net <b class="${b.back >= b.cost ? 'ok' : 'no'}">${b.back >= b.cost ? '+' : '−'}${dollars(Math.abs(b.back - b.cost))}</b> <span class="muted">(${b.back > 0 ? `${uText(units(b.back, b.unit))} back, ` : ''}net ${b.back >= b.cost ? '+' : ''}${uText(units(b.back - b.cost, b.unit))})</span>`
      : `<span class="muted">Not counted: ${YT_WHY[b.status]}</span>`;
  return `<div class="ytb" data-ytb="${id}"><div class="ytb-l"><b class="ytb-t">${m.races ? `${esc(m.name)} R${betWhere(m)}` : esc(betName(m))}</b>${b.pod ? '<span class="pod">Pick of the Day</span>' : nBest > 1 ? `<button class="podb" data-ytpod="${id}">Make Pick of the Day</button>` : ''}<span class="ytb-h">${esc(betText(m, !m.races))}${isAcross(m) ? ` <span class="muted">$${m.base || 2} win, place and show</span>` : ''}</span>
      <span class="ytb-c">${m.shape === 'one' && !isAcross(m) ? '' : held ? (isAcross(m) ? '' : `<span class="muted">${baseLabel(m.base)}</span>`) : `<select data-ytsize="${id}" data-ytn="${m.races ? 'm' : b.n}" aria-label="Bet size">${ytSizes(m.base || 2, m)}</select>`}<b>${dollars(betCost(m))}</b><span class="muted ytu">${uText(units(betCost(m), b.unit))}</span>${held ? `<button class="ytb-k" data-ytfree="${id}" title="This bet is in your picks export. Unlock it to change or remove it.">Locked · Unlock</button>` : ''}<button class="ytb-x" ${held ? 'hidden' : ''} data-ytdel="${id}" data-ytn="${m.races ? 'm' : b.n}" aria-label="Remove this bet" title="Remove this bet">✕</button></span></div>
    ${res || b.notes.length ? `<div class="ytb-r">${res}${b.notes.length ? `<span class="${scr ? 'no' : 'muted'}">${res ? ' · ' : ''}${esc(b.notes.join('; '))}${scr && b.dead ? '. This bet is off. It stays out of the video and is refunded when the results go in.' : ''}</span>` : ''}</div>` : ''}
    ${b.changed ? `<div class="ytb-r"><span class="ytb-w">${esc(b.changed[0].toUpperCase() + b.changed.slice(1))}</span></div>` : ''}
    <input class="ytb-n" type="text" maxlength="400" data-ytnote="${id}" data-ytn="${m.races ? 'm' : b.n}" value="${esc(m.note || '')}" placeholder="Add a note" aria-label="Your note">${tab && m.races ? ytLegsHtml(m) : ''}</div>`;
}
const allBetsOf = (kind) => Object.keys(S.st.yt || {}).reduce((a, n) => a + ytList(S.st, n).filter((m) => m.kind === kind).length, 0);
// v95: the horses in a double or Pick ticket, closed until asked for. Pros and cons only for a leg with one horse
function ytLegsHtml(m) {
  const on = S._ytLegs && S._ytLegs.has(m.id);
  return `<button class="ytlegs" data-ytlegs="${esc(m.id)}" aria-expanded="${!!on}">${on ? 'Hide horses' : 'Show horses'}</button>${on ? ytTable(m.legs.flatMap((l) => (raceOf(l.n) ? ytHorseRows(raceOf(l.n), [legBet(m, l)]) : [])), true) : ''}`;
}
const legBet = (m, l) => ({ leg: `${l.sel.length === 1 ? 'Single' : 'Used'} in ${m.name} R${betWhere(m)}`, o: l.sel });
const ytGrade = () => gradeTrack({ unit: stUnit(S.st), track: S.card.track, date: S.card.date, st: S.st, card: S.card, tidy: tc });

// the panel on a race page. Horses start blank, and nothing is saved until the bet is complete and added
const ytDraft = (n) => (S._ytd && S._ytd.key === S.key && S._ytd.n === n ? S._ytd : null);
const draftHorses = (d) => (d.shape === 'spot' ? d.sp : d.shape === 'key' ? (d.top == null ? [] : [d.top, ...d.o.filter((p) => p !== d.top)]) : d.o);
function ytPanelHtml(r) {
  const n = r.number, d = ytDraft(n), bets = ytGrade().bets.filter((b) => !b.m.races && b.n === n);
  const kinds = [['best', 'Best bet'], ['atb', 'Across the board'], ['win', 'Win'], ['place', 'Place'], ['show', 'Show'], ['exacta', 'Exacta'], ['trifecta', 'Trifecta'], ['superfecta', 'Superfecta'], ...(trackBase(r, 'high5') ? [['high5', 'Super High Five']] : [])];   // v95: only where the race offers it
  const btns = kinds.map(([k, l]) => { const off = betNeeds(k) > 1 && !trackBase(r, k); return `<button data-ytkind="${k}" class="${d && d.kind === k ? 'on' : ''}" ${off ? 'disabled title="Not offered in this race"' : ''}>${l}</button>`; }).join('');
  let form = '';
  if (d) {
    const scr = new Set(S.st.scratches[n] || []), hs = interests((r.betRanked || r.ranked).map((h) => h.pgm)).filter((p) => !scr.has(p)).sort((a, b) => pgmOrd(a) - pgmOrd(b)).map((p) => horseOf(r, p)).filter(Boolean);
    const chip = (h, slot, on) => `<button class="chip ${on ? 'on' : ''}" data-ythorse="${slot}|${h.pgm}" aria-pressed="${on}">#${PL(h.pgm)} <small>${esc(tc(h.name))}${h.ml ? ` · ${esc(h.ml)}` : ''}</small></button>`;
    const row = (lbl, slot, on, skip) => `<div class="ytf-row"><span class="ytf-lbl">${lbl}</span><div class="chips">${hs.filter((h) => h.pgm !== skip).map((h) => chip(h, slot, on(h.pgm))).join('')}</div></div>`;
    const m = makeBet(r, d.kind, d.shape, draftHorses(d), ytName(r), stUnit(S.st)), need = betNeeds(d.kind), sized = d.base ?? ((m && !m.printed && (S.st.ytSize || {})[d.kind]) || (m && m.base));
    if (m && (d.shape !== 'one' || (isAcross(m) && d.base != null))) m.base = sized;
    const dup = m && ytList(S.st, n).some((x) => sameBet(x, m)), left = d.shape === 'spot' ? 0 : need - draftHorses(d).length;
    const ask = d.shape === 'one' ? 'Tap a horse.' : d.shape === 'spot' ? 'Tap the horses for every spot.' : d.shape === 'box' ? `Tap ${left} more horse${left === 1 ? '' : 's'}.` : d.top == null ? 'Tap the horse you want on top.' : `Tap ${left} more to go underneath.`;
    form = `<div class="ytf">${need > 1 ? `<div class="seg" role="group" aria-label="Key, box or by spot"><button data-ytshape="key" class="${d.shape === 'key' ? 'on' : ''}">Key</button><button data-ytshape="box" class="${d.shape === 'box' ? 'on' : ''}">Box</button><button data-ytshape="spot" class="${d.shape === 'spot' ? 'on' : ''}">By spot</button></div>` : ''}
      ${d.shape === 'spot' ? d.sp.map((l, i) => row(['1st', '2nd', '3rd', '4th', '5th'][i], `s${i}`, (p) => l.includes(p))).join('') : d.shape === 'key' ? row('On top', 'top', (p) => d.top === p) + row('Underneath', 'o', (p) => d.o.includes(p), d.top) : row(d.shape === 'box' ? 'Horses' : 'Horse', 'o', (p) => d.o.includes(p))}
      <div class="ytf-go">${m ? `<span><b>${esc(betText(m))}</b> · ${d.shape === 'one' && !isAcross(m) ? '' : `<select data-ytdsize aria-label="Bet size">${ytSizes(m.base, m)}</select> · `}<b>${dollars(betCost(m))}</b> <span class="muted">${uText(units(betCost(m), stUnit(S.st)))}</span></span>` : `<span class="muted">${ask}</span>`}
        <button class="btn small primary" data-act="yt-add" ${m && !dup ? '' : 'disabled'}>Add bet</button><button class="btn small" data-act="yt-cancel">Cancel</button>${dup ? '<span class="muted">You already have this bet.</span>' : ''}</div>
      ${m && d.shape !== 'one' && !m.printed && d.base == null && !(S.st.ytSize || {})[d.kind] ? '<div class="note">The program doesn\'t print this minimum. Set the size if it isn\'t $1.</div>' : ''}</div>`;
  }
  return `<div class="panel ytp" id="ytPanel" data-sec="yt" data-ytkey="${esc(S.key)}"><div class="ytp-h"><h3>YouTube bets</h3>${offFavHtml(r)}<div class="ytp-k">${btns}</div>${ytDayCount() ? '<a class="ytp-all" href="#/yt">See all YT Picks</a>' : ''}</div>${form}${bets.map((b) => ytBetHtml(b, r)).join('')}</div>`;
}
function ytPanelDraw() {
  const el = $('#ytPanel'), m = (location.hash || '').match(/race\/(\d+)/), r = m && raceOf(+m[1]); if (!el || !r) return;
  const t = document.createElement('div'); t.innerHTML = ytPanelHtml(r); el.replaceWith(t.firstElementChild); ytBarSync();
}
function ytDraftClick(t) {
  const n = +((location.hash || '').match(/race\/(\d+)/) || [])[1]; let d = ytDraft(n);
  if (t.dataset.ytkind) { const k = t.dataset.ytkind; S._ytd = d && d.kind === k ? null : { key: S.key, n, kind: k, shape: betNeeds(k) > 1 ? 'key' : 'one', top: null, o: [], base: null }; }
  else if (!d) return;
  else if (t.dataset.ytshape === 'spot') { if (d.shape !== 'spot') { const o = draftHorses(d), k = betNeeds(d.kind); d.sp = Array.from({ length: k }, (_, i) => (d.shape === 'key' ? (d.top == null ? [...d.o] : i ? o.slice(1) : [d.top]) : [...o])); d.shape = 'spot'; } }
  else if (t.dataset.ytshape) { if (d.shape === 'spot') { d.o = [...new Set(d.sp.flat())]; d.shape = 'box'; } if (d.shape !== t.dataset.ytshape) { d.o = draftHorses(d).length ? draftHorses(d) : d.o; d.top = null; d.shape = t.dataset.ytshape; if (d.shape === 'key') { d.top = d.o[0] ?? null; d.o = d.o.slice(1); } } }
  else if (t.dataset.ythorse) {
    const [slot, x] = t.dataset.ythorse.split('|'), p = +x;
    if (d.shape === 'spot') { const i = +slot.slice(1); d.sp[i] = d.sp[i].includes(p) ? d.sp[i].filter((q) => q !== p) : [...d.sp[i], p]; }
    else if (slot === 'top') { d.top = d.top === p ? null : p; d.o = d.o.filter((q) => q !== p); }
    else d.o = d.o.includes(p) ? d.o.filter((q) => q !== p) : d.shape === 'one' ? [p] : [...d.o, p];
  }
  ytPanelDraw();
}
function ytAddDraft() {
  const n = +((location.hash || '').match(/race\/(\d+)/) || [])[1], d = ytDraft(n), r = raceOf(n); if (!d || !r) return;
  const m = makeBet(r, d.kind, d.shape, draftHorses(d), ytName(r), stUnit(S.st)); if (!m || ytList(S.st, n).some((x) => sameBet(x, m))) return;
  if (d.base != null) { m.base = d.base; m.sized = true; if (!m.printed && m.shape !== 'one') (S.st.ytSize = S.st.ytSize || {})[d.kind] = d.base; }
  S._ytd = null; ytAdd(r, m); ytPanelDraw();
}
// size, note and remove work on any track's bet: the section it sits in names the card
const ytKeyOf = (el) => (el.closest('[data-ytkey]') || { dataset: { ytkey: S.key } }).dataset.ytkey;
function ytChange(el, id, n, fn) {
  ytEdit(ytKeyOf(el), (st) => {
    const list = n === 'm' ? st.ytm || [] : ytList(st, n), out = list.map((m) => { if (m.id !== id) return m; const y = fn({ ...m }, st); if (!y) ytDrop(st, +n || 0, m); else y.ed = Date.now(); return y; }).filter(Boolean);
    if (n === 'm') st.ytm = out; else ytPut(st, n, out);
  });
}
const ytSetSize = (v) => (m, st) => { m.base = v; m.sized = true; if (!m.printed && m.kind && m.shape !== 'one') (st.ytSize = st.ytSize || {})[m.kind] = v; return m; };
const ytRefresh = () => { if (/^#\/yt/.test(location.hash)) render(); else if ($('#ytPanel')) ytPanelDraw(); };

// ---------------- YT Picks tab ----------------
// place in the field on the numbers the Full Race Grid shows and shades: last-3 quarters, last-5 adjusted mile
function fieldRank(r, h, get) {
  const q = (x) => { const v = x.m && get(x.m); return v == null || !isFinite(v) ? null : Math.round(v * 10) / 10; }, mine = q(h), all = r.ranked.map(q).filter((v) => v != null);
  if (mine == null || !r.ranked.some((x) => x.pgm === h.pgm)) return '';
  const k = 1 + all.filter((v) => v < mine).length, tie = all.filter((v) => v === mine).length > 1;
  return `${tie ? 'T-' : ''}${k}${ORD_SUF(k)} of ${all.length}`;
}
// every horse used in a race's bets: how he's used, his ranks, last three finishes and main pros and cons
function ytHorseRows(r, ms) {
  const role = new Map(), put = (p, x) => { const cur = role.get(p) || []; if (!cur.includes(x)) role.set(p, [...cur, x]); };
  for (const m of ms) m.o.forEach((p, i) => put(p, m.leg ? m.leg : m.shape === 'one' ? betName(m) : m.shape === 'box' ? betName(m) : m.shape === 'spot' ? `${m.spots.map((l, k) => (l.includes(p) ? ['1st', '2nd', '3rd', '4th', '5th'][k] : '')).filter(Boolean).join(' or ')} in ${betName(m).replace(' by spot', '').toLowerCase()}` : i ? `Under in ${betName(m).toLowerCase()}` : betName(m)));
  return [...role].map(([p, roles]) => {
    const h = horseOf(r, p); if (!h) return null;
    const main = ms.some((m) => (m.leg ? m.o.length === 1 && m.o[0] === p : m.o[0] === p) || (m.shape === 'box' && m.o.includes(p)) || (m.shape === 'spot' && m.spots[0].includes(p))), f = ((h.m || {}).fins5 || []).slice(0, 3);
    const live = r.ranked.some((x) => x.pgm === p), F = main ? vidFacts(r, p) : null;
    return { n: r.number, p, name: tc(h.name), role: roles.join(', '), main, ml: h.ml || '', win: live ? `${wpct(h)}%` : 'scratched', top3: live && h.top3 != null ? `${t3pct(h)}%` : '', open: fieldRank(r, h, (m) => m.avg_open3), close: fieldRank(r, h, (m) => m.avg_close3), mile: fieldRank(r, h, (m) => m.avg_mark5),
      last3: f.length ? f.map((x) => x ?? '–').join('-') : '', pros: main ? F.pros.slice(0, 3) : [], cons: main ? F.cons.slice(0, 3) : [] };
  }).filter(Boolean).sort((a, b) => b.main - a.main);
}
// v95: legs of the multi-race tickets count too, so the picks file has every horse he might talk about
const ytDetails = () => S.card.races.flatMap((r) => { const ms = [...ytList(S.st, r.number), ...(S.st.ytm || []).flatMap((m) => m.legs.filter((l) => l.n === r.number).map((l) => legBet(m, l)))]; return ms.length ? ytHorseRows(r, ms) : []; });
const ytTable = (hs, leg = false) => `<div class="yr-tw"><table class="yr-t"><thead><tr>${leg ? '<th>Race</th>' : ''}<th>Horse</th><th>ML</th><th>Win</th><th>Top 3</th><th>Opening ¼</th><th>Closing ¼</th><th>Adj avg mile</th><th>Last 3<span class="s">new → old</span></th><th class="l wide">Pros</th><th class="l wide">Cons</th></tr></thead><tbody>
      ${hs.map((h, i) => `<tr class="${h.main ? '' : 'und'}">${leg ? `<td>${i && hs[i - 1].n === h.n ? '' : h.n}</td>` : ''}<td class="l"><b>#${PL(h.p)}</b> ${esc(h.name)}</td><td>${esc(h.ml) || '—'}</td><td>${h.win}</td><td>${h.top3 || '—'}</td><td>${h.open || '—'}</td><td>${h.close || '—'}</td><td>${h.mile || '—'}</td><td>${h.last3 || '—'}</td>${(() => { const P = h.pros.map((x) => `<div class="pro">+ ${esc(x)}</div>`).join(''), C = h.cons.map((x) => `<div class="con">− ${esc(x)}</div>`).join(''); return `<td class="l wide">${P}</td><td class="l wide">${C}</td></tr>${P || C ? `<tr class="yr-pc"><td colspan="${leg ? 9 : 8}"><div><div>${P}</div><div>${C}</div></div></td></tr>` : ''}`; })()}`).join('')}</tbody></table></div>`;
// v125: a time he can type where the program prints none. "4", "4:05", "4 pm" and "16:05" all work; race 1's is the first post
function readTime(v) {
  const m = String(v || '').trim().match(/^(\d{1,2})(?::?([0-5]\d))?\s*([ap])?\.?m?\.?$/i); if (!m) return null;
  let h = +m[1]; const ap = (m[3] || '').toLowerCase(); if (h > 23 || (!h && !ap)) return null; if (h > 12) h -= 12;
  return `${h}:${m[2] || '00'}${ap === 'a' ? ' AM' : ''}`;
}
const postBox = (n, label) => { const r = raceOf(n), own = (S.st.posts || {})[n]; return r && r.post_time && !own ? `<span class="ypt">${esc(label)} ${esc(r.post_time)}</span>` : `<label class="ypt">${esc(label)} <input type="text" data-ytpost="${n}" value="${esc(own || '')}" placeholder="time" maxlength="8" autocomplete="off"></label>`; };
const fold = (id, open, sum, body, cls = '') => `<details class="panel ytfold ${cls}" data-ytfold="${id}" ${(S._fold && S._fold.has(id) ? S._fold.get(id) : open) ? 'open' : ''}><summary>${sum}</summary>${body}</details>`;
function ytTrackHtml() {
  const g = ytGrade(), key = S.key, races = S.card.races.filter((r) => g.bets.some((b) => !b.m.races && b.n === r.number)), multi = g.bets.filter((b) => b.m.races);
  // v125 (Marshall, Dec 31): one card per race, in the words and order of the video, so it can be read straight down
  const line = (r) => {
    const bs = g.bets.filter((b) => !b.m.races && b.n === r.number), on = bs.filter((b) => !b.dead), ms = (on.length ? on : bs).map((b) => (b.dead || !(b.cutp || []).length ? b.m : cutSpots(b.m, b.cutp))), { p, o, sel } = vidPick(r, ms), h = horseOf(r, p), fin = bs[0].fin;
    const u = vidUnder(r, ms, p), v = (k) => o.stats.find((x) => x.k === k) || {}, sub = [v('ml').v ? `${v('ml').v} morning line` : '', v('win').v ? `<b>${v('win').v}</b> to win` : '', v('top3').v ? `${v('top3').v} to finish top 3` : ''].filter(Boolean).join(' · ');
    const nums = ['mile', 'close', 'open', 'sr', 'last3'].map(v).filter((x) => x.v), first = (all, picked) => [...picked, ...all.filter((t) => !picked.includes(t))].slice(0, 4), li = (xs) => `<ul>${xs.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
    const pros = [...(sel.own ? [sel.own] : []), ...first(o.pros, sel.p).map(say)], cons = first(o.cons, sel.c).map(say);
    return `<article class="yp" id="yp-${r.number}"><header class="yp-h"><a href="#/race/${r.number}" data-switch="${esc(key)}" data-gohash="#/race/${r.number}">Race ${r.number}</a>${postBox(r.number, 'Post')}<span>${[esc(tc(r.gait || '')), r.purse ? money(r.purse) : ''].filter(Boolean).join(' · ')}</span>${fin.length ? `<span>Finish ${fin.map(PL).join('-')}</span>` : ''}</header>
      <div class="yp-g"><div>
        ${h ? `<div class="yp-n"><i>${PL(p)}</i><div><h3>${esc(tc(h.name))}</h3><p>${o.live ? sub : '<span class="no">Scratched</span>'}</p></div></div>` : ''}
        ${nums.length ? `<dl class="yp-s">${nums.map((x) => `<div><dt>${esc(x.l.replace(', last 5', ''))}</dt><dd>${esc(x.v)}</dd>${x.rk ? `<dd class="${x.r === 1 ? 'one' : ''}">${esc(x.rk)}</dd>` : ''}</div>`).join('')}</dl>` : ''}
        <div class="yp-c">${pros.length ? `<div><h4>The case</h4>${li(pros)}</div>` : ''}${cons.length ? `<div class="risk"><h4>What could beat us</h4>${li(cons)}</div>` : ''}</div></div>
      <div class="yp-r"><h4>The bet${bs.length > 1 ? 's' : ''}</h4>${bs.map((b) => ytBetHtml(b, r, true)).join('')}
        ${u.list.length ? `<h4>${u.title}</h4><ul class="yp-u">${u.list.map((x) => `<li><b>#${x.num} ${esc(x.name)}</b> <span>${[x.ml, x.win ? `${x.win} to win` : ''].filter(Boolean).map(esc).join(' · ')}</span>${x.why ? `<p>${esc(x.why)}</p>` : ''}</li>`).join('')}</ul>` : ''}</div></div>
      <div class="yp-f"><details class="yp-d" data-ytfold="${esc(key)}|${r.number}" ${S._fold && S._fold.get(`${key}|${r.number}`) ? 'open' : ''}><summary>All the numbers</summary>${ytTable(ytHorseRows(r, bs.map((b) => b.m)))}</details>${on.length ? vidEditHtml(r, on.map((b) => b.m)) : ''}</div></article>`;
  };
  return { bets: g.bets, pod: g.bets.find((b) => b.pod), track: S.card.track, key, unit: g.unit, at: Math.min(...Object.values(S.postAt || {}).filter(ok), 9e15), first: postBox(S.card.races[0].number, ''), ns: races.map((r) => r.number), nLive: new Set(g.bets.filter((b) => !b.dead).map((b) => (b.m.races ? b.m.id : b.n))).size, html: `<section class="panel ytt" data-ytkey="${esc(key)}"><h2>${esc(S.card.track)}</h2>${g.gone.length ? `<p class="note">Removed after the picks export: ${esc(g.gone.map((x) => `${betName(x.m)} R${betWhere(x.m, x.n)} ${betText(x.m)}`).join('; '))}. ${g.gone.length === 1 ? 'It is' : 'They are'} listed as removed in the results file.</p>` : ''}${races.map(line).join('')}${multi.length ? `<div class="yr"><div class="yr-h"><b>Doubles and Pick 3/4/5</b></div>${multi.map((b) => ytBetHtml(b, null, true)).join('')}</div>` : ''}</section>` };
}
// v122 (Marshall, Dec 31): bets typed the way he'd say them, for any track loaded for this date. Everything is shown back
// with names and cost first; nothing is saved until he presses Add
function typedBets() {
  const days = dayCards().map(([k]) => k), tracks = (days.includes(S.key) ? days : [S.key, ...days]).map((k) => ({ key: k, name: k.split('|')[0] })), seen = new Map();
  const cardOf = (k) => { if (!seen.has(k)) { const card = k === S.key ? S.card : peekCard(k), st = k === S.key ? S.st : LS.peek(stateKey(k), {}) || {}; seen.set(k, { card, st, mins: trackMins(card.track), had: [] }); } return seen.get(k); };
  return { many: tracks.length > 1, rows: readTyped(S._ty || '', tracks, S._tyKey && tracks.some((t) => t.key === S._tyKey) ? S._tyKey : S.key).map((x) => {
    const c = cardOf(x.key), out = { ...x, track: c.card.track }, bad = (err) => ({ ...out, err });
    if (x.err) return out;
    const raceAt = (n) => { const r = c.card.races.find((q) => q.number === n); return r && { ...r, mins: c.mins }; }, nameOf = (r) => (p) => { const h = r.horses.find((q) => q.pgm === p); return h ? tc(h.name) : ''; };
    const check = (r, ps) => { const no = ps.find((p) => !r.horses.some((h) => h.pgm === p)), off = ps.find((p) => ((c.st.scratches || {})[r.number] || []).map(Number).includes(p)); return no != null ? `There is no #${PL(no)} in race ${r.number}` : off != null ? `#${PL(off)} is scratched in race ${r.number}` : ''; };
    const past = (n) => ((c.st.results || {})[n] || []).some(Boolean);
    let m;
    if (x.multi) {
      const want = x.multi === 2 ? /Double/i : new RegExp(`^Pick ${x.multi}$`, 'i'), fit = multiRaceBets(c.card).filter((b) => want.test(b.name) && (x.start == null || b.races[0] === x.start) && (!x.late || /late/i.test(b.name)));
      if (fit.length !== 1) return bad(fit.length ? 'Which race does it start in?' : `${c.card.track} doesn't list that ${x.multi === 2 ? 'double' : `Pick ${x.multi}`}${x.start != null ? ` starting in race ${x.start}` : ''}`);
      const b = fit[0]; for (let i = 0; i < b.races.length; i++) { const r = raceAt(b.races[i]), e = r ? check(r, x.legs[i]) : `There is no race ${b.races[i]}`; if (e) return bad(e); }
      m = { id: newId(), name: b.name, races: b.races, base: x.amount || b.base, at: Date.now(), legs: b.races.map((n, i) => ({ n, sel: x.legs[i], nm: Object.fromEntries(x.legs[i].map((p) => [p, nameOf(raceAt(n))(p)])) })) };
      if (past(b.races[0])) m.late = true;
      if ([...(c.st.ytm || []), ...c.had].some((y) => sameBet(y, m))) return { ...out, m, n: 0, dup: true };
      c.had.push(m); return { ...out, m, n: 0 };
    }
    const r = raceAt(x.n); if (!r) return bad(`There is no race ${x.n}`);
    const e = check(r, x.o); if (e) return bad(e);
    if (x.shape !== 'one' && !trackBase(r, x.kind)) return bad(`Race ${x.n} doesn't offer that bet`);
    m = makeBet(r, x.kind, x.shape, x.spots || x.o, nameOf(r), stUnit(c.st)); if (!m) return bad('Those count as one horse for betting');
    const size = (c.st.ytSize || {})[m.kind];
    if (x.amount && (m.shape !== 'one' || isAcross(m))) { m.base = x.amount; m.sized = true; } else if (m.shape !== 'one' && !m.printed && size) { m.base = size; m.sized = true; }
    if (past(x.n)) m.late = true;
    const flat = x.amount && x.amount !== 2 && m.shape === 'one' && !isAcross(m);
    if (ytList(c.st, x.n).some((y) => sameBet(y, m)) || c.had.some((y) => y.hn === x.n && sameBet(y, m))) return { ...out, m, dup: true };
    m.hn = x.n; c.had.push(m); return { ...out, m, flat };
  }) };
}
function typedPreview() {
  const { rows, many } = typedBets(), good = rows.filter((x) => x.m && !x.dup), cost = good.reduce((a, x) => a + betCost(x.m), 0);
  const line = (x) => `<li class="${x.err ? 'tyerr' : x.dup ? 'tydup' : ''}">${many ? `<span class="muted">${esc(x.track)}</span> ` : ''}<b>${x.m && x.m.races ? `${esc(x.m.name)} R${betWhere(x.m)}` : x.n ? `Race ${x.n}` : ''}</b> ${x.err ? `<span>${esc(x.err)}</span> <span class="muted">You typed: ${esc(x.raw)}</span>` : `${x.m.races ? '' : `${esc(betName(x.m))}: `}${esc(betText(x.m, true))} · ${baseLine(x.m)}<b>${dollars(betCost(x.m))}</b>${x.dup ? ' <span class="muted">already marked</span>' : ''}${x.flat ? ' <span class="muted">win, place and show bets are kept at $2</span>' : ''}${x.m.late && !x.dup ? ' <span class="muted">this race has a result, so it will be marked as added late</span>' : ''}`}</li>`;
  return `${rows.length ? `<ul class="tylist">${rows.map(line).join('')}</ul>` : ''}<div class="row"><button type="button" class="btn primary" data-act="yt-typed" ${good.length ? '' : 'disabled'}>${good.length ? `Add ${good.length} bet${good.length === 1 ? '' : 's'}, ${dollars(cost)}` : 'Add bets'}</button>${rows.some((x) => x.err) ? '<span class="muted">Lines in red won\'t be added. Fix them above and they turn black.</span>' : ''}</div>`;
}
const baseLine = (m) => (m.shape === 'one' ? (isAcross(m) ? `$${m.base} win, place and show, ` : '') : `${baseLabel(m.base)}, `);
function typedHtml() {
  const days = dayCards(), cur = S._tyKey && days.some(([k]) => k === S._tyKey) ? S._tyKey : S.key;
  return `<section class="ytty">${days.length > 1 ? `<label class="tytrk">Track <select data-ytytrack>${days.map(([k]) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(k.split('|')[0])}</option>`).join('')}</select></label>` : ''}
    <textarea data-ytty rows="4" spellcheck="false" aria-label="Your bets" placeholder="Race 2: 5 over 4-6, Race 4: 3 over 1-5">${esc(S._ty || '')}</textarea><div id="tyOut">${typedPreview()}</div>
    <details><summary>What you can type</summary><p class="note">"5 over 4-6" is an exacta key with 4 and 6 underneath. Add a word for anything else:</p><ul class="note"><li>Race 2: 5 over 1-4-6 tri</li><li>Race 2: 5 over 4-6 exacta, tri <span class="muted">(both bets)</span></li><li>Race 7: 3 over 2-6-8 super</li><li>Race 9: exacta box 4-2</li><li>Race 4: 1-2 / 1-2 / 6-7 <span class="muted">(a trifecta with your own horses for 1st, 2nd and 3rd)</span></li><li>Race 9: 4 across, 4 to win, or best bet 4</li><li>Race 9: $2 exacta 4 over 2-6 <span class="muted">(otherwise the track's minimum)</span></li><li>Pick 3 race 4: 3 / 1 / 4-6</li>${days.length > 1 ? '<li>Start a line with a track name to switch tracks</li>' : ''}</ul></details></section>`;
}
function typedAdd() {
  const good = typedBets().rows.filter((x) => x.m && !x.dup); if (!good.length) return;
  const by = new Map(); for (const x of good) by.set(x.key, [...(by.get(x.key) || []), x]);
  for (const [key, xs] of by) {
    const put = () => { for (const { n, m } of xs) { const { hn: _, ...b } = m; if (b.races) (S.st.ytm = S.st.ytm || []).push(ytBack(S.st, b)); else ytPut(S.st, n, [...ytList(S.st, n), ytBack(S.st, b)]); } saveState(); };
    if (key === S.key) put(); else withCard(key, () => { put(); return 1; });
  }
  // what couldn't be read stays in the box
  S._ty = typedBets().rows.filter((x) => x.err).map((x) => `${x.track === S.card.track ? '' : `${x.track} `}${x.n ? `Race ${x.n}: ` : ''}${x.raw}`).join('\n'); S._tyMsg = `Added ${good.length} bet${good.length === 1 ? '' : 's'}.`;
  render(); setStatus(S._tyMsg);
}
function renderYt() {
  const on = dayCards().map(([k]) => k).filter((k) => ytCount(k === S.key ? S.st : LS.peek(stateKey(k), {})));
  const ts = on.map((k) => (k === S.key ? ytTrackHtml() : withCard(k, () => { lockPicks(); return ytTrackHtml(); }))).filter(Boolean).sort((a, b) => a.at - b.at), bets = ts.flatMap((t) => t.bets), s = sumBets(bets);
  const head = `<div class="cardhead"><div><h1>YT Picks</h1><div class="sub">${esc(S.card.date)}${bets.length ? ` · ${bets.length} bet${bets.length === 1 ? '' : 's'}` : ''}</div></div>${bets.length || dayCards().some(([k]) => ytOff(k === S.key ? S.st : LS.peek(stateKey(k), {}))) ? `<div class="row">${bets.length ? '<button class="btn small" data-act="vd-notes">Write my notes</button> <button class="btn small primary" data-act="vd-open">Record video</button>' : ''}<button class="btn small" data-act="yt-open">YouTube export</button></div>` : ''}</div>${S._ytMsg ? `<p class="note ytmsg" role="status">${esc(S._ytMsg)}</p>` : ''}`;
  const move = `<div class="ytmove"><span class="muted">Marking bets on two computers?</span>${bets.length || newsAll().length ? '<button class="btn small" data-act="yt-save">Save marked bets</button>' : ''}<label class="btn small">Load marked bets<input type="file" accept=".json,application/json" data-act="yt-load" hidden></label></div>`;
  if (!bets.length) return `${head}<section class="panel"><h3>Type your bets</h3>${typedHtml()}</section><section class="panel"><p>No bets marked for this date yet.</p><p class="note">Type them above, or open a race and use <b>YouTube bets</b> near the top to choose your own horses, tick <b>YouTube bet</b> on a race tile to use our picks, or add a ticket from the Pick 3/4/5 page. Bets from every track loaded for this date show here.</p></section>${vidSetupHtml()}${newsReady().length ? '<p><button class="btn small" data-act="vd-notes">Write my notes</button> <button class="btn small primary" data-act="vd-open">Record video</button></p>' : ''}${move}`;
  const res = s.n ? `<section class="panel ytsum"><b>Results so far</b> <span>${s.hit} of ${s.n} cashed</span><span>Cost ${dollars(s.cost)}</span><span>Back ${dollars(s.back)} · ${uText(s.ub)}</span><span>Net <b class="${s.net >= 0 ? 'ok' : 'no'}">${s.net >= 0 ? '+' : '−'}${dollars(Math.abs(s.net))} · ${s.u >= 0 ? '+' : ''}${uText(s.u)}</b></span></section>` : '';
  // v95 (Marshall, Dec 29): videos open with one Pick of the Day per track
  const pod = (t) => { const b = t.pod; return b ? `<a href="#/race/${b.n}" data-switch="${esc(t.key)}" data-gohash="#/race/${b.n}">Race ${b.n}</a> ${esc(betText(b.m, true))}${counted(b) ? ` · ${b.back > 0 ? '<span class="ok">Cashed</span>' : '<span class="no">Lost</span>'} ${b.back >= b.cost ? '+' : ''}${uText(units(b.back - b.cost, b.unit))}` : b.status === 'refund' ? ' · Refunded' : b.dead ? ' · <span class="no">Scratched</span>' : ''}` : '<span class="muted">None marked</span>'; };
  const old = ts.some((t) => t.unit !== ytUnit());
  // v102 (Marshall, Dec 30): units risked so far, each track and the whole day. v125: one table with the first post, the Pick of the Day and a jump to each race
  const all = risked(bets), anyPod = ts.some((t) => t.pod), pace = vidPace(), nr = ts.reduce((a, t) => a + t.nLive, 0), mins = (x) => Math.max(1, Math.round((nr * x) / 60));
  const today = `<section class="panel ytday"><div class="yr-tw"><table><thead><tr><th>Track</th><th>First post</th><th>Races</th><th class="n">Bets</th><th class="n">Cost</th><th class="n">Units</th>${anyPod ? '<th>Pick of the Day</th>' : ''}</tr></thead><tbody>${ts.map((t) => { const r = risked(t.bets); return `<tr data-ytkey="${esc(t.key)}"><td><b>${esc(t.track)}</b></td><td>${t.first}</td><td>${t.ns.map((n) => `<button type="button" class="ypj" data-act="yt-jump" data-n="${n}">${n}</button>`).join('')}</td><td class="n">${r.n}</td><td class="n">${dollars(r.cost)}</td><td class="n"><b>${uText(r.u)}</b></td>${anyPod ? `<td>${pod(t)}</td>` : ''}</tr>`; }).join('')}</tbody>${ts.length > 1 ? `<tfoot><tr><td colspan="3">Total</td><td class="n">${all.n}</td><td class="n">${dollars(all.cost)}</td><td class="n">${uText(all.u)}</td>${anyPod ? '<td></td>' : ''}</tr></tfoot>` : ''}</table></div>
    <div class="ytbank"><label>Bankroll $<input type="number" min="50" step="50" value="${S.prefs.ytBank || 600}" data-ytbank></label><span>1 unit = 1% = <b>${dollars(ytUnit())}</b>${old ? ' <span class="muted">Bets already exported keep the unit they had.</span>' : ''}</span>${nr && !bets.some(counted) ? `<span>${nr} card${nr === 1 ? '' : 's'} at ${pace[0]} to ${pace[1]} seconds: about ${mins(pace[0]) === mins(pace[1]) ? mins(pace[0]) : `${mins(pace[0])} to ${mins(pace[1])}`} minute${mins(pace[1]) === 1 ? '' : 's'}, plus news</span>` : ''}</div></section>`;
  const rd = readyHtml(ts), off = bets.some((b) => b.dead) && !bets.some(counted), rn = (rd.match(/<li>/g) || []).length;
  return `${head}${res}${today}${fold('type', !!S._ty, '<b>Type more bets</b>', typedHtml())}${rd ? fold('ready', off || /data-act="vd-kit"/.test(rd), `<b>${/data-act="vd-kit"/.test(rd) ? 'Your video' : 'Before you record'}</b> <span class="muted">${rn ? `${rn} thing${rn === 1 ? '' : 's'} to check` : 'all set'}</span>`, rd) : ''}${vidSetupHtml()}${ts.map((t) => t.html).join('')}<p class="note">Ranks are each horse's place in his race, 1st is fastest. Opening and closing quarter use his last three starts, the mile and speed rating his last five.</p>${move}`;
}
// ---------------- the picks video ----------------
// v108 (Marshall, Dec 30): what a card in the recording view can show about its horse. dir 1 = higher is better, -1 = lower.
const VID = [
  ['ml', 'Morning line', (h) => h.ml], ['win', 'Win chance', (h) => `${wpct(h)}%`], ['top3', 'Top 3 chance', (h) => (h.top3 != null ? `${t3pct(h)}%` : '')],
  ['mile', 'Average mile', (h) => fmtTime(h.m.avg_mark5), (h) => h.m.avg_mark5, -1, 1], ['close', 'Closing quarter', (h) => q1(h.m.avg_close3), (h) => h.m.avg_close3, -1, 1], ['open', 'Opening quarter', (h) => q1(h.m.avg_open3), (h) => h.m.avg_open3, -1, 1],
  ['sr', 'Speed rating, last 5', (h) => Math.round(h.m.sr_avg5), (h) => h.m.sr_avg5, 1, 0], ['srb', 'Best speed rating', (h) => Math.round(h.m.sr_best_year), (h) => h.m.sr_best_year, 1, 0], ['data', 'Power rating', (h) => h.dataPower, (h) => h.dataPower, 1, 0],
  ['last3', 'Last 3 finishes', (h) => ((h.m.fins5 || []).slice(0, 3).map((x) => x ?? '–').join('-'))], ['yr', 'Wins this year', (h) => pct0(h.m.yr_win), (h) => (h.m.yr_starts >= 3 ? h.m.yr_win : null), 1, 2],
  ['best', 'Best mile this year', (h) => fmtTime(h.m.yr_mark), (h) => h.m.yr_mark_adj, -1, 1], ['driver', 'Driver', (h) => tc(h.driver || '')], ['post', 'Post', (h) => (h.m.post_no != null ? String(h.m.post_no) : '')],
];
const ok = (v) => v != null && isFinite(v);
function vidStats(r, h) {
  return VID.map(([k, l, show, get, dir, d]) => {
    if (!get) return { k, l, v: String(show(h) || '') };
    const q = (x) => { const v = x.m ? get(x) : null; return ok(v) ? Math.round(v * 10 ** d) : null; }, mine = q(h); if (mine == null) return { k, l, v: '' };
    const all = r.ranked.map(q).filter((v) => v != null), rank = 1 + all.filter((v) => (dir > 0 ? v > mine : v < mine)).length;
    return { k, l, v: String(show(h) ?? ''), r: rank, rk: `${all.filter((v) => v === mine).length > 1 ? 'tied ' : ''}${rank}${ORD_SUF(rank)} of ${all.length}` };
  });
}
// the horse a race's card is about: the best bet, then any key's top horse, then a straight bet, then a box's best-ranked horse
function vidHorses(r, ms) {
  const rank = (p) => { const h = r.ranked.find((x) => x.pgm === p); return h ? h.rank : 99; }, w = (m) => (m.kind === 'best' ? 0 : m.kind === 'atb' ? 1 : m.shape === 'key' ? 2 : m.shape === 'one' ? 3 : 4), out = [];
  for (const m of [...ms].sort((a, b) => w(a) - w(b))) for (const p of m.shape === 'box' || m.shape === 'spot' ? [...(m.spots ? m.spots[0] : m.o)].sort((a, b) => rank(a) - rank(b)) : [m.o[0]]) if (!out.includes(p) && horseOf(r, p)) out.push(p);
  return out;
}
// v125: the pros are worked out on his last four clean starts, the numbers beside them on his last five (last three for the
// closing quarter), so one could say "fastest" over a number ranked 2nd. Anything read on camera goes by the number shown
const CLAIM = [[/^Fastest avg mile in field/, 'mile', (o, v, t) => `${t ? `Tied for ${o === '1st' ? '' : `${o}-`}fastest` : o === '1st' ? 'Fastest' : `${o}-fastest`} avg mile in field (${v} adj)`], [/^(Top|2nd-best) speed figures/, 'sr', (o, v, t) => `${t ? `Tied for ${o === '1st' ? '' : `${o}-`}best` : o === '1st' ? 'Top' : `${o}-best`} speed figures in field (avg SR ${v})`],
  [/^(Best|Strong) closer:/, 'close', (o, v, t) => (t ? `Tied for ${o === '1st' ? '' : `${o}-`}best closing quarter: last 1/4 avg ${v}` : `${o === '1st' ? 'Best' : `${o}-best`} closer: last 1/4 avg ${v}`)]];
const CLAIM_LOW = [[/^Weakest finisher:/, 'close', 1], [/^Speed figures near the bottom/, 'sr', 2]];
function fixClaim(t, stats) {
  const at = (k) => stats.find((x) => x.k === k && x.v && x.r), of = (x) => +x.rk.split(' of ')[1];
  for (const [re, k, to] of CLAIM) if (re.test(t)) { const x = at(k); return !x ? t : x.r > 3 ? null : to(`${x.r}${ORD_SUF(x.r)}`, x.v, /^tied/.test(x.rk)); }
  for (const [re, k, room] of CLAIM_LOW) if (re.test(t)) { const x = at(k); return !x ? t : of(x) - x.r > room ? null : t; }
  return t;
}
const claims = (xs, stats) => (xs || []).map((x) => fixClaim(x[0], stats)).filter(Boolean);
const vidFacts = (r, p) => { const h = horseOf(r, p), live = r.ranked.some((x) => x.pgm === p); const stats = live ? vidStats(r, h) : []; return { p, live, stats, pros: live ? claims(h.pros, stats) : [], cons: live ? claims(h.cons, stats) : [] }; };
// v125 (Marshall, Dec 31: the page he reads from): the other horses in a race's bets, each with the one thing to say about him
const WHY = { mile: ['fastest', 'average mile'], sr: ['best', 'speed figures'], close: ['best', 'closing quarter'], open: ['fastest', 'early'] };
const whyOf = (x) => { const [w, of] = WHY[x.k], t = `${/^tied/.test(x.rk) ? 'tied for ' : ''}${x.r === 1 ? '' : `${x.r}${ORD_SUF(x.r)}-`}${w} ${of}`; return t[0].toUpperCase() + t.slice(1); };
function vidUnder(r, ms, p) {
  const all = [...new Set(ms.flatMap((m) => m.o))].filter((q) => q !== p && horseOf(r, q) && r.ranked.some((x) => x.pgm === q)), key = ms.every((m) => m.shape === 'one' || (m.shape === 'key' && m.o[0] === p));
  return { title: key ? 'Underneath' : 'Also on the ticket', list: all.map((q) => {
    const h = horseOf(r, q), o = vidFacts(r, q), v = (k) => (o.stats.find((x) => x.k === k) || {}).v || '', whys = twoReasons(o);
    return { p: q, num: PL(q), name: tc(h.name), ml: h.ml || '', win: v('win'), top3: v('top3'), whys, why: whys.map((t, i) => (i ? t[0].toLowerCase() + t.slice(1) : t)).join(', '), pros: o.pros.slice(0, 3), con: o.cons[0] || '', last: lastRaces(h, 1) };
  }) };
}
// v126 (Marshall, Dec 31: two reasons each). Short enough to share a line, and never the same point twice
const shortWhy = (t) => say(t).replace(/ in the field\b/, '').replace(/^Driver upgrade: (.*?) for .*$/, 'Driver upgrade to $1').replace(/^((?:Hot|Cold) \w+) over .*$/, '$1').replace(/^Good draw: (post \d+).*$/, 'Good draw ($1)').replace(/ \([^)]*(?:-|adj|%)[^)]*\)$/, '').replace(/[:,] .*$/, '');
const POINT = [[/avg mile/, 'mile'], [/speed figures/, 'sr'], [/closer|closing quarter/i, 'close'], [/^Gate speed|make the front|^Lone speed/, 'open'], [/last start|^Recent win|^Sharp form|^Consistent/, 'form'], [/driver/i, 'driver'], [/barn/i, 'barn']];
function twoReasons(o) {
  const nums = ['mile', 'close', 'sr', 'open'].map((k) => o.stats.find((x) => x.k === k)).filter((x) => x && x.r && x.r <= 3).sort((a, b) => a.r - b.r), num = (x) => [x.k, whyOf(x)], out = [], seen = new Set();
  const all = [...nums.filter((x) => x.r === 1).map(num), ...o.pros.map((t) => [(POINT.find(([re]) => re.test(t)) || [0, t])[1], shortWhy(t)]), ...nums.filter((x) => x.r > 1).map(num)];
  for (const [k, t] of all) if (out.length < 2 && !seen.has(k)) { seen.add(k); out.push(t); }
  const l3 = (o.stats.find((x) => x.k === 'last3') || {}).v; return out.length || !l3 ? out : [`Last 3 finishes ${l3}`];
}
// his races as you'd tell them, for the second screen: finish and odds first, then the trip and the times
const half = (n) => { const w = Math.floor(n), f = { 0.25: '¼', 0.5: '½', 0.75: '¾' }[Math.round((n - w) * 4) / 4] || ''; return `${w || !f ? w : ''}${f}`; };
function lastRaces(h, n = 3) {
  const here = String(trackCodeOf(S.card.track) || '').toLowerCase(), th = (x) => `${x}${ORD_SUF(x)}`;
  return (h.pp || []).filter((x) => !x.qua && !x.scratched && x.date).slice(0, n).map((x) => {
    const d = /^(\d{1,2})([A-Za-z]{3})/.exec(x.date), c = x.calls || [], at = c[c.length - 5], q3 = c[c.length - 3], odds = x.odds ? `${x.fav ? 'favorite at ' : 'at '}${x.odds >= 10 ? Math.round(x.odds) : Math.round(x.odds * 10) / 10}-1` : '';
    const end = x.finish ? `${x.finish === 1 ? 'won' : th(x.finish)}${x.field ? ` of ${x.field}` : ''}${x.finish > 1 && x.beaten ? `, beaten ${half(x.beaten)}` : ''}` : 'no finish';
    const trip = [x.post ? `post ${x.post}` : '', at && at.pos ? (at.pos === 1 ? 'led at the quarter' : `${th(at.pos)} at the quarter`) : '', x.brk ? 'broke stride' : x.parked_calls ? `parked out${x.parked_calls > 1 ? ` at ${x.parked_calls} calls` : ''}` : '', !x.brk && q3 && q3.pos && at && q3.pos !== at.pos ? (q3.pos === 1 ? 'led at three quarters' : `${th(q3.pos)} at three quarters`) : '', x.horse_time ? `mile in ${fmtTime(x.horse_time)}` : '', x.last_q ? `last quarter ${fmtTime(x.last_q)}` : ''].filter(Boolean);
    return { when: `${d ? `${d[2]} ${+d[1]}` : x.date}${here && String(x.track || '').replace(/[^A-Za-z]/g, '').toLowerCase() === here ? ', here' : ''}`, end: [end, odds].filter(Boolean).join(' '), trip: trip.join(', ') };
  });
}
function vidPick(r, ms) { const all = vidHorses(r, ms), sv = (S.st.ytv || {})[r.number], p = sv && all.includes(sv.f) ? sv.f : all[0], o = vidFacts(r, p); return { all, p, o, sel: chosen(o, sv) }; }
const underOn = (r) => ((S.st.ytv || {})[r.number] || {}).u !== false;
const vidShort = (sel, o) => { const n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`; return [...o.stats.filter((x) => sel.s.includes(x.k)).map((x) => x.l.toLowerCase()), n(sel.p.length + (sel.own ? 1 : 0), 'reason'), n(sel.c.length, 'knock')].join(', '); };
function vidEditHtml(r, ms) {
  const { all, p, o, sel } = vidPick(r, ms), id = `${S.key}|${r.number}`; if (p == null) return '';
  const chip = (g, v, on, html) => `<button type="button" class="vchip" data-vd="${g}" data-v="${esc(v)}" aria-pressed="${on}">${html}</button>`;
  return `<details class="vd" data-vdn="${r.number}" ${S._vdOpen && S._vdOpen.has(id) ? 'open' : ''}><summary><b>Video card</b> <span>shows ${esc(vidShort(sel, o))}</span></summary>
    ${all.length > 1 ? `<h4>Horse on the card</h4><div class="vchips">${all.map((x) => `<button type="button" class="vchip" data-vdf="${x}" aria-pressed="${x === p}">#${PL(x)} ${esc(ytName(r)(x))}</button>`).join('')}</div>` : ''}
    ${o.live ? `<h4>Numbers</h4><div class="vchips">${o.stats.filter((x) => x.v).map((x) => chip('s', x.k, sel.s.includes(x.k), `${esc(x.l)} ${esc(x.v)}${x.rk ? ` <small>${esc(x.rk)}</small>` : ''}`)).join('')}</div>
    <h4>The case</h4><div class="vchips">${o.pros.map((t) => chip('p', t, sel.p.includes(t), esc(say(t)))).join('') || '<span class="note">No pros listed</span>'}</div>
    <h4>What could beat us</h4><div class="vchips">${o.cons.map((t) => chip('c', t, sel.c.includes(t), esc(say(t)))).join('') || '<span class="note">Nothing stands out in the numbers</span>'}</div>` : '<p class="note">Scratched</p>'}
    ${vidUnder(r, ms, p).list.length ? `<h4>${vidUnder(r, ms, p).title}</h4><div class="vchips">${chip('u', '1', underOn(r), 'Show each horse with a reason')}</div>` : ''}
    <h4>Your own point, shown on screen</h4><input class="txt" type="text" maxlength="120" data-vdown value="${esc(sel.own)}" placeholder="Something the numbers don't say">
    <div class="row"><button type="button" class="btn small" data-act="vd-show">Preview this card</button><button type="button" class="btn small" data-act="vd-reset">Back to suggested</button></div></details>`;
}
function vidSave(box, extra = {}) {
  const n = +box.dataset.vdn, on = (g) => [...box.querySelectorAll(`[data-vd="${g}"][aria-pressed="true"]`)].map((x) => x.dataset.v), key = ytKeyOf(box);
  const f = box.querySelector('[data-vdf][aria-pressed="true"]');
  ytEdit(key, (st) => { const ms = ytList(st, n), top = f ? +f.dataset.vdf : null; st.ytv = { ...(st.ytv || {}), [n]: { f: top ?? vidOnly(ms), s: on('s'), p: on('p'), c: on('c'), ...(box.querySelector('[data-vd="u"]') ? { u: on('u').length > 0 } : {}), own: box.querySelector('[data-vdown]').value.trim(), ...extra } }; });
}
const vidOnly = (ms) => ms[0] && ms[0].o[0];   // one horse to choose from: every bet in the race is on him
function vidTrack() {
  const g = ytGrade(), u = (b) => (b.dead ? 'scratched' : uText(units(counted(b) ? b.cost : b.left ?? betCost(b.m), g.unit))), rk = risked(g.bets), total = uText(rk.u), track = S.card.track, across = (m) => `$${m.base || 2} win, place and show`;
  const out = (b) => (b.notes.some((x) => /scratched/.test(x)) ? ` (${b.notes.find((x) => /scratched/.test(x))})` : '');
  const liveM = (b) => (b.dead || !(b.cutp || []).length ? b.m : cutSpots(b.m, b.cutp));   // a scratched horse underneath isn't read out
  const stake = (m) => (isAcross(m) ? across(m) : m.shape === 'one' ? `$2 to ${m.kind}` : baseLabel(m.base)), nm = (m) => m.o.map((p) => `#${PL(p)}${m.nm[p] ? `\u00a0${m.nm[p]}` : ''}`);
  const bySpot = (m) => m.spots.map((l) => l.map((p) => `#${PL(p)}`).join(', ')).join(' / ');
  const races = S.card.races.filter((r) => g.bets.some((b) => !b.m.races && !b.dead && b.n === r.number)).map((r) => {
    const bs = g.bets.filter((b) => !b.m.races && !b.dead && b.n === r.number), { p, o, sel } = vidPick(r, bs.map((b) => b.m)), h = horseOf(r, p), under = vidUnder(r, bs.map(liveM), p), named = underOn(r) && under.list.length > 0;
    const nm = (m) => m.o.map((q) => `#${PL(q)}${m.nm[q] && !named ? `\u00a0${m.nm[q]}` : ''}`);
    const say1 = (m) => (m.shape === 'one' ? `${m.o[0] === p ? '' : `${nm(m)[0]}, `}${stake(m)}` : m.shape === 'key' ? `${stake(m)}, ${m.o[0] === p ? `#${PL(p)}` : nm(m)[0]} over ${nm(m).slice(1).join(', ')}` : `${stake(m)}, ${m.shape === 'spot' ? bySpot(m) : nm(m).join(', ')}`);
    const order = (b) => (b.m.kind === 'best' ? 0 : b.m.shape === 'one' ? 1 : 2);
    return { track, n: r.number, post: r.post_time || '', num: PL(p), her: !!h && /^[fm]/i.test(h.sex || ''), horse: h ? tc(h.name) : '', pod: bs.some((b) => b.pod), scratched: !o.live, stats: o.stats, pros: o.pros, cons: o.cons, sel, total, last: h ? lastRaces(h) : [], under: { ...under, on: named },
      bets: [...bs].sort((a, b) => order(a) - order(b)).map((b) => ({ title: betName(b.m), text: say1(liveM(b)) + out(b), units: u(b) })), notes: [...bs.map((b) => b.m.note).filter(Boolean), ...(S.st.notes[r.number] ? [S.st.notes[r.number]] : [])] };
  });
  const tickets = g.bets.filter((b) => b.m.races && !b.dead).map((b) => ({ track, total, title: `${b.m.name}, races ${b.m.races[0]} to ${b.m.races[b.m.races.length - 1]}`, cost: `${baseLabel(b.m.base)} a ticket, ${dollars(betCost(b.m))} total, ${u(b)}`, notes: b.m.note ? [b.m.note] : [],
    legs: b.m.legs.map((l) => ({ n: l.n, text: l.sel.map((x) => `#${PL(x)}${l.nm && l.nm[x] ? ` ${l.nm[x]}` : ''}`).join(', ') })) }));
  const rows = g.bets.map((b) => (b.m.races ? { k: 'x', title: `R${betWhere(b.m)} ${b.m.name}`, text: b.m.legs.map((l) => l.sel.map((x) => `#${PL(x)}`).join(',')).join(' / '), units: u(b), off: b.dead, pod: b.pod }
    : { k: b.m.shape === 'one' ? 's' : 'x', title: `R${b.n} ${betName(b.m)}`, text: (b.m.shape === 'one' ? `${nm(b.m)[0]}, ${isAcross(b.m) ? `$${b.m.base || 2} across` : '$2'}` : b.m.shape === 'key' ? `#${PL(b.m.o[0])} over ${liveM(b).o.slice(1).map((p) => `#${PL(p)}`).join(', ')}, ${stake(b.m)}` : `${b.m.shape === 'spot' ? bySpot(liveM(b)) : liveM(b).o.map((p) => `#${PL(p)}`).join(', ')}, ${stake(b.m)}`), units: u(b), off: b.dead, pod: b.pod }));
  return { key: S.key, track, first: (S.card.races[0] || {}).post_time || '', at: Math.min(...Object.values(S.postAt || {}).filter(ok), 9e15), u: rk.u, units: total, races, tickets, rows };
}
const vidTracks = () => dayCards().map(([k]) => k).filter((k) => ytCount(k === S.key ? S.st : LS.peek(stateKey(k), {}))).map((k) => (k === S.key ? vidTrack() : withCard(k, () => { lockPicks(); return vidTrack(); }))).filter((t) => t && t.rows.some((x) => !x.off)).sort((a, b) => a.at - b.at);
// v118: when tonight's picks were locked in by an export, blank unless every bet has been, and the bets that are off
const vidMade = () => { const at = dayCards().flatMap(([k]) => allBets(k === S.key ? S.st : LS.peek(stateKey(k), {})).map(([, m]) => calledAt(m))); return at.length && at.every(Boolean) ? new Date(Math.max(...at)).toLocaleString('en-US', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : ''; };
const vidOff = () => dayCards().flatMap(([k]) => { const st = k === S.key ? S.st : LS.peek(stateKey(k), {}); return ytCount(st) ? dayBets(k, st).filter((b) => b.dead).map((b) => ({ track: k.split('|')[0], where: b.m.races ? `R${betWhere(b.m)}` : `R${b.n}`, title: betName(b.m), text: betText(b.m, b.m.shape === 'one'), pod: b.pod })) : []; });
const vidTotal = (ts) => uText(Math.round(ts.reduce((a, t) => a + t.u, 0) * 100) / 100);
// v109 (Marshall, Dec 30): news stories for the first part of the video, kept by date
const newsKey = (d = S.card.date) => `hh:news:${d}`, newsAll = () => LS.get(newsKey(), []);
const newsUrl = (u) => { try { const x = new URL(/^https?:/i.test(u) ? u : `https://${u}`); return /^https?:$/.test(x.protocol) && x.hostname.includes('.') ? x.href : ''; } catch { return ''; } };
const NEWS_SRC = { 'drf.com': 'Daily Racing Form', 'ustrottingnews.com': 'USTA Harness Racing News', 'ustrotting.com': 'US Trotting Association', 'harnessracingupdate.com': 'Harness Racing Update', 'harnesslink.com': 'Harnesslink', 'standardbredcanada.ca': 'Standardbred Canada' };
const newsSrc = (u) => { const x = newsUrl(u || ''); if (!x) return ''; const h = new URL(x).hostname.replace(/^www\d?\./, ''), k = Object.keys(NEWS_SRC).find((d) => h === d || h.endsWith(`.${d}`)); return k ? NEWS_SRC[k] : h; };
const ptClean = (t) => t.replace(/^[-•*]\s*/, '').trim();
// a story only goes in the video with its link: the article is always credited (Marshall, Dec 30)
const newsReady = () => newsAll().filter((x) => x.h && x.url).map((x) => ({ id: x.id || x.h, h: x.h, src: x.src || newsSrc(x.url), url: x.url || '', pts: (x.pts || '').split('\n').map(ptClean).filter(Boolean).slice(0, 5), note: x.note || '' }));
function newsHtml() {
  const xs = newsAll();
  return `<h3>News</h3><p class="note">Every story needs its article link. The card names the source and the link goes in your description. Keep the wording your own.</p>
    <textarea class="vpaste" data-vnpaste placeholder="Paste a news card from Claude here. It turns into a story you can edit." aria-label="Paste a news card"></textarea><p class="note" id="vnMsg" role="status"></p>
    ${xs.map((x, i) => `<div class="vn" data-vn="${i}"><input class="txt" data-vnk="h" maxlength="110" value="${esc(x.h || '')}" placeholder="Headline, in your own words" aria-label="Headline"><div class="two"><input class="txt" data-vnk="url" value="${esc(x.url || '')}" placeholder="Link to the article" aria-label="Link"><input class="txt" data-vnk="src" maxlength="80" value="${esc(x.src || '')}" placeholder="${esc(newsSrc(x.url) || 'Source')}" aria-label="Source"></div>
      ${x.h && !x.url ? '<p class="note vneed">Add the article link and this story will go in the video.</p>' : ''}<textarea data-vnk="pts" placeholder="Key points, one on each line, up to 5" aria-label="Key points">${esc(x.pts || '')}</textarea><input class="txt" data-vnk="note" maxlength="300" value="${esc(x.note || '')}" placeholder="Private note, only in your notes window" aria-label="Private note">
      <div class="row">${i ? '<button type="button" class="btn small" data-act="vn-up">Move up</button>' : ''}<button type="button" class="btn small" data-act="vn-del">Remove</button></div></div>`).join('')}
    <button type="button" class="btn small" data-act="vn-add">Add a story</button>`;
}
// news cards written out in a chat: Headline / Link / Source / Note lines, everything else after a headline is a key point
function newsParse(txt) {
  const out = []; let x = null;
  for (const raw of String(txt).split(/\r?\n/)) {
    const l = raw.replace(/\*\*|^`+|`+$/g, '').trim(); if (!l) continue;
    const m = l.match(/^(headline|link|source|points?|key points|note)\s*:\s*(.*)$/i), k = m ? m[1].toLowerCase() : '', v = m ? m[2].trim() : '';
    if (k === 'headline') { x = { h: v.slice(0, 110), url: '', src: '', pts: '', note: '' }; out.push(x); continue; }
    if (!x) continue;
    if (k === 'link') { const u = v.match(/\((https?:[^)\s]+)\)/); x.url = newsUrl(u ? u[1] : v.replace(/^<|>$/g, '')); }
    else if (k === 'source') x.src = v.slice(0, 80);
    else if (k === 'note') x.note = v.slice(0, 300);
    else { const p = (m ? v : l).replace(/^[-•*]\s*/, '').trim(); if (p) x.pts += (x.pts ? '\n' : '') + p; }
  }
  return out.filter((y) => y.h);
}
function newsPaste(txt) {
  const got = newsParse(txt); if (!got.length) return false;
  let n = 0; newsEdit((xs) => { for (const x of got) { const i = xs.findIndex((y) => y.h === x.h && (!x.url || !y.url || y.url === x.url)); if (i >= 0) { const { id, pts } = xs[i]; if (id) { x.id = id; jotMove(id, pts || '', x.pts); } xs[i] = x; } else xs.push(x); n++; } });
  render(); const el = $('#vnMsg'), miss = got.filter((x) => !x.url).length;
  if (el) el.textContent = `${n} stor${n === 1 ? 'y' : 'ies'} added.${miss ? ` ${miss} still need${miss === 1 ? 's' : ''} an article link.` : ''}`;
  return true;
}
// ---- chapters: timed by the recording view, kept with the date, and his to edit ----
const chapKey = () => `hh:chap:${S.card.date}`;
const chapLine = (l) => { const m = l.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})\s+(.+)$/); return m ? [(+m[1] || 0) * 3600 + +m[2] * 60 + +m[3], m[4]] : null; };
const chapTime = (s) => (s < 3600 ? mmss(s) : `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);
const chapText = (xs) => xs.map(([s, n]) => `${chapTime(s)} ${n}`).join('\n');
const chapList = () => ((LS.get(chapKey(), {}) || {}).text || '').split('\n').map(chapLine).filter(Boolean);
const chapGood = (xs) => xs.length >= 3 && xs[0][0] === 0 && xs.every((x, i) => !i || x[0] - xs[i - 1][0] >= 10);
const cutKey = () => `hh:cuts:${S.card.date}`;
function chapSave({ log, end, started, cuts = [], rec = null }) {
  const old = LS.get(chapKey(), null), xs = chaptersFrom(log, end).map(([s, n]) => [s, n.length > 90 ? `${n.slice(0, 89).trim()}…` : n]);
  // looking through the cards later doesn't replace the times from a real recording
  if (xs.length < 2 || end < 60 || (old && old.started && !started)) return;
  LS.set(chapKey(), { text: chapText(xs), started }); LS.set(cutKey(), { started, cuts, ...(rec ? { rec } : {}) }); S.prefs.vsetOpen = true; render();
}
function chapHtml() {
  const c = LS.get(chapKey(), null), xs = chapList();
  if (!c) return '<h3>Chapters</h3><p class="note">Press S in the recording view when you start recording in OBS. Your chapter times show up here when you close it, with one for each track.</p>';
  return `<h3>Chapters</h3>${c.started ? '' : '<p class="note">The clock wasn\'t started, so these count from when you opened the recording view.</p>'}<textarea class="vlinks chap" data-chap aria-label="Chapters">${esc(c.text)}</textarea>
    ${chapGood(xs) ? '' : '<p class="note vneed">YouTube needs at least 3 chapters, the first at 0:00, and 10 seconds or more in each. These stay out of the description until then.</p>'}
    <div class="row"><label class="note">Cut or added time at the start? Move the rest by <input class="txt num" type="number" step="1" id="chapBy" value="0"> seconds</label><button type="button" class="btn small" data-act="ch-shift">Move</button><button type="button" class="btn small" data-act="ch-del">Clear</button></div>`;
}
// ---- how the last picks did (v111): the most recent earlier day with graded bets, at most a week back ----
function vidRecap() {
  const now = cardDate({ date: S.card.date }), ev = ytEvenings().find(([d, ts]) => cardDate({ date: d }) < now && ts.some((t) => ytCount(t.st)));
  if (!ev || now - cardDate({ date: ev[0] }) > 7.5 * 864e5) return null;
  const g = ev[1].filter((t) => ytCount(t.st)).map((t) => gradeTrack({ ...t, unit: stUnit(t.st), card: peekCard(t.key), tidy: tc })), all = g.flatMap((t) => t.bets), s = sumBets(all); if (!s.n) return null;
  const sg = (u) => `${u > 0 ? '+' : ''}${uText(u)}`, wait = all.filter((b) => ['noresult', 'nopay'].includes(b.status)).length;
  const row = (b, track) => ({ title: `${track ? `${shortTrack(track)} ` : ''}R${betWhere(b.m, b.n)} ${b.m.races ? b.m.name : track ? '' : betName(b.m)}`.trim(), text: betText(b.m, b.m.shape === 'one'), units: counted(b) ? sg(units(b.back - b.cost, b.unit)) : '',
    res: b.status === 'paid' ? `Paid ${dollars(b.back)}` : { lost: 'Lost', refund: 'Refunded', noprice: 'No price listed' }[b.status] || 'No result yet', c: b.status === 'paid' ? 'win' : '' });
  const day = new Date(ev[0]).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return { date: ev[0], day, line: `${s.hit} of ${s.n} bets cashed,`, net: sg(s.u), wait: wait ? `${wait} still without a result.` : '', pods: g.flatMap((t) => t.bets.filter((b) => b.pod).map((b) => row(b, t.track))),
    tracks: g.map((t) => ({ track: t.track, rows: t.bets.filter((b) => !b.pod).map((b) => row(b)) })).filter((t) => t.rows.length) };
}
// ---- title, thumbnail and Shorts (v111) ----
const vidDay = () => new Date(S.card.date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const dayBets = (k, st) => gradeTrack({ unit: stUnit(st), track: k.split('|')[0], date: S.card.date, st, card: k === S.key ? S.card : peekCard(k), tidy: tc }).bets;
const vidMarked = () => dayCards().map(([k]) => [k, k === S.key ? S.st : LS.peek(stateKey(k), {})]).filter(([k, st]) => ytCount(st) && dayBets(k, st).some((b) => !b.dead));
const titleKey = () => `hh:title:${S.card.date}`;
function vidTitle() {
  const mine = LS.get(titleKey(), ''); if (mine) return mine;
  const ts = vidMarked().map(([k]) => shortTrack(k.split('|')[0])), list = ts.length > 1 ? `${ts.slice(0, -1).join(', ')} & ${ts[ts.length - 1]}` : ts[0] || '', news = newsReady().length;
  const head = `${news ? `Harness Racing News${ts.length ? ' & Picks' : ''}` : 'Harness Racing Picks'}, ${new Date(S.card.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`, full = list ? `${head}: ${list}` : head;
  return full.length <= 100 ? full : `${head}: ${ts.length} Tracks`;
}
const vidPods = () => vidMarked().map(([k, st]) => { const m = podOf(st); if (!m || dayBets(k, st).some((b) => b.dead && b.m.id === m.id)) return null; const hit = Object.keys(st.yt || {}).find((n) => ytList(st, n).some((x) => x.id === m.id)); return { k, track: k.split('|')[0], n: +hit, num: PL(m.o[0]), horse: (m.nm || {})[m.o[0]] || '' }; }).filter(Boolean);
function vidShow(c, note) { const el = $('#vidPrev'); if (!el) return; el.innerHTML = `<p class="note" role="status">${esc(note)}</p>`; c.className = 'vprev'; el.appendChild(c); }
const thumbCanvas = (p) => thumbnail({ day: vidDay(), channel: S.prefs.ytChan || '', news: newsReady().length > 0, tracks: vidMarked().map(([k]) => shortTrack(k.split('|')[0])), pod: p && { num: p.num, horse: p.horse, where: `Pick of the Day, ${shortTrack(p.track)} race ${p.n}` } });
async function vidThumb() {
  const pods = vidPods(), v = ($('#thPod') || {}).value, p = v === '' ? null : pods.find((x) => x.k === v) || null, day = ymd(cardDate({ date: S.card.date }));
  const c = thumbCanvas(p);
  const path = await saveBlob(await png(c), `thumbnail-${day}.png`, 'export'); vidShow(c, DESK ? `Saved: ${path}` : 'Saved to your downloads.');
}
const fileTrack = (t) => shortTrack(t).toLowerCase().replace(/[^a-z0-9]+/g, '-');
const dayYmd = () => ymd(cardDate({ date: S.card.date }));
// a list of picks for a Short: one track's, or every track's Pick of the Day (key 'pods')
async function vidPicksSave(key) {
  const ts = vidTracks(), t = ts.find((x) => x.key === key), sm = (xs) => uText(Math.round(xs.reduce((a, x) => a + x, 0) * 100) / 100), tag = `Picks for ${vidDay()}`, channel = S.prefs.ytChan || '';
  const pods = ts.flatMap((x) => x.races.filter((q) => q.pod).map((q) => ({ t: `${shortTrack(x.track)} race ${q.n}`, text: `#${q.num} ${q.horse}`, u: q.bets[0].units })));
  if (!t && !pods.length) return;
  const rows = t ? t.rows.filter((x) => !x.off).sort((a, b) => !!b.pod - !!a.pod || (a.k === 's' ? 0 : 1) - (b.k === 's' ? 0 : 1)).map((q) => ({ t: q.title + (q.pod ? ', Pick of the Day' : ''), text: q.text, u: q.units, hot: q.pod })) : pods;
  const c = picksCard({ tag, title: t ? t.track : 'Picks of the Day', rows, total: t ? t.units : sm(pods.map((q) => parseFloat(q.u))), channel });
  const path = await saveBlob(await png(c), `short-${t ? `${fileTrack(t.track)}-all` : 'picks-of-the-day'}-${dayYmd()}.png`, 'export'); vidShow(c, DESK ? `Saved: ${path}` : 'Saved to your downloads.');
}
// when each screen was up in the recording, and the pictures that go with it, so Shorts can be cut from the long video
const cutsBlob = (q) => new Blob([JSON.stringify({ kind: 'clip-times', date: dayYmd(), clock_started_with_recording: !!q.started, times: 'seconds from the start of the recording', end_card: `short-end-${dayYmd()}.png`,
  clips: q.cuts.map((c) => ({ ...c, short_card: c.pick_of_the_day ? `short-${fileTrack(c.track)}-${dayYmd()}.png` : '' })) }, null, 1)], { type: 'application/json' });
function shortFor(t) {
  const r = t.races.find((x) => x.pod); if (!r) return null;
  const st = (k) => r.stats.find((x) => x.k === k) || {}, b = r.bets[0];
  return shortCard({ track: t.track, n: r.n, num: r.num, horse: r.horse, her: r.her, channel: S.prefs.ytChan || '', sub: r.scratched ? 'Scratched' : [st('ml').v ? `${st('ml').v} morning line` : '', st('win').v ? `${st('win').v} to win` : ''].filter(Boolean).join('  ·  '),
    tiles: r.stats.filter((x) => r.sel.s.includes(x.k) && !['ml', 'win', 'top3'].includes(x.k) && x.v), pros: reasons(r, r.sel), cons: r.sel.c.map(say), bet: `${b.title}: ${b.text}`, units: b.units });
}
const endFor = (ts) => endCard({ channel: S.prefs.ytChan || '', day: vidDay(), tracks: ts.map((t) => shortTrack(t.track)), n: ts.reduce((a, t) => a + t.rows.filter((x) => !x.off).length, 0), news: newsReady().length > 0 });
// everything a day's Shorts need: each Pick of the Day's card, the closing card, and when each was up in the recording
async function vidShortsSave() {
  const ts = vidTracks(), day = dayYmd(), files = ts.map((t) => [shortFor(t), `short-${fileTrack(t.track)}-${day}.png`]).filter(([c]) => c), pics = files.map(([c]) => c); if (!files.length) return;
  const end = endFor(ts), q = LS.get(cutKey(), null);
  files.push([end, `short-end-${day}.png`]); const names = [];
  for (const [c, name] of files) { names.push(await saveBlob(await png(c), name, 'export')); await new Promise((r) => setTimeout(r, 400)); }   // back-to-back downloads can be dropped
  if (q) names.push(await saveBlob(cutsBlob(q), `clip-times-${day}.json`, 'export'));
  vidShow(pics[0], DESK ? `Saved: ${names.join(', ')}` : `Saved ${files.length} pictures${q ? ' and the clip times' : ''} to your downloads.${q ? '' : ' Clip times are added once you record.'} If only one arrived, allow multiple downloads for this site.`);
  for (const c of [...pics.slice(1), end]) { c.className = 'vprev'; $('#vidPrev').appendChild(c); }
}
// ---- OBS settings (v111): kept under their own name so they are never part of an export ----
const OBS_KEY = 'hh:obs', obsCfg = () => LS.get(OBS_KEY, null);
async function obsSet(btn) {
  const port = +$('#obsPort').value || 4455, pw = $('#obsPw').value || (obsCfg() || {}).pw || '', out = $('#obsMsg'); btn.disabled = true; out.textContent = 'Connecting. If Chrome asks about apps on this device, allow it.';
  try {
    const o = await obsConnect({ port, pw }), scenes = await obsScenes(o); o.close(); const old = obsCfg() || {}, keep = (k, re) => (old[k] != null && (old[k] === '' || scenes.includes(old[k])) ? old[k] : scenes.find((x) => re.test(x)) || '');
    LS.set(OBS_KEY, { port, pw, scenes, open: keep('open', /full/i), card: keep('card', /small/i), plain: keep('plain', /no cam/i) }); render(); $('#obsMsg').textContent = 'Connected. Check the three scenes below.';
  } catch (e) { out.textContent = e.message; btn.disabled = false; }
}
function obsHtml() {
  const c = obsCfg(), pick = (k, l) => `<label class="note">${l} <select data-obs="${k}"><option value="">Don't switch</option>${c.scenes.map((x) => `<option ${c[k] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
  return `<h4>OBS</h4><p class="note">Lets the recording view start OBS, run the clock and switch scenes with the cards. In OBS, open Tools, then WebSocket Server Settings, and turn the server on.</p>
    <div class="row"><label class="note">Port <input class="txt num" id="obsPort" type="number" value="${c ? c.port : 4455}"></label><label class="note">Password <input class="txt" id="obsPw" type="password" autocomplete="off" placeholder="${c && c.pw ? 'Saved in this browser' : 'From that OBS window'}"></label><button type="button" class="btn small" data-act="obs-set">${c ? 'Reconnect' : 'Connect'}</button>${c ? '<button type="button" class="btn small" data-act="obs-off">Stop using OBS</button>' : ''}</div><p class="note" id="obsMsg" role="status"></p>
    ${c ? `<div class="obsc">${pick('open', 'Opening screen')}${pick('card', 'Screens with the camera box')}${pick('plain', 'Screens without it')}</div>` : ''}`;
}
// everything about the video that isn't a pick, folded away so the picks stay near the top
// v126 (Marshall, Dec 31): 30 to 45 seconds a race for now, longer on the big days
const vidPace = () => { const [a, b] = S.prefs.vidPace || []; return a > 0 && b >= a ? [a, b] : [30, 45]; };
function vidSetupHtml() {
  const n = newsAll().length, rc = vidRecap(), pods = vidPods(), any = vidMarked().length || newsReady().length;
  return `<details class="panel vset" ${S.prefs.vsetOpen ? 'open' : ''}><summary><b>Video setup</b> <span class="muted">news${n ? ` (${n} stor${n === 1 ? 'y' : 'ies'})` : ''}, results, title, thumbnail, chapters and description</span></summary>
    ${newsHtml()}
    <h3>Results from the last picks</h3>${rc ? `<label class="row note"><input type="checkbox" data-vrecap ${S.prefs.vidRecap === false ? '' : 'checked'}> Show ${esc(rc.date)}: ${esc(rc.line)} ${esc(rc.net)}${rc.wait ? `. ${esc(rc.wait)}` : ''}</label>` : '<p class="note">Nothing to show yet. Once results are in for an earlier day with marked bets, that day goes in the video after the news.</p>'}
    ${any ? `<h3>Title and pictures</h3><label class="note" for="vidTitle">Title</label><div class="row"><input class="txt vtitle" id="vidTitle" maxlength="100" value="${esc(vidTitle())}" data-vtitle><button type="button" class="btn small" data-act="vt-copy">Copy title</button></div>
    <div class="row">${pods.length ? `<label class="note">Thumbnail shows <select id="thPod">${pods.map((p) => `<option value="${esc(p.k)}">#${esc(p.num)} ${esc(p.horse)}, ${esc(shortTrack(p.track))}</option>`).join('')}<option value="">no pick</option></select></label>` : ''}<button type="button" class="btn small" data-act="vt-thumb">Save thumbnail</button></div>
    <h4>Everything in one file</h4><p class="note">The thumbnail, Shorts cards, title, description, chapters and clip times in one zip for Claude Code. Save it after you record.</p><div class="row"><button type="button" class="btn small primary" data-act="vd-kit">Save video kit</button></div>
    <h4>Shorts</h4><p class="note">A tall card for each Pick of the Day with room for your camera underneath, a closing card for the full video, and the clip times.</p><div class="row">${pods.length ? '<button type="button" class="btn small" data-act="vt-shorts">Save Shorts files</button>' : ''}<span class="note">Or a list of picks:</span>${vidMarked().map(([k]) => `<button type="button" class="btn small" data-act="vt-picks" data-k="${esc(k)}">${esc(shortTrack(k.split('|')[0]))}</button>`).join('')}${pods.length > 1 ? '<button type="button" class="btn small" data-act="vt-picks" data-k="pods">Every Pick of the Day</button>' : ''}</div><div id="vidPrev"></div>` : ''}
    ${chapHtml()}
    <h3>Description</h3><button type="button" class="btn small" data-act="vd-desc">Copy description</button> <span class="note">Your links, chapters, the articles and every bet.</span>
    <h3>Set once</h3>
    <div class="ytchan"><label>Channel name <input class="txt" type="text" maxlength="40" value="${esc(S.prefs.ytChan || '')}" data-ytchan placeholder="Shown before the picks"></label></div>
    <div class="ytchan">Seconds for each race: <label><input class="txt vpace" type="number" min="5" max="600" value="${vidPace()[0]}" data-vpace="0" aria-label="Shortest"></label> to <label><input class="txt vpace" type="number" min="5" max="600" value="${vidPace()[1]}" data-vpace="1" aria-label="Longest"></label> <span class="note">Your notes window times each card against this.</span></div>
    <div class="ytchan"><label>Background <select data-rvlook>${[['green', 'Green'], ['light', 'Light'], ['dark', 'Black']].map(([k, l]) => `<option value="${k}" ${(S.prefs.rvLook || 'green') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <label class="note" for="ytLinks">Links for every video's description, such as your Google Sheet. One on each line.</label><textarea class="vlinks" id="ytLinks" data-ytlinks>${esc(S.prefs.ytLinks || '')}</textarea>
    ${obsHtml()}</details>`;
}
function newsEdit(fn) { const xs = newsAll(); LS.set(newsKey(), (fn(xs) || xs).map((x) => (x.id ? x : { ...x, id: newId() }))); }
// ---- his notes on each card (v112), kept by date: { card: { point: { t: text, at: when } } } ----
const jotKey = (d = S.card.date) => `hh:vnotes:${d}`;
const jots = { get: (c) => Object.fromEntries(Object.entries((LS.get(jotKey(), {}) || {})[c] || {}).map(([k, v]) => [k, v.t])), set: (c, k, t) => { const all = LS.get(jotKey(), {}) || {}; all[c] = { ...all[c], [k]: { t, at: Date.now() } }; LS.set(jotKey(), all); } };
// rewording a key point keeps the note that was under it
function jotMove(id, was, now) { const a = was.split('\n').map(ptClean).filter(Boolean), b = now.split('\n').map(ptClean).filter(Boolean), have = jots.get(`n:${id}`); if (a.length === b.length) a.forEach((t, i) => { if (t !== b[i] && have[t] && !b.includes(t) && !have[b[i]]) { jots.set(`n:${id}`, b[i], have[t]); jots.set(`n:${id}`, t, ''); } }); }
// the text for the video's description: his standing links, the stories with their links, and every bet
function vidDescription() {
  const ts = vidTracks(), news = newsReady().filter((x) => x.url), L = [`Harness racing picks for ${S.card.date}`, ''];
  if (S.prefs.ytLinks) L.push(S.prefs.ytLinks.trim(), '');
  const ch = chapList(); if (chapGood(ch)) L.push('Chapters:', chapText(ch), '');
  if (news.length) { L.push('Articles we talked about:'); for (const x of news.filter((y, i) => news.findIndex((z) => z.url === y.url) === i)) L.push(`${x.h}${x.src ? ` (${x.src})` : ''}`, x.url); L.push(''); }
  for (const t of ts) { L.push(`${t.track}, ${t.units}`); for (const k of ['s', 'x']) for (const r of t.rows.filter((y) => y.k === k)) L.push(`${r.title}: ${r.text}, ${r.units}`); L.push(''); }
  if (ts.length) L.push(`Total: ${vidTotal(ts)}. 1 unit is 1% of the bankroll.`);
  L.push('These are opinions, not guarantees. Please bet responsibly.');
  return L.join('\n').replace(/[<>]/g, '');   // YouTube won't save a description with angle brackets
}
// v117 (Marshall, Dec 30): what still needs a look before recording, in one place. Nothing here stops him from recording
function readyHtml(ts) {
  const out = [], add = (text, btn = '') => out.push(`<li><span>${text}</span>${btn}</li>`), bets = ts.flatMap((t) => t.bets.map((b) => [t, b])), nm = ([t, b]) => `${esc(shortTrack(t.track))} race ${betWhere(b.m, b.n)}, ${esc(betText(b.m, true))}`;
  if (bets.some(([, b]) => counted(b))) return '';   // the races have been run: this is about getting ready
  const cut = LS.get(cutKey(), null); if (cut && cut.started) add('<b>Recorded.</b> Save the video kit for Claude Code: the thumbnail, Shorts cards, title, description, chapters and clip times in one file.', '<button type="button" class="btn small primary" data-act="vd-kit">Save video kit</button>');
  const off = bets.filter(([, b]) => b.dead), live = bets.filter(([, b]) => !b.dead);
  if (off.length) add(`<b>Scratched, so left out of the video:</b> ${[...new Set(off.map(nm))].join('; ')}`);
  for (const t of ts) {
    if (!t.bets.some((b) => !b.dead)) { add(`Every bet at <b>${esc(t.track)}</b> is off, so that track isn't in the video.`); continue; }
    if (!t.pod || !t.pod.dead) continue;   // v126: no Pick of the Day is fine, it just isn't in the video
    const best = t.bets.filter((b) => b.m.kind === 'best' && !b.dead);
    add(`<b>${esc(t.track)}</b> has no Pick of the Day now that he scratched.${best.length ? '' : ' Mark a best bet if you want one.'}`, best.map((b) => `<button type="button" class="btn small" data-ytpod="${esc(b.m.id)}" data-ytkey="${esc(t.key)}">Use ${esc(betText(b.m, true))}</button>`).join(' '));
  }
  const loose = live.filter(([, b]) => !b.m.lock && b.status === 'noresult').length;
  if (loose) add(`${loose === live.length ? "Your picks haven't" : `${loose} bet${loose === 1 ? " hasn't" : "s haven't"}`} been exported yet. Export before the first race so the record shows when you made them.`, '<button type="button" class="btn small" data-act="yt-open">Export picks</button>');
  const nolink = newsAll().filter((x) => x.h && !newsUrl(x.url || '')).length; if (nolink) add(`${nolink} news stor${nolink === 1 ? 'y needs its' : 'ies need their'} article link before ${nolink === 1 ? 'it goes' : 'they go'} in the video.`, '<button type="button" class="btn small" data-act="vset-go">Fix</button>');
  if (!S.prefs.ytChan) add('Your channel name is blank.', '<button type="button" class="btn small" data-act="vset-go">Add it</button>');
  return `<section class="ytready">${out.length ? `<ul>${out.join('')}</ul>` : `<p class="note">All set: ${live.length} bet${live.length === 1 ? '' : 's'}, ${newsReady().length || 'no'} news stor${newsReady().length === 1 ? 'y' : 'ies'}.</p>`}</section>`;
}
// everything the video needs after recording, in one file (js/kit.js)
const timeSec = (ms) => (ms ? `${timeText(ms)}:${two2(new Date(ms).getSeconds())}` : null);
async function vidKitSave() {
  const el = $('#vidPrev'), say2 = (x) => { if (el) el.innerHTML = `<p class="note" role="status">${esc(x)}</p>`; }; say2('Making the kit...');
  const ts = vidTracks(), day = dayYmd(), q = LS.get(cutKey(), null), pods = vidPods(), v = ($('#thPod') || {}).value, p = v === '' ? null : pods.find((x) => x.k === v) || pods[0] || null, ch = chapList(), files = [], news = newsReady();
  files.push(['thumbnail.png', await png(thumbCanvas(p))]);
  const shorts = []; for (const t of ts) { const c = shortFor(t), r = t.races.find((x) => x.pod); if (!c) continue; const name = `shorts/short-${fileTrack(t.track)}-${day}.png`; files.push([name, await png(c)]); const cut = q && q.cuts.find((x) => x.pick_of_the_day && x.track === t.track); shorts.push({ card: name, end_card: `shorts/short-end-${day}.png`, track: t.track, race: r.n, horse: `#${r.num} ${r.horse}`, start: cut ? cut.start : null, end: cut ? cut.end : null }); }
  if (ts.length) files.push([`shorts/short-end-${day}.png`, await png(endFor(ts))]);
  const title = vidTitle(), desc = vidDescription();
  files.push(['title.txt', title], ['description.txt', desc]); if (ch.length) files.push(['chapters.txt', chapText(ch)]); if (q) files.push(['clip-times.json', cutsBlob(q)]);
  files.unshift(['kit.json', JSON.stringify({ kind: 'video-kit', kit: 1, site_version: APP_VER, date: day, made_at: timeText(Date.now()), channel: S.prefs.ytChan || '', title, recorded: !!(q && q.started), recording: q && q.rec ? { file: q.rec.file || null, started_at: timeSec(q.rec.started_at), stopped_at: timeSec(q.rec.stopped_at) } : null, times: 'seconds from the start of the recording',
    chapters: ch.map(([s, name]) => ({ start: s, name })), chapters_ok_for_youtube: chapGood(ch), shorts, screens: q ? q.cuts : [], news: news.map((x) => ({ headline: x.h, source: x.src, link: x.url })), files: files.map(([n]) => n) }, null, 1)]);
  const path = await saveBlob(await zip(files), `video-kit-${day}.zip`, 'export');
  say2(`${DESK ? `Saved: ${path}` : `Saved video-kit-${day}.zip to your downloads`}. ${files.length} files.${q && q.started ? '' : q ? " The clip times count from when you opened the recording view, because the clock wasn't started with the recording." : ' Record first and save it again to include the clip times and chapters.'}`);
}
function vidOpen(key = null, n = null, prep = false) {
  if (newsAll().some((x) => !x.id)) newsEdit((xs) => xs);
  const ts = vidTracks(), news = newsReady(); if (!ts.length && !news.length) return;
  const slides = buildSlides(ts, { date: S.card.date, channel: S.prefs.ytChan || '', total: vidTotal(ts), made: vidMade(), off: vidOff(), news, recap: S.prefs.vidRecap === false ? null : vidRecap() }), track = n != null ? (ts.find((t) => t.key === key) || {}).track : null;
  openRecording(slides, n != null ? Math.max(0, slides.findIndex((x) => x.t === 'race' && x.track === track && x.n === n)) : 0, { desk: !!DESK, look: S.prefs.rvLook || 'green', done: prep ? null : chapSave, obs: obsCfg(), jots, prep, pace: vidPace() });
}

// v98: marked bets for this date, to load on another computer
function ytSave() {
  const out = { kind: 'marked-bets', saved: new Date().toISOString(), date: S.card.date, cards: {}, news: newsAll(), vnotes: LS.get(jotKey(), {}) };
  for (const [k, c] of dayCards()) { const st = k === S.key ? S.st : LS.get(stateKey(k), {}); if (ytCount(st) || (st.ytGone || []).length) out.cards[k] = { track: c.track, date: S.card.date, marks: marksOf(st) }; }
  const d = new Date(S.card.date), day = isNaN(d) ? 'bets' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, name = `marked-bets-${day}.json`;
  const blob = new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' });
  if (DESK) saveBlob(blob, name, 'export').then((path) => { S._ytMsg = `Saved to ${path}. Open YT Picks on the other computer and press Load marked bets.`; ytRefresh(); });
  else { saveBlob(blob, name); S._ytMsg = `Saved ${name}. Email it to yourself, then open YT Picks on the other computer and press Load marked bets.`; ytRefresh(); }
}
// Bets for a program that isn't loaded here yet wait under its name and show up once it is
function ytLoad(data) {
  if (!data || data.kind !== 'marked-bets' || !data.cards || typeof data.cards !== 'object') return "That isn't a marked bets file. Use the one made by Save marked bets.";
  const got = [], wait = []; let had = 0, other = '';
  for (const [k, v] of Object.entries(data.cards)) {
    if (!v || !v.marks || !/^[^|]+\|[^|]+$/.test(k)) continue;
    const mine = k === S.key, st = mine ? S.st : { scratches: {}, notes: {}, results: {}, snaps: {}, picks: {}, played: {}, ...LS.get(stateKey(k), {}) }, r = mergeMarks(st, v.marks), track = k.split('|')[0], day = k.split('|')[1];
    if (mine) saveState(); else LS.set(stateKey(k), st);
    had += r.had; if (r.added) got.push(`${shortTrack(track)} ${r.added}`);
    if (!LS.peek(CARDS_KEY, {})[k]) wait.push(shortTrack(track)); else if (S.card && day !== S.card.date) other = day;
  }
  // the day's news comes along; a story already here (same link or headline) is left as it is
  let told = 0;
  if (Array.isArray(data.news) && data.date) { const xs = LS.get(newsKey(data.date), []); for (const x of data.news) if (x && (x.h || x.url) && !xs.some((y) => (x.id && y.id === x.id) || (y.url === x.url && y.h === x.h) || (!x.url && x.h && y.h === x.h))) { xs.push({ id: String(x.id || newId()), h: String(x.h || ''), url: newsUrl(x.url || ''), src: String(x.src || ''), pts: String(x.pts || ''), note: String(x.note || '') }); told++; } if (told) LS.set(newsKey(data.date), xs); }
  // his notes on the cards: whichever computer wrote a note last wins
  let jn = 0;
  if (data.vnotes && typeof data.vnotes === 'object' && data.date) { const all = LS.get(jotKey(data.date), {}) || {}; for (const [c, ks] of Object.entries(data.vnotes)) for (const [k, v] of Object.entries(ks || {})) { const old = (all[c] || {})[k]; if (v && typeof v.t === 'string' && (!old || (+v.at || 0) > old.at) && v.t !== (old ? old.t : '')) { all[c] = { ...all[c], [k]: { t: v.t, at: +v.at || 0 } }; jn++; } } if (jn) LS.set(jotKey(data.date), all); }
  if (!got.length && !had && !told && !jn) return 'There was nothing new in that file.';
  return [told ? `News stories added: ${told}.` : '', jn ? `Card notes added: ${jn}.` : '', got.length ? `Bets added: ${got.join(', ')}.` : told || jn ? '' : 'Nothing new to add.', had ? `${had} ${had === 1 ? 'was' : 'were'} already here.` : '', wait.length ? `Add the ${wait.join(' and ')} program for ${data.date} to see ${wait.length === 1 ? 'its' : 'their'} bets.` : '', other ? `They are for ${other}, so open that day to see them.` : ''].filter(Boolean).join(' ');
}
// a double or Pick 3-6 ticket from the Pick 3/4/5 page, saved as it stands
function ytTicket(t) { return { id: newId(), name: t.b.name, races: t.b.races, base: t.base, at: Date.now(), legs: t.legs.map((l) => ({ n: l.n, sel: [...l.sel], nm: Object.fromEntries(l.sel.map((p) => [p, ytName(raceOf(l.n))(p)])) })) }; }
function ytTicketToggle(id) {
  const b = S.bets.find((x) => x.id === id); if (!b) return;
  const m = ytTicket(pickPlan(b).t), cur = (S.st.ytm || []).find((x) => sameBet(x, m));
  if (cur) { if (ytHeld(cur)) { alert('This ticket is locked by your picks export. Unlock it on the YT Picks tab first.'); return; } ytDrop(S.st, 0, cur); S.st.ytm = S.st.ytm.filter((x) => x !== cur); } else { if (tixRan(b)) m.late = true; (S.st.ytm = S.st.ytm || []).push(ytBack(S.st, m)); }
  saveState(); render();
}
// every evening on this device: { date label: [{ key, track, st }] }, newest first
function ytEvenings() {
  const by = new Map(), add = (k, st) => { const i = k.indexOf('|'), track = k.slice(0, i), date = k.slice(i + 1); if (!cardDate({ date }) || isNaN(new Date(date))) return; if (!by.has(date)) by.set(date, []); if (!by.get(date).some((x) => x.key === k)) by.get(date).push({ key: k, track, date, st }); };
  if (S.key) add(S.key, S.st);
  for (const [k, st] of allStates()) if (k !== S.key && (hasCard(k) || Object.values(st.results || {}).some((f) => (f || []).some(Boolean)))) add(k, st);
  for (const k of Object.keys(LS.peek(CARDS_KEY, {}))) if (k !== S.key) add(k, LS.peek(stateKey(k), {}));
  return [...by].sort((a, b) => cardDate({ date: b[0] }) - cardDate({ date: a[0] }));
}
// v99: bets taken off after an export. Their track has to stay in the next file, or the record never hears they were removed
const ytOff = (st) => (st.ytGone || []).filter((m) => m.c).length;
function openYt(date, keep) {
  const d = $('#ytDlg'), ev = ytEvenings(); if (!d) return;
  if (!ev.length) { alert('Load a program or enter some results first.'); return; }
  const cur = ev.find(([x]) => x === date) || ev.find(([x]) => S.card && x === S.card.date) || ev[0], ts = cur[1];
  const picked = (t) => (keep ? keep.has(t.key) : ts.length <= 3 || ytCount(t.st) > 0 || ytOff(t.st) > 0);   // 3 or fewer: all of them (his rule)
  const line = (t) => {
    const body = peekCard(t.key), ran = Object.entries(t.st.results || {}).filter(([, f]) => (f || []).some(Boolean)), paid = ran.filter(([n]) => (t.st.payouts || {})[n]).length, b = ytCount(t.st);
    return `${b} bet${b === 1 ? '' : 's'} marked${ytOff(t.st) ? `, ${ytOff(t.st)} removed` : ''} · ${ran.length}${body ? ` of ${body.races.length}` : ''} results · ${!ran.length ? 'no payouts yet' : paid === ran.length ? 'all payouts in' : `<b class="no">${ran.length - paid} without payouts</b>`}`;
  };
  d.innerHTML = `<div class="yt-dh"><h2>YouTube export</h2><button class="btn small" data-act="yt-close">Close</button></div>
    <label class="yt-date">Evening <select data-ytdate>${ev.map(([x]) => `<option ${x === cur[0] ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
    <fieldset><legend>Tracks to include</legend>${ts.map((t) => `<label class="yt-tr"><input type="checkbox" data-yttrack="${esc(t.key)}" ${picked(t) ? 'checked' : ''}><span><b>${esc(t.track)}</b><small>${line(t)}</small></span></label>`).join('')}</fieldset>
    <fieldset><legend>Files</legend>${YT_FILES.map(([k, l, s]) => `<label class="yt-tr"><input type="checkbox" data-ytfile="${k}" ${(S.prefs.ytFiles || {})[k] === false ? '' : 'checked'}><span><b>${l}</b><small>${s}</small></span></label>`).join('')}</fieldset>
    <div class="row"><button class="btn primary" data-act="yt-files">Download</button></div>
    <p class="note" id="ytMsg">Export before the races for a list of picks. That locks your marked bets, so changes made after it are noted. Export again once results and payouts are in for the money. Races without payouts are listed but not counted.</p>`;
  if (!d.open) d.showModal();
}
const YT_FILES = [['bets', 'Marked bets, to read', 'Picks of the Day, every bet, and before the races the horses with pros and cons', 'youtube-bets', betsFile], ['betsCsv', 'Marked bets, spreadsheet', 'One row per bet with its ID', 'youtube-bets', betsCsv],
  ['picks', 'Every race, to read', '$2 across on our top pick in every race', 'youtube-every-race', picksFile], ['picksCsv', 'Every race, spreadsheet', 'One row per race with its ID', 'youtube-every-race', picksCsv]];
async function ytExport() {
  const date = $('[data-ytdate]').value, want = new Set([...document.querySelectorAll('[data-yttrack]:checked')].map((x) => x.dataset.yttrack)), msg = $('#ytMsg');
  const ts = (ytEvenings().find(([x]) => x === date) || [0, []])[1].filter((t) => want.has(t.key));
  if (!ts.length) { msg.innerHTML = '<b class="no">Tick at least one track.</b>'; return; }
  const on = Object.fromEntries([...document.querySelectorAll('[data-ytfile]')].map((x) => [x.dataset.ytfile, x.checked])); if (!Object.values(on).some(Boolean)) { msg.innerHTML = '<b class="no">Tick at least one file.</b>'; return; }
  S.prefs.ytFiles = on; LS.set(PREF_KEY, S.prefs);
  const seal = on.bets || on.betsCsv;
  // tracks that aren't open may not have today's picks saved yet
  for (const t of ts) if (hasCard(t.key)) { if (t.key === S.key) { ytMint(S.key, S.st); saveState(); if (seal) ytSeal(); t.details = ytDetails(); } else { t.details = withCard(t.key, () => { lockPicks(); ytMint(S.key, S.st); saveState(); if (seal) ytSeal(); return ytDetails(); }); t.st = LS.get(stateKey(t.key), t.st); } }
  else if (seal) { ytEdit(t.key, (st) => { mintIds(st, ytMint(t.key, st)); st.ytUnit = stUnit(st); }); t.st = t.key === S.key ? S.st : LS.get(stateKey(t.key), t.st); }   // the program itself is gone, only its results are left
  const g = ts.map((t) => gradeTrack({ ...t, unit: stUnit(t.st), card: peekCard(t.key), tidy: tc })), day = ymd(cardDate({ date })), end = stageOf(g) === 'picks' ? 'picks' : 'results';
  // v126: Monticello sent on its own had the same file name as the morning's three tracks
  const rest = ((ytEvenings().find(([x]) => x === date) || [0, []])[1]).filter((t) => !want.has(t.key) && (ytCount(t.st) || ytOff(t.st))).map((t) => t.track), part = rest.length ? `-${ts.map((t) => fileTrack(t.track)).join('-')}`.slice(0, 60) : ''; g.rest = rest;
  const files = YT_FILES.filter(([k]) => on[k]).map(([k, , , f, make]) => [k, `${f}-${day}-${end}${part}.${/Csv/.test(k) ? 'csv' : 'md'}`, make]);
  const paths = [], now = Date.now();
  for (const [i, [k, name, make]] of files.entries()) {
    if (i) await new Promise((r) => setTimeout(r, 400));   // back-to-back downloads can be dropped
    paths.push(await saveBlob(new Blob([make(date, g, now)], { type: /Csv/.test(k) ? 'text/csv' : 'text/markdown' }), name, 'export'));
  }
  msg.textContent = DESK ? `Saved: ${paths.join(', ')}` : `Downloaded ${files.map(([, n]) => n).join(', ')}.${files.length > 1 ? ' If only one arrived, allow multiple downloads for this site and try again.' : ''}`;
  // v116: a scratch the results page doesn't name and nobody ticked would be graded as a loss, so say which ones were found
  if (end === 'results') {
    const all = g.flatMap((t) => t.bets.map((b) => [t, b])), at = ([t, b]) => `${t.track} race ${betWhere(b.m, b.n)}, ${betText(b.m, true)}`;
    const back = all.filter(([, b]) => b.status === 'refund').map(at), cut = all.filter(([, b]) => b.status !== 'refund' && b.notes.some((x) => /scratched/.test(x))).map(at), open = all.filter(([, b]) => !counted(b) && b.status !== 'refund').length;
const odd = all.filter(([, b]) => (b.unseen || []).length).map((x) => `${at(x)}${x[1].m.o.length > 1 ? ` (${x[1].unseen.map((p) => `#${PL(p)}`).join(', ')})` : ''}`);
    msg.innerHTML = `${esc(msg.textContent)}<br><b>Scratches in your bets:</b> ${back.length || cut.length ? [...back.map((x) => `${esc(x)} (refunded)`), ...cut.map((x) => `${esc(x)} (that horse taken out)`)].join('; ') : 'none'}.${odd.length ? `<br><b class="no">Check these. The horse isn't anywhere on the results page:</b> ${odd.map(esc).join('; ')}. If he scratched, open Scratches on his race page, mark him and export again. Until then he counts as a loss.` : ''}${open ? `<br>${open} bet${open === 1 ? '' : 's'} not settled yet.` : ''}`;
  }
}
function renderCard() {
  const c = S.card;
  const best = [...c.races].filter((r) => r.ranked.length > 1).sort((a, b) =>
    (b.confidence - a.confidence) || ((b.ranked[0].pick - b.ranked[1].pick) - (a.ranked[0].pick - a.ranked[1].pick))).slice(0, 3);
  const nScr = Object.values(S.st.scratches).reduce((a, b) => a + b.length, 0);
  return `
  <div class="cardhead">
    <div><h1>${esc(c.track)}</h1><div class="sub">${esc(c.date)} · ${c.races.length} races${nScr ? ` · ${nScr} scratched` : ''} ${wtChanged().length ? ` · <a class="pill key" href="#/settings">Changed weights</a>` : ''}</div></div>
    <div class="row">
      <a class="btn small primary" href="#/results">Enter results</a></div>
  </div>
  <div class="condbar"><span class="note">Track today:</span><div class="seg" role="group" aria-label="Track condition">
    <button data-cond="fast" class="${(S.st.cond || 'fast') === 'fast' ? 'on' : ''}">Fast</button><button data-cond="off" class="${S.st.cond === 'off' ? 'on' : ''}">Off (good / sloppy / muddy)</button></div>
    <span class="note">${S.st.cond === 'off' ? 'Off-track records, sire off-track stats and the off-track post stats now count.' : 'Switch to Off if the track comes up wet — it re-ranks every race.'}</span></div>
  ${cardChangesHtml()}
  ${tonightHtml()}
  ${poolsHtml()}
  ${tonightPlaysHtml()}
  ${playsHtml()}
  ${crossTrackRollup()}
  ${(() => { S._purseTop = topPurseRaces(c); return ''; })()}
  <div class="races">
    ${c.races.map((r) => {
      const rk = r.ranked;
      if (!rk.length) return '';
      const fin = finOf(r.number);
      const pr = S._purseTop.get(r.number);
      return `<div class="rcwrap"><a class="racecard ${r.confidence >= 5 ? 'top' : ''}${fin.length ? ' run' : ''}${pr ? ' bigpurse' : ''}" href="#/race/${r.number}">${pr ? `<span class="purse-tag">${pr === 1 ? 'Top purse' : 'Big purse'}</span>` : ''}
        <div class="rc-head"><div class="rc-num">${r.number}</div>
          <div class="rc-meta">${r.post_time ? `<b>${esc(r.post_time)}</b> · ` : ''}${esc(tc(r.gait))} · ${money(r.purse)}<br>${rk.length} starters</div>
          <div class="rc-conf"><span class="stars">${stars(r.confidence)}</span> <b>${r.confidence}/5</b><br><span title="${esc(underCardTip(r))}"><span class="stars u">${stars(r.undercard)}</span> <span class="muted">undercard</span></span></div>
        </div>
        <div class="rc-pick"><b>#${PL(rk[0].pgm)} ${esc(tc(rk[0].name))}</b> <span class="muted">(${esc(rk[0].ml)}) · ${wpct(rk[0])}%</span>${r.adj && r.adj.changed ? ` <span class="adjmark" title="${esc(r.adj.top ? `Defaults had #${PL(r.adj.before[0])} on top` : `Defaults had #${r.adj.before.map(PL).join('-#')}`)}">⟳ adjusted</span>` : ''}</div>
        <div class="rc-under">Then ${rk.slice(1, 5).map((h) => `#${PL(h.pgm)} ${esc(tc(h.name))}`).join(', ')}</div>${fin.length ? `<div class="rc-result"><b>Result ${fin.map(PL).join('-')}</b>${(() => { const sn = S.st.snaps[r.number]; if (!sn) return ''; const at = fin.indexOf(sn.order[0]); return at === 0 ? ' <span class="settle hit">✓ our pick won</span>' : ` <span class="settle miss">our #${PL(sn.order[0])} ${at > 0 ? ORD[at] : 'off the board'}</span>`; })()}</div>` : ''}
        <div class="rc-plays">${racePools(r.wagers).filter(isBigPool).map((x) => `<span class="pooltag">${esc(x.bet)} ${bigMoney(x.carry || x.pool)}${x.carry ? ' carryover' : ''}</span>`).join('')}${offFavHtml(r)}${racePlaysHtml(r)}</div>
      </a>${ytCtl(r)}</div>`;
    }).join('')}
  </div>`;
}

// v47 (Marshall, Dec 14): the night's headline plays, at the very top of the card. Best Bet (true 33.5%+
// standout), Best Exacta, Best Trifecta, Best Pick N/Double (only when tonight's program actually offers
// one of those — S.bets only ever holds wagers the program itself prints), and two more straight win bets
// liked under the Best Bet. Each exotic nudges toward a race the Best Bet didn't already use (see
// bestExoticOfCard's avoidRace) without forcing a worse pick just to spread out — "preferable from
// different races but understandable if some overlap occurs," per Marshall.
function bestPickOfNight() {
  if (!S.bets.length) return null;
  const plans = S.bets.map((b) => ({ b, t: pickPlan(b).t })).filter((x) => x.t.verdict === 'PLAY');
  if (!plans.length) return null;
  plans.sort((a, b) => (b.t.hit - a.t.hit) || (a.t.cost - b.t.cost));
  return plans[0];
}
// v59 (Marshall, Dec 19): Tonight's Plays and the Summary panel merged into one block, nothing listed twice —
// the headline row (best bet / exacta / trifecta / Pick N) sits on top, the "more" lists underneath skip the
// headline races. Races that already have a result show hit/missed and drop out of the card plan's budget.
// v69: every win chance SHOWN to the reader is the calibrated one (engine's CAL_GAMMA); the betting bars keep
// running on the raw number they were fitted against. See the note in engine.js scoreRace.
const wpct = (h) => Math.round(((h && (h.win_cal ?? h.win_prob)) || 0) * 100);
const finOf = (n) => (S.st.results[n] || []).filter(Boolean).map(Number);
function settleChip(n, kind, x) {
  const fin = finOf(n);
  if (!fin.length) return '';
  let hit = null;
  if (kind === 'win') hit = fin[0] === x;
  else if (x && x.legs && fin.length >= x.legs.length) hit = legsHit(x.legs, fin);
  if (hit == null) return ' <span class="settle">run</span>';
  return hit ? ' <span class="settle hit">✓ hit</span>' : ' <span class="settle miss">✗ missed</span>';
}
function pickSettle(b, t) {
  const legs = (t.legs || []).map((l) => ({ n: l.n, sel: l.sel, fin: finOf(l.n) }));
  if (!legs.length || !legs.some((l) => l.fin.length)) return '';
  if (legs.some((l) => l.fin.length && !l.sel.includes(l.fin[0]))) return ' <span class="settle miss">✗ missed</span>';
  return legs.every((l) => l.fin.length) ? ' <span class="settle hit">✓ hit</span>' : ' <span class="settle">alive</span>';
}
// ---------------- big pools ----------------
// v88 (Marshall, Dec 28): Pick N, superfecta and High 5 pools big enough to be worth a small shot. Only what the program
// prints is known here; a pool drops off once its first race has a result.
const poolsLeft = (card) => bigPools(card).filter((x) => !hasResult(x.race));
const bigMoney = (v) => `$${Math.round(v).toLocaleString('en-US')}`;
const poolTitle = (x) => `R${x.race} ${x.bet}: ${[x.carry ? `${bigMoney(x.carry)} carryover` : '', x.pool ? `${bigMoney(x.pool)} ${x.est ? 'estimated' : 'guaranteed'} pool` : ''].filter(Boolean).join(' + ')}`;
function poolDetail(x) {
  const n = +(x.bet.match(/Pick (\d)/) || [])[1];
  const legs = x.legs || (n ? Array.from({ length: n }, (_, i) => x.race + i) : null);
  if (!n || /Survivor/.test(x.bet)) return '';
  const rs = legs.map((k) => raceOf(k));
  if (rs.some((r) => !r || !r.ranked || !r.ranked.length)) return '';
  // one combination, our top pick in every leg, on the win % the site shows
  const p = rs.reduce((a, r) => a * (r.ranked[0].win_cal ?? r.ranked[0].win_prob), 1);
  return `Our top picks: ${rs.map((r) => `<b>${PL(r.ranked[0].pgm)}</b>`).join(' / ')} <span class="muted">in R${legs[0]}–${legs[legs.length - 1]}, about 1 in ${Math.round(1 / p).toLocaleString('en-US')} to hit</span>`;
}
function poolsHtml() {
  const xs = poolsLeft(S.card);
  if (!xs.length) return '';
  return `<section class="panel pools" aria-label="Big pools"><h2>Big pools tonight</h2>${xs.map((x) => { const d = poolDetail(x); return `<div class="poolrow"><a href="#/race/${x.race}"><b>${esc(poolTitle(x))}</b></a>${x.mandatory ? ' <span class="pooltag">must pay out tonight</span>' : ''}${d ? `<div class="note">${d}</div>` : ''}</div>`; }).join('')}
    <p class="note faint">From the program. Carryovers announced after it was printed won't be here.</p></section>`;
}
// v87 (Marshall, Dec 28): Tonight's Picks as one list of every race, strongest top pick first. The Best Pick is simply
// the horse with the highest win % — it used to rank on a coupled entry's combined chance while printing one horse's,
// which put a 29% horse above a 43% one.
function picksTableHtml() {
  const rs = S.card.races.filter((r) => r.ranked && r.ranked.length > 1).sort((a, b) => ((b.ranked[0].win_cal ?? b.ranked[0].win_prob) - (a.ranked[0].win_cal ?? a.ranked[0].win_prob)) || a.number - b.number);
  if (!rs.length) return '';
  const max = Math.max(1, wpct(rs[0].ranked[0]));
  const row = (r, i) => {
    const h = r.ranked[0], fin = finOf(r.number), snap = S.st.snaps[r.number];
    const res = fin.length && snap ? ` <span class="pk-res">${pickResultHtml(snap, fin)}</span>` : '';
    const nt = !i && h.win_prob > WIN_MAX ? ' <span class="novalue" title="Picks this short have not covered their price in the Record">short price</span>' : '';
    return `<a class="pk${i ? '' : ' best'}${fin.length ? ' run' : ''}" href="#/race/${r.number}"><span class="pk-r">R${r.number}</span>
      <span class="pk-m">${i ? '' : '<span class="pk-crown">Best pick</span>'}<b>#${PL(h.pgm)} ${esc(tc(h.name))}</b>${res}<span class="pk-s">ML ${esc(h.ml)} · our line ${esc(h.line)}${nt}${offFavHtml(r, true)}${r.call && r.call.play ? ' <span class="pill ppl">Play</span>' : ''}</span></span>
      <span class="pk-w"><b>${wpct(h)}%</b><span class="pk-bar"><i style="width:${Math.max(5, Math.round((100 * wpct(h)) / max))}%"></i></span><span class="stars">${stars(r.confidence)}</span></span></a>`;
  };
  return `<section class="panel plays" aria-label="Tonight's picks"><div class="sum-head"><h2>Tonight's Picks</h2><span class="note">strongest first · ${esc(weightsText(effMult()))}</span></div>
    <div class="pks">${rs.map(row).join('')}</div></section>`;
}
function playsHtml() {
  if (PICKS_ONLY) return picksTableHtml();
  const c = S.card, H = cardHighlights();
  const rOf = (n) => c.races.find((r) => r.number === n);
  const bb = bestBetOfCard(c);
  const bEx = bestExoticOfCard(c, 'exacta', bb ? bb.race : null);
  const bTri = bestExoticOfCard(c, 'trifecta', bEx ? bEx.race : (bb ? bb.race : null));
  const pickN = bestPickOfNight();
  const run = (n) => (finOf(n).length ? ' run' : '');
  const card = (lbl, body, n) => `<div class="nb-card${n != null ? run(n) : ''}"><div class="nb-lbl">${lbl}</div>${body}</div>`;
  const bbHtml = card(PICKS_ONLY ? 'BEST PICK' : 'BEST BET', bb
    ? `<a href="#/race/${bb.race}"><b>R${bb.race} #${PL(bb.pgm)} ${esc(tc(horseOf(rOf(bb.race), bb.pgm).name))}</b></a><div class="nb-det">${wpct(bb)}% to win${bb.no_value ? ' <span class="novalue" title="Picks this short have not covered their price in the Record — the exotics on this race still stand">no value at this price</span>' : ''}${offFavHtml(rOf(bb.race), true)}${settleChip(bb.race, 'win', bb.pgm)}</div>`
    : `<div class="nb-det faint">No standout clears ${Math.round(KEY_AT_EXOTIC * 100)}% tonight.</div>`, bb && bb.race);
  const exoCard = (lbl, x, kind) => card(lbl, `<a href="#/race/${x.race}"><b>R${x.race} ${esc(x.text)}</b></a><div class="nb-det">${esc(tc(x.type))} · model hit ~${Math.round(x.hit * 100)}% · ${dollars(x.cost)}${settleChip(x.race, kind, rOf(x.race)[kind])}</div>`, x.race);
  const pickHtml = pickN
    ? card(`BEST ${esc(pickN.b.name.toUpperCase())}`, `<a href="#/picks"><b>${esc(pickN.b.name)} R${pickN.b.races[0]}–${pickN.b.races[pickN.b.races.length - 1]}</b></a><div class="nb-det">${esc(ticketLine(pickN.t))} · model hit ~${pctP(pickN.t.hit, 1)} · ${dollars(pickN.t.cost)}${pickSettle(pickN.b, pickN.t)}</div>`)
    : card('BEST PICK N', `<div class="nb-det faint">No Pick 2/3/4/5 or Double play tonight.</div>`);
  const head = PICKS_ONLY
    ? `<div class="nb-grid one">${bbHtml}</div>`
    : `<div class="nb-grid">${bbHtml}${bEx ? exoCard('BEST EXACTA', bEx, 'exacta') : ''}${bTri ? exoCard('BEST TRIFECTA', bTri, 'trifecta') : ''}${pickHtml}</div>`;

  const box = (title, inner) => `<div class="sbox"><h3>${title}</h3>${inner}</div>`;
  const lnk = (n, html) => `<a href="#/race/${n}">${html}</a>`;
  const ol = (items, none = 'None on this card.') => (items.length ? `<ol>${items.join('')}</ol>` : `<p class="note">${none}</p>`);
  const li = (n, html) => `<li class="${run(n).trim()}">${html}</li>`;
  const P = H.plan;
  const byRace = {};
  for (const x of P.inn) (byRace[x.rn] = byRace[x.rn] || []).push(x);
  const nRun = c.races.filter((r) => finOf(r.number).length).length;
  const planBox = PICKS_ONLY ? '' : `<div class="sbox plan"><h3>Card plan — ${dollars(P.spent)} of ${dollars(P.budget)}${nRun ? ' <span class="muted">for the races still to run</span>' : ''}
      <span class="seg small" role="group" aria-label="Card budget">${[25, 50, 75, 100].map((v) => `<button data-cbudget="${v}" class="${P.budget === v ? 'on' : ''}">$${v}</button>`).join('')}</span></h3>
    <p class="note">${P.inn.length ? `${P.inn.length} bets: ${planText(P)}` : 'Nothing left to bet on this card.'}${P.out.length ? ` · ${P.out.length} more left out to stay on budget (everything would be ${dollars(P.all)})` : ''}${nRun ? ` · ${nRun} race${nRun === 1 ? '' : 's'} already run, not counted` : ''}</p>
    ${P.inn.length ? `<details class="slip" ${S.prefs.slipOpen ? 'open' : ''}><summary>Bet slip, race by race</summary>
      <table class="rec sliptab"><tbody>${Object.entries(byRace).map(([rn, xs]) => `<tr><td>${lnk(+rn, `<b>Race ${rn}</b>`)}</td><td>${xs.map((x) => `<span class="sl"><b>${esc(x.label.replace(/^R\d+ /, ''))}</b> ${esc(x.text)} <span class="muted">${dollars(x.cost)}</span></span>`).join('')}</td><td class="r"><b>${dollars(xs.reduce((a, x) => a + x.cost, 0))}</b></td></tr>`).join('')}</tbody></table>
      <div class="row" style="margin-top:8px"><button class="btn small" data-act="plan-played">Mark these as played</button><span class="note" id="planMsg">Ticks every bet on the slip so the Record can show what you really played.</span></div>
      ${P.out.length ? `<p class="note faint">Left out: ${P.out.map((x) => `${esc(x.label)} ${dollars(x.cost)}`).join(' · ')}</p>` : ''}</details>` : ''}</div>`;
  const skip = new Set([bb && bb.race].filter((x) => x != null));
  const moreWin = H.best.filter((r) => !skip.has(r.number)).slice(0, 4);
  const moreTri = H.tris.filter((r) => !(bTri && r.number === bTri.race)).slice(0, 4);
  const moreEx = H.exs.filter((r) => !(bEx && r.number === bEx.race)).slice(0, 4);
  const plays = H.plans.filter((x) => x.t.verdict === 'PLAY');
  const nPass = H.plans.length - plays.length;
  return `<section class="panel plays" aria-label="Tonight's plays"><div class="sum-head"><h2>${PICKS_ONLY ? "Tonight's Picks" : "Tonight's Plays"}</h2><span class="note">${esc(weightsText(effMult()))}</span></div>${head}${planBox}<div class="sgrid">
    ${box('More win picks', ol(moreWin.map((r) => { const h = r.ranked[0]; return li(r.number, `${lnk(r.number, `<b>R${r.number} #${PL(h.pgm)} ${esc(tc(h.name))}</b>`)} <span class="muted">${wpct(h)}% · ML ${esc(h.ml)} · line ${esc(h.line)} · ${r.confidence}/5</span>${offFavHtml(r, true)}${settleChip(r.number, 'win', h.pgm)}`); })))}
    ${PICKS_ONLY ? '' : box('More trifectas', ol(moreTri.map((r) => li(r.number, `${lnk(r.number, `<b>R${r.number} ${esc(tc(r.trifecta.type))} ${esc(r.trifecta.text)}</b>`)} <span class="muted">${r.trifecta.conf}/5 · ${dollars(r.trifecta.cost)} · ~${Math.round(r.trifecta.hit * 100)}%</span>${settleChip(r.number, 'trifecta', r.trifecta)}`))))}
    ${PICKS_ONLY ? '' : box('More exactas', ol(moreEx.map((r) => li(r.number, `${lnk(r.number, `<b>R${r.number} ${esc(tc(r.exacta.type))} ${esc(r.exacta.text)}</b>`)} <span class="muted">${r.exacta.conf}/5 · ${dollars(r.exacta.cost)} · ~${Math.round(r.exacta.hit * 100)}%</span>${settleChip(r.number, 'exacta', r.exacta)}`))))}
    ${PICKS_ONLY ? '' : box('Superfectas', ol(H.sups.map((r) => li(r.number, `${lnk(r.number, `<b>R${r.number} ${esc(tc(r.superfecta.type))} ${esc(r.superfecta.text)}</b>`)} <span class="muted">${dollars(r.superfecta.cost)} · ~${Math.round(r.superfecta.hit * 100)}%</span>${settleChip(r.number, 'superfecta', r.superfecta)}`))))}
    <!-- v68 (Marshall, Dec 20): the Good value box used to sit here as a bet. Across 866 calls those horses won
         7.5% while the ones flagged bad value won 16.7%, and our line scored no better than the morning line on
         them, so they are no longer presented as plays. The flags still show on the race page, in the grid and in
         the Record's accuracy panel. -->
    ${box('<span class="bv">Poor value underneath</span> <span class="muted">less likely to hit the top 3 than their odds say</span>', ol(H.bad.slice(0, 6).map(({ r, h }) => li(r.number, `${lnk(r.number, `<b>R${r.number} #${PL(h.pgm)} ${esc(tc(h.name))}</b>`)} ${esc(h.ml)} · <b>${t3pct(h)}%</b> top 3${finOf(r.number).length ? (finOf(r.number).slice(0, 3).includes(h.pgm) ? ' <span class="settle miss">hit the top 3</span>' : ' <span class="settle hit">✓ missed the top 3</span>') : ''}`))))}
    ${PICKS_ONLY ? '' : box('Pick 3 / 4 / 5 &amp; doubles', H.plans.length ? `${plays.length ? `<ul class="plain">${plays.map(({ b, t }) => `<li><b class="gv">PLAY</b> <a href="#/picks">${esc(b.name)} R${b.races[0]}–${b.races[b.races.length - 1]}</a> ${ticketLine(t)} = <b>${dollars(t.cost)}</b>${pickSettle(b, t)}</li>`).join('')}</ul>` : '<p class="note">No pick plays tonight.</p>'}${nPass ? `<p class="note"><a href="#/picks">${nPass} passed</a> — no good-value horse to build around or too spread out.</p>` : ''}` : '<p class="note">No multi-race wagers on this card.</p>')}
  </div></section>`;
}

// v22: when 2+ programs are loaded for tonight (the switcher bar), roll each one's best bets into one
// view instead of clicking through each program's own Summary. Scores each other program by briefly
// swapping it into the live S.* state (reusing cardHighlights()) and restoring exactly what was there.
// v88 (speed): it used to re-score every loaded program each time the card page opened, 1.7 to 3.8 seconds with five
// tracks. Now each program's summary is remembered until something it depends on changes, and the ones that do need
// scoring are done one at a time after the page is already on screen. Same content, same picks saved.
const ROLL = new Map();
const rollSig = () => `${REV}|${S._poolRaw ? S._poolRaw.length : 0}|${JSON.stringify(S.mult)}|${['mlBlend', 'baseAuto', 'season', 'liveDrift'].map((k) => S.prefs[k]).join()}`;
// score another program without disturbing the one on screen
function withCard(key, fn) {
  // v75 (Marshall, Dec 22): cardAdj and its memo key have to be put back too, or the card you are looking at keeps the
  // in-card adjustment fitted for whichever program was scored last.
  const keep = ['key', 'card', 'st', 'base', 'today', 'year', 'driverTable', 'book', 'bets', '_noted', 'cardAdj', '_cak', 'postAt'];
  const save = keep.map((k) => S[k]);
  try { openCard(key, peekCard(key), true); return fn(); }
  catch { return null; }   // a program that fails to re-score just drops out
  finally { keep.forEach((k, i) => { S[k] = save[i]; }); }
}
function rollRow(key) {
  // compact on purpose: plain values, not the scored card
  const top = () => cardHighlights().best.slice(0, 2).map((r) => ({ n: r.number, pgm: r.ranked[0].pgm, name: r.ranked[0].name, ml: r.ranked[0].ml, conf: r.confidence }));
  if (key === S.key) return { track: S.card.track, best: top(), pools: poolsLeft(S.card) };
  return withCard(key, () => {
    lockPicks();   // v87: programs loaded but not opened still get their picks saved before post
    return { track: S.card.track, best: top(), pools: poolsLeft(S.card) };
  });
}
function rollBody(today) {
  const go = (key, n, html) => `<a href="#/race/${n}" data-switch="${esc(key)}" data-gohash="#/race/${n}">${html}</a>`;
  return today.map(([key, c]) => {
    const x = (ROLL.get(key) || {}).row;
    if (x === null) return '';
    return `<div class="sbox"><h3>${esc(x ? x.track : c.track)}</h3>${!x ? '<p class="note">Scoring…</p>' : x.best.length
      ? `<ol>${x.best.map((h) => `<li>${go(key, h.n, `<b>R${h.n} #${PL(h.pgm)} ${esc(tc(h.name))}</b>`)} <span class="muted">ML ${esc(h.ml)} · ${h.conf}/5</span></li>`).join('')}</ol>`
      : '<p class="note">No races scored yet.</p>'}${x && key !== S.key ? x.pools.map((q) => `<p class="rollpool">${go(key, q.race, `<b>${esc(poolTitle(q))}</b>`)}</p>`).join('') : ''}</div>`;
  }).join('');
}
function fillRoll() {
  clearTimeout(S._roll);
  S._roll = setTimeout(() => {
    const box = $('#view #roll');
    if (!box || !S.key || S.dirty) return;
    const today = dayCards(), next = today.find(([k]) => (ROLL.get(k) || {}).sig !== rollSig());
    if (!next) { box.innerHTML = rollBody(today); return; }
    const row = rollRow(next[0]);
    ROLL.set(next[0], { sig: rollSig(), row });   // after scoring: saving that program's picks may itself have moved the count
    box.innerHTML = rollBody(today);
    fillRoll();
  }, 30);
}
function crossTrackRollup() {
  const today = dayCards();
  if (today.length < 2) return '';
  if (today.some(([k]) => (ROLL.get(k) || {}).sig !== rollSig())) fillRoll();
  return `<section class="panel summary" aria-label="Across tonight's tracks" style="margin-top:12px">
    <div class="sum-head"><h2>Across tonight's tracks</h2><span class="note">${today.length} programs loaded</span></div>
    <div class="sgrid" id="roll">${rollBody(today)}</div></section>`;
}

// ---------------- render: race ----------------
// one short, concrete reason the top pick is rated above a given rival
function reasonOver(h, riv) {
  if (!riv) return '';
  if (riv.cons && riv.cons.length) return riv.cons[0][0];
  const hm = h.m, rm = riv.m;
  if (hm && rm && hm.avg_fin3 != null && rm.avg_fin3 != null && hm.avg_fin3 < rm.avg_fin3 - 0.3) return `sharper recent form (avg fin ${hm.avg_fin3.toFixed(1)} vs ${rm.avg_fin3.toFixed(1)})`;
  if (hm && rm && hm.life_win != null && rm.life_win != null && hm.life_win > rm.life_win + 0.04) return `wins more often lifetime (${pctP(hm.life_win, 0)} vs ${pctP(rm.life_win, 0)})`;
  return `${(h.pick - riv.pick).toFixed(1)} points ahead on our numbers`;
}
// v105 (Marshall, Dec 30): only what the page doesn't say elsewhere: the edge over our 2nd pick and whether the line moved the pick
function whyHtml(r) {
  const h = r.ranked[0], h2 = r.ranked[1];
  if (!h || !h2) return '';
  const gap = h.pick - h2.pick, edge = gap >= 10 ? 'clear edge' : gap < 4 ? 'narrow edge' : 'solid edge';
  const own = h.own_rank > 1 ? r.ranked.find((x) => x.own_rank === 1) : null, odds = r.live ? 'live odds' : 'morning line';
  return `<b>#${PL(h.pgm)} ${esc(tc(h.name))} over #${PL(h2.pgm)} ${esc(tc(h2.name))}:</b> ${edge}. ${h2.cons && h2.cons.length ? `#${PL(h2.pgm)}: ` : `#${PL(h.pgm)}: `}${esc(reasonOver(h, h2))}.${own ? ` <b>The ${odds} moved this pick:</b> our numbers alone had #${PL(own.pgm)} ${esc(tc(own.name))} on top.` : ''}`;
}

// v47 (Marshall, Dec 14): "How We See It Playing Out" removed — the expanded Who Gets The Trip section
// (tripHtml, below) now covers this ground and more (quarter-by-quarter pace, not just a role tag).

// v59 (Marshall, Dec 19): bold only each horse's 1–2 biggest pros/cons (items arrive sorted biggest first) — before,
// every importance-2+ line was bold or semibold, so nearly everything looked "very important" and nothing stood out.
const pcBold = (i, imp) => (i === 0 && imp >= 2) || (i === 1 && imp >= 3);
const pcList = (items, cls) => `<ul class="${cls}">${items.length ? items.map(([t, imp, cat], i) => `<li class="${pcBold(i, imp) ? 'b' : ''}">${cat ? `<span class="cat">${esc(cat)}</span>` : ''}${esc(t)}</li>`).join('') : '<li class="faint none">—</li>'}</ul>`;

function statCells(h, hl) {
  const m = h.m, p = h.pgm, c = (k) => hlClass(hl, k, p);
  const lateTxt = m.late_gain == null ? '—' : (Math.abs(m.late_gain) < 0.05 ? '0.0' : (m.late_gain > 0 ? '+' : '') + m.late_gain.toFixed(1));
  const lp = m.late_pairs.length ? `last ${m.late_pairs[0][0]}→${m.late_pairs[0][1]}` : '';
  const yy = `'${String(S.year).slice(2)}`;
  const wt = (w, t3, kw, kt) => (w == null ? '—' : `${hv(c(kw), pct0(w))}/${hv(c(kt), pct0(t3))}`);
  // v36 (Marshall): Life mark/Yr mark/Open¼/Close¼/Avg fin L3 were trimmed from this table — the Full Race
  // Grid now owns that ground (same topic, its own last-5-real-starts window). Avg mark*, ¾→Fin, Days off,
  // Life/Yr W-T3% and Class stay here since the grid doesn't show them (or shows a different window).
  return [
    ['Avg mark*', m.avg_mark ? hv(c('avg'), fmtTime(m.avg_mark)) : '—', `${m.clean_n} clean`],
    ['¾→Fin', m.late_gain == null ? '—' : hv(c('late'), lateTxt), lp],
    ['Days off', m.days_real != null ? hv(c('fresh'), `${m.days_real}d`) : '—', 'ideal 7–21d'],
    ['Life W/T3', wt(m.life_win, m.life_top3, 'lw', 'lt'), `${m.life_starts} starts`],
    [`${yy} W/T3`, wt(m.yr_win, m.yr_top3, 'yw', 'yt'), `${m.yr_starts} starts`],
    ['Class', m.cr_avg3 != null ? hv(c('cls'), Math.round(m.cr_avg3)) : '—', m.cr_avg3 != null ? 'avg CR faced' : ''],
  ];
}

// TrackMaster's own Power / Speed / Pace / Class ratings (Platinum programs) — shown, not scored
function tmLine(h, hl) {
  const t = h.tm;
  if (!t || [t.power, t.speed, t.pace, t.class].every((x) => x == null)) return '';
  const c = (k) => hlClass(hl, k, h.pgm);
  const one = (lbl, v, k) => (v == null ? '' : `${lbl} ${hv(c(k), Number.isInteger(v) ? v : v.toFixed(1))}`);
  return `<span class="tmr">TM ${[one('Power', t.power, 'tmp'), one('Speed', t.speed, 'tms'), one('Pace', t.pace, 'tmc'), one('Class', t.class, 'tmk')].filter(Boolean).join(' · ')}</span>`;
}

// connections & course on one line: driver/trainer team, record here, new barn
function connLine(h, cls = 'h-extra') {
  const b = h.m && h.m.conn_bits;
  if (!b || !b.length) return '';
  const tag = cls === 's' ? 'span' : 'div';
  return `<${tag} class="${cls} conn">${esc(b.join(' · '))}</${tag}>`;
}

function extraLine(h) {
  const m = h.m, x = [];
  if (h.claim) x.push(`clm ${h.claim}`);
  if (h.equip_note) x.push(h.equip_note.charAt(0) + h.equip_note.slice(1).toLowerCase().replace('lasix', 'Lasix'));
  if (m && m.thrown) x.push(`${m.thrown} of L4 thrown out`);
  if (m && m.ship) x.push(`last raced at ${(m.last_track || '').replace(/[ÁÂ½1]$/, '')}`);
  return x.join(' · ');
}
const valueTag = (h) => (h.value ? `<span class="pill ${h.value === 'good' ? 'value' : 'badv'}" title="${esc(underTip(h))}">${underWord(h)}</span>` : '');

function horseCard(h, r, scr, hl) {
  const cls = scr ? 'scr' : h.rank === 1 ? 'r1' : h.rank <= 3 ? 'r23' : '';
  const proj = scr ? '<span class="pill pass">SCR</span>' : `<div class="h-proj">${h.rank}<small> · ${wpct(h)}%</small></div>`;
  const hk = `${r.number}:${h.pgm}`;
  const open = scr ? false : S.hOpen[hk] ?? (S.prefs.expand === true || (S.prefs.expand == null && window.innerWidth >= 720));
  const one = scr || !h.pros ? '' : `<div class="h-line">${h.pros[0] ? `<span class="pro">+ ${esc(h.pros[0][0])}</span>` : ''}${h.cons[0] ? `<span class="con">− ${esc(h.cons[0][0])}</span>` : ''}</div>`;
  return `<details class="horse ${cls}" data-h="${hk}" ${open ? 'open' : ''}>
    <summary><div class="h-top">
      <button class="scrbtn ${scr ? 'on' : ''}" data-scr="${h.pgm}" aria-pressed="${scr}">${scr ? 'Scratched' : 'Scratch'}</button>
      <div class="h-pgm">${PL(h.pgm)}</div>
      <div style="min-width:0"><div class="h-name">${esc(tc(h.name))} ${scr ? '' : valueTag(h)}</div>
        <div class="h-sub">${esc(tc(h.driver))}${h.drv_w != null ? ` (${h.drv_w}%)` : ''} · ${esc(tc(h.trainer))}${h.trn_w != null ? ` (${hv(hlClass(hl, 'trn', h.pgm), `${h.trn_w}%`)})` : ''}</div>
        <div class="h-extra">${esc(extraLine(h))}</div>${scr ? '' : `<div class="h-extra">${tmLine(h, hl)}</div>${connLine(h)}`}</div>
      <div class="h-right">${proj}<div class="h-ml">ML ${esc(h.ml)}${!scr && h.line ? ` · line ${esc(h.line)}` : ''}</div></div>
    </div>${one}</summary>
    ${scr || !h.m ? '' : `<div class="h-stats">${statCells(h, hl).map(([k, v, s]) => `<div class="st"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`).join('')}</div>
    <div class="pc">${pcList(h.pros, 'pro')}${pcList(h.cons, 'con')}</div>`}
  </details>`;
}

function horseTable(r, sorted, scrSet, forPrint = false) {
  const hl = highlights(r);
  const yy = String(S.year).slice(2);
  const head = ['Scr', '#', 'Horse / Driver · Trainer', 'ML', 'Proj', 'Avg mark*', '¾→Fin', 'Days off', 'Life W/T3', `'${yy} W/T3`, 'Class', 'Pros', 'Cons'];
  const rows = sorted.map((h) => {
    const scr = scrSet.has(h.pgm);
    const cls = scr ? 'scr' : h.rank === 1 ? 'r1' : h.rank <= 3 ? 'r23' : '';
    const cells = !scr && h.m ? statCells(h, hl) : null;
    const c = (i) => (cells ? `${cells[i][1]}<span class="s">${cells[i][2]}</span>` : '—');
    const scrCell = forPrint ? `<span class="scrbox"></span>` : `<button class="scrbtn ${scr ? 'on' : ''}" data-scr="${h.pgm}" aria-pressed="${scr}">${scr ? 'SCR' : '✕'}</button>`;
    const vt = scr ? '' : h.value ? `<span class="s ${h.value === 'good' ? 'gv' : 'bv'}">${underWord(h).toLowerCase()}</span>` : '';
    return `<tr class="${cls}">
      <td>${scrCell}</td><td><b style="font-size:1.15em">${PL(h.pgm)}</b></td>
      <td class="l"><span class="h-name"><b>${esc(tc(h.name))}</b></span><span class="s">${esc(tc(h.driver))} · ${esc(tc(h.trainer))}${h.trn_w != null ? ` (${hv(hlClass(hl, 'trn', h.pgm), `${h.trn_w}%`)})` : ''}</span><span class="s faint">${esc(extraLine(h))}</span>${scr ? '' : `<span class="s">${tmLine(h, hl)}</span>${connLine(h, 's')}`}</td>
      <td>${esc(h.ml)}${vt}</td>
      <td>${scr ? 'SCR' : `<b>${h.rank}</b><span class="s">${wpct(h)}%</span>`}</td>
      ${[0, 1, 2, 3, 4, 5].map((i) => `<td>${c(i)}</td>`).join('')}
      <td class="pcol">${!scr && h.pros ? pcList(h.pros, 'pro') : ''}</td><td class="pcol">${!scr && h.cons ? pcList(h.cons, 'con') : ''}</td>
    </tr>`;
  }).join('');
  return `<div class="htable-wrap"><table class="ht"><thead><tr>${head.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function sortedHorses(r) {
  const scr = new Set(S.st.scratches[r.number] || []);
  const act = r.horses.filter((h) => !scr.has(h.pgm));
  const out = S.prefs.sort === 'proj' ? [...act].sort((a, b) => a.rank - b.rank) : [...act].sort((a, b) => pgmOrd(a.pgm) - pgmOrd(b.pgm));
  return [...out, ...r.horses.filter((h) => scr.has(h.pgm)).sort((a, b) => pgmOrd(a.pgm) - pgmOrd(b.pgm))];
}

function adjNoteHtml(r) {
  const a = r.adj;
  if (!a || !a.changed) return '';
  const what = a.top ? `top pick was #${PL(a.before[0])}, now #${PL(a.after[0])}` : `top 3 was #${a.before.map(PL).join('-#')}, now #${a.after.map(PL).join('-#')}`;
  return `<div class="adjnote">⟳ Adjusted tonight — ${what} (from ${a.n} graded races on this card)</div>`;
}
const underCardTip = (r) => `How likely at least two of our 2nd, 3rd and 4th picks are to finish in the top 3, in any order.${r.under_p != null ? ` This race: ${Math.round(r.under_p * 100)}%.` : ''}`;
function bannerHtml(r) {
  return `<div class="banner">
    <div class="num"><small>RACE</small><span>${r.number}</span></div>
    <div class="info"><div class="title">${esc(tc(r.gait))} · ${esc(tc(r.distance || '1 Mile'))} · ${money(r.purse)}</div>
      <div class="meta">${[r.post_time ? `Post ${esc(r.post_time)}` : '', r.cr != null ? `Class rating ${r.cr}` : '', `${r.ranked.length} starters`].filter(Boolean).join(' · ')}</div>
      ${offFavHtml(r)}${racePools(r.wagers).filter(isBigPool).map((x) => `<span class="pooltag">${esc(poolTitle({ ...x, race: r.number }))}</span>`).join('')}${lockNoteHtml(r)}${adjNoteHtml(r)}<div class="cond">${esc(r.conditions)}</div>${r.prog_notes && r.prog_notes.length ? `<div class="cond progn"><b>Program:</b> ${esc(r.prog_notes.join(' · '))}</div>` : ''}</div>
    <div class="conf"><div><span class="lbl">WINNER</span></div><div><span class="stars">${stars(r.confidence)}</span><b>${r.confidence}/5</b></div>
      <div><span class="lbl">UNDERCARD 2ND–4TH</span></div><div title="${esc(underCardTip(r))}"><span class="stars u">${stars(r.undercard)}</span><b>${r.undercard}/5</b></div></div>
  </div>`;
}
// v47 (Marshall, Dec 14): a trifecta/exacta call's type is now just KEY or BOX — no more CLUSTER/PASS, and
// the standalone Overlay ticket is gone (dropped along with Picks to consider and the projected-order strip,
// all three called redundant with Core Contenders / ML vs Our Line / this tile).
const CALL_LABEL = { KEY: 'KEY', BOX: 'BOX' };
const CALL_VERB = { KEY: 'Key', BOX: 'Box' };
function triTile(r) {
  const t = r.trifecta, ex = r.exacta, su = r.superfecta;
  if (t.type === 'N/A') return `<div class="bet"><div class="lbl">EXACTA &amp; TRIFECTA</div><div class="call faint">Field too small</div></div>`;
  const st = (x) => (x.conf ? `<span class="stars sm">${stars(x.conf)}</span> <b>${x.conf}/5</b>` : '');
  const pd = (S.st.played || {})[r.number] || {};
  const chk = (k) => `<label class="plchk"><input type="checkbox" data-played="${k}" data-n="${r.number}" ${pd[k] ? 'checked' : ''}> played</label>`;
  const suggest = (x) => (x.suggest ? ` · suggested stake <b>${dollars(x.suggest)}</b>` : '');
  const line = (name, x) => `<div class="playrow"><div class="pl-h"><span class="lbl">${name} — ${CALL_LABEL[x.type] || x.type}</span><span class="pl-c">${st(x)} ${chk(name.toLowerCase())}</span></div>
    <div class="call">${CALL_VERB[x.type] || x.type} ${esc(x.text)}</div>
    <div class="det">${x.combos} combos · ${dollars(x.cost)} at ${baseLabel(x.base)} · model hit ~${Math.round(x.hit * 100)}%${suggest(x)}</div></div>`;
  return `<div class="bet ${kind(t)} main">
    ${ex.type === 'N/A' ? '' : line('EXACTA', ex)}
    ${line('TRIFECTA', t)}
    <div class="det">${esc(t.strength)}${t.caution ? ' <b class="no">Low-confidence race — go light.</b>' : ''}</div>
    ${su.type === 'KEY' ? `<div class="exsup"><b>Super</b> Key ${esc(su.text)} <span class="faint">(${dollars(su.cost)})${suggest(su)}</span> ${chk('superfecta')}</div>` : ''}</div>`;
}
// v34 (Marshall): is the favorite actually good? best/mid/worst reuse the same green/yellow/red the stat
// columns already use, so STRONG/AVERAGE read as "trust the chalk" and WEAK/VULNERABLE both read as "fade it."
const FAV_HV = { STRONG: 'best', AVERAGE: 'mid', WEAK: 'worst', VULNERABLE: 'worst' };
function favTile(r) {
  const f = r.fav;
  if (!f || !f.label) return '';
  return `<div class="favflag">${hv(FAV_HV[f.label], `FAVORITE: ${f.label}`)} <span class="det">${esc(f.why)}</span></div>`;
}
function valueTile(r) {
  const line = (p, good) => {
    const h = horseOf(r, p);
    return `<li class="${good ? 'g' : 'r'}"><b>#${PL(h.pgm)} ${esc(tc(h.name))}</b> ${r.live && h.live_dec != null ? 'live' : 'ML'} <b>${esc(r.live && h.live_dec != null ? oddsStr(h.live_dec) : h.ml.replace('/', '-'))}</b> · <b>${t3pct(h)}%</b> top 3, his odds say ${t3odds(h)}% <span class="faint">· ranked ${ord(h.rank)}</span></li>`;
  };
  const g = r.value.good, b = r.value.bad;
  return `<div class="bet valuebox">${favTile(r)}<div class="lbl">VALUE FOR BOXES AND UNDER A KEY</div>
    ${g.length || b.length ? `<ul>${g.map((p) => line(p, true)).join('')}${b.map((p) => line(p, false)).join('')}</ul>
      <div class="det"><span class="gv">Good</span> = more likely to finish in the top 3 than his odds say · <span class="bv">Poor</span> = less likely</div>`
    : '<div class="det">No top 3 chance here is far from what the odds say.</div>'}</div>`;
}
// v35 (Marshall, Nov 29): replaces the old 3+3 longshot straight tickets with a short plain-English wager
// v47 (Marshall, Dec 14): "Picks to consider" removed — redundant with Core Contenders above and the
// Exacta/Trifecta tile right below, same reasoning that dropped the Overlay ticket and the projected-order
// strip. betsHtml is now just the trifecta/exacta tile plus the value-vs-market tile.
function betsHtml(r) {
  return `<div class="sec-label">Bets &amp; Value</div><div class="bets">${triTile(r)}${valueTile(r)}</div>`;
}

// v35 (Marshall, Nov 29): Core Contenders grade cards + the expanded Full Race Grid — the HarnessElite-style
// dashboard concept (the Underneath Strategy Table that used to sit alongside these was removed in v43,
// redundant once ML vs Our Line carried price + Pro/Con for every horse). Grade/power/tag/badges were computed once in engine.js
// (coreContenders()); everything here is display only.
const BADGE_DEFS = [['top3', 'Top 3'], ['dominant', 'Dominant'], ['fa', 'FA+'], ['sit', 'Sit+'], ['post', 'Post+'], ['driver', 'Driver+'], ['itm', 'ITM+']];
// v61 (Marshall, Dec 19): a coupled entry (1 / 1A) is rated as two horses but bet as one interest — say so once,
// so the per-horse win % and the ticket's combined % never look like a mistake.
function coupledNoteHtml(r) {
  if (!r.coupled || !r.betRanked) return '';
  const groups = r.betRanked.filter((h) => h.coupled_with && h.coupled_with.length);
  if (!groups.length) return '';
  const txt = groups.map((h) => {
    const all = [h.pgm, ...h.coupled_with].sort((a, b) => a - b);
    const each = all.map((p) => { const x = r.ranked.find((y) => y.pgm === p); return `#${PL(p)} ${wpct(x)}%`; }).join(' + ');
    return `<b>${all.map((x) => '#' + PL(x)).join(' and ')}</b> are one betting interest — ${each} = <b>${wpct(h)}%</b> on a ticket`;
  }).join('; ');
  return `<div class="coupled-note"><b>Coupled entry.</b> ${txt}. They're rated as separate horses, but a bet on one covers both, so exactas and trifectas can't use them as two spots.</div>`;
}
// v105 (Marshall, Dec 30): the card's letter and Power Rating are gone. They came from our score and the grid's Data Rtg from
// raw data only, so one horse could be a B here and a C there. The bar is now his win chance next to our top pick's.
function coreContendersHtml(r) {
  const rk = r.ranked.filter((h) => h.grade);
  if (!rk.length) return '';
  const topWin = Math.max(1, ...rk.map((h) => wpct(h)));
  const card = (h) => {
    const pct = Math.max(4, Math.round((wpct(h) / topWin) * 100));
    const isFav = r.fav && r.fav.pgm === h.pgm;
    // v50 (Marshall, Dec 14): plain text line of just the "on" traits — showing all 8 (half of them "off")
    // as bordered pills made this the busiest spot on the card; absence already implies off.
    const onLabels = BADGE_DEFS.filter(([k]) => h.badges[k]).map(([, label]) => label);
    const badges = onLabels.length ? `✓ ${onLabels.map(esc).join(' · ')}` : 'No standout traits';
    return `<div class="cc-card grade-${h.grade}">
      <div class="cc-top"><div class="cc-id"><div class="cc-pgm">${PL(h.pgm)}</div><div style="min-width:0"><div class="cc-name">${hname(r, h)}${finChip(r, h.pgm)}</div><div class="cc-sub">ML: ${esc(h.ml)}${isFav ? ' (favorite)' : ''}</div></div></div></div>
      ${h.tag ? `<div class="cc-tag">${esc(h.tag)}</div>` : ''}
      <div class="cc-bar-track"><div class="cc-bar-fill" style="width:${pct}%"></div></div>
      <div class="cc-odds"><span><b>${wpct(h)}%</b> win</span>${h.top3 != null ? `<span><b>${t3pct(h)}%</b> top 3</span>` : ''}</div>${h.value ? `
      <div class="cc-val">${valueTag(h)}</div>` : ''}
      <div class="cc-badges${onLabels.length ? '' : ' none'}">${badges}</div></div>`;
  };
  return `<div class="sec-label" data-sec="contenders">Core Contenders</div><div class="cc-grid">${rk.map(card).join('')}</div>`;
}

// Same ahead-count/tie-aware algorithm as the site's own highlights() (app.js) — best=bright green,
// 2nd-3rd=yellow, 4th-6th=neutral(no color), 7th+=red — reimplemented generically here since the Full Race
// Grid bands several fields highlights() doesn't know about (the v35 key numbers). dir>0 = higher is better.
function bandAhead(vals, dir) {
  const valid = vals.map((v, i) => ({ i, v: v == null || !isFinite(v) ? null : Math.round(v * 100) / 100 })).filter((x) => x.v != null);
  const out = new Map();
  if (valid.length < 3) return out;
  const nums = valid.map((x) => x.v);
  if (Math.max(...nums) === Math.min(...nums)) return out;
  for (const { i, v } of valid) {
    const ahead = nums.filter((x) => (dir > 0 ? x > v : x < v)).length;
    out.set(i, ahead === 0 ? 'best' : ahead <= 2 ? 'mid' : ahead <= 5 ? '' : 'worst');
  }
  return out;
}
// v37: short trip-role tag for the Full Race Grid's Horse column — same four roles the Who Gets The Trip
// section itself describes at length, here as a 1-2 word tag.
function tripTag(trip, pgm) {
  if (!trip || pgm == null) return '';
  if (trip.leader === pgm) return 'Leader';
  if (trip.pocket === pgm) return 'Pocket';
  if (trip.firstOver === pgm) return '1st-Over';
  if (trip.closing && trip.closing.pgms.includes(pgm)) return 'Closer';
  return '';
}
// v72 (Marshall, Dec 21): head-to-head. Tick 2 or 3 horses in the Full Race Grid and this shows the races they
// have actually been in together — same date, same track, same race number in their past lines — and who beat
// whom. On the Dec 19 Yonkers card there were 102 such meetings across nine races, so most comparisons have
// real history behind them rather than a projection.
const MONS3 = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function ppDate(d) {
  const m = String(d || '').match(/^(\d{1,2})([A-Za-z]{3})(\d{2})$/);
  if (!m) return 0;
  const mo = MONS3[m[2].toLowerCase()];
  return mo == null ? 0 : Date.UTC(2000 + +m[3], mo, +m[1]);
}
const finNum = (x) => { const v = parseInt(x && x.finish, 10); return Number.isFinite(v) ? v : null; };
const ppTrack = (t) => String(t || '').replace(/[^A-Za-z0-9]+$/, '').trim();
const ppRaceNo = (n) => (String(n || '').match(/\d+/) || [''])[0];
function meetingsFor(r, pgms) {
  const hs = pgms.map((p) => horseOf(r, p)).filter(Boolean);
  const idx = new Map();
  for (const h of hs) {
    for (const x of (h.pp || [])) {
      if (!x || !x.date || !x.race_no || !x.track || x.scratched) continue;
      const k = `${x.date}|${x.track}|${x.race_no}`;
      if (!idx.has(k)) idx.set(k, { date: x.date, track: x.track, race_no: x.race_no, cls: x.cls, purse: x.purse, by: new Map() });
      idx.get(k).by.set(h.pgm, x);
    }
  }
  return [...idx.values()].filter((m) => m.by.size >= 2).sort((a, b) => ppDate(b.date) - ppDate(a.date));
}
// v73 (Marshall, Dec 21): the same numbers the Full Race Grid carries, turned on their side so the ticked
// horses sit next to each other a row at a time. The grid's own bandAhead() needs three values to band and
// ranks against the whole field, which isn't the question here — this marks the better of the ticked horses
// only, using the same direction per metric the grid uses (dir 1 = higher is better, -1 = lower).
const CMP_METRICS = [
  { k: 'Data Rtg', dir: 1, q: (v) => Math.round(v), v: (h) => h.dataPower, f: (h) => (h.dataGrade ? `<b class="frg-grade grade-${h.dataGrade}">${h.dataGrade}</b> ${h.dataPower ?? '—'}` : (h.dataPower ?? '—')) },
  { k: 'Adj Avg Mile', dir: -1, q: (v) => Math.round(v * 5) / 5, v: (h) => h.m.avg_mark5, f: (h) => fmtTime(h.m.avg_mark5) || '—' },
  { k: 'Time L3', dir: -1, q: (v) => Math.round(v * 5) / 5, v: (h) => h.m.avg_mark3, f: (h) => timeStack(h.m.marks3, fmtTime) },
  { k: 'Post', dir: 0, v: () => null, f: (h) => timeStack(h.m.posts3, String) },
  { k: 'Opening ¼', dir: -1, q: (v) => Math.round(v * 5) / 5, v: (h) => h.m.avg_open3, f: (h) => timeStack(h.m.opens3, q1) },
  { k: 'Pos ¼', dir: -1, q: (v) => Math.round(v * 10) / 10, v: (h) => h.m.avg_pos14, f: (h) => timeStack(h.m.pos14_3, posFmt) },
  { k: 'Middle Race', dir: -1, q: (v) => Math.round(v * 5) / 5, v: (h) => h.m.avg_mid3, f: (h) => timeStack(h.m.mids3, q1) },
  { k: 'Pos ¾', dir: -1, q: (v) => Math.round(v * 10) / 10, v: (h) => h.m.avg_pos34, f: (h) => timeStack(h.m.pos34_3, posFmt) },
  { k: 'Closing ¼', dir: -1, q: (v) => Math.round(v * 5) / 5, v: (h) => h.m.avg_close3, f: (h) => timeStack(h.m.closes3, q1) },
  { k: 'Last 5 Fin', dir: -1, q: (v) => Math.round(v * 10) / 10, v: (h) => h.m.avg_fin5, f: (h) => finSeq(h) },
  { k: 'Year Win %', dir: 1, q: (v) => Math.round(v * 100), v: (h) => (h.m.yr_starts >= 3 ? h.m.yr_win : null), f: (h) => (h.m.yr_starts >= 3 ? pct0(h.m.yr_win) : '—') },
  { k: 'Year Top 3 %', dir: 1, q: (v) => Math.round(v * 100), v: (h) => (h.m.yr_starts >= 3 ? h.m.yr_top3 : null), f: (h) => (h.m.yr_starts >= 3 ? pct0(h.m.yr_top3) : '—') },
  { k: 'Life Win %', dir: 1, q: (v) => Math.round(v * 100), v: (h) => (h.m.life_starts >= 5 ? h.m.life_win : null), f: (h) => (h.m.life_starts >= 5 ? pct0(h.m.life_win) : '—') },
  { k: 'Year Mark', dir: -1, q: (v) => Math.round(v * 5) / 5, v: (h) => h.m.yr_mark_adj, f: (h) => fmtTime(h.m.yr_mark) || '—' },
  { k: 'Life Mark', dir: -1, q: (v) => Math.round(v * 5) / 5, v: (h) => h.m.life_mark_adj, f: (h) => fmtTime(h.m.life_mark) || '—' },
  { k: 'Avg SR (L5)', dir: 1, q: (v) => Math.round(v), v: (h) => h.m.sr_avg5, f: (h) => (h.m.sr_avg5 != null ? Math.round(h.m.sr_avg5) : '—') },
  { k: 'Best SR (Yr)', dir: 1, q: (v) => Math.round(v), v: (h) => h.m.sr_best_year, f: (h) => (h.m.sr_best_year != null ? Math.round(h.m.sr_best_year) : '—') },
  { k: 'Purse Step', dir: -1, q: (v) => Math.round(v), v: (h) => h.m.purse_step, f: (h) => (h.m.purse_step == null ? '—' : `${h.m.purse_step >= 0 ? '+' : '-'}$${Math.abs(Math.round(h.m.purse_step)).toLocaleString()}`) },
  { k: 'Days Off', dir: -1, q: (v) => Math.round(v), v: (h) => h.m.days_real, f: (h) => (h.m.days_real != null ? `${h.m.days_real}d` : '—') },
  { k: 'Post Rtg', dir: 1, q: (v) => Math.round(v * 10) / 10, v: (h) => h.m.post_adj, f: (h) => (h.m.post_adj != null ? h.m.post_adj.toFixed(1) : '—') },
  { k: 'Beaten L5', dir: -1, q: (v) => Math.round(v * 10) / 10, v: (h) => h.m.beaten5, f: (h) => (h.m.beaten5 != null ? h.m.beaten5.toFixed(1) : '—') },
  { k: 'Trend', dir: 0, v: () => null, f: (h) => (h.m.trend_label ? `<span class="trend-dot trend-${{ Improving: 'green', Steady: 'yellow', Declining: 'red', Cliff: 'orange' }[h.m.trend_label]}"></span> ${esc(h.m.trend_label)}` : '—') },
  { k: 'Our rank', dir: -1, q: (v) => Math.round(v), v: (h) => h.rank, f: (h) => `${h.rank}${ORD_SUF(h.rank)}` },
  { k: 'Our win %', dir: 1, q: (v) => Math.round(v * 100), v: (h) => (h.win_cal ?? h.win_prob), f: (h) => `${wpct(h)}%` },
];
const CMP_DIRNOTE = { 1: 'higher is better', '-1': 'lower is better' };
function compareStatsHtml(hs, head) {
  const body = CMP_METRICS.map((m) => {
    // compare at the precision the row is printed at — a row that reads 10% vs 10% must score as a tie
    const vals = hs.map((h) => { const v = m.dir ? m.v(h) : null; return v == null || !isFinite(v) ? null : (m.q ? m.q(+v) : +v); });
    const got = vals.filter((v) => v != null);
    // only call a winner when the ticked horses actually differ on this row
    const best = (m.dir && got.length >= 2 && Math.max(...got) !== Math.min(...got)) ? (m.dir > 0 ? Math.max(...got) : Math.min(...got)) : null;
    const cells = hs.map((h, i) => `<td class="${best != null && vals[i] === best ? 'cmp-best' : ''}">${m.f(h)}</td>`).join('');
    return `<tr><th class="l">${esc(m.k)}${m.dir ? `<span class="s">${CMP_DIRNOTE[m.dir]}</span>` : ''}</th>${cells}</tr>`;
  }).join('');
  return `<div class="htable-wrap"><table class="rec cmptab cmpnum"><thead><tr><th class="l"></th>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}
function compareHtml(r) {
  const sel = (S.cmp && S.cmp.race === r.number) ? S.cmp.pgms.filter((p) => horseOf(r, p)) : [];
  if (!sel.length) return '';
  if (sel.length === 1) return `<div class="cmp-hint">Tick one or two more horses to compare them head to head. <button class="btn small" data-act="cmp-clear">Clear</button></div>`;
  const hs = sel.map((p) => horseOf(r, p));
  const meets = meetingsFor(r, sel);
  // who has finished ahead of whom, over the races they were both in
  const lines = [];
  for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) {
    const a = hs[i], b = hs[j];
    let aw = 0, bw = 0, n = 0;
    for (const m of meets) {
      const fa = finNum(m.by.get(a.pgm)), fb = finNum(m.by.get(b.pgm));
      if (fa == null || fb == null) continue;
      n++; if (fa < fb) aw++; else if (fb < fa) bw++;
    }
    if (!n) { lines.push(`<li><b>#${PL(a.pgm)}</b> and <b>#${PL(b.pgm)}</b> have no race together with both finishes recorded.</li>`); continue; }
    const over = `over ${n} meeting${n === 1 ? '' : 's'}.`;
    lines.push(aw === bw
      ? `<li><b>#${PL(a.pgm)} ${esc(tc(a.name))}</b> and <b>#${PL(b.pgm)} ${esc(tc(b.name))}</b> are level at ${aw}-${bw} ${over}</li>`
      : `<li><b>#${PL(aw > bw ? a.pgm : b.pgm)} ${esc(tc(aw > bw ? a.name : b.name))}</b> has finished ahead of <b>#${PL(aw > bw ? b.pgm : a.pgm)} ${esc(tc(aw > bw ? b.name : a.name))}</b> ${Math.max(aw, bw)}-${Math.min(aw, bw)} ${over}</li>`);
  }
  const head = hs.map((h) => `<th><b>#${PL(h.pgm)}</b> ${esc(tc(h.name))}<span class="s">our ${h.rank}${ORD_SUF(h.rank)} · ${wpct(h)}% · ML ${esc(h.ml || '—')}</span></th>`).join('');
  const body = meets.map((m) => {
    const cells = hs.map((h) => {
      const x = m.by.get(h.pgm);
      if (!x) return '<td class="cmp-absent">—<span class="s">not in this race</span></td>';
      const f = finNum(x);
      const best = f != null && hs.every((o) => { const y = m.by.get(o.pgm), g = finNum(y); return !y || g == null || f <= g; });
      return `<td class="${best ? 'cmp-best' : ''}"><b>${f != null ? f + ORD_SUF(f) : '—'}</b>${x.beaten != null && x.beaten !== '' && +x.beaten > 0 ? `<span class="s">bt ${esc(String(x.beaten))}</span>` : ''}${x.odds_raw ? `<span class="s">@${esc(String(x.odds_raw))}</span>` : ''}</td>`;
    }).join('');
    return `<tr><td class="l"><b>${esc(m.date)}</b><span class="s">${esc(ppTrack(m.track))}${ppRaceNo(m.race_no) ? ` R${esc(ppRaceNo(m.race_no))}` : ''}</span></td>
      <td class="l">${esc(m.cls || '—')}${m.purse ? `<span class="s">$${(+m.purse).toLocaleString()}</span>` : ''}</td>${cells}</tr>`;
  }).join('');
  return `<div class="panel cmp"><h3>Head to head <button class="btn small" data-act="cmp-clear">Clear</button></h3>
    ${lines.length ? `<ul class="cmp-sum">${lines.join('')}</ul>` : ''}
    <div class="cmp-sub">Their numbers</div>
    ${compareStatsHtml(hs, head)}
    <p class="note">Green is the better of the horses you ticked on that row, not a ranking against the whole field — the Full Race Grid still does that.</p>
    <div class="cmp-sub">Head to head</div>
    ${meets.length
      ? `<div class="htable-wrap"><table class="rec cmptab"><thead><tr><th>Race</th><th>Class</th>${head}</tr></thead><tbody>${body}</tbody></table></div>
         <p class="note">Every past race these horses were both in, newest first — taken from their own past-performance lines, not a projection. The best finisher of the ticked horses is highlighted in each row.</p>`
      : `<p class="note">These horses have never met — no race appears in both their past-performance lines.</p>`}</div>`;
}
// ---------------- a horse's past races ----------------
// v87 (Marshall, Dec 28): every past-performance line the program printed, opened by clicking his name. Times here are
// the program's own, not the size-adjusted ones the grid uses, so they match the page. "Also in it" lists tonight's
// rivals who ran in that same race, with where they finished.
const FRACS = [[0.25, '¼'], [0.5, '½'], [0.75, '¾']];
function lengths(v) {
  if (v == null) return '';
  if (v === 0.05) return 'ns'; if (v === 0.1) return 'hd'; if (v >= 25) return 'ds';
  const w = Math.floor(v), f = FRACS.find(([x]) => Math.abs(v - w - x) < 0.02);
  return `${w || !f ? w : ''}${f ? f[1] : ''}`;
}
const callCell = (c, i) => (!c || c.pos == null ? '<td class="faint">–</td>'
  : `<td class="call${c.pos === 1 ? ' lead' : ''}${i === 4 ? ' fin' : ''}"><b>${c.pos}</b>${c.pos > 1 && c.margin ? `<sup>${lengths(c.margin)}</sup>` : ''}${c.parked ? `<span class="pk3" title="Parked outside at this call">${'°'.repeat(Math.min(2, c.parked))}</span>` : ''}${c.brk ? '<span class="no" title="Broke stride">x</span>' : ''}</td>`);
function horseDialogHtml(r, h) {
  const rivals = r.horses.filter((o) => o !== h && !(S.st.scratches[r.number] || []).includes(o.pgm));
  const keyOf = (x) => (x && x.date && x.race_no && x.track && !x.scratched ? `${x.date}|${x.track}|${x.race_no}` : null);
  const met = new Map();
  for (const o of rivals) for (const x of o.pp || []) { const k = keyOf(x); if (k) { if (!met.has(k)) met.set(k, []); met.get(k).push([o, finNum(x)]); } }
  const lines = (h.pp || []).filter((x) => x && x.date);
  const any = (f) => lines.some((x) => x[f] != null && x[f] !== '');
  const showMet = lines.some((x) => met.has(keyOf(x)));
  const rows = lines.map((x) => {
    const trk = `<td class="l"><b>${esc(x.date)}</b><span class="s">${esc(ppTrack(x.track))}${ppRaceNo(x.race_no) ? ` R${esc(ppRaceNo(x.race_no))}` : ''}${x.cond ? ` · ${esc(String(x.cond).trim())}` : ''}</span></td>
      <td class="l">${esc(x.cls || '—')}<span class="s">${x.qua ? 'qualifier' : x.purse ? `$${(+x.purse).toLocaleString()}` : ''}</span></td>`;
    if (x.scratched) return `<tr class="scr">${trk}<td class="l faint" colspan="${12 + (any('sr') ? 1 : 0) + (showMet ? 1 : 0)}">scratched</td></tr>`;
    const cs = x.calls || [], m = met.get(keyOf(x)) || [];
    return `<tr class="${x.qua ? 'qua' : ''}">${trk}
      <td class="fr">${[x.lead_q1, x.lead_q2, x.lead_q3, x.lead_fin].map((t) => (t == null ? '–' : fmtTime(t))).join(' <i>/</i> ')}</td>
      <td class="post">${x.post ?? '–'}</td>${[0, 1, 2, 3, 4].map((i) => callCell(cs[i], i)).join('')}
      <td>${x.last_q == null ? '–' : fmtTime(x.last_q)}</td><td><b>${x.horse_time == null ? '–' : fmtTime(x.horse_time)}</b></td>${any('sr') ? `<td>${x.sr ?? '–'}</td>` : ''}
      <td>${x.odds == null ? '–' : `${x.fav ? '*' : ''}${(+x.odds).toFixed(1)}`}</td><td class="l">${esc(x.driver || '–')}</td>
      ${showMet ? `<td class="l met">${m.map(([o, f]) => `<span title="${esc(tc(o.name))}">#${PL(o.pgm)}${f != null ? ` <span class="muted">${f}${ORD_SUF(f)}</span>` : ''}</span>`).join(' ')}</td>` : ''}</tr>`;
  }).join('');
  const m = h.m || {}, bits = [h.driver ? `Driver ${esc(tc(h.driver))}` : '', h.trainer ? `Trainer ${esc(tc(h.trainer))}` : '', h.ml ? `ML ${esc(h.ml)}` : '', h.rank ? `our ${h.rank}${ORD_SUF(h.rank)}, ${wpct(h)}%` : 'scratched'].filter(Boolean).join(' · ');
  const stat = (l, v) => (v == null || v === '—' ? '' : `<span><i>${l}</i><b>${v}</b></span>`);
  const hs = r.horses, at = hs.findIndex((o) => o.pgm === h.pgm), nav = (o, t) => (o ? `<button class="btn small" data-horse="${o.pgm}" data-hrace="${r.number}">${t}</button>` : '');
  return `<div class="hd-top"><div class="hd-n">${PL(h.pgm)}</div><div class="hd-t"><h2>${esc(tc(h.name))}</h2><div class="note">Race ${r.number} · ${bits}</div></div>
      <div class="hd-nav">${nav(hs[at - 1], `← #${PL((hs[at - 1] || {}).pgm)}`)}${nav(hs[at + 1], `#${PL((hs[at + 1] || {}).pgm)} →`)}<button class="btn small primary" data-hclose>Close</button></div></div>
    <div class="hd-stats">${stat('Life mark', m.life_mark ? fmtTime(m.life_mark) : null)}${stat('Year mark', m.yr_mark ? fmtTime(m.yr_mark) : null)}${stat('Life win / top 3', m.life_starts >= 1 ? `${pct0(m.life_win)} / ${pct0(m.life_top3)}` : null)}${stat('Year win / top 3', m.yr_starts >= 1 ? `${pct0(m.yr_win)} / ${pct0(m.yr_top3)}` : null)}${stat('Year starts', m.yr_starts)}</div>
    ${lines.length ? `<div class="hd-wrap"><table class="rec pptab"><thead><tr><th class="l">Date</th><th class="l">Class</th><th>Leader ¼ / ½ / ¾ / mile</th><th>Post</th><th>¼</th><th>½</th><th>¾</th><th>Str</th><th>Fin</th><th>Last ¼</th><th>Time</th>${any('sr') ? '<th>SR</th>' : ''}<th>Odds</th><th class="l">Driver</th>${showMet ? '<th class="l">Also in it</th>' : ''}</tr></thead><tbody>${rows}</tbody></table></div>
    <p class="note">As the program printed them, newest first. Small numbers are lengths behind the leader; ° = parked outside, x = broke stride, * = favorite.${showMet ? " <b>Also in it</b> = tonight's rivals who were in that race, and where they finished." : ''} The Full Race Grid adjusts times for track size, so its numbers differ from these.</p>` : '<p class="note">The program printed no past races for this horse.</p>'}`;
}
function openHorse(n, pgm) {
  const r = raceOf(n), h = r && r.horses.find((o) => o.pgm === pgm), d = $('#horseDlg');
  if (!h || !d) return;
  const live = horseOf(r, pgm) || h;
  d.innerHTML = horseDialogHtml(r, live);
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}
// one YouTube menu open at a time
document.addEventListener('toggle', (e) => {
  const n = e.target.dataset && e.target.dataset.ytmenu; if (!n) return;
  if (e.target.open) { S._ytOpen = +n; for (const m of document.querySelectorAll('[data-ytmenu][open]')) if (m !== e.target) m.open = false; } else if (S._ytOpen === +n) S._ytOpen = null;
}, true);
// keep opened tickets open when the page redraws (toggle doesn't bubble, so listen on the way down)
document.addEventListener('toggle', (e) => {
  const id = e.target.dataset && e.target.dataset.tix; if (!id) return;
  S._tixOpen = S._tixOpen || new Set(); if (e.target.open) S._tixOpen.add(id); else S._tixOpen.delete(id);
}, true);
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-horse]');
  if (b) { e.preventDefault(); openHorse(+b.dataset.hrace, +b.dataset.horse); return; }
  const d = $('#horseDlg');
  if (e.target.closest('[data-hclose]') || e.target === d) { d.close(); return; }
  const j = e.target.closest('[data-jump]');
  if (j) { const el = $(`#view [data-sec="${j.dataset.jump}"]`); if (el) el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }
});
const ORD_SUF = (n) => (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
// v78 (Marshall, Dec 23): the last five finishes as they happened, newest first, in place of their average.
// Still shaded on the five-race average underneath, so the column scans the same way at a glance.
function finSeq(h) {
  const f = h.m.fins5;
  if (!f || !f.length) return '—';
  return f.map((x) => (x == null ? '–' : x === 1 ? `<b class="fin-win">1</b>` : String(x))).join('<span class="fin-sep">-</span>');
}
// v79 (Marshall, Dec 23): the timing columns print their last three starts stacked, newest on top, instead of
// one average. fmt turns each value into text; the cell is shaded on the mean of the same three, so the colour
// always matches the numbers shown.
const q1 = (v) => (v == null ? '—' : fmtTime(+v));   // v121: quarters in fifths, like the program
const posFmt = (v) => (v == null ? '–' : v === 1 ? `<b class="fin-win">1</b>` : String(v));
function timeStack(vals, fmt) {
  if (!vals || !vals.some((v) => v != null)) return '—';
  return `<span class="tstack">${vals.map((v, i) => `<span class="tv${i === 0 ? ' last' : ''}">${v == null ? '–' : fmt(v)}</span>`).join('')}</span>`;
}
function fullRaceGridHtml(r) {
  const hs = r.ranked;
  if (hs.length < 2) return '';
  const col = (f) => hs.map(f);
  const bands = {
    power: bandAhead(col((h) => h.dataPower), 1),
    fin5: bandAhead(col((h) => h.m.avg_fin5), -1),
    mark3: bandAhead(col((h) => h.m.avg_mark3), -1),
    mark5: bandAhead(col((h) => h.m.avg_mark5), -1),
    pos14: bandAhead(col((h) => h.m.avg_pos14), -1),
    pos34: bandAhead(col((h) => h.m.avg_pos34), -1),
    open5: bandAhead(col((h) => h.m.avg_open3), -1),
    mid5: bandAhead(col((h) => h.m.avg_mid3), -1),
    close5: bandAhead(col((h) => h.m.avg_close3), -1),
    yrW: bandAhead(col((h) => (h.m.yr_starts >= 3 ? h.m.yr_win : null)), 1),
    yrT3: bandAhead(col((h) => (h.m.yr_starts >= 3 ? h.m.yr_top3 : null)), 1),
    lifeW: bandAhead(col((h) => (h.m.life_starts >= 5 ? h.m.life_win : null)), 1),
    yrMark: bandAhead(col((h) => h.m.yr_mark_adj), -1),
    lifeMark: bandAhead(col((h) => h.m.life_mark_adj), -1),
    sr5: bandAhead(col((h) => (h.m.sr_avg5 != null ? Math.round(h.m.sr_avg5) : null)), 1),
    srYr: bandAhead(col((h) => h.m.sr_best_year), 1),
    pstep: bandAhead(col((h) => h.m.purse_step), -1),
    days: bandAhead(col((h) => h.m.days_real), -1),
    post: bandAhead(col((h) => h.m.post_adj), 1),
    beaten5: bandAhead(col((h) => h.m.beaten5), -1),
  };
  const c = (map, i, html) => hv(map.get(i) || '', html);
  const TREND_DOT = { Improving: 'green', Steady: 'yellow', Declining: 'red', Cliff: 'orange' };
  const trendCell = (h) => {
    const lbl = h.m.trend_label;
    if (lbl == null) return '—';
    return `<span class="trend-dot trend-${TREND_DOT[lbl]}" title="${lbl}"></span>`;
  };
  const rows = hs.map((h, i) => {
    const wt = (w, t3, wCls, tCls) => (w == null ? '—' : `${hv(wCls, pct0(w))}/${hv(tCls, pct0(t3))}`);
    const pstepTxt = h.m.purse_step == null ? '—' : `${h.m.purse_step >= 0 ? '+' : '-'}$${Math.abs(Math.round(h.m.purse_step)).toLocaleString()}`;
    const tag = tripTag(r.trip, h.pgm);
    // v61 (Marshall, Dec 19): driver / trainer under each horse's name (a late driver change shows the new driver)
    const conn = [h.driver ? `D: ${esc(tc(h.driver))}${h.drv_changed ? ' <span class="muted">(chg)</span>' : ''}` : '', h.trainer ? `T: ${esc(tc(h.trainer))}` : ''].filter(Boolean).join(' · ');
    const ticked = !!(S.cmp && S.cmp.race === r.number && S.cmp.pgms.includes(h.pgm));
    return `<tr${ticked ? ' class="cmp-on"' : ''}><td class="cmp-cell"><input type="checkbox" class="cmpbox" data-cmp="${h.pgm}" data-cmprace="${r.number}"${ticked ? ' checked' : ''} aria-label="Compare #${PL(h.pgm)}"></td>` +
      `<td>${PL(h.pgm)}</td><td><b>${hname(r, h)}</b>${tag ? ` <span class="frg-tag">${tag}</span>` : ''}${conn ? `<div class="frg-conn">${conn}</div>` : ''}</td>` +
      `<td>${h.dataGrade ? `<span class="grade-${h.dataGrade} frg-pg"><b class="frg-grade">${h.dataGrade}</b>${c(bands.power, i, h.dataPower)}</span>` : c(bands.power, i, h.dataPower ?? '—')}</td>` +
      `<td>${c(bands.mark5, i, fmtTime(h.m.avg_mark5) || '—')}</td>` +
      `<td class="tcell">${c(bands.mark3, i, timeStack(h.m.marks3, fmtTime))}</td>` +
      `<td class="tcell">${timeStack(h.m.posts3, String)}</td>` +
      `<td class="tcell">${c(bands.open5, i, timeStack(h.m.opens3, q1))}</td>` +
      `<td class="tcell">${c(bands.pos14, i, timeStack(h.m.pos14_3, posFmt))}</td>` +
      `<td class="tcell">${c(bands.mid5, i, timeStack(h.m.mids3, q1))}</td>` +
      `<td class="tcell">${c(bands.pos34, i, timeStack(h.m.pos34_3, posFmt))}</td>` +
      `<td class="tcell">${c(bands.close5, i, timeStack(h.m.closes3, q1))}</td>` +
      `<td class="finseq">${c(bands.fin5, i, finSeq(h))}</td>` +
      `<td>${wt(h.m.yr_starts >= 3 ? h.m.yr_win : null, h.m.yr_top3, bands.yrW.get(i) || '', bands.yrT3.get(i) || '')}</td>` +
      `<td>${h.m.life_starts >= 5 ? c(bands.lifeW, i, pct0(h.m.life_win)) : '—'}</td>` +
      `<td>${c(bands.yrMark, i, fmtTime(h.m.yr_mark))}/${c(bands.lifeMark, i, fmtTime(h.m.life_mark))}</td>` +
      `<td>${c(bands.sr5, i, h.m.sr_avg5 != null ? Math.round(h.m.sr_avg5) : '—')}/${c(bands.srYr, i, h.m.sr_best_year != null ? Math.round(h.m.sr_best_year) : '—')}</td>` +
      `<td>${c(bands.pstep, i, pstepTxt)}</td>` +
      `<td>${c(bands.days, i, h.m.days_real != null ? `${h.m.days_real}d` : '—')}</td>` +
      `<td>${c(bands.post, i, h.m.post_adj != null ? h.m.post_adj.toFixed(1) : '—')}</td>` +
      `<td>${c(bands.beaten5, i, h.m.beaten5 != null ? h.m.beaten5.toFixed(1) : '—')}</td>` +
      `<td>${trendCell(h)}</td></tr>`;
  }).join('');
  const legend = `<div class="grid-legend"><span class="legend">${hv('best', 'best')} ${hv('mid', '2nd-3rd')} <span class="hv">4th-6th</span> ${hv('worst', '7th+')} in each column</span><span class="slidetip">Slide sideways for more columns →</span></div>`;
  return `<div class="sec-label" data-sec="grid">Full Race Grid</div>${compareHtml(r)}${legend}<div class="slidebox"><div class="grid-wrap slide"><table class="frg pin3">
    <thead><tr><th class="cmp-cell" title="Tick 2 or 3 horses to compare them head to head">vs</th><th>PP</th><th>Horse</th><th>Data Rtg</th><th>Adj Avg Mile<span class="s">last 5</span></th><th>Time L3<span class="s">new → old</span></th><th>Post<span class="s">last 3</span></th><th>Opening ¼<span class="s">last 3</span></th><th>Pos ¼<span class="s">last 3</span></th><th>Middle Race<span class="s">last 3</span></th><th>Pos ¾<span class="s">last 3</span></th><th>Closing ¼<span class="s">last 3</span></th><th>Last 5 Fin<span class="s">new → old</span></th><th>Yr W/T3%</th><th>Life W%</th><th>Yr/Life Mark</th><th>Avg/Best SR<span class="s">last 5 / year</span></th><th>Purse Step</th><th>Days Off</th><th>Post Rtg</th><th>Beaten L5</th><th>Trend</th></tr></thead>
    <tbody>${rows}</tbody></table></div></div>
    <details class="grid-note gridhelp"><summary>How to read this table</summary><b>Last 5 Fin</b> is the horse's last five finishing positions, newest first, with a dash where the program's line didn't give one; it is shaded on the five-race average, so the colour still scans the way the other columns do. <b>Time L3, Opening ¼, Middle Race and Closing ¼</b> each print the horse's last three timed starts, newest on top, in the size-adjusted numbers the engine uses; each cell is shaded on the average of those same three. Broken and DNF lines are left out of the timing (a break times a partial mile), so a horse's three timed starts are not always his three most recent races. <b>Post</b> is the post he left from in each of those starts (not shaded, since the best post depends on the track). Read across one line and it is one race: post, opening ¼, position at the ¼, middle, position at the ¾, closing ¼; a dash means the program didn't print that number. <b>Pos ¼</b> and <b>Pos ¾</b> are where he actually sat at the first and third calls in those same three starts, so a closing quarter can be read against the ground he had to make up. <b>Adj Avg Mile</b> is his average size-adjusted mile over the last 5 timed starts — a wider base than the three times beside it. <b>Avg/Best SR</b> is his average speed figure over his last 5 starts, leaving out breaks and qualifiers, then his best figure this year. The pros and cons use a last-4 average, so they can read a point or two different. Middle Race is the 1/4-to-3/4-pole stretch. Beaten is a plain average over the last 5 real starts (separate from the scoring engine's own windows). Yr/Life Mark is this-year / lifetime best mile (colored using the track-size-adjusted version for a fair comparison across horses). Driver/Trainer stay color-only elsewhere on the page — raw numbers aren't repeated here. ML is in the ML vs Our Line section below. Data Rtg is raw data only — speed figures plus opening/middle/closing quarter times, no model involved. Horses are listed in our ranked order. Trend is a dot: green improving, yellow steady, red declining, orange falling off a cliff (needs a sharp drop in both speed figures and finish position, so it's rare). Post Rtg is the track's post-position win index, adjusted for the horse's own opening-quarter speed — a fast-opening horse in an outside post isn't penalized as hard as a slow-opening one in that same post. The small tag next to a horse's name (Leader/Pocket/1st-Over/Closer) is the same projected trip role as the "How We See It Playing Out" section below.</details>`;
}
// v40: "ML vs Our Line" — every horse's morning line next to our own fair-odds line, with the line itself
// colored green when we rate the horse stronger than the market (our decimal odds shorter than ML's) or
// red when we rate it weaker (our decimal odds longer than ML's / "weak"). Uses the same decimal-odds pair
// (mkt_dec/line_dec) the good/bad-value calls already compare, just surfaced for the whole field at a glance
// rather than only the flagged value horses.
// v43 (Marshall): Pro/Con moved here from the removed bottom cards/table section — every horse still gets
// its full pros/cons list (important ones still bold, via the existing pcList()), just living next to the
// ML/Our Line read instead of a separate section. Widened from "horses with a market price" to every ranked
// horse so a scratch-adjacent or no-ML horse doesn't silently lose its Pro/Con.
function mlVsLineHtml(r) {
  const hs = r.ranked;
  if (!hs.length) return '';
  const rows = hs.map((h) => {
    const hasLine = h.mkt_dec != null && h.line_dec != null;
    const cls = hasLine ? (h.line_dec < h.mkt_dec ? 'gv' : h.line_dec > h.mkt_dec ? 'bv' : '') : '';
    const tag = cls === 'gv' ? ' <span class="muted">(stronger)</span>' : cls === 'bv' ? ' <span class="muted">(weak)</span>' : '';
    return `<tr><td>${PL(h.pgm)}</td><td><b>${hname(r, h)}</b></td><td>${esc(h.ml)}</td><td class="${cls}">${h.line ? `<b>${esc(h.line)}</b>${tag}` : '—'}</td><td class="fin">${wpct(h)}%</td>` +
      `<td class="pcol">${h.pros ? pcList(h.pros, 'pro') : ''}</td><td class="pcol">${h.cons ? pcList(h.cons, 'con') : ''}</td></tr>`;
  }).join('');
  return `<div class="sec-label" data-sec="ml">ML vs Our Line</div><div class="grid-wrap"><table class="frg">
    <thead><tr><th>PP</th><th>Horse</th><th>ML</th><th>Our Line<br><span class="thsub">our numbers only</span></th><th>Win %<br><span class="thsub">final, with ML</span></th><th>Pro</th><th>Con</th></tr></thead>
    <tbody>${rows}</tbody></table></div>
    <div class="grid-note"><b>Our Line</b> is our numbers alone, as odds — green = we like the horse more than the morning line, red = less. <b>Win %</b> is the final chance we rank by: our numbers blended ${Math.round((r.blend ?? 0) * 100)}% with the ${r.live ? 'live odds' : 'morning line'}. Bold pros/cons are each horse's biggest factors.</div>`;
}

// shared by the race-page "Official order" selects and the all-races-at-once results grid
function resultOpts(r, scrSet, sel) {
  return `<option value="">—</option>` + r.horses.filter((h) => !scrSet.has(h.pgm)).map((h) => `<option value="${h.pgm}" ${+sel === h.pgm ? 'selected' : ''}>${PL(h.pgm)}</option>`).join('');
}
// v87 (Marshall, Dec 28): jump buttons at the top of a race page and in the bar that follows you down it
const JUMPS = [['yt', 'YouTube bets'], ['contenders', 'Contenders'], ['grid', 'Full grid'], ['ml', 'Pros & cons'], ['trip', 'Trip'], ['result', 'Notes & result'], ['changes', 'Scratches']];
const jumpsHtml = () => JUMPS.map(([k, l]) => `<button data-jump="${k}">${esc(l)}</button>`).join('');
function renderRace(n) {
  const r = raceOf(n);
  if (!r) return `<p>Race not found. <a href="#/">Back to the card</a></p>`;
  const scrSet = new Set(S.st.scratches[n] || []);
  const res = S.st.results[n] || [];
  const opts = (sel) => resultOpts(r, scrSet, sel);
  const snap = S.st.snaps[n];
  let graded = '';
  if (snap && res.filter(Boolean).length) {
    const g = gradeRace(snap, res.filter(Boolean).map(Number));
    const mark = (v) => (v == null ? '<span class="faint">no play</span>' : v ? '<span class="ok">hit</span>' : '<span class="no">miss</span>');
    const pickStatus = pickResultHtml(snap, res.filter(Boolean).map(Number));
    graded = `<div class="graded">Pick #${PL(snap.order[0])}: ${pickStatus} · Exacta ${mark(g.exacta)} · Trifecta ${mark(g.trifecta)}</div>`;
  }
  return `
  <div class="racenav"><a class="btn small" href="#/">← Card</a>
    <div class="tabs">${S.card.races.map((x) => `<a href="#/race/${x.number}" class="${x.number === n ? 'on' : ''}">${x.number}</a>`).join('')}</div></div>
  <nav class="jumps" aria-label="Jump to">${jumpsHtml()}</nav>
  ${tonightHtml()}
  <div id="raceTop">${raceTopHtml(r)}</div>
  <div class="notes" data-sec="result">
    <div class="panel"><h3>Notes — Race ${n}</h3><textarea data-notes="${n}" placeholder="Your notes for this race…">${esc(S.st.notes[n] || '')}</textarea></div>
    <div class="panel"><h3>Official order</h3><div class="order">
      ${['1st', '2nd', '3rd', '4th'].map((lbl, i) => `<label>${lbl}<select data-res="${n}" data-pos="${i}">${opts(res[i])}</select></label>`).join('')}
      </div>${graded || '<div class="graded note">Enter the result after the race to grade our picks — or <a href="#/results">paste the whole card\'s results</a>.</div>'}</div>
  </div>
  <div data-sec="changes"></div>${scratchHtml(r, scrSet)}
  <div class="lategrid">${drvHtml(r, scrSet)}${liveHtml(r, scrSet)}</div>
  <div class="racenav" style="margin-top:14px">${n > 1 ? `<a class="btn" href="#/race/${n - 1}">← Race ${n - 1}</a>` : '<span></span>'}${raceOf(n + 1) ? `<a class="btn primary" href="#/race/${n + 1}">Race ${n + 1} →</a>` : ''}</div>`;
}

// v49 (Marshall, Dec 14): rewritten to read the way Marshall actually talks through a race — "opening ¼ we
// see 3, 5, 6 going for the lead, mid race who's moving, closing who's closing" — rather than a dense ranked
// list of every horse's raw time. Closing specifically isn't just "best raw closer": tripPicture() weighs
// how hot the pace up front looks (paceHeat) and widens or narrows the closer read accordingly — a strong
// closer behind a real speed fight gets named alongside others who could also benefit from tired leaders; a
// race with no real pace pressure gets just the one horse who clearly stands out, with that context said
// plainly rather than implied.
// v105 (Marshall, Dec 30): the CLOSER WITH COVER box is gone. It could name a different horse than the Closing ¼ line under
// it; that line, which allows for the pace, is the one closer read now, and the grid's Closer tag follows it.
function tripHtml(r) {
  const t = r.trip;
  if (!t) return '';
  const nm = (p) => { const h = horseOf(r, p); return h ? `<b>#${PL(p)}</b> ${esc(tc(h.name))}` : ''; };
  const list = (pgms) => pgms.map((p) => nm(p)).join(pgms.length > 1 ? ', ' : '');
  const cell = (lbl, p, hint) => (p == null ? '' : `<div class="tp"><span class="lbl">${lbl}</span><span class="who">${nm(p)}</span><span class="hint">${hint}</span></div>`);
  const roleGrid = `<div class="trip-g">${cell('LEADER', t.leader, t.shape === 'soft' ? 'best guess for the front' : 'projected on the front')}${cell('POCKET', t.pocket, 'sits second, saves ground')}${cell('FIRST-OVER', t.firstOver, 'races on the outside often, may have to move first')}</div>`;

  const openLine = t.open && t.open.leader != null ? `<div class="phase-row"><div class="phase-lbl">Opening ¼</div><div class="phase-txt">${nm(t.open.leader)} ${t.shape === 'soft' ? 'is the best guess for the front' : 'should make the front'}${t.open.press.length ? ` — ${list(t.open.press)} ${t.open.press.length > 1 ? 'have' : 'has'} quick opening quarters and will press` : ''}.</div></div>` : '';
  const midLine = t.mid ? `<div class="phase-row"><div class="phase-lbl">Mid Race</div><div class="phase-txt">${list(t.mid.pgms)} ${t.mid.pgms.length > 1 ? 'are' : 'is'} making a move, picking up ground from off the pace.</div></div>`
    : `<div class="phase-row"><div class="phase-lbl">Mid Race</div><div class="phase-txt faint">No one's clearly advancing through here — mostly holding position.</div></div>`;
  const closeLine = (() => {
    if (!t.closing) return `<div class="phase-row"><div class="phase-lbl">Closing ¼</div><div class="phase-txt faint">No standout closer in this field.</div></div>`;
    const who = list(t.closing.pgms), plural = t.closing.pgms.length > 1;
    const tail = { hot: `that's a legitimate pace fight up front, so ${plural ? 'they' : 'he'} should have tired horses to run at late`,
      warm: `there's enough pace up front that ${plural ? 'they' : 'he'} should get a fair look late`,
      mild: `there's no real pressure up front, so ${plural ? 'they' : 'he'} won't have much to run at` }[t.closing.paceHeat];
    return `<div class="phase-row"><div class="phase-lbl">Closing ¼</div><div class="phase-txt">${who} ${plural ? 'have' : 'has'} the best closing kick — ${tail}.</div></div>`;
  })();
  const phasesHtml = `<div class="trip-phases">${openLine}${midLine}${closeLine}</div>`;
  return `<div class="trip ${t.shape}" data-sec="trip"><div class="trip-h"><span class="lbl">WHO GETS THE TRIP</span><span class="shape">${esc(t.text)}</span></div>
    ${roleGrid}${phasesHtml}</div>`;
}
// v45 (Marshall, Dec 11): scratching a horse lives here now — it used to be a button on the per-horse
// cards/table that got removed in v43/44. Has to iterate r.horses (every entry, scratched or not), not
// r.ranked, because scoreRace() filters scratched horses out of ranked entirely — so this is the only place
// left on the page that can show an already-scratched horse at all, which is what lets you un-scratch one.
// v59 (Marshall, Dec 19): scratches and driver changes for the whole card in one place on the card page —
// tick horse numbers race by race, or paste the track's changes list. The per-race panels stay as they were.
function cardChangesHtml() {
  const c = S.card, nScr = Object.values(S.st.scratches).reduce((a, b) => a + b.length, 0);
  const drv = S.st.drivers || {}, nDrv = Object.values(drv).reduce((a, d) => a + Object.keys(d).length, 0);
  const all = cardDrivers();
  const rows = c.races.filter((r) => r.horses.length).map((r) => {
    const scr = new Set(S.st.scratches[r.number] || []);
    const d = drv[r.number] || {};
    const chips = [...r.horses].sort((a, b) => pgmOrd(a.pgm) - pgmOrd(b.pgm)).map((h) => `<button class="scrchip ${scr.has(h.pgm) ? 'on' : ''}" data-scr="${h.pgm}" data-scrn="${r.number}" aria-pressed="${scr.has(h.pgm)}" title="${esc(tc(h.name))}${scr.has(h.pgm) ? ' — scratched, click to restore' : ' — click to scratch'}">${PL(h.pgm)}</button>`).join('');
    const changes = Object.entries(d).map(([p, name]) => `<span class="drvchg">#${PL(p)} → ${esc(tc(name))} <button class="linkbtn" data-act="cdrv-del" data-n="${r.number}" data-pgm="${p}" aria-label="Remove driver change">×</button></span>`).join('');
    const live = r.horses.filter((h) => !scr.has(h.pgm));
    const form = `<select data-cdrvh="${r.number}" aria-label="Horse"><option value="">horse…</option>${live.map((h) => `<option value="${h.pgm}">#${PL(h.pgm)}</option>`).join('')}</select><select data-cdrvd="${r.number}" aria-label="New driver"><option value="">new driver…</option>${all.map((x) => `<option value="${esc(x.name)}">${esc(tc(x.name))}</option>`).join('')}</select><button class="btn small" data-act="cdrv-add" data-n="${r.number}">Add</button>`;
    return `<tr><td><a href="#/race/${r.number}"><b>R${r.number}</b></a></td><td class="chips">${chips}</td><td class="drvcell">${changes}<span class="drvform">${form}</span></td></tr>`;
  }).join('');
  const sum = [nScr ? `${nScr} scratched` : '', nDrv ? `${nDrv} driver change${nDrv === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
  return `<details class="panel changes" ${S.prefs.changesOpen ? 'open' : ''}><summary><b>Scratches &amp; driver changes</b> <span class="note">${sum || 'none entered — click a horse number to scratch it'}</span></summary>
    <table class="rec chgtab"><thead><tr><th>Race</th><th>Scratch (click a number)</th><th>Driver changes</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="row chgpaste"><textarea id="scrPaste" rows="2" placeholder="Or paste the scratch list — e.g. &quot;R3 #4, R5 #2&quot; or one race per line like &quot;3: 4, 7&quot;"></textarea><button class="btn small" data-act="scr-paste">Apply</button><span class="note" id="scrMsg">${esc(S._scrMsg || '')}</span></div></details>`;
}
// "R3 #4, R5 #2" · "3: 4, 7" · "Race 3 - #4 Horse Name - SCR" → { race: [pgm, ...] }
function parseScratches(text, card) {
  const out = {}, add = (n, p) => { const r = card.races.find((x) => x.number === n); if (r && r.horses.some((h) => h.pgm === p)) (out[n] = out[n] || new Set()).add(p); };
  for (const raw of String(text || '').split(/[\n;]+/)) {
    const line = raw.trim(); if (!line) continue;
    for (const m of line.matchAll(/\bR(?:ace)?\s*(\d{1,2})\s*[-:,]?\s*#\s*(\d{1,2})/gi)) add(+m[1], +m[2]);
    let m = line.match(/^(?:race\s*|r)?(\d{1,2})\s*[:\-–]\s*#?(\d{1,2}(?:\s*[, ]\s*#?\d{1,2})*)\s*$/i);
    if (m) { for (const p of m[2].match(/\d{1,2}/g)) add(+m[1], +p); continue; }
    m = line.match(/^race\s*(\d{1,2})\b(.*)$/i);
    if (m) for (const p of (m[2].match(/#\s*(\d{1,2})/g) || [])) add(+m[1], +p.replace(/\D/g, ''));
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v]]));
}
function scratchHtml(r, scrSet) {
  const any = scrSet.size > 0;
  return `<details class="live" ${any ? 'open' : ''}><summary>Scratches${any ? ` — ${scrSet.size} scratched` : ''}</summary>
    <p class="note">Mark a horse scratched and the race re-ranks and rescores without him. Click again to bring him back.</p>
    <div class="livegrid wide">${[...r.horses].sort((a, b) => pgmOrd(a.pgm) - pgmOrd(b.pgm)).map((h) => { const scr = scrSet.has(h.pgm); return `<button class="scrbtn ${scr ? 'on' : ''}" data-scr="${h.pgm}" aria-pressed="${scr}">#${PL(h.pgm)} ${esc(tc(h.name))}${scr ? ' (SCR)' : ''}</button>`; }).join('')}</div></details>`;
}
function drvHtml(r, scrSet) {
  const d = (S.st.drivers || {})[r.number] || {};
  const any = Object.keys(d).length > 0, all = cardDrivers();
  return `<details class="live" ${any ? 'open' : ''}><summary>Driver changes${any ? ` — ${Object.keys(d).length} in use` : ''}</summary>
    <p class="note">If the track announces a late driver change, pick the new driver and the race re-ranks with his numbers. The list is every driver on tonight's card.</p>
    <div class="livegrid wide">${r.horses.filter((h) => !scrSet.has(h.pgm)).map((h) => { const orig = (h._d0 || h).driver || ''; return `<label><span>#${PL(h.pgm)} <i>${esc(tc(orig))}</i></span><select data-drv="${r.number}" data-pgm="${h.pgm}"><option value="">as printed</option>${all.filter((x) => x.name !== orig).map((x) => `<option value="${esc(x.name)}" ${d[h.pgm] === x.name ? 'selected' : ''}>${esc(tc(x.name))}</option>`).join('')}</select></label>`; }).join('')}</div></details>`;
}
function liveHtml(r, scrSet) {
  const lv = (S.st.live || {})[r.number] || {};
  const any = Object.keys(lv).length > 0;
  return `<details class="live" ${any ? 'open' : ''}><summary>Live odds (optional)${any ? ' — in use for this race' : ''}</summary>
    <p class="note">Near post time, type the tote-board odds (5-2, 7/2 or just 9). The pick then leans on the live odds instead of the morning line, and the value box compares live odds to our line. Leave blank to keep the morning line.</p>
    <div class="livegrid">${r.horses.filter((h) => !scrSet.has(h.pgm)).map((h) => `<label><span>#${PL(h.pgm)} <i>${esc(h.ml || '')}</i></span><input data-live="${r.number}" data-pgm="${h.pgm}" inputmode="text" autocomplete="off" value="${lv[h.pgm] != null ? esc(oddsStr(lv[h.pgm])) : ''}" placeholder="—"></label>`).join('')}</div>
    ${any ? `<button class="btn small" data-act="live-clear" data-n="${r.number}">Clear live odds</button>` : ''}</details>`;
}
function parseOdds(t) {
  t = String(t || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!t) return null;
  if (t === 'even' || t === 'evn' || t === 'e') return 1;
  const m = t.match(/^(\d+(?:\.\d+)?)(?:[-\/:](\d+(?:\.\d+)?))?$/);
  if (!m) return null;
  const v = m[2] ? +m[1] / +m[2] : +m[1];
  return Number.isFinite(v) && v >= 0 && v < 1000 ? v : null;
}
// v59 (Marshall, Dec 19): finished races show their result up top — official order with names, where our pick
// finished, and how the called exacta/trifecta did — and each finisher gets a 1st/2nd/3rd/4th chip on its card.
const ORD = ['1st', '2nd', '3rd', '4th'];
// v87: a horse's name opens his past races (see horseDialog)
const hname = (r, h) => `<button type="button" class="hlink" data-horse="${h.pgm}" data-hrace="${r.number}" title="See his past races">${esc(tc(h.name))}</button>`;
function finChip(r, pgm) {
  const i = finOf(r.number).indexOf(pgm);
  return i >= 0 ? ` <span class="finchip f${i + 1}">${ORD[i]}</span>` : '';
}
function resultStripHtml(r) {
  const fin = finOf(r.number);
  if (!fin.length) return '';
  const snap = S.st.snaps[r.number];
  const nm = (p) => { const h = horseOf(r, p); return `<b>#${PL(p)}</b> ${h ? esc(tc(h.name)) : ''}`; };
  let ours = '';
  if (snap) {
    const g = gradeRace(snap, fin), pick = snap.order[0], at = fin.indexOf(pick);
    const mark = (v) => (v == null ? '<span class="faint">no play</span>' : v ? '<span class="ok">hit</span>' : '<span class="no">miss</span>');
    const mate = at !== 0 && fin.length && betNum(fin[0]) === betNum(pick);   // v61: his coupled partner won
    ours = `<div class="rs-ours">Our pick #${PL(pick)}: ${mate ? `<span class="ok">won as the entry</span> (#${PL(fin[0])} came first)` : at === 0 ? '<span class="ok">won</span>' : at > 0 ? `finished ${ORD[at]}` : 'out of the top ' + fin.length} · Exacta ${mark(g.exacta)} · Trifecta ${mark(g.trifecta)}${g.superfecta != null ? ` · Superfecta ${mark(g.superfecta)}` : ''}</div>`;
  }
  const pay = (S.st.payouts || {})[r.number];
  let pays = '';
  if (pay) {
    const w = (pay.wps || [])[0];
    const lbl = { exacta: 'Exacta', trifecta: 'Trifecta', superfecta: 'Superfecta', dd: 'Double' };
    const parts = [w && w[1] != null ? `$2 win #${PL(w[0])} <b>${dollars(w[1])}</b>` : '', ...(pay.ex || []).filter((e) => lbl[e.key] || /^pick/.test(e.key)).map((e) => `$${e.base} ${esc(lbl[e.key] || e.name)} ${esc(e.combo)} <b>${dollars(e.pay)}</b>`)].filter(Boolean);
    let back = '';
    if (snap) {
      const g = gradeRace(snap, fin, null, pay);
      const bets = [['Top pick $2 win', 2, g.win_ret], ...['exacta', 'trifecta', 'superfecta'].filter((k) => g[k] != null && g[k + '_ret'] != null).map((k) => [lbl[k], g[k + '_cost'], g[k + '_ret']])];
      const staked = bets.reduce((a, b) => a + b[1], 0), ret = bets.reduce((a, b) => a + (b[2] || 0), 0);
      back = `<div class="rs-back">Our pick, plus the 1 / 2,3 exacta and 1 / 2,3,4 trifecta: ${dollars(staked)} in, <b class="${ret >= staked ? 'ok' : 'no'}">${dollars(ret)} back</b>${bets.filter((b) => b[2]).map((b) => ` · ${esc(b[0])} paid ${dollars(b[2])}`).join('')}</div>`;
    }
    pays = `<div class="rs-pay">${parts.join(' · ')}</div>${back}`;
  }
  return `<div class="resultstrip"><span class="rs-lbl">RESULT</span><div class="rs-order">${fin.map((p, i) => `<span class="rs-f">${ORD[i]} ${nm(p)}</span>`).join('')}</div>${ours}${pays}</div>`;
}
function raceTopHtml(r) {
  const rk = r.ranked, t = r.trifecta, ex = r.exacta;
  const pin = rk.length >= 3 ? `<div class="pinbar"><b>R${r.number}</b> <span class="pk">${rk.slice(0, 4).map((h, i) => (i === 0 ? `<b>#${PL(h.pgm)}</b> ${wpct(h)}%` : `#${PL(h.pgm)}`)).join(' · ')}</span><span class="pt">${ex.legs ? `Ex ${esc(tc(ex.type))} ${esc(ex.text)}` : ''}${t.legs ? ` · Tri ${esc(tc(t.type))} ${esc(t.text)}` : ''}</span></div>` : '';
  return `${bannerHtml(r)}${resultStripHtml(r)}${coupledNoteHtml(r)}${playPassHtml(r)}${ytPanelHtml(r)}${coreContendersHtml(r)}${PICKS_ONLY ? '' : betsHtml(r)}${fullRaceGridHtml(r)}${mlVsLineHtml(r)}${tripHtml(r)}<div class="why">${whyHtml(r)}</div>${pin}`;
}
function raceBodyHtml(r) {
  const sorted = sortedHorses(r);
  const scrSet = new Set(S.st.scratches[r.number] || []);
  const hl = highlights(r);
  const v = S.prefs.view;
  return `<div class="toolbar">
    <div class="seg" role="group" aria-label="Sort horses"><button data-sort="pgm" class="${S.prefs.sort === 'pgm' ? 'on' : ''}">Program #</button><button data-sort="proj" class="${S.prefs.sort === 'proj' ? 'on' : ''}">Projected</button></div>
    <button class="btn small hexp" data-act="hexp">${S.prefs.expand === true ? 'Collapse all' : 'Expand all'}</button><span class="legend"><span class="hv best">best</span> <span class="hv mid">2nd-3rd</span> <span class="hv">4th-6th</span> <span class="hv worst">7th+</span> in each column</span>
    <div class="seg" role="group" aria-label="Layout"><button data-view="auto" class="${v === 'auto' ? 'on' : ''}">Auto</button><button data-view="cards" class="${v === 'cards' ? 'on' : ''}">Cards</button><button data-view="table" class="${v === 'table' ? 'on' : ''}">Table</button></div>
  </div>
  <div class="horses hview-cards ${v === 'auto' ? 'auto' : v === 'cards' ? 'force' : 'hide'}">${sorted.map((h) => horseCard(h, r, scrSet.has(h.pgm), hl)).join('')}</div>
  <div class="hview-table ${v === 'auto' ? 'auto' : v === 'table' ? 'force' : 'hide'}">${horseTable(r, sorted, scrSet)}</div>`;
}

// ---------------- multi-race tickets ----------------
const HARD_CAP = 10;
const budgetNow = () => (S.prefs.pickBudget === 10 ? 10 : 5);
function ticketFor(b, budget = budgetNow()) {
  const ps = S.st.picks[b.id] || {};
  const races = b.races.map((n) => raceOf(n));
  const fixed = {};
  for (const r of races) {
    const scr = new Set(S.st.scratches[r.number] || []);
    const sel = ps.legs && ps.legs[r.number] && ps.legs[r.number].filter((p) => !scr.has(p));
    if (sel && sel.length) fixed[r.number] = sel;
  }
  const base = ps.base ?? b.base;
  const t = buildMultiTicket(races, base, budget, fixed);
  // shown on the same win % as the rest of the site; the ticket itself is still built on the raw chances
  const legs = t.legs.map((l) => { const r = raceOf(l.n); return { ...l, r, custom: !!fixed[l.n], cov: (r.betRanked || r.ranked).reduce((a, h) => a + (l.sel.includes(h.pgm) ? h.win_cal ?? h.win_prob : 0), 0) }; });
  const chance = legs.reduce((a, l) => a * l.cov, 1);
  const fins = legs.map((l) => (S.st.results[l.n] || [])[0]);
  const graded = fins.every(Boolean) ? legs.every((l, i) => l.sel.some((x) => betNum(x) === betNum(+fins[i]))) : null;
  const edited = Object.keys(fixed).length > 0;
  return { ...t, b, legs, chance, base, budget, graded, edited, over: t.cost > HARD_CAP + 1e-9, played: !!ps.played };
}
// the ticket saved when the first leg went off, in the same shape ticketFor() returns
function savedTicket(b) {
  const x = (S.st.tix || {})[b.id];
  if (!x || !tixStarted(b)) return null;
  const legs = x.legs.map((l) => ({ ...l, r: raceOf(l.n) }));
  const t = { ...x, b, legs, over: x.cost > HARD_CAP + 1e-9, played: !!(S.st.picks[b.id] || {}).played, saved: true };
  t.graded = tixGrade(S.st, x);
  return t;
}
const legWon = (st, l) => { const f = (st.results[l.n] || []).find(Boolean); return f ? l.sel.some((x) => betNum(x) === betNum(+f)) : null; };
const tixBack = (st, x) => { const pay = (st.payouts || {})[x.races[x.races.length - 1]]; return pay ? ticketReturn(pay.ex, betKey(x.name), x.legs.map((l) => l.sel), x.base) : null; };
// true = hit, false = missed, null = races still to run. A payout that covers the ticket settles a dead heat.
function tixGrade(st, x) {
  const legs = x.legs.map((l) => legWon(st, l));
  if (legs.some((v) => v == null)) return null;
  return legs.every(Boolean) || tixBack(st, x) > 0;
}
// The suggestion for the card: the $5 ticket, or the $10 version when only the bigger one is worth playing.
function pickPlan(b) {
  const saved = savedTicket(b);
  return saved ? { t: saved, alt: null } : freshPlan(b);
}
function freshPlan(b) {
  const t5 = ticketFor(b, 5);
  if (t5.edited) return { t: ticketFor(b, budgetNow()), alt: null };
  if (budgetNow() === 10) return { t: ticketFor(b, 10), alt: null };
  if (t5.verdict === 'PLAY') return { t: t5, alt: null };
  const t10 = ticketFor(b, 10);
  return { t: t5, alt: t10.verdict === 'PLAY' && t10.cost > t5.cost ? t10 : null };
}
function ticketLine(t) {
  return t.legs.map((l) => l.sel.map(PL).join(',')).join(' / ');
}
function verdictPill(t) {
  return t.verdict === 'PLAY' ? '<span class="pill value">PLAY</span>' : '<span class="pill pass">PASS</span>';
}
// v89 (Marshall, Dec 28): the tab is back so there's a ticket ready when he wants to take a shot. Every double and
// Pick 3–6 on the program in one list, in race order, one line each; open a line to see or change its legs.
const tixName = (b) => `${b.name} R${b.races[0]}–${b.races[b.races.length - 1]}`;
function tixStatus(t) {
  if (!t.saved) { const pt = t.legs[0].r.post_time; return `<span class="muted">${pt ? `R${t.legs[0].n} post ${esc(pt)}` : 'Not started'}</span>`; }
  const won = t.legs.map((l) => legWon(S.st, l)), back = tixBack(S.st, t);
  if (t.graded) return `<span class="ok">Hit</span>${back != null ? ` · ${dollars(back)} back` : ''}`;
  if (t.graded === false) return '<span class="no">Missed</span>';
  const lost = t.legs.find((l, i) => won[i] === false);
  if (lost) return `<span class="no">Missed in R${lost.n}</span>`;
  const n = won.filter(Boolean).length;
  return n ? `<b class="gv">Alive</b> · ${n} of ${t.legs.length}` : '<span class="muted">Under way</span>';
}
function renderPicks() {
  if (!S.bets.length) return `<div class="cardhead"><div><h1>Doubles &amp; Pick 3/4/5</h1><div class="sub">This program doesn't list any multi-race bets.</div></div></div>`;
  const bud = budgetNow(), all = S.bets.map((b) => ({ b, ...pickPlan(b) }));
  const next = all.filter((x) => !x.t.saved), run = all.filter((x) => x.t.saved);
  const list = (h, xs) => (xs.length ? `<section class="panel tixlist"><h2>${h} <span class="muted">(${xs.length})</span></h2>
    <div class="tixrow tixhd" aria-hidden="true"><span>Bet</span><span>Our ticket</span><span>Cost</span><span>Hit chance</span><span>Call</span><span>Status</span></div>${xs.map(ticketHtml).join('')}</section>` : '');
  return `<div class="cardhead"><div><h1>Doubles &amp; Pick 3/4/5</h1><div class="sub">${esc(S.card.track)} · ${esc(S.card.date)} · Every multi-race bet on the program. Tap one to see or change its legs.</div></div>
    <div class="seg" role="group" aria-label="Budget"><button data-pbudget="5" class="${bud === 5 ? 'on' : ''}">$5 target</button><button data-pbudget="10" class="${bud === 10 ? 'on' : ''}">Up to $10</button></div></div>
  ${list('Still to start', next)}${list('Started or finished', run)}
  ${tixScoreHtml()}
  <p class="note">A ticket is saved when its first race goes off and doesn't change after that. <b>Hit chance</b> is our own win chances multiplied across the legs. The program marks a ticket <b>PLAY</b> when there's a good-value horse to build around and a fair chance to hit.</p>`;
}
function ticketHtml({ b, t, alt }) {
  const shut = t.saved && tixRan(b), open = S._tixOpen && S._tixOpen.has(b.id), last = b.races[b.races.length - 1];
  const chips = (l) => {
    const rk = l.r.betRanked || l.r.ranked, miss = l.sel.filter((p) => !rk.some((h) => h.pgm === p)), win = shut ? (S.st.results[l.n] || []).find(Boolean) : null;
    const chip = (p, small, gv) => { const on = l.sel.includes(p), c = `chip ${on ? 'on' : ''} ${gv ? 'gvc' : ''} ${win && betNum(+win) === betNum(p) ? 'won' : ''}`;
      return shut ? `<span class="${c}">#${PL(p)} <small>${small}</small></span>` : `<button class="${c}" data-pick="${b.id}|${l.n}|${p}" aria-pressed="${on}">#${PL(p)} <small>${small}</small></button>`; };
    return rk.map((h) => chip(h.pgm, `${wpct(h)}% · ${esc(h.ml)}`, h.value_win === 'good')).join('') + miss.map((p) => `<span class="chip on scr">#${PL(p)} <small>scratched</small></span>`).join('');
  };
  return `<details class="tix ${t.verdict === 'PLAY' ? 'play' : ''}" data-tix="${b.id}" ${open ? 'open' : ''}>
    <summary class="tixrow"><span class="tx-n"><b>${esc(tixName(b))}</b></span><span class="tx-t"><b>${ticketLine(t)}</b>${t.edited ? ' <span class="muted">yours</span>' : ''}</span>
      <span class="tx-c ${t.over ? 'no' : ''}">${dollars(t.cost)}</span><span class="tx-h">${pctP(t.chance, t.chance < 0.1 ? 1 : 0)}</span><span class="tx-v">${verdictPill(t)}</span><span class="tx-s">${tixStatus(t)}</span></summary>
    <div class="tixbody">
      <div class="why-line">${t.verdict === 'PLAY' ? 'Play' : 'Pass'}: ${esc(t.why.replace(/ \([\d.]+% hit chance\)/, ''))}.${t.over ? ' <b class="no">Over your $10 limit. Drop a horse.</b>' : ''}</div>
      <div class="row tpay"><span>${t.combos} combo${t.combos > 1 ? 's' : ''} × ${shut ? baseLabel(t.base) : `<select data-pbase="${b.id}" aria-label="Base bet">${[...new Set([0.1, 0.2, 0.5, 1, 2, t.base])].sort((x, y) => x - y).map((x) => `<option value="${x}" ${x === t.base ? 'selected' : ''}>${baseLabel(x)}</option>`).join('')}</select>`} = <b>${dollars(t.cost)}</b></span>
        <label class="plchk"><input type="checkbox" data-tplayed="${b.id}" ${t.played ? 'checked' : ''}> I played this</label>
        ${(() => { const on = (S.st.ytm || []).some((x) => sameBet(x, ytTicket(t))); return `<button class="btn small ${on ? 'primary' : ''}" data-yttix="${b.id}" aria-pressed="${on}">${on ? '✓ On YT Picks' : 'Add to YT Picks'}</button>`; })()}
        ${t.edited && !shut ? `<button class="btn small" data-preset-ticket="${b.id}">Back to suggested</button>` : ''}
        ${hasResult(last) ? `<span>It paid ${pickPaidHtml(t)}</span>` : ''}</div>
      ${alt ? `<div class="alt">At $10 it's a play: <b>${ticketLine(alt)}</b> · ${alt.combos} combos = ${dollars(alt.cost)}, hit chance ${pctP(alt.chance, 1)} (${esc(alt.why)}).</div>` : ''}
      ${t.legs.map((l) => `<div class="leg"><div class="leg-h"><a href="#/race/${l.n}"><b>R${l.n}</b></a> <span class="stars">${stars(l.r.confidence)}</span> <span class="muted">${l.sel.length === 1 ? 'single' : l.sel.length + ' horses'} · covers ${Math.round(l.cov * 100)}%${l.custom ? ' · your pick' : ''}</span></div>
        <div class="chips">${chips(l)}</div></div>`).join('')}
    </div></details>`;
}
// how the saved tickets have done, every card in this browser. Tickets first built after the start don't count.
function tixRows() {
  const out = [];
  for (const [, st] of allStates()) for (const [id, x] of Object.entries(st.tix || {})) {
    if (x.late) continue;
    const g = tixGrade({ results: {}, ...st }, x);
    if (g != null) out.push({ name: /Double/.test(x.name) ? 'Doubles' : x.name, hit: g, cost: x.cost, chance: x.chance, back: tixBack(st, x), verdict: x.verdict, played: !!((st.picks || {})[id] || {}).played });
  }
  return out;
}
function tixScoreHtml() {
  const xs = tixRows();
  if (!xs.length) return `<section class="panel tixscore"><h2>How these tickets have done</h2><p class="note">Fills in as sequences finish and you enter results. Import payouts to see the money.</p></section>`;
  const row = (l, ys, c = '') => {
    if (!ys.length) return '';
    const p = ys.filter((y) => y.back != null), cost = p.reduce((a, y) => a + y.cost, 0), back = p.reduce((a, y) => a + y.back, 0);
    return `<tr class="${c}"><td>${l}</td><td>${ys.length}</td><td>${ys.filter((y) => y.hit).length} <span class="muted">(${pctP(ys.filter((y) => y.hit).length / ys.length)})</span></td><td>${pctP(ys.reduce((a, y) => a + y.chance, 0) / ys.length)}</td>
      <td>${p.length ? dollars(cost) : '—'}</td><td>${p.length ? dollars(back) : '—'}</td><td>${p.length ? `<b class="${back >= cost ? 'ok' : 'no'}">${back >= cost ? '+' : '−'}${dollars(Math.abs(back - cost))}</b>` : '—'}</td></tr>`;
  };
  const names = [...new Set(xs.map((x) => x.name))].sort();
  return `<section class="panel tixscore"><h2>How these tickets have done</h2><table class="rec"><thead><tr><th>Bet</th><th>Finished</th><th>Hit</th><th>Expected</th><th>Cost</th><th>Back</th><th>Net</th></tr></thead><tbody>
    ${names.map((n) => row(esc(n), xs.filter((x) => x.name === n))).join('')}${row('All', xs, 'tot')}${row('Marked PLAY', xs.filter((x) => x.verdict === 'PLAY'))}${row('Marked PASS', xs.filter((x) => x.verdict !== 'PLAY'))}${row('Ones I played', xs.filter((x) => x.played))}</tbody></table>
    <p class="note">Every card in this browser. Money counts only tickets with imported payouts.</p></section>`;
}

// ---------------- results paste-in ----------------
function normName(s) { return (s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
function parseResults(text, card) {
  const out = {};
  const clean = text.replace(/\r/g, '');
  const valid = (n, arr) => {
    const r = card.races.find((x) => x.number === n);
    if (!r) return null;
    const pg = new Set(r.horses.map((h) => h.pgm));
    const a = arr.map((x) => { const v = pgmFromText(x); return Number.isFinite(v) ? v : parseInt(x, 10); }).filter((x) => pg.has(x));
    const uniq = a.filter((x, i) => a.indexOf(x) === i);
    return uniq.length >= 2 ? uniq.slice(0, 4) : null;
  };
  // quick lines: "1: 3-8-7-2"
  for (const m of clean.matchAll(/^\s*(?:r(?:ace)?\s*#?\s*)?(\d{1,2})\s*[:.)=]\s*(\d{1,2}[aA]?(?:\s*[-\/, ]\s*\d{1,2}[aA]?){1,4})\s*$/gim)) {
    const v = valid(+m[1], m[2].split(/[^\dA-Za-z]+/));
    if (v) out[+m[1]] = { order: v, how: 'typed order' };
  }
  // race blocks
  const marks = [...clean.matchAll(/(?:^|\n|\s)(?:race|r)\s*#?\s*[:.]?\s*(\d{1,2})\b|(?:^|\n)\s*(\d{1,2})(?:st|nd|rd|th)\s+race\b/gi)];
  for (let i = 0; i < marks.length; i++) {
    const n = +(marks[i][1] || marks[i][2]);
    if (out[n] && out[n].how === 'typed order') continue;
    const block = clean.slice(marks[i].index, i + 1 < marks.length ? marks[i + 1].index : clean.length);
    const r = card.races.find((x) => x.number === n);
    if (!r) continue;
    let got = null;
    const ofm = block.match(/(?:order of finish|official order|finish order|finish)\s*[:\-]?\s*(\d{1,2}(?:\s*[-\/,]\s*\d{1,2}){1,4})/i);
    if (ofm) got = { order: valid(n, ofm[1].split(/[^\d]+/)), how: 'order of finish' };
    // a results-chart table: "PRG  Runner  Win  Place  Show", one row per finisher, in order
    if (!got || !got.order) {
      const rows = [];
      for (const line of block.split('\n')) {
        const t = line.trim();
        if (!t || /exotics|pick\s*(three|four|five|six|3|4|5|6)/i.test(t)) { if (rows.length) break; else continue; }
        const row = t.match(/^(\d{1,2})\s+[A-Za-z][A-Za-z0-9'.\- ]{1,30}?\s*(?:\$?\s*[\d,]+\.\d{2}\s*){0,4}$/);
        if (row) rows.push(+row[1]);
      }
      if (rows.length >= 2) got = { order: valid(n, rows), how: 'results chart (win/place/show)' };
    }
    if (!got || !got.order) {
      let bestExotic = null;
      for (const m of block.matchAll(/(high\s*5|pent(?:afecta)?(?:\/str\s*fl)?|superfecta|trifecta|exacta)[^\n\d$]*?(\d{1,2}(?:\s*[-\/]\s*\d{1,2}){1,4})/gi)) {
        const v = valid(n, m[2].split(/[^\d]+/));
        if (v && (!bestExotic || v.length > bestExotic.order.length)) bestExotic = { order: v, how: `${m[1].toLowerCase()} payoff` };
      }
      if (bestExotic) got = bestExotic;
    }
    if (!got || !got.order) {
      const rows = [...block.matchAll(/^\s*(\d{1,2})(?:st|nd|rd|th)?[\s.\t]+(\d{1,2})[\s\t]+[A-Za-z]/gm)].map((m) => [+m[1], +m[2]]).filter(([pos]) => pos >= 1 && pos <= 10).sort((a, b) => a[0] - b[0]);
      if (rows.length >= 2 && rows[0][0] === 1) got = { order: valid(n, rows.map(([, p]) => p)), how: 'finish lines' };
    }
    if (!got || !got.order) {
      const nb = normName(block);
      const found = r.horses.map((h) => [h.pgm, nb.indexOf(normName(h.name))]).filter(([, i2]) => i2 >= 0).sort((a, b) => a[1] - b[1]);
      if (found.length >= 3) got = { order: found.slice(0, 4).map(([p]) => p), how: 'horse names (in the order listed)' };
    }
    if (got && got.order) out[n] = got;
  }
  return out;
}
// v24: every race's 1st-4th dropdowns on one screen, so you never have to open a race page or scroll to grade a card.
function quickResultsGrid() {
  const rows = S.card.races.map((r) => {
    const n = r.number;
    const scrSet = new Set(S.st.scratches[n] || []);
    const res = S.st.results[n] || [];
    const snap = S.st.snaps[n];
    let status = '<span class="faint">—</span>', tix = '<span class="faint">—</span>';
    if (snap && res.filter(Boolean).length) {
      const g = gradeRace(snap, res.filter(Boolean).map(Number));
      status = pickResultHtml(snap, res.filter(Boolean).map(Number));
      const pill = (hit) => (hit == null ? '<span class="faint">—</span>' : hit ? '<span class="ok">hit</span>' : '<span class="no">miss</span>');
      tix = `${pill(g.exacta)} / ${pill(g.trifecta)}`;
    }
    return `<tr><td><a href="#/race/${n}"><b>${n}</b></a></td><td class="muted">${esc(r.post_time || '')}<br>${esc(tc(r.gait))}</td>
      ${['1st', '2nd', '3rd', '4th'].map((lbl, i) => `<td><select data-res="${n}" data-pos="${i}" aria-label="Race ${n} ${lbl}">${resultOpts(r, scrSet, res[i])}</select></td>`).join('')}
      <td>${status}</td><td>${tix}</td>
      <td>${res.filter(Boolean).length ? `<button class="btn small" data-act="clear-race" data-n="${n}" title="Clear race ${n}">Clear</button>` : '<span class="faint">—</span>'}</td></tr>`;
  }).join('');
  const anyRes = (S.card ? S.card.races : []).some((r) => (S.st.results[r.number] || []).some(Boolean));
  return `<div class="panel"><h3>All races${anyRes ? ` <button class="btn small warn" data-act="clear-card">Clear whole card</button>` : ''}</h3><p class="note">Pick the finishing order for each race — it grades instantly. <b>Our pick</b> is where our top pick finished. <b>Ex / Tri</b> counts the same two tickets as the Record: our top pick over our 2nd and 3rd, and over our 2nd, 3rd and 4th.</p>
    <div class="htable-wrap"><table class="rec quickres"><thead><tr><th>Race</th><th>Post</th><th>1st</th><th>2nd</th><th>3rd</th><th>4th</th><th>Our pick</th><th>Ex / Tri</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
// v65 (Marshall, Dec 19): the review panel used to print the program's own horse for each finishing number, so a
// correct finish pasted onto the wrong card still read as sensible. Print the name the results page gave and flag
// any number where the two disagree — that is the mismatch worth seeing before applying anything.
const nameKey = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function nameCell(r, pgm, f) {
  const otb = (f.names || {})[pgm] || '';
  const mine = horseOf(r, pgm)?.name || '';
  const shown = esc(tc(otb || mine));
  if (!otb || !mine || nameKey(otb) === nameKey(mine)) return `#${PL(pgm)} ${shown}`;
  return `#${PL(pgm)} <span class="mismatch" title="Your program has ${esc(tc(mine))} as #${PL(pgm)}">${shown} ⚠</span>`;
}
// Does this paste even belong to the card that's loaded? Compares the track and date the results page prints
// against the card, and counts horses whose names disagree.
function pasteMismatch(p) {
  if (!p || !S.card) return null;
  const rows = Object.entries(p.found || {});
  if (!rows.length) return null;
  const tracks = [...new Set(rows.map(([, f]) => f.track).filter(Boolean))];
  const dates = [...new Set(rows.map(([, f]) => f.date).filter(Boolean))];
  // v67 (Marshall, Dec 20): match on the first word too. OTB calls the card "Woodbine (H)" where the program says
  // "Woodbine Mohawk Park" — neither string contains the other, so whole-name matching cried wolf on a correct paste.
  const firstWord = (x) => nameKey(String(x || '').split(/[^A-Za-z]+/).filter(Boolean)[0] || '');
  const cardTrack = nameKey(S.card.track), cardFirst = firstWord(S.card.track);
  const sameTrack = (t) => { const k = nameKey(t); return (cardTrack && (k.includes(cardTrack) || cardTrack.includes(k))) || (cardFirst && firstWord(t) === cardFirst); };
  const offTrack = tracks.length && cardTrack && !tracks.some(sameTrack);
  // the card's date is a display string ("December 19, 2026"); if it won't parse, say nothing rather than cry wolf
  const cd = new Date(S.card.date || '');
  const cardYmd = isNaN(+cd) ? null : `${cd.getFullYear()}-${String(cd.getMonth() + 1).padStart(2, '0')}-${String(cd.getDate()).padStart(2, '0')}`;
  const offDate = dates.length && cardYmd && !dates.some((d) => { const m = d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/); if (!m) return true; const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return `${y}-${String(+m[1]).padStart(2, '0')}-${String(+m[2]).padStart(2, '0')}` === cardYmd; });
  let bad = 0, total = 0;
  for (const [n, f] of rows) { const r = raceOf(+n); if (!r) continue;
    for (const pgm of f.order) { const otb = (f.names || {})[pgm], mine = horseOf(r, pgm)?.name; if (!otb || !mine) continue; total++; if (nameKey(otb) !== nameKey(mine)) bad++; } }
  // one or two names reading differently is just formatting between the program and the results page; a paste that
  // belongs to another card gets nearly all of them wrong, so only that raises the banner.
  const wrongCard = total >= 4 && bad > total / 2;
  if (!offTrack && !offDate && !wrongCard) return null;
  return { offTrack, offDate, bad: wrongCard ? bad : 0, total, tracks, dates };
}
// v87 (Marshall, Dec 28): each warning shows once per card. Dismissing it, or applying the results anyway, keeps that
// same mismatch quiet for the rest of the night; a different one (another track or date) still speaks up.
function mismatchKeys(m) {
  const t = m.tracks.map(nameKey).join('+');
  return [m.offTrack ? `track:${t}` : '', m.offDate ? `date:${m.dates.join('+')}` : '', m.bad ? `names:${t}` : ''].filter(Boolean);
}
function mismatchNow(p) {
  const m = pasteMismatch(p), ok = S.st.warnOk || [];
  if (!m) return null;
  const left = mismatchKeys(m).filter((k) => !ok.includes(k)), has = (k) => left.some((x) => x.startsWith(k));
  return left.length ? { ...m, offTrack: m.offTrack && has('track:'), offDate: m.offDate && has('date:'), bad: has('names:') ? m.bad : 0 } : null;
}
function quietMismatch(p) {
  const m = pasteMismatch(p);
  if (m) S.st.warnOk = [...new Set([...(S.st.warnOk || []), ...mismatchKeys(m)])];
}
function mismatchHtml(p) {
  const m = mismatchNow(p);
  if (!m) return '';
  const bits = [];
  if (m.offTrack) bits.push(`these results are for <b>${esc(m.tracks.join(', '))}</b>, but the card loaded is <b>${esc(S.card.track)}</b>`);
  if (m.offDate) bits.push(`they are dated <b>${esc(m.dates.join(', '))}</b>, but this card is <b>${esc(S.card.date)}</b>`);
  if (m.bad) bits.push(`<b>${m.bad} of ${m.total}</b> horse numbers name a different horse than your program does`);
  return `<div class="panel warnbox"><h3>⚠ This paste may not match the card that's loaded</h3>
    <p class="note">${bits.join('; ')}. Applying it would put the right finishing order on the wrong horses. Check the track and date at the top of the results page against the program you loaded before you apply anything.</p>
    <button class="btn small" data-act="warn-ok">It's the right card, don't warn me again tonight</button></div>`;
}
// v71 (Marshall, Dec 21): how every race on the card actually went, in one table — the finish, what it paid and
// what our own calls returned. The single race page has shown this since v60, but only one race at a time; now
// that the payouts come in from an OTB paste rather than being typed, the whole night is worth reading at once.
function payoutRows() {
  const out = [];
  for (const r of S.card.races) {
    const n = r.number, fin = finOf(n), pay = (S.st.payouts || {})[n], snap = S.st.snaps[n];
    if (!fin.length && !pay) { out.push({ n, r, state: 'to run' }); continue; }
    if (!pay) { out.push({ n, r, state: 'no payouts', fin, snap }); continue; }
    const g = snap ? gradeRace(snap, fin, null, pay) : null;
    const bets = [];
    if (g) {
      if (snap.top.p > KEY_AT) bets.push({ label: 'Win', cost: 2, ret: g.win_ret || 0, hit: !!g.win });
      for (const k of ['exacta', 'trifecta', 'superfecta']) {
        if (g[k] == null || g[k + '_ret'] == null) continue;
        bets.push({ label: k[0].toUpperCase() + k.slice(1), cost: g[k + '_cost'], ret: g[k + '_ret'] || 0, hit: !!g[k] });
      }
    }
    out.push({ n, r, state: 'run', fin, pay, snap, g, bets,
      cost: bets.reduce((a, b) => a + b.cost, 0), ret: bets.reduce((a, b) => a + b.ret, 0) });
  }
  return out;
}
// v88: the big scores, marked on the Payouts page. $5,000 rather than $50,000: across the first 294 races with payouts
// the largest was $44,392, and seven reached $5,000 — rare enough to mean something, common enough to ever show.
const BIG_PAY = 5000;
const isBigPay = (e) => /^(pick|superfecta|high5|p\d)/i.test(e.key) && +e.pay >= BIG_PAY;
function renderPayouts() {
  const rows = payoutRows();
  const run = rows.filter((x) => x.state === 'run');
  const cost = run.reduce((a, x) => a + x.cost, 0), ret = run.reduce((a, x) => a + x.ret, 0);
  const LBL = { exacta: 'Exacta', trifecta: 'Trifecta', superfecta: 'Superfecta', dd: 'Double', quinella: 'Quinella', high5: 'High 5' };
  const payCell = (x) => {
    const w = (x.pay.wps || [])[0];
    const bits = [];
    if (w && w[1] != null) bits.push(`<span class="pv"><b>$${(+w[1]).toFixed(2)}</b> win #${PL(w[0])}</span>`);
    for (const e of (x.pay.ex || [])) bits.push(`<span class="pv${isBigPay(e) ? ' bigpay' : ''}">${esc(LBL[e.key] || tc(e.name))} <span class="muted">${esc(e.combo)}</span> <b>$${(+e.pay).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b><span class="muted"> /$${e.base}</span>${isBigPay(e) ? ' <span class="pooltag">big payout</span>' : ''}</span>`);
    return bits.length ? bits.join('') : '<span class="faint">none listed</span>';
  };
  const oursCell = (x) => {
    if (!x.snap) return '<span class="faint">not graded</span>';
    const pick = x.snap.order[0], at = x.fin.indexOf(pick);
    const mate = at !== 0 && x.fin.length && betNum(x.fin[0]) === betNum(pick);
    const how = mate ? '<span class="ok">won as the entry</span>' : at === 0 ? '<span class="ok">won</span>' : at > 0 ? `${ORD[at]}` : '<span class="no">out</span>';
    return `<b>#${PL(pick)}</b> ${esc(tc(horseOf(x.r, pick)?.name || ''))} — ${how}`;
  };
  const betsCell = (x) => (x.bets.length
    ? x.bets.map((b) => `<span class="pv">${esc(b.label)} <span class="muted">${dollars(b.cost)}</span> → ${b.hit ? `<b class="ok">${dollars(b.ret)}</b>` : '<span class="no">0</span>'}</span>`).join('')
    : '<span class="faint">no plays</span>');
  const body = rows.map((x) => {
    if (x.state === 'to run') return `<tr class="po-pend"><td><a href="#/race/${x.n}"><b>${x.n}</b></a></td><td colspan="4" class="faint">still to run</td><td></td></tr>`;
    if (x.state === 'no payouts') return `<tr class="po-pend"><td><a href="#/race/${x.n}"><b>${x.n}</b></a></td><td>${x.fin.map((p) => `#${PL(p)}`).join('-') || '—'}</td>
      <td colspan="2" class="faint">no payouts imported — paste the results page for this card</td><td>${oursCell({ ...x, fin: x.fin })}</td><td></td></tr>`;
    const p = x.ret - x.cost;
    return `<tr><td><a href="#/race/${x.n}"><b>${x.n}</b></a></td>
      <td class="po-fin">${x.fin.map((q, i) => `<span class="finchip${i === 0 ? ' first' : ''}">${ORD[i] || i + 1} #${PL(q)}</span>`).join('')}</td>
      <td class="po-pays">${payCell(x)}</td>
      <td>${oursCell(x)}</td>
      <td class="po-bets">${betsCell(x)}</td>
      <td class="po-pl"><b class="${p >= 0 ? 'ok' : 'no'}">${p >= 0 ? '+' : '−'}${dollars(Math.abs(p))}</b></td></tr>`;
  }).join('');
  const tot = ret - cost;
  return `<div class="cardhead"><div><h1>Payouts</h1><div class="sub">${esc(S.card.track)} · ${esc(S.card.date)} · What each race paid and what our calls returned.</div></div></div>
  ${run.length ? `<div class="panel po-tot"><h3>${run.length} race${run.length === 1 ? '' : 's'} with payouts</h3>
    <p class="note">Staked <b>${dollars(cost)}</b> · returned <b>${dollars(ret)}</b> · <b class="${tot >= 0 ? 'ok' : 'no'}">${tot >= 0 ? '+' : '−'}${dollars(Math.abs(tot))}</b>${cost ? ` <span class="muted">(${tot >= 0 ? '+' : '−'}${Math.abs(tot / cost * 100).toFixed(0)}%)</span>` : ''}
    — counted the same way as the Record: our top pick over 2/3 in the exacta and over 2/3/4 in the trifecta, plus the $2 win bet when he cleared ${Math.round(KEY_AT * 100)}% and a superfecta when one was called.</p></div>` : ''}
  <div class="panel"><h3>Race by race</h3>
    <div class="htable-wrap"><table class="rec payouts"><thead><tr><th>Race</th><th>Finish</th><th>Paid</th><th>Our pick</th><th>Our calls</th><th>P/L</th></tr></thead><tbody>${body}</tbody></table></div>
    ${run.length ? '' : '<p class="note">No payouts on this card yet. Copy the results page from OffTrackBetting and paste it into <a href="#/results">Enter results</a>.</p>'}</div>`;
}
function renderResults() {
  const p = S.pasted;
  return `<div class="cardhead"><div><h1>Enter results</h1><div class="sub">${esc(S.card.track)} · ${esc(S.card.date)} · Pick finishing order below, or paste a results chart.</div></div></div>
  ${quickResultsGrid()}
  <div class="panel" style="margin-top:12px"><h3>Paste results</h3>
    <textarea id="pasteBox" placeholder="Paste anything with the results, e.g. the results page text — or type one race per line like:&#10;1: 3-8-7-2&#10;2: 4-3-5-1">${esc(p ? p.text : '')}</textarea>
    <div class="row" style="margin-top:8px"><button class="btn primary" data-act="parse-results">Read results</button><span class="note">Picks up "order of finish", finish lines or horse names in finishing order. <b>OffTrackBetting.com results page:</b> open it, press Ctrl+A then Ctrl+C (⌘A / ⌘C on a Mac), paste here — the payouts come in too, so the Record can show what our bets returned.</span></div>
  </div>
  ${p ? `${mismatchHtml(p)}<div class="panel" style="margin-top:12px"><h3>Check before applying</h3>
    ${Object.keys(p.found).length ? `<table class="rec"><thead><tr><th>Use</th><th>Race</th><th>Order found</th><th>Read from</th><th>Already entered</th></tr></thead><tbody>
      ${S.card.races.filter((r) => p.found[r.number]).map((r) => { const f = p.found[r.number]; const cur = (S.st.results[r.number] || []).filter(Boolean);
        return `<tr><td><input type="checkbox" data-pr="${r.number}" checked aria-label="Use race ${r.number}"></td><td><b>${r.number}</b></td>
        <td>${f.order.map((x) => nameCell(r, x, f)).join(' → ')}</td><td class="muted">${esc(f.how)}</td><td class="muted">${cur.length ? cur.map(PL).join('-') : '—'}</td></tr>`; }).join('')}
      </tbody></table><div class="row" style="margin-top:8px"><button class="btn primary" data-act="apply-results">Apply checked results</button></div>`
    : '<p class="note">Couldn\'t find any finishing orders in that text. Try including the race numbers, or type them as "1: 3-8-7-2".</p>'}
    ${(p.skipped || []).length ? `<p class="note">Left out: ${p.skipped.map((n) => `Race ${n}`).join(', ')} — no payouts listed, so ${p.skipped.length === 1 ? "it hasn't" : "they haven't"} gone off yet. Paste again once ${p.skipped.length === 1 ? 'it has' : 'they have'} run.</p>` : ''}</div>` : ''}`;
}
// v64 (Marshall, Dec 19): take a race's result back out — the finish, the snapshot it was graded against and any
// imported payouts. What he actually played stays ticked, so re-importing a corrected result keeps his own record.
function clearRace(n) {
  delete S.st.results[n];
  ungradePick(n);
  if (S.st.payouts) delete S.st.payouts[n];
}
function clearCard() {
  for (const r of (S.card ? S.card.races : [])) clearRace(r.number);
}
function applyResult(n, order) {
  const r = raceOf(n);
  if (!r) return;
  S.st.results[n] = [0, 1, 2, 3].map((i) => order[i] ?? null);
  gradePick(n);
  syncGradedRace(n);
}
// push one graded race's model-view + official finish to the shared pool (see js/sync.js). Fire-and-forget: never
// blocks the save, and failures are silent — the race stays graded locally exactly as it always has.
function poolRowFor(n, snap) {
  const meta = snap.meta || {};
  const dateStr = ymd(meta.date ?? S.today);
  const trackKey = normKey(meta.track || (S.card && S.card.track) || '');
  if (!trackKey || !dateStr || !snap.feat || !S.st.results[n]) return null;
  // v22 (#50/#51): each horse's post number rides along as a 3rd array element so the pool can validate/replace
  // the typical post-index table and build cross-night Trends — no schema change, `entries` is already jsonb,
  // and anything reading these rows as plain [pgm, feat] pairs (poolRowToLearnRow, the learner) is unaffected.
  const pn = new Map(snap.pn || []);
  const entries = snap.feat.map(([pgm, f]) => [pgm, f, pn.get(pgm) ?? pgm]);
  return { track_key: trackKey, race_date: dateStr, race_no: n, gait: meta.gait || null, track_size: trackSizeOf(meta.track, meta.size), entries, finish: firstRun(S.st.results[n]) };
}
// post number for one pool/local entry: new rows carry it as a 3rd element, older rows fall back to program number
const entryPost = (e) => (e.length > 2 && e[2] != null ? e[2] : e[0]);
function syncGradedRace(n) {
  const snap = S.st.snaps && S.st.snaps[n];
  if (!snap) return;
  const row = poolRowFor(n, snap);
  if (!row || !row.finish.length) return;
  pushToPool(row).then(renderPoolStatusEl);
}
function renderPoolStatusEl() {
  const el = $('#poolStatus'); if (el) el.textContent = poolStatusLine();
}

// ---------------- render: record ----------------
function summarize(rows, onlyPlayed = false) {
  const by = {};
  for (let c = 5; c >= 1; c--) {
    const g = rows.filter((x) => x.conf === c);
    if (g.length) by[c] = { n: g.length, w: g.filter((x) => x.win).length, itm: g.filter((x) => x.itm).length };
  }
  // v60: ret/pcost = returned and staked over the races whose payouts were imported (pn of them)
  const tot = (list, hitOf, costOf, retOf = null) => {
    const paid = retOf ? list.filter((x) => x.paid && retOf(x) != null) : [];
    return { n: list.length, hit: list.filter(hitOf).length, cost: list.reduce((a, x) => a + costOf(x), 0),
      pn: paid.length, pcost: paid.reduce((a, x) => a + costOf(x), 0), ret: paid.reduce((a, x) => a + retOf(x), 0) };
  };
  const plays = {};
  for (const k of ['exacta', 'trifecta', 'superfecta']) {
    // v83: a ticket he marked as played is graded as the ticket the program showed him, not the Record's key
    plays[k] = onlyPlayed
      ? tot(rows.filter((x) => x.pl && x.pl[k] && x.called[k].hit != null), (x) => x.called[k].hit, (x) => x.called[k].cost, (x) => x.called[k].ret)
      : tot(rows.filter((x) => x[k] != null), (x) => x[k], (x) => x[k + '_cost'], (x) => x[k + '_ret']);
  }
  const triBy = (f) => tot(rows.filter((x) => x.trifecta != null && x.shown != null && f(x.shown)), (x) => x.trifecta, (x) => x.trifecta_cost, (x) => x.trifecta_ret);
  const triSplit = onlyPlayed ? null : { hi: triBy((p) => p >= TRI_SPLIT), lo: triBy((p) => p < TRI_SPLIT) };
  const winbet = tot(rows, (x) => x.win, () => 2, (x) => x.win_ret);
  const goodbet = tot(rows.filter((x) => x.good), (x) => x.good_w > 0, (x) => x.good * 2, (x) => (x.paid ? x.good_ret : null));
  const CB = [[0, 0.1], [0.1, 0.2], [0.2, 0.3], [0.3, 1.01]];
  const cal = CB.map(([lo, hi]) => { const g = rows.flatMap((x) => x.cal || []).filter(([pr]) => pr >= lo && pr < hi); return { lo, hi, n: g.length, exp: g.reduce((a, [pr]) => a + pr, 0), w: g.filter(([, w]) => w).length }; });
  const cal3 = [[0, 0.2], [0.2, 0.4], [0.4, 0.6], [0.6, 0.8], [0.8, 1.01]].map(([lo, hi]) => { const g = rows.flatMap((x) => x.cal3 || []).filter(([pr]) => pr >= lo && pr < hi); return { lo, hi, n: g.length, exp: g.reduce((a, [pr]) => a + pr, 0), w: g.filter(([, w]) => w).length }; });
  const sum = (k) => rows.reduce((a, x) => a + (x[k] || 0), 0);
  const val = {
    good: { n: sum('good'), w: sum('good_w'), itm: sum('good_itm'), mlexp: sum('good_mlexp') },
    bad: { n: sum('bad'), w: sum('bad_w'), itm: sum('bad_itm'), mlexp: sum('bad_mlexp') },
  };
  const band = (ml) => (ml == null ? null : ml < 2 ? 0 : ml < 4 ? 1 : ml < 8 ? 2 : 3);
  const bands = BANDS.map(() => ({ n: 0, w: 0, itm: 0, exp: 0, gn: 0, gw: 0, gitm: 0 }));
  for (const x of rows) {
    const b = x.top ? band(x.top.ml) : null;
    if (b != null) { const B = bands[b]; B.n++; B.w += x.win ? 1 : 0; B.itm += x.itm ? 1 : 0; B.exp += x.top.p || 0; }
    for (const g of x.gv || []) { const gb = band(g.ml); if (gb != null) { bands[gb].gn++; bands[gb].gw += g.w ? 1 : 0; bands[gb].gitm += g.itm ? 1 : 0; } }
  }
  return { by, plays, triSplit, val, bands, winbet, goodbet, cal, cal3, onlyPlayed, n: rows.length, w: rows.filter((x) => x.win).length };
}
const BANDS = ['Under 2-1', '2-1 to 7-2', '4-1 to 7-1', '8-1 and up'];
// v114: are the new rules working? Only races called by them count
function playPassRecord(rows) {
  const xs = rows.flatMap((x) => x.pp || []), n = rows.filter((x) => x.pp).length;
  const line = (id, l, cls = '') => { const g = xs.filter((x) => x.id === id), p = g.filter((x) => x.ret != null), c = p.reduce((a, x) => a + x.cost, 0), b = p.reduce((a, x) => a + x.ret, 0), d = b - c; return `<tr class="${cls}"><td>${l}</td><td>${g.filter((x) => x.hit).length}/${g.length}</td><td>${p.length ? dollars(c) : '—'}</td><td>${p.length ? dollars(b) : '—'}</td><td>${p.length ? `<span class="${d >= 0 ? 'ok' : 'no'}">${d >= 0 ? '+' : '−'}${dollars(Math.abs(d))}</span> <span class="muted">${d >= 0 ? '+' : '−'}${Math.abs(Math.round((100 * d) / c))}%</span>` : '—'}</td></tr>`; };
  return `<div class="panel" style="margin-bottom:12px"><h3>Play or Pass</h3>${n ? `<div class="htable-wrap"><table class="rec"><thead><tr><th>Bet</th><th>Hit</th><th>Cost</th><th>Back</th><th>Profit</th></tr></thead><tbody>
    ${line('ex', '<b>Exacta key</b>, races we played')}${line('exPass', 'Same key in races we passed', 'sub')}${line('tri', '<b>Trifecta key</b>, races we played')}${line('triPass', 'Same key in races we passed', 'sub')}${line('sf', '<b>Superfecta shot</b>, one a card')}${line('val', 'Our pick over a good-value horse, not bet, only tracked', 'sub')}</tbody></table></div>
    <p class="note">${n} race${n === 1 ? '' : 's'} since these rules began in Version 114. The passed lines show what sitting out saved or cost. Cost, back and profit count races with payouts.</p>` : '<p class="note">Fills in with races graded from Version 114 on, so the new rules get a fair test.</p>'}</div>`;
}
// the across bets he marks, beside the same money bet to win only
function bestBetRecord(states) {
  const g = states.flatMap(([k, st]) => (st && ytCount(st) ? gradeTrack({ track: k.split('|')[0], date: k.split('|')[1], st, unit: 6, tidy: tc }).bets.map((b) => ({ b, pay: (st.payouts || {})[b.n] })) : [])).filter(({ b, pay }) => pay && isAcross(b.m) && counted(b) && b.cost === betCost(b.m));
  const line = (kind, l) => { const xs = g.filter(({ b }) => b.m.kind === kind); if (!xs.length) return ''; const c = xs.reduce((a, { b }) => a + b.cost, 0), row = (name, back, hit) => { const d = back - c; return `<tr><td>${name}</td><td>${hit}/${xs.length}</td><td>${dollars(c)}</td><td>${dollars(back)}</td><td><span class="${d >= 0 ? 'ok' : 'no'}">${d >= 0 ? '+' : '−'}${dollars(Math.abs(d))}</span> <span class="muted">${d >= 0 ? '+' : '−'}${Math.abs(Math.round((100 * d) / c))}%</span></td></tr>`; };
    const won = xs.filter(({ b }) => b.fin.length && betNum(b.fin[0]) === betNum(b.m.o[0])), wb = won.reduce((a, { b, pay }) => a + ((winPrice(pay, b.m.o[0]) || 0) * b.cost) / 2, 0);
    return row(`<b>${l}</b>, across the board`, xs.reduce((a, { b }) => a + b.back, 0), xs.filter(({ b }) => b.back > 0).length) + row('Same money to win only', wb, won.length); };
  const body = line('best', 'Best bets') + line('atb', 'Across the Board bets');
  return `<div class="panel" style="margin-top:12px"><h3>Best bets: across or win only</h3>${body ? `<div class="htable-wrap"><table class="rec"><thead><tr><th>Bet</th><th>Cashed</th><th>Cost</th><th>Back</th><th>Profit</th></tr></thead><tbody>${body}</tbody></table></div><p class="note">The bets you marked on YT Picks, at the size you bet them. The second line puts the same money on the same horses to win.</p>` : '<p class="note">Fills in once the best bets you mark on YT Picks have results and payouts.</p>'}</div>`;
}
function recordTables(sum, rows) {
  const conf = Object.entries(sum.by).sort((a, b) => b[0] - a[0]).map(([c, v]) => `<tr><td><span class="stars">${stars(+c)}</span> ${c}/5</td><td>${v.w}/${v.n}</td><td>${Math.round((100 * v.w) / v.n)}%</td><td>${v.itm}/${v.n}</td></tr>`).join('');
  const label = sum.onlyPlayed ? { exacta: 'Exacta', trifecta: 'Trifecta', superfecta: 'Superfecta' }
    : { exacta: 'Exacta <span class="muted">1 / 2,3</span>', trifecta: 'Trifecta <span class="muted">1 / 2,3,4</span>', superfecta: 'Superfecta <span class="muted">when called</span>' };
  const anyPaid = [...Object.values(sum.plays), sum.winbet].some((v) => v.pn);
  const money = (v) => (v.pn ? `${dollars(v.ret)}` : '—');
  const profit = (v) => { if (!v.pn) return '—'; const p = v.ret - v.pcost; return `<span class="${p >= 0 ? 'ok' : 'no'}">${p >= 0 ? '+' : '−'}${dollars(Math.abs(p))}</span> <span class="muted">${v.pcost ? Math.round((100 * p) / v.pcost) + '%' : ''}</span>`; };
  const prow = (name, v, cls = '') => `<tr class="${cls}"><td>${name}</td><td>${v.hit}/${v.n}</td><td>${v.n ? Math.round((100 * v.hit) / v.n) + '%' : '—'}</td><td>${dollars(v.cost)}</td>${anyPaid ? `<td>${money(v)}</td><td>${profit(v)}</td>` : ''}</tr>`;
  const add = (a, v) => ({ n: a.n + v.n, hit: a.hit + v.hit, cost: a.cost + v.cost, pn: a.pn + v.pn, pcost: a.pcost + v.pcost, ret: a.ret + v.ret });
  const zero = { n: 0, hit: 0, cost: 0, pn: 0, pcost: 0, ret: 0 };
  const mainAll = Object.values(sum.plays).reduce(add, zero);
  const ts = sum.triSplit, cut = Math.round(TRI_SPLIT * 100);
  const triRows = ts && ts.hi.n + ts.lo.n ? prow(`top pick ${cut}% or more`, ts.hi, 'sub') + prow(`top pick under ${cut}%`, ts.lo, 'sub') : '';
  const plays = Object.entries(sum.plays).map(([k, v]) => prow(label[k], v) + (k === 'trifecta' ? triRows : '')).join('') + prow('All main plays', mainAll, 'tot');
  const vr = (lbl, v, cls) => `<tr><td><span class="${cls}">${lbl}</span></td><td>${v.n}</td><td>${v.itm}${v.n ? ` (${Math.round((100 * v.itm) / v.n)}%)` : ''}</td><td>${v.n ? `${v.mlexp.toFixed(1)} (${Math.round((100 * v.mlexp) / v.n)}%)` : '—'}</td><td>${v.w}</td></tr>`;
  const th = `<thead><tr><th>Bet</th><th>Hit</th><th>Hit %</th><th>Wagered</th>${anyPaid ? '<th>Returned</th><th>Profit</th>' : ''}</tr></thead>`;
  const paidNote = anyPaid ? `<p class="note"><b>Returned / Profit</b> count only races whose payouts you've imported (OTB paste on Enter results) — ${sum.winbet.pn} of ${sum.winbet.n} graded races here. Profit % is return on what was bet in those races.</p>` : '<p class="note">Paste an OffTrackBetting.com results page on <b>Enter results</b> and this shows what each bet returned and the profit.</p>';
  const calAny = sum.cal.some((c) => c.n);
  return `<div class="grid2">
    <div class="panel"><h3>Winners by confidence</h3><table class="rec"><thead><tr><th>Confidence</th><th>Won</th><th>Win %</th><th>In the money</th></tr></thead><tbody>${conf || '<tr><td colspan="4" class="muted">No graded races yet</td></tr>'}</tbody></table>
      <table class="rec" style="margin-top:8px">${th}<tbody>${prow('Top pick, $2 to win', sum.winbet)}</tbody></table></div>
    <div class="panel"><h3>Main plays${sum.onlyPlayed ? ' — played' : ''}</h3><table class="rec">${th}<tbody>${plays}</tbody></table>
      <p class="note">${sum.onlyPlayed ? 'Graded as the tickets the program showed you.' : 'Every race counts the same two tickets: <b>exacta</b> = our top pick keyed over our 2nd and 3rd, <b>trifecta</b> = our top pick keyed over our 2nd, 3rd and 4th. A superfecta counts only when the program called one. The two lines under the trifecta split it by the win % shown for our top pick, for races from Dec 19 on; they are part of the trifecta line, not extra bets.'} Wagered is at the track's base amount.</p>${paidNote}</div>
    <div class="panel"><h3>Value horses</h3><table class="rec"><thead><tr><th>Tag</th><th>Horses</th><th>Top 3</th><th>Odds say</th><th>Won</th></tr></thead><tbody>${vr('Good value under', sum.val.good, 'gv')}${vr('Poor value under', sum.val.bad, 'bv')}</tbody></table>
      <p class="note">These tags are for boxes and for spots under a key, so they are judged on the top 3, not on wins. <b>Odds say</b> = how many top 3 finishes the morning line alone expects. Good value is working when <b>Top 3</b> beats it, and poor value when it falls short. Counts races from Dec 23 on, when every horse's morning line was first saved. Older races use today's tags, worked out from their saved numbers.</p></div>
    <div class="panel"><h3>By morning-line price</h3><table class="rec"><thead><tr><th>ML price</th><th>Top picks won</th><th>We expected</th><th>Good-value horses won</th><th>…in the money</th></tr></thead><tbody>${sum.bands.map((b, i) => `<tr><td style="white-space:nowrap">${BANDS[i]}</td><td>${b.n ? `${b.w}/${b.n} (${Math.round((100 * b.w) / b.n)}%)` : '—'}</td><td>${b.n ? b.exp.toFixed(1) : '—'}</td><td>${b.gn ? `${b.gw}/${b.gn}` : '—'}</td><td>${b.gn ? `${b.gitm}/${b.gn}` : '—'}</td></tr>`).join('')}</tbody></table>
      <p class="note">If top picks at 4-1 and up win more than <b>We expected</b>, lean into prices; if they fall short, stick to the shorter ones. Tracked from Version 17 on.</p></div>
    <div class="panel"><h3>Are the win chances honest?</h3><table class="rec"><thead><tr><th>We said</th><th>Horses</th><th>Should win</th><th>Did win</th></tr></thead><tbody>${calAny ? sum.cal.map((c) => `<tr><td>${Math.round(c.lo * 100)}${c.hi > 1 ? '%+' : `–${Math.round(c.hi * 100)}%`}</td><td>${c.n}</td><td>${c.n ? c.exp.toFixed(1) : '—'}</td><td>${c.n ? c.w : '—'}</td></tr>`).join('') : '<tr><td colspan="4" class="muted">Fills in as you grade races (Version 18 on)</td></tr>'}</tbody></table>
      <p class="note">Every horse in every graded race, grouped by the win chance we gave it. <b>Did win</b> should track <b>Should win</b>; if the 30%+ row keeps falling short, the keys are too confident.</p></div>
    <div class="panel"><h3>Are the top 3 chances honest?</h3><table class="rec"><thead><tr><th>We said</th><th>Horses</th><th>Should hit</th><th>Did hit</th></tr></thead><tbody>${sum.cal3.some((c) => c.n) ? sum.cal3.map((c) => `<tr><td>${Math.round(c.lo * 100)}${c.hi > 1 ? '%+' : `–${Math.round(c.hi * 100)}%`}</td><td>${c.n}</td><td>${c.n ? `${Math.round(c.exp)} (${Math.round((100 * c.exp) / c.n)}%)` : '—'}</td><td>${c.n ? `<b>${c.w}</b> (${Math.round((100 * c.w) / c.n)}%)` : '—'}</td></tr>`).join('') : '<tr><td colspan="4" class="muted">Fills in as you grade races</td></tr>'}</tbody></table>
      <p class="note">Every horse in every graded race, grouped by the top 3 chance we gave it. <b>Did hit</b> should track <b>Should hit</b>. Races from before Version 102 use the top 3 chances worked out from the win chances saved that night.</p></div></div>`;
}
const cardMs = (v) => Date.parse(String(v.date || '').replace(/^\w+,\s*/, '')) || 0;
const shortTrackName = (t) => ({ 'S Philadelphia': 'Philly', 'The Meadows': 'Meadows' }[t] || (t || '').replace(/^(The|S)\s+/, '').split(' ')[0]);
// v87 (Marshall, Dec 28): our top pick's record split by the favorite, gait and track
function splitsHtml(rows, all) {
  const line = (name, g, cls = '') => {
    if (!g.length) return '';
    const w = g.filter((x) => x.win).length, itm = g.filter((x) => x.itm).length, paid = g.filter((x) => x.paid && x.win_ret != null);
    const p = paid.reduce((a, x) => a + x.win_ret, 0) - 2 * paid.length;
    return `<tr class="${cls}"><td>${name}</td><td>${g.length}</td><td><b>${Math.round((100 * w) / g.length)}%</b> <span class="muted">${w}/${g.length}</span></td><td>${Math.round((100 * itm) / g.length)}%</td><td>${paid.length ? `<span class="${p >= 0 ? 'ok' : 'no'}">${p >= 0 ? '+' : '−'}${dollars(Math.abs(p))}</span> <span class="muted">${p >= 0 ? '+' : '−'}${Math.abs(Math.round((100 * p) / (2 * paid.length)))}% of ${paid.length}</span>` : '<span class="muted">—</span>'}</td></tr>`;
  };
  const known = rows.filter((x) => x.agree != null), off = known.filter((x) => !x.agree);
  const hd = (t) => `<tr class="grp"><th colspan="5">${t}</th></tr>`;
  const tracks = [...new Set(rows.map((x) => x.track).filter(Boolean))].map((t) => [t, rows.filter((x) => x.track === t)]).sort((a, b) => b[1].length - a[1].length);
  const isTrot = (x) => /TROT/.test(x.gait);
  return `<div class="panel" style="margin-top:12px"><h3>Where our top pick does well</h3><div class="htable-wrap"><table class="rec splits"><thead><tr><th>Group</th><th>Races</th><th>Won</th><th>In the money</th><th>$2 to win</th></tr></thead><tbody>
    ${known.length ? hd('Morning-line favorite') + line('Our pick was the favorite', known.filter((x) => x.agree)) + line('Our pick was not the favorite', off) : ''}
    ${hd('Gait')}${line('Pace', rows.filter((x) => x.gait && !isTrot(x)))}${line('Trot', rows.filter(isTrot))}
    ${all && tracks.length > 1 ? hd('Track') + tracks.map(([t, g]) => line(esc(t), g)).join('') : ''}</tbody></table></div>
    <p class="note">${known.length ? `${off.length ? `In the ${off.length} race${off.length === 1 ? '' : 's'} where we went against the favorite, the favorite won ${off.filter((x) => x.favWon).length}. ` : ''}The favorite lines count races graded from Dec 23 on, when the program began saving every horse's morning line. ` : ''}Groups under about 50 races can swing a lot on a few results.</p></div>`;
}
function recordChart(per) {
  const pts = per.map(([v, rows]) => ({ trk: shortTrackName(v.track), day: cardMs(v) ? new Date(cardMs(v)).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' }) : '', n: rows.length, w: rows.filter((x) => x.win).length, t: cardMs(v) }))
    .sort((a, b) => a.t - b.t).slice(-14);
  if (pts.length < 2) return '';
  const W = 1120, H = 220, L = 40, B = 46, step = (W - L - 10) / pts.length, bw = Math.min(46, step - 16);
  const top = Math.max(0.6, ...pts.map((p) => (p.n ? p.w / p.n : 0))), y = (v) => H - B - (v / top) * (H - B - 26);
  const bars = pts.map((p, i) => { const x = L + (i + 0.5) * step, r = p.n ? p.w / p.n : 0;
    return `<g><title>${esc(p.trk)} ${p.day}: ${p.w} of ${p.n}</title><rect x="${(x - bw / 2).toFixed(1)}" y="${y(r).toFixed(1)}" width="${bw.toFixed(1)}" height="${(H - B - y(r)).toFixed(1)}" rx="4" fill="var(--blue)"/>
      <text x="${x.toFixed(1)}" y="${(y(r) - 6).toFixed(1)}" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--ink)">${p.w}/${p.n}</text>
      <text x="${x.toFixed(1)}" y="${H - 27}" text-anchor="middle" font-size="11.5" fill="var(--ink)">${esc(p.trk)}</text><text x="${x.toFixed(1)}" y="${H - 11}" text-anchor="middle" font-size="11.5" fill="var(--muted)">${p.day}</text></g>`; }).join('');
  const grid = [0.25, 0.5].map((g) => `<line x1="${L}" x2="${W - 10}" y1="${y(g)}" y2="${y(g)}" stroke="var(--rule)" stroke-dasharray="3 3"/><text x="${L - 6}" y="${y(g) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${g * 100}%</text>`).join('');
  return `<div class="panel" style="margin-top:12px"><h3>Top picks that won, last ${pts.length} cards</h3><svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="Top-pick winners by card">${grid}<line x1="${L}" x2="${W - 10}" y1="${H - B}" y2="${H - B}" stroke="var(--muted)"/>${bars}</svg></div>`;
}
// v60: a multi-race ticket's return from the payout listed under its last race (null = not imported)
// v74 (Marshall, Dec 21): what the Pick 3/4/5 or Double actually paid, whether or not we played it. Passing on
// a sequence is a call like any other, and the only way to judge it is to see what passing cost. Read off the
// final leg's imported payouts, the same place pickReturn() looks.
function pickPaid(t) {
  const last = t.b.races[t.b.races.length - 1], pay = (S.st.payouts || {})[last];
  if (!pay) return null;
  const k = betKey(t.b.name);
  return (pay.ex || []).filter((e) => e.key === k);
}
function pickPaidHtml(t) {
  const rows = pickPaid(t);
  if (rows == null) return '<span class="muted">—</span>';
  if (!rows.length) return '<span class="faint">not listed</span>';
  return rows.map((e) => `<span class="pv"><b>${dollars(e.pay)}</b> <span class="muted">${esc(e.combo)} /$${e.base}</span></span>`).join('');
}
function pickReturn(t) {
  const last = t.b.races[t.b.races.length - 1], pay = (S.st.payouts || {})[last];
  if (!pay) return null;
  return ticketReturn(pay.ex, betKey(t.b.name), t.legs.map((l) => l.sel), t.base);
}
// top-pick $2 win + every called exacta/trifecta/superfecta, over the races with imported payouts
function cardProfit(rows) {
  const paid = rows.filter((x) => x.paid);
  if (!paid.length) return null;
  let cost = 0, ret = 0;
  for (const x of paid) {
    cost += 2; ret += x.win_ret || 0;
    for (const k of ['exacta', 'trifecta', 'superfecta']) if (x[k] != null && x[k + '_ret'] != null) { cost += x[k + '_cost']; ret += x[k + '_ret']; }
  }
  return { n: paid.length, cost, ret, p: ret - cost };
}
// v122 (Marshall, Dec 31: going back through old programs to fill in the OTB results): which graded cards still have no payouts
function unpaidHtml() {
  const by = new Map(); let races = 0, cards = 0;
  for (const [k, st] of allStates()) {
    const [track, date] = k.split('|'), ran = Object.entries(st.results || {}).filter(([, f]) => (f || []).some(Boolean)).map(([n]) => +n), no = ran.filter((n) => !(st.payouts || {})[n]).sort((a, b) => a - b);
    if (!no.length) continue; races += no.length; cards++;
    by.set(track, [...(by.get(track) || []), { date, ms: cardDate({ date }) || 0, t: no.length === ran.length ? `all ${no.length}` : `race${no.length === 1 ? '' : 's'} ${no.join(', ')}`, n: no.length }]);
  }
  const log = S._fill || [], waiting = [...allStates()].reduce((t, [, st]) => t + Object.entries(st.locks || {}).filter(([n, l]) => l && l.snap && !((st.results || {})[n] || []).some(Boolean)).length, 0);
  if (!races && !log.length && !waiting) return '';
  const rows = [...by].sort((a, b) => b[1].reduce((t, x) => t + x.n, 0) - a[1].reduce((t, x) => t + x.n, 0));
  return `<details class="panel unpaid" data-unpaid style="margin-top:12px" ${S._unpaid ? 'open' : ''}><summary><h3>Payouts still missing</h3><span class="note">${races ? `${races} race${races === 1 ? '' : 's'} on ${cards} card${cards === 1 ? '' : 's'}` : `${waiting} saved pick${waiting === 1 ? '' : 's'} waiting for a result`}</span></summary>
    <p class="note">You don't need the old program. On OffTrackBetting open that track and day, select the whole page (Ctrl+A), copy it and paste it here. The site finds the right card by its date and finishes, adds the payouts, and is ready for the next one. Your saved picks and finishes stay as they are.</p>
    <textarea data-fill rows="3" spellcheck="false" aria-label="Paste an OffTrackBetting results page" placeholder="Paste an OffTrackBetting results page here"></textarea>
    ${log.length ? `<ul class="fillog" role="status">${log.map((x) => `<li class="${x.bad ? 'no' : ''}">${esc(x.t)}</li>`).join('')}</ul>` : ''}
    ${rows.length ? `<table class="rec"><thead><tr><th>Track</th><th>Cards, newest first</th></tr></thead><tbody>${rows.map(([track, xs]) => `<tr><td><b>${esc(track)}</b><br><span class="note">${xs.reduce((t, x) => t + x.n, 0)} races</span></td><td style="text-align:left;white-space:normal">${xs.sort((a, b) => b.ms - a.ms).map((x) => `${esc(x.date.replace(/^\w+, /, '').replace(/, \d{4}$/, ''))} <span class="muted">(${x.t})</span>`).join(', ')}</td></tr>`).join('')}</tbody></table>` : ''}
    ${waiting ? `<p class="note">${waiting}${races ? ' more' : ''} race${waiting === 1 ? ' has' : 's have'} a saved pick but no result. The same paste grades ${waiting === 1 ? 'it' : 'those'} too.</p>` : ''}</details>`;
}
function fillFrom(text) {
  const say = (t, bad) => { S._fill = [{ t, bad }, ...(S._fill || [])].slice(0, 12); S._unpaid = true; render(); const el = $('[data-fill]'); if (el) el.focus(); };
  const otb = parseOtb(text); if (!otb) { say("That doesn't look like an OffTrackBetting results page. Select the whole page (Ctrl+A) and copy it again.", true); return; }
  const m = matchResults(otb.races, [...allStates()]); if (m.err) { say(m.err, true); return; }
  if (m.pay.length || m.grade.length) ytEdit(m.key, (st) => applyResults(st, otb.races, m));
  const n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`, where = `${m.track}, ${m.date.replace(/^\w+, /, '')}`, bits = [m.pay.length ? `payouts added to ${n(m.pay.length, 'race')}` : '', m.grade.length ? `${n(m.grade.length, 'saved pick')} graded` : '', m.had ? `${n(m.had, 'race')} already had payouts` : ''].filter(Boolean);
  if (m.key === S.key && (m.pay.length || m.grade.length)) rescoreAll();
  say(`${where}: ${bits.join(', ') || 'nothing new to add'}.${m.clash.length ? ` Left alone because the finish is different: ${m.clash.map(([r, a, b]) => `race ${r} (saved ${a.map(PL).join('-')}, page ${b.map(PL).join('-')})`).join(', ')}.` : ''}`, !bits.length && m.clash.length > 0);
}
function renderRecord() {
  const cur = S.key ? gradedRows(S.st) : [];
  const cards = LS.get(CARDS_KEY, {});
  const all = [], per = [];
  for (const [k, st] of allStates()) {
    const rows = gradedRows(st);
    for (const x of rows) x.track = x.track || k.split('|')[0];
    if (rows.length) { all.push(...rows); per.push([cards[k] || { track: k.split('|')[0], date: k.split('|')[1] || '' }, rows, st, k]); }
  }
  const tab = S.key && S.prefs.recTab !== 'all' ? 'card' : 'all';
  const op = !!S.prefs.recPlayed;
  const tickets = S.key ? S.bets.map((b) => pickPlan(b).t).filter((t) => t.graded != null && (!op || t.played)) : [];
  const rows = tab === 'card' ? cur : all;
  return `
  <div class="cardhead"><div><h1>Record</h1><div class="sub">Graded from the official orders you enter. Kept in this browser${S.prefs.bkAt ? ` · last downloaded ${new Date(S.prefs.bkAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : ''}.</div></div>
    <div class="row">${S.key ? '<a class="btn small primary" href="#/results">Enter results</a>' : ''}<button type="button" class="btn small" data-act="export" title="Everything, for backup and weight reviews">Full export</button><button type="button" class="btn small" data-act="yt-open" title="Marked bets and every-race tracking">YouTube export</button><label class="btn small">Import<input type="file" accept=".json,application/json" data-act="import" hidden></label></div></div>
  <div class="toolbar"><div class="seg" role="group" aria-label="Which results">${S.key ? `<button data-rectab="card" class="${tab === 'card' ? 'on' : ''}">This card · ${cur.length}</button>` : ''}<button data-rectab="all" class="${tab === 'all' ? 'on' : ''}">All cards · ${all.length}</button></div>
    <div class="seg" role="group" aria-label="Which bets"><button data-recplayed="0" class="${op ? '' : 'on'}">Every suggested bet</button><button data-recplayed="1" class="${op ? 'on' : ''}">Only bets I played</button></div></div>
  ${op ? '<p class="note">Showing only tickets you ticked <b>played</b> on the race pages (or with “Mark these as played” on the bet slip).</p>' : ''}
  ${op ? '' : playPassRecord(rows)}${recordTables(summarize(rows, op), rows)}${op ? '' : bestBetRecord(tab === 'card' ? [[S.key, S.st]] : allStates())}
  ${rows.length && !op ? splitsHtml(rows, tab === 'all') : ''}
  ${tab === 'card' && tickets.length ? `<div class="panel" style="margin-top:12px"><h3>Multi-race tickets${op ? ' — played' : ''}</h3><table class="rec"><thead><tr><th>Ticket</th><th>Call</th><th>Used</th><th>Cost</th><th>Result</th><th>It paid</th><th>Returned</th></tr></thead><tbody>${tickets.map((t) => { const ret = pickReturn(t); return `<tr><td>${esc(t.b.name)} R${t.b.races[0]}–${t.b.races[t.b.races.length - 1]}</td><td>${verdictPill(t)}</td><td>${ticketLine(t)}</td><td>${dollars(t.cost)}</td><td>${t.graded ? '<span class="ok">hit</span>' : '<span class="no">miss</span>'}</td><td class="pk-paid">${pickPaidHtml(t)}</td><td>${ret == null ? '<span class="muted">—</span>' : dollars(ret)}</td></tr>`; }).join('')}</tbody></table>
    <p class="note"><b>It paid</b> is the official payout for that sequence, whether or not we played it — so a pass can be judged against what sitting out cost. <b>Cost</b> and <b>Returned</b> are what our own selections would have staked and brought back, which on a <b>PASS</b> is what the call was worth rather than money won.</p></div>` : ''}
  ${tab === 'all' ? recordChart(per) : ''}
  ${tab === 'all' ? unpaidHtml() : ''}
  ${tab === 'all' && per.length ? `<div class="panel" style="margin-top:12px"><h3>Cards</h3><table class="rec"><thead><tr><th>Card</th><th>Graded</th><th>Winners</th><th>$2 win + the Record's tickets</th></tr></thead><tbody>${[...per].sort((a, b) => cardMs(b[0]) - cardMs(a[0]) || String(a[0].track).localeCompare(b[0].track)).map(([v, rows, , k]) => { const pr = cardProfit(rows); return `<tr><td>${esc(v.track)} · ${esc(v.date)}${PROGS.has(k) || hasCard(k) ? ` <button type="button" class="lnk" data-act="prog-open" data-key="${esc(k)}">Open program</button>` : ''}</td><td>${rows.length}</td><td>${rows.filter((x) => x.win).length}</td><td>${pr ? `<span class="${pr.p >= 0 ? 'ok' : 'no'}">${pr.p >= 0 ? '+' : '−'}${dollars(Math.abs(pr.p))}</span> <span class="muted">on ${dollars(pr.cost)} · ${pr.n} races</span>` : '<span class="muted">—</span>'}</td></tr>`; }).join('')}</tbody></table></div>` : ''}`;
}

// ---------------- weight suggestions ----------------
function trainingRows(track = null) {
  const rows = [];
  for (const [key, st] of allStates()) {
    const t = key.split('|')[0];
    if (track && t !== track) continue;
    const dateStr = ymd(cardDate({ date: key.split('|')[1] }));
    for (const [rn, fin] of Object.entries(st.results || {})) {
      const snap = st.snaps && st.snaps[rn];
      const w = (fin || []).find(Boolean);
      if (!snap || !snap.feat || !w || !snap.feat.some(([p]) => p === w)) continue;
      // v22: pn + key let callers (trackPoolMerge) dedupe a local race already present in the shared pool
      rows.push({ feat: snap.feat, win: w, pn: snap.pn, size: trackSizeOf(t, (snap.meta || {}).size), key: dateStr ? poolKeyFor(normKey(t), dateStr, +rn) : null });
    }
  }
  return rows;
}
function evalMult(rows, mult) {
  let ll = 0, hits = 0;
  for (const r of rows) {
    let best = -Infinity, bestP = null, sw = 0;
    const sc = r.feat.map(([p, f]) => { const s = linearScore(f, mult, r.size) / TEMP; if (s > best) { best = s; bestP = p; } if (p === r.win) sw = s; return s; });
    const lse = best + Math.log(sc.reduce((a, s) => a + Math.exp(s - best), 0));
    ll += sw - lse;
    if (bestP === r.win) hits++;
  }
  return { ll: ll / rows.length, hits };
}

// ---------------- render: track book ----------------
const PLAYS_TEXT = { speed: 'Plays fast (speed)', closers: 'Fair to closers', size: 'Plays to its size' };
function renderTracks() {
  const books = LS.get(TRACKS_KEY, {});
  const names = [...new Set([...Object.keys(books), ...(S.card ? [S.card.track] : [])])].filter(Boolean).sort();
  const rows = names.map((name) => {
    const b = bookFor(name), code = b.code || '', info = TRACK_INFO[code] || {};
    const size = b.size ?? info.size, sl = SIZE_LABEL[size] || '—';
    const auto = info.plays ? PLAYS_TEXT[info.plays] : PLAYS_TEXT.size;
    const sel = `<select data-plays="${esc(name)}" aria-label="How ${esc(name)} plays">
      <option value="auto" ${!b.plays || b.plays === 'auto' ? 'selected' : ''}>Research: ${esc(auto)}</option>
      ${['size', 'speed', 'closers'].map((k) => `<option value="${k}" ${b.plays === k ? 'selected' : ''}>${PLAYS_TEXT[k]}</option>`).join('')}</select>`;
    // post table this track uses right now, posts 1-10
    const st = b.res_post ? b.res_post.starts.reduce((a, x) => a + x, 0) : 0;
    const gen = GENERIC_POST[size] || GENERIC_POST[0.625];
    let src, idx;
    if (b.post_tm) { src = `program table (${esc(b.post_tm.date || '')})`; idx = b.post_tm.fast.win.map((v, i) => (b.post_tm.fast.starts && !(b.post_tm.fast.starts[i] > 50) ? null : v)); }
    else {
      const w = b.res_post, avg = w && st ? w.wins.reduce((a, x) => a + x, 0) / st : 0;
      idx = gen.map((g, i) => { const n = w && w.starts[i] || 0; if (!n || !avg) return g; const k = n / (n + 150); return k * 100 * ((w.wins[i] || 0) / n / avg - 1) + (1 - k) * g; });
      src = st ? `typical ${sl} blended with your results (${b.n} races)` : `typical ${sl} (estimate)`;
    }
    if (b.has_rating && !b.post_tm) src = `the program's post rating for each horse (Trackmaster) — typical ${sl} shown for reference`;
    const posts = idx.slice(0, 10).map((v, i) => (v == null ? `<span class="ppi muted">${i + 1}: —</span>` : `<span class="ppi ${v >= 20 ? 'gv' : v <= -20 ? 'bv' : ''}">${i + 1}: ${v > 0 ? '+' : ''}${Math.round(v)}</span>`)).join(' ');
    const learn = b.n ? `${b.n} graded · winners with top-3 early speed ${Math.round(100 * b.early3)}% · top-3 closing ${Math.round(100 * b.close3)}%${b.suggest ? ` → <b>${PLAYS_TEXT[b.suggest]}</b>${b.plays !== b.suggest ? ` <button class="btn small" data-setplays="${esc(name)}|${b.suggest}">Use</button>` : ''}` : ` <span class="note">(suggestion at 30)</span>`}` : '<span class="muted">No results entered yet</span>';
    return `<tr><td><b>${esc(name)}</b><br><span class="note">${esc(code)} · ${Object.keys(b.cards || {}).length} program${Object.keys(b.cards || {}).length === 1 ? '' : 's'}</span></td>
      <td>${sl}</td><td>${sel}${info.note ? `<div class="note">${esc(info.note)}</div>` : ''}</td>
      <td><div class="note">${src}</div><div class="pps">${posts}</div></td><td>${learn}</td></tr>${b.n >= TRACK_TREND_MIN ? `<tr class="trkh"><td colspan="5"><details data-trkh="${esc(name)}"><summary>Wins by post, all nights (${b.n} races)</summary><div></div></details></td></tr>` : ''}`;
  }).join('');
  return `<div class="cardhead"><div><h1>Track book</h1><div class="sub">What the site knows about each track — it builds as you load programs and enter results. Stored in this browser; Export record on the Record page carries it to another device.</div></div></div>
  <div class="panel"><div class="htable-wrap"><table class="rec tracks"><thead><tr><th>Track</th><th>Size</th><th>Plays like</th><th>Post index (% vs an average post)</th><th>From your results</th></tr></thead>
  <tbody>${rows || '<tr><td colspan="5" class="muted">Load a program to start.</td></tr>'}</tbody></table></div>
  <p class="note">Post index: a program's own post table always wins. Otherwise the site uses the last table it saw for that track, then your results (blended in — 150 starts from a post counts half), then a typical table for the track size. "Plays like" starts from published handicapping research; once a track has 30+ graded races the site compares winners' early speed vs closing speed and suggests a setting.</p></div>`;
}

// ---------------- render: settings ----------------
function methodHtml() {
  const wt = Object.entries(DEFAULT_WEIGHTS).map(([k, v]) => `${WEIGHT_LABELS[k].toLowerCase()} ${v}`).join(', ');
  return `<details class="panel method"><summary><h3>How the numbers are built</h3><span class="note">click to read</span></summary>
  <p><b>Mile-adjusted times (*)</b>: every time is converted to a mile-track equivalent (half-mile −2.0s, ⅝ −1.0s, ⅞ −0.4s; quarters get ¼ of that), then corrected for the program's track variant (0.2s per point, capped at ±1.6s), which also covers off tracks.</p>
  <p><b>Track normal</b>: "Normal" changes with the race. Half-mile tracks count post position 1.25× (543 graded races showed closing speed matters about equally on every size); ⅝ tracks early 1.25×, closing 0.9×; ⅞ early 0.9×, closing 1.25×; mile tracks early 0.75×, closing 1.5×. Trotters count their opening ¼ more (1.1×) and closing, form, class and post a little more too; pacers count their closing ¼ more (1.1×). A track that plays fast or fair to closers tilts it further (Track book), and Dec–Mar cards lean slightly toward closers. Your own settings multiply on top.</p>
  <p><b>Avg mark</b>: average final time over the last 4 starts, throwing out breaks, parked-out trips (3-wide at any call or first-over at 3+ calls), qualifiers and DNFs — only races from the last 120 days when there are any.</p>
  <p><b>Open ¼</b>: estimated time at the first quarter (leader's quarter + 0.2s per length behind) and average position there. <b>Close ¼</b>: the horse's own last quarter. <b>¾→Fin</b>: average spots gained or lost from the 3/4 call to the wire. <b>Avg fin L3</b>: average finish over the last 3 real starts — this is also what the Form score now uses . <b>Speed</b> is one number: average speed rating 55%, average adjusted mile 25%, best rating 20%, last 4 clean starts. <b>Beaten lengths</b>, <b>last-start odds</b>, <b>days since last start</b> (7–21 best) and <b>track-size fit</b> (speed ratings on today's size vs his other sizes) also count.</p>
  <p><b>Post position</b> uses the track's real win rate from each post — the program's post table when it has one (fast or off, blended 75/25 with the last 30 days), else the horse's post rating, else the last table saved for that track, else a typical table for the size blended with your own results there. Half-mile: rail best, post 8 worst; ⅝: posts 4–5 best; ⅞ and mile: posts 5–6 best.</p>
  <p><b>Speed trend</b>: the slope of speed figures over the last 3–4 starts without a break — rising horses get credit, sliding ones lose it. <b>Hot / cold</b>: driver UDR and trainer UTR over the last 30 days vs the year. <b>Connections &amp; course</b>: the driver/trainer team's record together, the horse's record at this track, and a first or second start for a new barn (better or weaker trainer). <b>Off-track</b> (only when the track is set to Off): the horse's off-track record vs its overall record, plus the sire's off-track win rate. <b>Trotters</b>: breaks count over the last 10 lines (qualifiers too), a break last time adds more, and a trotter with no breaks in its last 6+ starts gets a pro.</p>
  <p><b>Woodbine / Standardbred Canada programs</b> (Mohawk, Georgian, Flamboro…): cover, ad and how-to-bet pages are skipped. They print only this year and last year, so the "Life" win % and top-3 % are those two seasons (the lifetime mark and earnings are the real ones). Speed figures are built from the time like USTA programs. The program's own winning-post-position table (pace and trot separately), "Who's hot" drivers (last 20 days), driver/trainer combination stats and late driver changes are all read in.</p>
  <p><b>Standard USTA programs</b> (most tracks) don't print speed or class ratings, so speed figures are built from each mile time — adjusted for track size and the off-track variant, on the same scale as Trackmaster's ratings (within about ±5 points). Driver and trainer stats there are for the current meet, so small samples are pulled toward average.</p>
  <p> <b>TM ratings</b> (Power, Speed, Pace, Class) are TrackMaster's own numbers from Platinum programs; they're shown for reference and highlighted, but not scored.</p>
  <p><b>Green / red</b>: the best and worst number in the race for each column (marks compared mile-adjusted; win % needs 5+ lifetime or 3+ this-year starts).</p>
  <p><b>Class</b>: average class rating of the last 3 races versus today's, plus a circuit adjustment for shippers (Yonkers, the Meadowlands and Mohawk tougher; Vernon, Tioga, fairs softer).</p>
  <p><b>Added points</b> (raw, before scaling): lone speed +${ADJ.lone_speed}, closer with a hot pace +${ADJ.closer_setup}, driver upgrade +${ADJ.driver_up}/+${ADJ.driver_up_big}, tough trip that still finished close +${ADJ.tough_trip} each (max +${ADJ.tough_trip_cap}); speed duel ${ADJ.speed_duel}, driver downgrade ${ADJ.driver_down}. Penalties for breaks, layoffs, stale form and thin data. These are scaled from the results review: pace setup ×${CAL.pace}, driver change ×${CAL.driver_change}, tough trip ×${CAL.tough_trip}, break and layoff penalties ×${CAL.breaks}.</p>
  <p><b>Winner confidence</b> blends the top pick's points margin with data quality. <b>Undercard</b> rates how likely at least two of our 2nd, 3rd and 4th picks are to finish in the top 3, in any order, whoever wins. Across 919 graded races, 5 stars came through 73% of the time, 4 stars 60%, 3 stars 47%, 2 stars 45% and 1 star 33%.</p>
  <p><b>Win pick</b>: only called when the top horse clears 30% to win — below that, no structured win recommendation on a race. <b>Exacta &amp; trifecta</b> are a straight two-state call. <b>KEY</b>: the top horse is 45%+ to win — key him on top, exacta over #2/#3, trifecta over #2/#3 for 2nd and #2/#3/#4 for 3rd. Short of 45%: <b>BOX</b> — box our top 2 (exacta) / top 3 (trifecta) in the order we rank them, no exception. Each ticket is rated out of 5 from the model's chance it hits (exacta 12.5% / 16.5% / 21% / 27% for 2–5 stars; trifecta 7% / 9.5% / 11.5% / 15%). A superfecta shows only when the trifecta is a key and the next two picks are each 14%+ to win.</p>
  <p><b>Suggested stake</b>: a $ amount next to each ticket, scaled by that ticket's own star rating ($1/$2/$3/$4/$6 for 1–5 stars) — independent of the ticket's own combos×base cost, which is untouched. This sits alongside the $50 card plan, not in place of it; it's "how much would I actually put on this."</p>
  <p><b>Good and poor value</b> are about using a horse in a box or under a key, not about him winning. They compare his chance to finish in the top 3 on our numbers with what his odds alone say. <span class="gv">Good value under</span> = at least 1.25 times what his odds say, and 25% or better to hit the top 3. <b>Big value</b> = at least 1.5 times. <span class="bv">Poor value under</span> = 0.7 times or less, on a horse 8-1 or shorter. Our top pick is never tagged. In 360 graded races, good value horses hit the top 3 46% of the time, where horses at the same odds hit it 32%. Poor value horses hit it 36% against 47%.</p>
  <p><b>Best bet of the night, best exacta, best trifecta &amp; best Pick N</b>: one headline play of each kind, at the top of the card — the strongest win pick, the strongest exacta call, the strongest trifecta call, and (when tonight's program actually offers a Pick 2/3/4/5 or a Double) whichever one of those grades out best — plus two more straight win bets you'd like under the best bet. Picked from different races where the numbers allow it.</p>
  <p><b>Core Contenders</b> are our top six. The bar is each horse's win chance next to our top pick's. The 7 badges (Top 3, Dominant, FA+, Sit+, Post+, Driver+, ITM+) are on/off reads of fields already shown elsewhere on the page (trend, pace setup, post/driver/trainer edge, lifetime ITM rate) — nothing new is being scored.</p>
  <p><b>Multi-race tickets</b> single a horse when he's 5/5 and 35%+ (or clears the style's coverage alone) and otherwise add horses in projected order until the leg covers 45% (tight), 60% (balanced) or 75% (wide) of the model's win chance.</p>
  <p><b>Opening speed</b> combines average position at the first quarter with the estimated opening-quarter time. Season and lifetime marks are shown but no longer scored — recent races say more.</p>
  <p><b>Default weights</b>: ${wt}. Your settings multiply these (2× doubles a weight, Off sets it to zero); the race-shape bonuses and penalties scale the same way. <b>Bold</b> pros and cons are each horse's 1–2 biggest factors.</p></details>`;
}
// v111 (Marshall, Dec 30): anything that changes the picks sits behind Unlock, so it can't be moved by accident. It locks
// again on leaving Settings. This lists what isn't on its default.
function wtChanged() {
  const out = [], pk = presetName();
  if (pk !== 'normal') out.push(pk ? `the ${PRESETS[pk].label} preset` : customList().map(([l, x]) => `${l} ${multText(x)}`).join(', '));
  if ((S.prefs.mlBlend ?? ML_BLEND * 100) !== ML_BLEND * 100) out.push(`morning line at ${S.prefs.mlBlend}%`);
  if (S.prefs.baseAuto === false) out.push('no track-size adjustment'); if (S.prefs.season === false) out.push('no cold-weather adjustment');
  if (S.prefs.liveDrift === false) out.push('live-odds movement off');
  return out;
}
function weightsHtml() {
  const ch = wtChanged();
  if (!S.wtOpen) return `<div class="panel wtlock" style="margin-top:12px"><h3>Weights</h3><p>${ch.length ? `Changed from the defaults: <b>${esc(ch.join('; '))}</b>.` : 'Everything is on its default.'}</p>
    <button class="btn small" data-act="wt-unlock">Unlock to change</button><p class="note">Locked so the picks can't change by accident.</p></div>`;
  return `<div class="panel wtlock open" style="margin-top:12px"><h3>Weights, unlocked</h3><p>Changes re-rank every race right away, in this browser only. This locks again when you leave Settings. <span id="wbadge2">${weightsBadge()}</span></p>
    <div class="row"><button class="btn small primary" data-act="wt-lock">Lock</button><button class="btn small" data-act="reset-weights">Back to defaults</button></div></div>
  ${tuneHtml()}
  <div class="panel" style="margin-top:12px"><h3>Morning line in the pick</h3>
    <div class="row"><div class="seg" role="group" aria-label="Morning line blend">${[[0, 'Off'], [25, 'Light'], [50, 'Normal'], [65, 'Heavy']].map(([v, l]) => `<button data-blend="${v}" class="${(S.prefs.mlBlend ?? ML_BLEND * 100) === v ? 'on' : ''}">${l}${v ? ` ${v}%` : ''}</button>`).join('')}</div></div>
    <p class="note">The line-maker sees things the past lines don't, so the ranking blends our numbers with the morning line. <b>Our line</b> and the good and poor value tags always compare our numbers alone — that's what makes them a second opinion.</p>
    <label class="row note" style="margin-top:10px"><input type="checkbox" data-act="toggle-livedrift" ${S.prefs.liveDrift === false ? '' : 'checked'}> Flag live-odds movement as a pro/con — once you've typed live odds in twice for a horse, a real drift from the first reading to the latest shows up as "Drifting" or "Taking money". Only shows up for a race once you've actually entered live odds there.</label></div>
`;
}
function renderSettings() {
  return `<div class="cardhead"><div><h1>Settings</h1></div></div>
  <div class="panel" style="margin-top:12px"><h3>Look</h3>
    <div class="row"><div class="seg" role="group" aria-label="Theme">${[['light', 'Light'], ['dark', 'Dark'], ['auto', 'Auto']].map(([v, l]) => `<button data-themeset="${v}" class="${(S.prefs.theme || 'auto') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <p class="note">Auto follows your phone or computer's own light/dark setting — handy for checking picks at the track after dark.</p></div>
  <div class="panel" style="margin-top:12px"><h3>Email</h3>
    <div class="row"><label class="note" for="emailTo">Send-to address(es) for Email PDF — separate with commas (used when your browser opens an email draft)</label></div>
    <div class="row"><input id="emailTo" class="txt" type="email" multiple value="${esc(S.prefs.emailTo)}" placeholder="you@example.com, friend@example.com"><button class="btn" data-act="save-email">Save</button><span class="note" id="emailSaved"></span></div></div>
  ${weightsHtml()}
  <div style="margin-top:12px">${methodHtml()}</div>`;
}

// v87 (Marshall, Dec 28): a weekly nudge to download the record, which lives only in this browser. Shows when there
// are results since the last download and that was a week or more ago; it can be put off a day at a time.
const WEEK = 7 * 864e5;
const resultCount = () => allStates().reduce((a, [, st]) => a + Object.values(st.results || {}).filter((f) => (f || []).some(Boolean)).length, 0);
function backupBanner() {
  const n = resultCount(), P = S.prefs, now = Date.now(), fresh = Math.max(0, n - (P.bkN || 0));
  if (!n || !fresh || (P.bkSnooze || 0) > now || (P.bkAt && now - P.bkAt < WEEK)) return '';
  const when = P.bkAt ? `Last download ${new Date(P.bkAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${fresh} race${fresh === 1 ? '' : 's'} since.` : `${n} graded race${n === 1 ? '' : 's'}, not downloaded from this browser yet.`;
  return `<div class="bkbar" role="status"><div><b>Time for your weekly record download.</b> <span>${when}</span></div>
    <div class="row"><button class="btn small primary" data-act="export">Download record</button><button class="btn small" data-act="bk-later">Remind me tomorrow</button></div></div>`;
}

// ---------------- print / PDF ----------------
function cardHighlights() {
  const c = S.card;
  const races = c.races.filter((r) => r.ranked.length > 1);
  const gapOf = (r) => r.ranked[0].pick - r.ranked[1].pick;
  const best = [...races].sort((a, b) => (b.confidence - a.confidence) || (gapOf(b) - gapOf(a))).slice(0, 5);
  const tris = [...races].filter((r) => !['N/A', 'PASS'].includes(r.trifecta.type))
    .sort((a, b) => (b.trifecta.hit - a.trifecta.hit)).slice(0, 5);
  const exs = [...races].filter((r) => !['N/A', 'PASS'].includes(r.exacta.type))
    .sort((a, b) => (b.exacta.hit / Math.sqrt(b.exacta.combos)) - (a.exacta.hit / Math.sqrt(a.exacta.combos))).slice(0, 5);
  const sups = [...races].filter((r) => !['N/A', 'PASS'].includes(r.superfecta.type))
    .sort((a, b) => b.superfecta.hit - a.superfecta.hit).slice(0, 5);
  const good = races.flatMap((r) => r.value.good.map((p) => ({ r, h: horseOf(r, p) }))).sort((a, b) => b.h.value_ratio - a.h.value_ratio);
  const bad = races.flatMap((r) => r.value.bad.map((p) => ({ r, h: horseOf(r, p) }))).sort((a, b) => b.h.value_ratio - a.h.value_ratio);
  const plans = S.bets.map((b) => ({ b, ...pickPlan(b) }));
  const spend = {
    tri: races.reduce((a, r) => a + (r.trifecta.cost || 0), 0),
    ex: races.reduce((a, r) => a + (r.exacta.cost || 0), 0),
    sup: races.reduce((a, r) => a + (r.superfecta.cost || 0), 0),
    picks: plans.filter((x) => x.t.verdict === 'PLAY').reduce((a, x) => a + x.t.cost, 0),
  };
  // v59: the card plan only budgets what's still bettable — races with a result and pick tickets whose first
  // leg has run are left out.
  const plan = cardPlan(races.filter((r) => !finOf(r.number).length), plans.filter((x) => !finOf(x.b.races[0]).length));
  const bestBet = bestBetOfCard(c);   // v39: computed fresh each render, same as everything else here
  return { best, tris, exs, sups, good, bad, plans, spend, plan, bestBet };
}

// $50-per-program plan (Marshall, Nov 5): fill the budget in priority order —
// Pick plays (already value-checked) → tri + exacta in 4-5 star races →
// other races' tri + exacta by race strength → superfectas → "go light" races last.
// (v35, Nov 29: the longshot-ticket tier that used to sit here was removed along with the feature.)
const cardBudget = () => S.prefs.cardBudget || 50;
function cardPlan(races, plans) {
  const items = [];
  const ok = (t) => t && !['N/A', 'PASS'].includes(t.type) && t.cost > 0;
  for (const { b, t } of plans) if (t.verdict === 'PLAY') items.push({ id: 'pk:' + b.name + b.races[0], kind: 'Pick', rn: b.races[0], label: `${b.name} R${b.races[0]}–${b.races[b.races.length - 1]}`, text: ticketLine(t), cost: t.cost, tier: 1, sc: t.hit });
  for (const r of races) {
    const strong = r.confidence >= 4, light = r.trifecta.caution;
    const rs = r.confidence + r.depth / 10 + r.trifecta.hit / 100;   // stronger races first; tri and exacta go in together
    if (ok(r.trifecta)) items.push({ id: 'tri:' + r.number, kind: 'Tri', rn: r.number, pl: 'trifecta', label: `R${r.number} Tri ${tc(r.trifecta.type)}`, text: r.trifecta.text, cost: r.trifecta.cost, tier: light ? 6 : strong ? 2 : 4, sc: rs + 0.001 });
    if (ok(r.exacta)) items.push({ id: 'ex:' + r.number, kind: 'Ex', rn: r.number, pl: 'exacta', label: `R${r.number} Ex ${tc(r.exacta.type)}`, text: r.exacta.text, cost: r.exacta.cost, tier: light ? 6 : strong ? 2 : 4, sc: rs });
    if (ok(r.superfecta)) items.push({ id: 'sup:' + r.number, kind: 'Super', rn: r.number, pl: 'superfecta', label: `R${r.number} Super ${tc(r.superfecta.type)}`, text: r.superfecta.text, cost: r.superfecta.cost, tier: 5, sc: r.superfecta.hit / r.superfecta.cost });
  }
  items.sort((a, b) => (a.tier - b.tier) || (b.sc - a.sc));
  const budget = cardBudget(); let spent = 0;
  const inn = [], out = [];
  for (const it of items) { if (spent + it.cost <= budget + 1e-9) { inn.push(it); spent += it.cost; } else out.push(it); }
  const byRace = (a, b) => (a.rn - b.rn) || a.kind.localeCompare(b.kind);
  const sum = (k) => inn.filter((x) => x.kind === k).reduce((a, x) => a + x.cost, 0);
  return { budget, spent, all: items.reduce((a, x) => a + x.cost, 0), inn: inn.sort(byRace), out: out.sort(byRace), ids: new Set(inn.map((x) => x.id)),
    parts: { Tri: sum('Tri'), Ex: sum('Ex'), Super: sum('Super'), Pick: sum('Pick') } };
}
function planText(P) {
  const nm = { Tri: 'trifectas', Ex: 'exactas', Super: 'superfectas', Pick: 'Pick plays' };
  return Object.entries(P.parts).filter(([, v]) => v > 0).map(([k, v]) => `${nm[k]} ${dollars(v)}`).join(' · ');
}

function buildPrint() {
  const c = S.card;
  const H = cardHighlights();
  const nScr = Object.values(S.st.scratches).reduce((a, b) => a + b.length, 0);
  const play = (t) => (t.type === 'PASS' || t.type === 'N/A' ? `<span class="faint">${t.type === 'PASS' ? 'pass' : 'n/a'}</span>` : `${esc(tc(t.type))} ${esc(t.text)}`);
  const vlist = (r, k) => r.value[k].map((p) => { const h = horseOf(r, p); return `#${PL(p)} ${t3pct(h)}%`; }).join(', ') || '<span class="faint">—</span>';
  const mk = (id) => (H.plan.ids.has(id) ? '<span class="gv">✓</span> ' : '');
  const head = (sub) => `<h1>${esc(c.track)} <span class="muted" style="font-size:11pt">${esc(c.date)} · ${sub}</span></h1>
    <p class="muted" style="margin:2px 0 6px">${esc(weightsText(effMult()))}${S.st.cond === 'off' ? ' · track set to OFF' : ''}${nScr ? ` · ${nScr} scratch${nScr > 1 ? 'es' : ''} applied` : ''} · Model estimates from the program — check scratches and changes before you bet.</p>`;
  const bb = H.bestBet;
  const bestBetLine = bb ? `<p class="s2box" style="background:var(--card);border:1px solid var(--rule);border-top:3px solid var(--navy);padding:6px 10px;margin:4px 0 10px"><b>BEST BET OF THE CARD:</b> R${bb.race} #${PL(bb.pgm)} ${esc(tc(horseOf(c.races.find((r) => r.number === bb.race), bb.pgm).name))} — ${wpct(bb)}% to win. <span class="muted">${esc(bb.why)}</span></p>` : '';
  const page1 = `<section class="pp cover">${head('Card summary (1 of 2)')}${bestBetLine}
    <table><thead><tr><th>Race</th><th>Post</th><th>Win / Under</th><th>Projected top 5</th><th>Trifecta</th><th>Exacta · Super</th><th>Good value under (top 3)</th><th>Poor value under (top 3)</th></tr></thead><tbody>
    ${c.races.map((r) => { const rk = r.ranked;
      return `<tr class="${r.confidence >= 5 ? 'hi' : ''}"><td><b style="font-size:11pt">${r.number}</b></td><td>${esc(r.post_time)}<br><span class="muted">${esc(tc(r.gait))}</span></td>
      <td><span class="stars">${stars(r.confidence)}</span> ${r.confidence}/5<br><span class="stars u">${stars(r.undercard)}</span> ${r.undercard}/5</td>
      <td><b>#${PL(rk[0].pgm)} ${esc(tc(rk[0].name))}</b> <span class="muted">(${esc(rk[0].ml)})</span><br>${rk.slice(1, 5).map((h) => `#${PL(h.pgm)}`).join(' · ')}</td>
      <td><b>${mk('tri:' + r.number)}${play(r.trifecta)}</b></td><td>${mk('ex:' + r.number)}${play(r.exacta)}<br>${mk('sup:' + r.number)}${play(r.superfecta)}</td>
      <td class="gv">${vlist(r, 'good')}</td><td class="bv">${vlist(r, 'bad')}</td></tr>`; }).join('')}
    </tbody></table></section>`;
  const sp = H.spend;
  const li = (x) => `<li>${x}</li>`;
  const page2 = `<section class="pp cover sum2">${head('Best bets & plays (2 of 2)')}
    <div class="s2">
      <div class="s2box"><h2>Best bets</h2><ol>${H.best.map((r) => li(`<b>R${r.number} #${PL(r.ranked[0].pgm)} ${esc(tc(r.ranked[0].name))}</b> <span class="muted">ML ${esc(r.ranked[0].ml)} · line ${esc(r.ranked[0].line)} · ${r.confidence}/5</span><br><span class="small">${esc((r.ranked[0].pros[0] || ['best overall profile'])[0])}</span>`)).join('')}</ol></div>
      <div class="s2box"><h2>Best trifectas</h2><ol>${H.tris.map((r) => li(`<b>R${r.number} ${esc(tc(r.trifecta.type))} ${esc(r.trifecta.text)}</b> <span class="muted">${r.trifecta.conf}/5 · ${dollars(r.trifecta.cost)} · model hit ~${Math.round(r.trifecta.hit * 100)}%${r.trifecta.suggest ? ` · suggested ${dollars(r.trifecta.suggest)}` : ''}</span>`)).join('')}</ol></div>
      <div class="s2box"><h2>Best exactas</h2><ol>${H.exs.map((r) => li(`<b>R${r.number} ${esc(tc(r.exacta.type))} ${esc(r.exacta.text)}</b> <span class="muted">${r.exacta.conf}/5 · ${dollars(r.exacta.cost)} · model hit ~${Math.round(r.exacta.hit * 100)}%${r.exacta.suggest ? ` · suggested ${dollars(r.exacta.suggest)}` : ''}</span>`)).join('')}</ol></div>
      <div class="s2box"><h2>Superfectas</h2>${H.sups.length ? `<ol>${H.sups.map((r) => li(`<b>R${r.number} ${esc(tc(r.superfecta.type))} ${esc(r.superfecta.text)}</b> <span class="muted">${dollars(r.superfecta.cost)} · ~${Math.round(r.superfecta.hit * 100)}%${r.superfecta.suggest ? ` · suggested ${dollars(r.superfecta.suggest)}` : ''}</span>`)).join('')}</ol>` : '<p class="muted">No superfecta plays on this card.</p>'}</div>
      <div class="s2box"><h2>Good value under <span class="muted">(top 3 chance)</span></h2>${H.good.length ? `<ol>${H.good.slice(0, 8).map(({ r, h }) => li(`<b class="gv">R${r.number} #${PL(h.pgm)} ${esc(tc(h.name))}</b> ML ${esc(h.ml.replace('/', '-'))} · <b>${t3pct(h)}%</b> top 3 <span class="muted">· odds say ${t3odds(h)}%</span>`)).join('')}</ol>` : '<p class="muted">None on this card.</p>'}</div>
      <div class="s2box"><h2>Poor value under <span class="muted">(top 3 chance)</span></h2>${H.bad.length ? `<ol>${H.bad.slice(0, 8).map(({ r, h }) => li(`<b class="bv">R${r.number} #${PL(h.pgm)} ${esc(tc(h.name))}</b> ML ${esc(h.ml.replace('/', '-'))} · <b>${t3pct(h)}%</b> top 3 <span class="muted">· odds say ${t3odds(h)}%</span>`)).join('')}</ol>` : '<p class="muted">None on this card.</p>'}</div>
      <div class="s2box"><h2>Pick 3 / 4 / 5 &amp; doubles</h2>${H.plans.length ? `<ul class="plain">${H.plans.map(({ b, t, alt }) => li(`${t.verdict === 'PLAY' ? '<b class="gv">PLAY</b>' : '<span class="muted">PASS</span>'} <b>${esc(b.name)} R${b.races[0]}–${b.races[b.races.length - 1]}</b> ${t.verdict === 'PLAY' ? `${ticketLine(t)} = <b>${dollars(t.cost)}</b> <span class="muted">(~${pctP(t.hit, 1)})</span>` : `<span class="muted">— ${esc(t.why)}</span>`}${alt ? `<br><span class="small">At $10: ${ticketLine(alt)} = ${dollars(alt.cost)} (~${pctP(alt.hit, 1)})</span>` : ''}`)).join('')}</ul>` : '<p class="muted">No multi-race wagers on this card.</p>'}</div>
    </div>
    <div class="spend"><b>Card plan ${dollars(H.plan.spent)} of ${dollars(H.plan.budget)}:</b> ${planText(H.plan)} <span class="muted">(✓ on page 1)</span>${H.plan.out.length ? `<br><span class="small muted">Left out to stay on budget: ${H.plan.out.map((x) => `${esc(x.label)} ${dollars(x.cost)}`).join(' · ')} — playing everything would be ${dollars(H.plan.all)}.</span>` : ''}</div>
  </section>`;
  const races = c.races.map((r) => {
    const res = S.st.results[r.number] || [];
    return `<section class="pp">${bannerHtml(r)}${coupledNoteHtml(r)}${coreContendersHtml(r)}${PICKS_ONLY ? '' : betsHtml(r)}${fullRaceGridHtml(r)}${mlVsLineHtml(r)}<div class="why">${whyHtml(r)}</div>${tripHtml(r)}
      <div class="pnotes"><span class="ord">OFFICIAL ORDER ${['1st', '2nd', '3rd', '4th'].map((l, i) => `${l}<span>${res[i] || ''}</span>`).join('')}</span>NOTES — RACE ${r.number} <span class="faint">· green = best in race, red = worst</span><br>${esc(S.st.notes[r.number] || '')}</div></section>`;
  }).join('');
  // v87: picks-only gets one summary page, the picks themselves; the two-page version with tickets and a card plan was
  // still going into the PDF after the site stopped suggesting bets
  const ranked = c.races.filter((r) => r.ranked.length > 1);
  const bp = [...ranked].sort((a, b) => (b.ranked[0].win_cal ?? b.ranked[0].win_prob) - (a.ranked[0].win_cal ?? a.ranked[0].win_prob))[0];
  const mxp = bp ? Math.max(1, wpct(bp.ranked[0])) : 1;
  const vals = (r, list) => list.map((p) => { const h = horseOf(r, p); return `<div${bigValue(h) ? ' class="gv"' : ''}>#${PL(p)} ${esc(h.ml)} · ${t3pct(h)}% top 3</div>`; }).join('') || '<span class="faint">—</span>';
  const ppPrint = (r) => { const q = r.call; if (!q) return ''; const l = ['ex', 'tri', 'sf'].filter((k) => q[k]).map((k) => `${PP_NAME[k].replace(' key', '')} ${ppText(q[k])}`); return `<b>${q.play ? 'Play' : 'Pass'}</b>${l.length ? `<br>${l.join('<br>')}` : ''}`; };
  const picksPage = () => `<section class="pp cover picksum">${head('Tonight\'s picks')}
    ${bp ? `<div class="ps-best"><span class="ps-lbl">Best pick</span><b>Race ${bp.number} · #${PL(bp.ranked[0].pgm)} ${esc(tc(bp.ranked[0].name))}</b><span>${wpct(bp.ranked[0])}% to win · ML ${esc(bp.ranked[0].ml)} · our line ${esc(bp.ranked[0].line)}</span></div>` : ''}
    ${poolsLeft(c).map((x) => `<div class="ps-pool"><b>${esc(poolTitle(x))}</b> ${poolDetail(x)}</div>`).join('')}
    <table><thead><tr><th>Race</th><th>Post</th><th>Our pick</th><th>Win %</th><th>Strength</th><th>Then</th><th>Play or pass</th><th>Good value under</th><th>Poor value under</th></tr></thead><tbody>
    ${ranked.map((r) => { const h = r.ranked[0]; return `<tr class="${r === bp ? 'hi' : ''}"><td><b class="ps-n">${r.number}</b></td><td>${esc(r.post_time || '')}<br><span class="muted">${esc(tc(r.gait))}</span></td>
      <td><b>#${PL(h.pgm)} ${esc(tc(h.name))}</b><br><span class="muted">ML ${esc(h.ml)} · our line ${esc(h.line)}</span> ${offFavHtml(r, true)}</td>
      <td><b>${wpct(h)}%</b><div class="ps-bar"><i style="width:${Math.max(4, Math.round((100 * wpct(h)) / mxp))}%"></i></div></td><td><span class="stars">${stars(r.confidence)}</span></td>
      <td>${r.ranked.slice(1, 5).map((x) => `#${PL(x.pgm)}`).join(' · ')}</td><td>${ppPrint(r)}</td><td>${vals(r, valueOrder(r))}</td><td>${vals(r, r.value.bad).replace(/ class="gv"/g, '')}</td></tr>`; }).join('')}
    </tbody></table></section>`;
  const root = $('#print');
  root.innerHTML = races + (PICKS_ONLY ? picksPage() : page1 + page2);
  const maxH = 7.8 * 96;
  for (const pg of root.querySelectorAll('.pp')) {
    pg.style.zoom = '';
    const h = pg.scrollHeight;
    if (h > maxH) pg.style.zoom = String(Math.max(0.55, (maxH / h) * 0.99));
  }
}

function loadScript(src) {
  return new Promise((res, rej) => {
    if (document.querySelector(`script[src="${src}"]`)) return res();
    const el = document.createElement('script'); el.src = src; el.onload = res; el.onerror = () => rej(new Error('Could not load ' + src));
    document.head.appendChild(el);
  });
}
const pdfName = () => `${(S.card.track || 'card').replace(/\W+/g, '-')}-${(S.card.date || '').replace(/^\w+, /, '').replace(/\W+/g, '-')}-picks.pdf`.replace(/-+/g, '-');
async function makePdf(progress) {
  if (S.dirty) { rescoreAll(); S.dirty = false; }
  await loadScript('vendor/jspdf.umd.min.js');
  buildPrint();
  const root = $('#print');
  root.classList.add('capture');
  document.documentElement.dataset.theme = 'light';   // paper is white: dark-mode text colours came out pale on it
  try {
    return await pagesToPdf(window.jspdf.jsPDF, [...root.querySelectorAll('.pp')], { title: `${S.card.track} ${S.card.date} — picks`, progress });
  } finally {
    root.classList.remove('capture');
    applyTheme();
  }
}
function overlay(title) {
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="overlay-box" role="dialog" aria-live="polite"><b>${esc(title)}</b><div class="note ov-msg">Getting ready</div></div>`;
  document.body.appendChild(ov);
  return { el: ov, msg: (m) => { ov.querySelector('.ov-msg').textContent = m; }, html: (h) => { ov.querySelector('.overlay-box').innerHTML = h; }, close: () => ov.remove() };
}
// ---------------- desktop app (Windows .exe) ----------------
const DESK = window.__TAURI__ && window.__TAURI__.core ? window.__TAURI__.core : null;
const SITE = 'https://farmermarsh.github.io/harness-handicapper/';
async function deskSave(blob, name, folder = 'pdf') {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return DESK.invoke('save_file', { folder, name, b64: btoa(bin) });
}
const deskOpen = (path) => DESK.invoke('open_path', { path }).catch((e) => alert(String(e)));
function saveBlob(blob, name, folder = 'pdf') {
  if (DESK) return deskSave(blob, name, folder).then((path) => { S.lastSaved = path; return path; });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function downloadPdf() {
  if (!S.key || S._pdfBusy) return;
  S._pdfBusy = true;
  const ov = overlay('Building your PDF…');
  try {
    const path = await saveBlob(await makePdf(ov.msg), pdfName());
    if (DESK && path) deskOpen(path);
  }
  catch (e) { console.error(e); alert('Could not build the PDF: ' + (e.message || e) + '. You can still use Print → Save as PDF.'); }
  finally { ov.close(); S._pdfBusy = false; }
}
// v59 (Marshall, Dec 19): Export menu (header) replaces the separate Email PDF / Download PDF / Print buttons.
function closeExport() { const m = $('#exportMenu'); if (m) m.open = false; }
// plain-text picks, race by race — for pasting into a text message
function picksText() {
  const c = S.card, L = [`${c.track} — ${c.date}`, ''];
  for (const r of c.races) {
    const rk = r.ranked;
    if (!rk.length) continue;
    const h = rk[0], fin = finOf(r.number);
    L.push(`R${r.number}${r.post_time ? ` (${r.post_time})` : ''}: #${PL(h.pgm)} ${tc(h.name)} ${wpct(h)}% (ML ${h.ml})${fin.length ? ` — result ${fin.map(PL).join('-')}` : ''}`);
    L.push(`  Top 5: ${rk.slice(0, 5).map((x) => PL(x.pgm)).join('-')}`);
    const ex = r.exacta && r.exacta.legs ? `Ex ${tc(r.exacta.type)} ${r.exacta.text}` : '';
    const tri = r.trifecta && r.trifecta.legs ? `Tri ${tc(r.trifecta.type)} ${r.trifecta.text}` : '';
    if (r.call) { const q = ['ex', 'tri', 'sf'].filter((k) => r.call[k]).map((k) => `${PP_NAME[k]} ${ppText(r.call[k])}`); L.push(`  ${r.call.play ? 'Play' : 'Pass'}${q.length ? `: ${q.join(' · ')}` : ''}`); }
    if ((ex || tri) && !PICKS_ONLY) L.push(`  ${[ex, tri].filter(Boolean).join(' · ')}`);
    const gv = r.value.good.map((p) => { const x = horseOf(r, p); return `#${PL(p)} ${x.ml} (${t3pct(x)}% top 3)`; });
    if (gv.length) L.push(`  Good value under: ${gv.join(', ')}`);
  }
  return L.join('\n');
}
async function copyPicksText() {
  if (!S.key) return;
  const txt = picksText();
  try { await navigator.clipboard.writeText(txt); const ov = overlay('Picks copied'); ov.msg('Paste them into a text or email.'); setTimeout(ov.close, 1400); }
  catch {
    const ov = overlay('Copy picks');
    ov.html(`<b>Copy picks</b><p class="note">Select all and copy:</p><textarea class="copybox" rows="14">${esc(txt)}</textarea><div class="row" style="margin-top:8px"><button class="btn" id="ovDone">Done</button></div>`);
    const ta = ov.el.querySelector('textarea'); ta.focus(); ta.select();
    $('#ovDone').onclick = ov.close;
  }
}
function emailBody() {
  const H = cardHighlights();
  const L = [`${S.card.track} — ${S.card.date}`, weightsText(), ''];
  L.push(PICKS_ONLY ? 'BEST PICKS' : 'BEST BETS');
  for (const r of H.best) L.push(`  R${r.number} #${PL(r.ranked[0].pgm)} ${tc(r.ranked[0].name)} (ML ${r.ranked[0].ml}, our line ${r.ranked[0].line}) ${r.confidence}/5`);
  if (!PICKS_ONLY) {
    L.push('', 'TRIFECTAS');
    for (const r of S.card.races) if (!['N/A', 'PASS'].includes(r.trifecta.type)) L.push(`  R${r.number} ${tc(r.trifecta.type)} ${r.trifecta.text}`);
  }
  if (H.good.length) { L.push('', 'GOOD VALUE IN BOXES AND UNDER A KEY'); for (const { r, h } of H.good.slice(0, 6)) L.push(`  R${r.number} #${PL(h.pgm)} ${tc(h.name)} ${h.ml.replace('/', '-')}, ${t3pct(h)}% to finish in the top 3`); }
  const plays = H.plans.filter((x) => x.t.verdict === 'PLAY');
  if (plays.length && !PICKS_ONLY) { L.push('', 'PICK PLAYS'); for (const { b, t } of plays) L.push(`  ${b.name} R${b.races[0]}-${b.races[b.races.length - 1]}: ${ticketLine(t)} = $${t.cost.toFixed(2)}`); }
  L.push('', `Full race-by-race PDF attached (${pdfName()}).`);
  return L.join('\n');
}
async function emailPdf() {
  if (!S.key || S._pdfBusy) return;
  S._pdfBusy = true;
  const ov = overlay('Building your PDF for email…');
  const subject = `${S.card.track} ${S.card.date.replace(/^\w+, /, '')} — picks`;
  const to = (S.prefs.emailTo || '').trim();
  try {
    const blob = await makePdf(ov.msg);
    const file = new File([blob], pdfName(), { type: 'application/pdf' });
    if (DESK) {
      const path = await saveBlob(blob, pdfName());
      ov.html(`<b>PDF saved</b><p class="note">Saved to <b>${esc(path)}</b>. Your email opens with the picks typed in — attach the PDF from that folder, then send.</p><button class="btn primary" id="ovMail">Open email</button> <button class="btn" id="ovPdf">Open PDF</button> <button class="btn" id="ovFolder">Open folder</button> <button class="btn" id="ovDone">Done</button>`);
      await new Promise((resolve) => {
        $('#ovDone').onclick = resolve;
        $('#ovPdf').onclick = () => deskOpen(path);
        $('#ovFolder').onclick = () => DESK.invoke('open_folder', { folder: 'pdf' }).catch((e) => alert(String(e)));
        $('#ovMail').onclick = () => { openMailDraft(to, subject); resolve(); };
      });
    } else if (navigator.canShare && navigator.canShare({ files: [file] })) {
      ov.html(`<b>PDF ready</b><p class="note">Pick <b>Mail</b> (or Outlook / Gmail) in the share menu — the PDF goes in as an attachment.</p><button class="btn primary" id="ovShare">Share / Email</button> <button class="btn" id="ovCancel">Cancel</button>`);
      await new Promise((resolve) => {
        $('#ovCancel').onclick = resolve;
        $('#ovShare').onclick = async () => {
          try { await navigator.share({ files: [file], title: subject, text: emailBody() }); }
          catch (e) { if (e.name !== 'AbortError') { saveBlob(blob, pdfName()); openMailDraft(to, subject); } }
          resolve();
        };
      });
    } else {
      saveBlob(blob, pdfName());
      ov.html(`<b>PDF downloaded</b><p class="note">Your email is opening with the picks typed in. Attach <b>${esc(pdfName())}</b> from your Downloads folder, then send.</p><button class="btn primary" id="ovMail">Open email</button> <button class="btn" id="ovDone">Done</button>`);
      await new Promise((resolve) => {
        $('#ovDone').onclick = resolve;
        $('#ovMail').onclick = () => { openMailDraft(to, subject); resolve(); };
      });
    }
  } catch (e) {
    console.error(e);
    alert('Could not build the PDF: ' + (e.message || e));
  } finally { ov.close(); S._pdfBusy = false; }
}
function openMailDraft(to, subject) {
  let body = emailBody();
  if (body.length > 1700) body = body.slice(0, 1700) + '\n…';
  const url = `mailto:${encodeURIComponent(to).replace(/%2C/gi, ',').replace(/%40/g, '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  if (DESK) DESK.invoke('open_url', { url }).catch((e) => alert(String(e)));
  else location.href = url;
}

// ---------------- router ----------------
function render() {
  if (S.key && !S.dirty) lockPicks();
  const hash = location.hash || '#/';
  const upload = $('#upload'), view = $('#view'), nav = $('#topnav');
  const bar = $('#daybar'); if (bar) { bar.hidden = !S.key; bar.innerHTML = daybarHtml(); }
  nav.hidden = !S.key;
  for (const a of nav.querySelectorAll('a')) a.classList.remove('on');
  const picksLink = nav.querySelector('[data-nav="picks"]');
  if (picksLink) picksLink.hidden = !S.bets.length;
  const route = hash.replace(/^#\/?/, '');
  const show = (html, navKey) => {
    upload.hidden = true; view.hidden = false;
    view.innerHTML = (navKey === 'card' || navKey === 'record' ? backupBanner() : '') + html;
    if (navKey) nav.querySelector(`[data-nav="${navKey}"]`)?.classList.add('on');
    if (S._floatHeadBar) { S._floatHeadBar.classList.remove('show'); S._floatHeadBar.dataset.src = ''; }
    if (S._miniBar) { S._miniBar.classList.remove('show'); S._miniBar.dataset.src = ''; }
    setTimeout(floatHeadSync, 0);
    setTimeout(miniBarSync, 0);
  };
  if (route === 'settings') return show(renderSettings(), 'settings');
  if (route === 'record') return show(renderRecord(), 'record');
  if (route === 'tracks') return show(renderTracks(), 'tracks');
  if (!S.key) {
    upload.hidden = false; const nag = backupBanner(); view.hidden = !nag; view.innerHTML = nag;
    renderRecent(); return;
  }
  if (route === 'picks') return show(renderPicks(), 'picks');
  if (route === 'yt') return show(renderYt());
  if (route === 'trends') return show(renderTrends(), 'trends');
  if (route === 'results') return show(renderResults(), 'record');
  if (route === 'payouts') return show(renderPayouts(), 'payouts');
  const m = route.match(/^race\/(\d+)/);
  if (m) return show(renderRace(+m[1]));
  show(renderCard(), 'card');
}

function renderRecent() {
  const cards = LS.get(CARDS_KEY, {});
  const keys = Object.keys(cards).sort((a, b) => (Date.parse(cards[b].iso || 0) || 0) - (Date.parse(cards[a].iso || 0) || 0) || cards[b].savedAt - cards[a].savedAt);
  $('#recent').innerHTML = keys.length ? `<div class="note">Programs on this device</div>` +
    keys.map((k) => `<button class="btn" data-open="${esc(k)}">${esc(cards[k].track)} · ${esc(cards[k].date)}</button>`).join('') : '';
}

// ---------------- events ----------------
// v59: remember whether the card's Scratches & driver changes panel is open (toggle doesn't bubble — capture it)
document.addEventListener('toggle', (e) => {
  if (e.target.matches && e.target.matches('details.vset')) { S.prefs.vsetOpen = e.target.open; LS.set(PREF_KEY, S.prefs); }
  if (e.target.dataset && e.target.dataset.ytfold) (S._fold = S._fold || new Map()).set(e.target.dataset.ytfold, e.target.open);
  if (e.target.matches && e.target.matches('details.vd')) { const id = `${ytKeyOf(e.target)}|${e.target.dataset.vdn}`; S._vdOpen = S._vdOpen || new Set(); if (e.target.open) S._vdOpen.add(id); else S._vdOpen.delete(id); }
  if (e.target.matches && e.target.matches('details[data-trkh]') && e.target.open) { const d = e.target.querySelector('div'); if (!d.innerHTML) d.innerHTML = trackHistoryHtml(e.target.dataset.trkh); }
  if (e.target.matches && e.target.matches('details.changes')) { S.prefs.changesOpen = e.target.open; LS.set(PREF_KEY, S.prefs); }
}, true);
document.addEventListener('click', (e) => {
  const xm = e.target.closest('.exportmenu');   // v59: click anywhere else closes the Export menu
  for (const m of document.querySelectorAll('details.exportmenu[open]')) if (m !== xm || e.target.closest('.menu')) m.open = false;
  if (!e.target.closest('[data-ytmenu]') && S._ytOpen != null) { const m = $(`[data-ytmenu="${S._ytOpen}"]`); if (m) m.open = false; S._ytOpen = null; }
  if (e.target === $('#ytDlg')) { $('#ytDlg').close(); return; }
  const t = e.target.closest('[data-vd],[data-vdf],[data-ytday],[data-ytfree],[data-ytpod],[data-ytlegs],[data-ytkind],[data-ytshape],[data-ythorse],[data-yttix],[data-ytdel],[data-scr],[data-sort],[data-view],[data-act],[data-open],[data-preset],[data-pick],[data-pbudget],[data-preset-ticket],[data-cond],[data-cbudget],[data-setplays],[data-switch],[data-blend],[data-rectab],[data-recplayed],[data-themeset]');
  if (!t) return;
  const act = t.dataset.act;
  if (act === 'cdrv-add' || act === 'cdrv-del') {
    const n = +t.dataset.n; S.st.drivers = S.st.drivers || {}; const d = S.st.drivers[n] = S.st.drivers[n] || {};
    if (act === 'cdrv-add') {
      const pg = $(`[data-cdrvh="${n}"]`).value, nm = $(`[data-cdrvd="${n}"]`).value;
      if (!pg || !nm) return;
      d[pg] = nm;
    } else delete d[t.dataset.pgm];
    if (!Object.keys(d).length) delete S.st.drivers[n];
    S.prefs.changesOpen = true; LS.set(PREF_KEY, S.prefs);
    saveState(); scoreOne(raceOf(n)); lockPicks(n, true); S.bets = multiRaceBets(S.card).filter((b) => b.races.every((x) => raceOf(x))); render(); return;
  }
  if (act === 'scr-paste') {
    const found = parseScratches($('#scrPaste').value, S.card), done = [];
    for (const [n, pgms] of Object.entries(found)) {
      const r = raceOf(+n), list = new Set(S.st.scratches[n] || []);
      for (const p of pgms) if (r.horses.length - list.size > 2) { list.add(p); done.push(`R${n} #${PL(p)}`); }
      S.st.scratches[n] = [...list]; scoreOne(r); lockPicks(+n, true);
    }
    S.prefs.changesOpen = true; LS.set(PREF_KEY, S.prefs);
    S._scrMsg = done.length ? `Scratched: ${done.join(', ')}` : "Couldn't find any race/horse numbers in that.";
    saveState(); render();
    return;
  }
  if (t.dataset.vd) { t.setAttribute('aria-pressed', t.getAttribute('aria-pressed') !== 'true'); vidSave(t.closest('.vd')); return; }
  if (t.dataset.vdf) { const box = t.closest('.vd'), n = +box.dataset.vdn; ytEdit(ytKeyOf(box), (st) => { st.ytv = { ...(st.ytv || {}), [n]: { f: +t.dataset.vdf } }; }); ytRefresh(); return; }
  if (act === 'vd-open') { vidOpen(); return; }
  if (act === 'vd-notes') { vidOpen(null, null, true); return; }
  if (act === 'vt-copy') { navigator.clipboard.writeText($('#vidTitle').value.trim()).then(() => { t.textContent = 'Copied'; setTimeout(() => { t.textContent = 'Copy title'; }, 1500); }).catch(() => $('#vidTitle').select()); return; }
  if (act === 'vt-thumb') { vidThumb(); return; }
  if (act === 'vd-kit') { const d = $('.vset'); if (d && !d.open) d.open = true; t.disabled = true; vidKitSave().catch((e) => { const el = $('#vidPrev'); if (el) el.innerHTML = `<p class="note no">The kit couldn't be made. ${esc(e.message)}</p>`; }).finally(() => { t.disabled = false; }); return; }
  if (act === 'vset-go') { S.prefs.vsetOpen = true; LS.set(PREF_KEY, S.prefs); render(); const el = $('.vset'); if (el) el.scrollIntoView({ block: 'start' }); return; }
  if (act === 'vt-shorts') { vidShortsSave(); return; }
  if (act === 'pp-yt') { const n = +t.dataset.n, q = raceOf(n), m = q && quickBet(q, YT_OF[t.dataset.k], ytOrder(q), ytName(q), stUnit(S.st)); if (m && !ytList(S.st, n).some((x) => sameBet(x, m))) { ytAdd(q, m); render(); } return; }
  if (act === 'vt-picks') { vidPicksSave(t.dataset.k); return; }
  if (act === 'obs-set') { obsSet(t); return; }
  if (act === 'obs-off') { LS.del(OBS_KEY); render(); return; }
  if (act === 'ch-del') { LS.del(chapKey()); LS.del(cutKey()); render(); return; }
  if (act === 'ch-shift') { const by = Math.round(+$('#chapBy').value || 0), c = LS.get(chapKey(), null); if (c && by) { LS.set(chapKey(), { ...c, text: chapText(chapList().map(([s, n], i) => [i ? s + by : 0, n]).filter((x, i) => !i || x[0] > 0)) }); const q = LS.get(cutKey(), null); if (q) LS.set(cutKey(), { ...q, cuts: q.cuts.map((y) => ({ ...y, start: y.start ? Math.max(0, y.start + by) : 0, end: y.end + by })).filter((y) => y.end - y.start >= 8) }); render(); } return; }
  if (act === 'vn-add') { newsEdit((xs) => [...xs, {}]); render(); const l = [...document.querySelectorAll('[data-vnk="h"]')].pop(); if (l) l.focus(); return; }
  if (act === 'vn-del' || act === 'vn-up') { const i = +t.closest('[data-vn]').dataset.vn; newsEdit((xs) => { if (act === 'vn-del') xs.splice(i, 1); else xs.splice(i - 1, 0, ...xs.splice(i, 1)); return xs; }); render(); return; }
  if (act === 'vd-desc') { const txt = vidDescription(); navigator.clipboard.writeText(txt).then(() => { t.textContent = 'Copied'; setTimeout(() => { t.textContent = 'Copy description'; }, 1500); }, () => prompt('Copy this:', txt)); return; }
  if (act === 'vd-show') { const box = t.closest('.vd'); vidOpen(ytKeyOf(box), +box.dataset.vdn); return; }
  if (act === 'vd-reset') { const box = t.closest('.vd'), n = +box.dataset.vdn; ytEdit(ytKeyOf(box), (st) => { if (st.ytv) delete st.ytv[n]; }); ytRefresh(); return; }
  if (act === 'open-data') { e.preventDefault(); DESK && DESK.invoke('open_folder', { folder: '' }).catch((x) => alert(String(x))); return; }
  if (t.dataset.ytday != null) { if (location.hash === '#/yt') render(); else location.hash = '#/yt'; return; }
  if (t.dataset.ytkind || t.dataset.ytshape || t.dataset.ythorse) { ytDraftClick(t); return; }
  if (t.dataset.yttix) { ytTicketToggle(t.dataset.yttix); return; }
  if (t.dataset.ytfree) { (S._ytFree = S._ytFree || new Set()).add(t.dataset.ytfree); ytRefresh(); return; }
  if (t.dataset.ytpod) { ytEdit(ytKeyOf(t), (st) => { st.ytPod = t.dataset.ytpod; }); ytRefresh(); return; }
  if (t.dataset.ytlegs) { const s = S._ytLegs = S._ytLegs || new Set(), k = t.dataset.ytlegs; if (!s.delete(k)) s.add(k); ytRefresh(); return; }
  if (t.dataset.ytdel) {
    const inp = t.closest('.ytb').querySelector('.ytb-n'); if (inp && inp.value.trim() && !confirm('Remove this bet and its note?')) return;
    ytChange(t, t.dataset.ytdel, t.dataset.ytn, () => null); ytRefresh(); return;
  }
  if (t.dataset.switch) {
    if (t.dataset.gohash) switchTo(t.dataset.switch, t.dataset.gohash);
    else if (t.dataset.switch !== S.key || /^#\/yt/.test(location.hash)) switchTo(t.dataset.switch);
    return;
  }
  if (t.dataset.setplays) {
    const [name, v] = t.dataset.setplays.split('|'); const books = LS.get(TRACKS_KEY, {}); books[name] = { ...(books[name] || { cards: {} }), plays: v }; LS.set(TRACKS_KEY, books);
    if (S.key) rescoreAll(); render(); return;
  }
  if (t.dataset.rectab) { S.prefs.recTab = t.dataset.rectab; LS.set(PREF_KEY, S.prefs); render(); return; }
  if (t.dataset.recplayed !== undefined) { S.prefs.recPlayed = t.dataset.recplayed === '1'; LS.set(PREF_KEY, S.prefs); render(); return; }
  if (act === 'hexp') { S.prefs.expand = S.prefs.expand === true ? false : true; S.hOpen = {}; LS.set(PREF_KEY, S.prefs); render(); return; }
  if (act === 'plan-played') {
    const P = cardHighlights().plan; S.st.played = S.st.played || {}; let k = 0;
    for (const x of P.inn) { if (!x.pl) continue; const p = S.st.played[x.rn] = S.st.played[x.rn] || {}; if (x.pl === 'ls') p.ls = [...new Set([...(p.ls || []), x.lskey])]; else p[x.pl] = true; k++; }
    saveState(); S.prefs.slipOpen = true; render(); const m = $('#planMsg'); if (m) m.textContent = `Marked ${k} bets as played.`; return;
  }
  if (act === 'live-clear') { const n = +t.dataset.n; if (S.st.live) delete S.st.live[n]; if (S.st.liveOpen) delete S.st.liveOpen[n]; saveState(); rescoreAll(); render(); return; }
  if (t.dataset.blend !== undefined) { S.prefs.mlBlend = +t.dataset.blend; LS.set(PREF_KEY, S.prefs); if (S.key) rescoreAll(); render(); return; }
  if (t.dataset.themeset !== undefined) { S.prefs.theme = t.dataset.themeset; LS.set(PREF_KEY, S.prefs); applyTheme(); render(); return; }
  if (act === 'toggle-base') { S.prefs.baseAuto = t.checked; LS.set(PREF_KEY, S.prefs); if (S.key) rescoreAll(); render(); return; }
  if (act === 'toggle-season') { S.prefs.season = t.checked; LS.set(PREF_KEY, S.prefs); if (S.key) rescoreAll(); render(); return; }
  if (act === 'toggle-livedrift') { S.prefs.liveDrift = t.checked; LS.set(PREF_KEY, S.prefs); if (S.key) rescoreAll(); render(); return; }
  if (act === 'adv') { S.advOpen = !t.closest('details').open; return; }
  if (t.dataset.cbudget) { S.prefs.cardBudget = +t.dataset.cbudget; LS.set(PREF_KEY, S.prefs); render(); return; }
  if (t.dataset.cond) {
    S.st.cond = t.dataset.cond; saveState(); rescoreAll(); lockPicks(null, true); render(); return;
  }
  if (t.dataset.scr) {
    const n = t.dataset.scrn ? +t.dataset.scrn : curRace();
    if (t.dataset.scrn) { S.prefs.changesOpen = true; LS.set(PREF_KEY, S.prefs); }
    const pgm = +t.dataset.scr;
    const list = new Set(S.st.scratches[n] || []);
    if (list.has(pgm)) list.delete(pgm); else list.add(pgm);
    const r = raceOf(n);
    if (r.horses.length - list.size < 2) { alert('A race needs at least two starters.'); return; }
    S.st.scratches[n] = [...list];
    scoreOne(r);
    if ((S.st.results[n] || []).some(Boolean)) S.st.snaps[n] = snapshot(r); else lockPicks(n, true);
    saveState(); render();
  } else if (t.dataset.sort) { S.prefs.sort = t.dataset.sort; LS.set(PREF_KEY, S.prefs); render(); }
  else if (t.dataset.view) { S.prefs.view = t.dataset.view; LS.set(PREF_KEY, S.prefs); render(); }
  else if (t.dataset.pbudget) { S.prefs.pickBudget = +t.dataset.pbudget; LS.set(PREF_KEY, S.prefs); render(); }
  else if (t.dataset.pick) {
    const [id, ns, ps] = t.dataset.pick.split('|');
    const b = S.bets.find((x) => x.id === id);
    const tk = pickPlan(b).t;
    const leg = tk.legs.find((l) => l.n === +ns);
    let sel = [...leg.sel];
    const p = +ps;
    if (sel.includes(p)) { if (sel.length === 1) return; sel = sel.filter((x) => x !== p); } else sel.push(p);
    const st = S.st.picks[id] = S.st.picks[id] || {};
    st.legs = st.legs || {};
    st.legs[ns] = sel;
    lockTix(null, true, id); saveState(); render();
  } else if (t.dataset.presetTicket) {
    const st = S.st.picks[t.dataset.presetTicket];
    if (st) delete st.legs;
    lockTix(null, true, t.dataset.presetTicket); saveState(); render();
  } else if (t.dataset.open) {
    switchTo(t.dataset.open, '#/');
  } else if (act === 'new') {
    const f = $('[data-act="addfiles"]'); if (f) { f.value = ''; f.click(); } else { $('#file').value = ''; $('#file').click(); }
  } else if (act === 'reset-weights') {
    for (const k of ['mlBlend', 'baseAuto', 'season', 'liveDrift']) delete S.prefs[k]; LS.set(PREF_KEY, S.prefs);
    applyMult({ ...DEFAULT_MULT });
  } else if (t.dataset.preset) {
    applyMult({ ...DEFAULT_MULT, ...PRESETS[t.dataset.preset].mult });
  } else if (act === 'wt-unlock') {
    S.wtOpen = true; render();
  } else if (act === 'wt-lock') {
    S.wtOpen = false; render();
  } else if (act === 'pdf') {
    closeExport(); downloadPdf();
  } else if (act === 'copytext') {
    closeExport(); copyPicksText();
  } else if (act === 'email') {
    closeExport(); emailPdf();
  } else if (act === 'save-email') {
    S.prefs.emailTo = ($('#emailTo').value || '').trim(); LS.set(PREF_KEY, S.prefs);
    $('#emailSaved').textContent = S.prefs.emailTo ? 'Saved.' : 'Cleared.';
  } else if (act === 'print') {
    closeExport(); buildPrint(); document.documentElement.dataset.theme = 'light';
    addEventListener('afterprint', applyTheme, { once: true }); window.print();
  } else if (act === 'parse-results') {
    const text = $('#pasteBox').value;
    // v60: an OffTrackBetting.com results page (select all → copy) brings the payouts along with the order
    const otb = parseOtb(text);
    let found = {}, skipped = [];
    if (otb) {
      // v63: races with no payout attached (not run yet) never come through — see parseOtb
      skipped = otb.skipped.filter((n) => raceOf(n));
      for (const [n, x] of Object.entries(otb.races)) {
        const r = raceOf(+n); if (!r) continue;
        const pg = new Set(r.horses.map((h) => h.pgm)), order = x.fin.filter((p) => pg.has(p)).slice(0, 4);
        if (order.length >= 2) found[+n] = { order, how: `OTB results + ${x.ex.length} payout${x.ex.length === 1 ? '' : 's'}`, pay: x, names: x.names, track: x.track, date: x.date, dropped: x.fin.filter((p) => !pg.has(p)) };
        else skipped.push(+n);
      }
    }
    // only fall back to the loose text reader when this wasn't an OTB page at all — on a part-run OTB card the
    // entries of an un-run race read as 1-2-3-4, which is exactly what we just filtered out.
    if (!otb && !Object.keys(found).length) found = parseResults(text, S.card);
    S.pasted = { text, found, skipped: [...new Set(skipped)].sort((a, b) => a - b) };
    render();
  } else if (act === 'apply-results') {
    const boxes = [...document.querySelectorAll('[data-pr]')];
    let nApplied = 0;
    if (S.pasted) quietMismatch(S.pasted);
    for (const b of boxes) if (b.checked) {
      const n = +b.dataset.pr;
      const f = S.pasted.found[n];
      if (f.pay) { S.st.payouts = S.st.payouts || {}; S.st.payouts[n] = f.pay; }
      applyResult(n, f.order);
      nApplied++;
    }
    saveState(); S.pasted = null; location.hash = '#/record'; render();
    if (S.card) rescoreAll();
    schedulePool(300);
    if (nApplied) setTimeout(() => alert(`Applied results for ${nApplied} race${nApplied > 1 ? 's' : ''}.`), 50);
  } else if (act === 'yt-open') { openYt();
  } else if (act === 'yt-jump') { const el = $(`.ytt[data-ytkey="${CSS.escape(ytKeyOf(t))}"] #yp-${t.dataset.n}`); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  } else if (act === 'prog-open') { (async () => { const k = t.dataset.key; if (!hasCard(k) && !(await progOpen(k))) { setStatus("That program couldn't be opened."); return; } openCard(k, peekCard(k)); location.hash = '#/'; render(); })();
  } else if (act === 'yt-typed') { typedAdd();
  } else if (act === 'yt-add') { ytAddDraft();
  } else if (act === 'yt-cancel') { S._ytd = null; ytPanelDraw();
  } else if (act === 'yt-close') { $('#ytDlg').close();
  } else if (act === 'yt-save') { ytSave(); } else if (act === 'yt-files') { ytExport().then(ytRefresh);
  } else if (act === 'chgdate') {
    S._chgDate = true; render(); const el = $('[data-chgdate]'); if (el) el.focus();
  } else if (act === 'savedate') {
    const el = $('[data-chgdate]'), ms = el ? Date.parse(el.value) : NaN;
    if (!ms || Math.abs(ms - Date.now()) > 400 * 864e5) return;
    const date = dateLabel(ms), to = `${S.key.split('|')[0]}|${date}`;
    S._chgDate = false;
    if (to !== S.key && (getCard(to) || LS.get(stateKey(to), null))) { alert(`You already have a ${S.card.track} card saved for ${date}.`); render(); return; }
    switchTo(moveCard(S.key, date, 'you'), location.hash);
  } else if (act === 'warn-ok') {
    if (S.pasted) { quietMismatch(S.pasted); saveState(); render(); }
  } else if (act === 'cmp-clear') {
    S.cmp = null; render();
  } else if (act === 'clear-race') {
    const n = +t.dataset.n;
    if (confirm(`Clear the result for race ${n}? The finish and any imported payouts go; what you played stays ticked.`)) {
      clearRace(n); saveState(); if (S.card) rescoreAll(); schedulePool(300); render();
    }
  } else if (act === 'clear-card') {
    const nres = (S.card ? S.card.races : []).filter((r) => (S.st.results[r.number] || []).some(Boolean)).length;
    if (confirm(`Clear all ${nres} result${nres === 1 ? '' : 's'} on this card? Finishes and imported payouts go; what you played stays ticked. This can't be undone.`)) {
      clearCard(); saveState(); if (S.card) rescoreAll(); schedulePool(300); render();
    }
  } else if (act === 'export') {
    fullExport();
  } else if (act === 'bk-later') {
    S.prefs.bkSnooze = Date.now() + 20 * 36e5; LS.set(PREF_KEY, S.prefs); render();
  }
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'file' || t.dataset.act === 'addfiles') return loadFiles(t.files);
  if (t.dataset.yt) { const [n, k] = t.dataset.yt.split('|'); ytMark(+n, k, t.checked); return; }
  if (t.dataset.ytsize) { ytChange(t, t.dataset.ytsize, t.dataset.ytn, ytSetSize(+t.value)); if (t.closest('[data-ytmenu]')) ytRedraw(+t.dataset.ytn); else ytRefresh(); return; }
  if (t.dataset.ytdsize != null) { if (S._ytd) S._ytd.base = +t.value; ytPanelDraw(); return; }
  if (t.dataset.ytnote) return;
  if (t.dataset.vnk) { const i = +t.closest('[data-vn]').dataset.vn, k = t.dataset.vnk; if (k === 'pts' && newsAll()[i].id) jotMove(newsAll()[i].id, newsAll()[i].pts || '', t.value); newsEdit((xs) => { xs[i] = { ...xs[i], [k]: k === 'url' ? newsUrl(t.value.trim()) : t.value.trim() }; return xs; }); if (k === 'url') { t.value = newsAll()[i].url; t.closest('.vn').querySelector('[data-vnk="src"]').placeholder = newsSrc(t.value) || 'Source'; } return; }
  if (t.dataset.vrecap != null) { S.prefs.vidRecap = t.checked; LS.set(PREF_KEY, S.prefs); return; }
  if (t.dataset.vtitle != null) { const v = t.value.trim(); LS.del(titleKey()); if (v && v !== vidTitle()) LS.set(titleKey(), v); t.value = vidTitle(); return; }
  if (t.dataset.obs) { LS.set(OBS_KEY, { ...obsCfg(), [t.dataset.obs]: t.value }); return; }
  if (t.dataset.rvlook != null) { S.prefs.rvLook = t.value; LS.set(PREF_KEY, S.prefs); return; }
  if (t.dataset.chap != null) { LS.set(chapKey(), { ...LS.get(chapKey(), {}), text: t.value.trim() }); render(); return; }
  if (t.dataset.vnpaste != null) { const v = t.value.trim(); t.value = ''; if (v && !newsPaste(v)) $('#vnMsg').textContent = "That doesn't look like a news card. It needs a line that starts with Headline:"; return; }
  if (t.dataset.ytlinks != null) { S.prefs.ytLinks = t.value.trim(); LS.set(PREF_KEY, S.prefs); return; }
  if (t.dataset.vdown != null) { vidSave(t.closest('.vd')); return; }
  if (t.dataset.vpace != null) { const p = [...document.querySelectorAll('[data-vpace]')].map((x) => Math.round(+x.value)); if (p[0] >= 5 && p[1] >= p[0]) { S.prefs.vidPace = p; LS.set(PREF_KEY, S.prefs); } else setStatus('The second number has to be the bigger one'); return; }
  if (t.dataset.ytchan != null) { S.prefs.ytChan = t.value.trim().slice(0, 40); LS.set(PREF_KEY, S.prefs); return; }
  if (t.dataset.ytpost != null) {
    const n = +t.dataset.ytpost, raw = t.value.trim(), v = raw ? readTime(raw) : ''; if (v == null) { t.setAttribute('aria-invalid', 'true'); setStatus('Type a time like 4:05'); return; }
    ytEdit(ytKeyOf(t), (st) => { st.posts = st.posts || {}; if (v) st.posts[n] = v; else delete st.posts[n]; }); if (ytKeyOf(t) === S.key) rescoreAll(); ytRefresh(); return;
  }
  if (t.dataset.ytbank != null) { const v = Math.round(+t.value); if (v >= 1) { S.prefs.ytBank = v; LS.set(PREF_KEY, S.prefs); } ytRefresh(); return; }
  if (t.dataset.ytytrack != null) { S._tyKey = t.value; const o = $('#tyOut'); if (o) o.innerHTML = typedPreview(); return; }
  if (t.dataset.ytdate != null) { openYt(t.value); return; }
  if (t.dataset.other !== undefined && t.value) return switchTo(t.value, '#/');
  if (t.dataset.plays) {
    const books = LS.get(TRACKS_KEY, {}); books[t.dataset.plays] = { ...(books[t.dataset.plays] || { cards: {} }), plays: t.value }; LS.set(TRACKS_KEY, books);
    if (S.key) rescoreAll(); render(); return;
  }
  if (t.dataset.cmp) {
    const pgm = +t.dataset.cmp, rn = +t.dataset.cmprace;
    if (!S.cmp || S.cmp.race !== rn) S.cmp = { race: rn, pgms: [] };
    const set = S.cmp.pgms.filter((x) => x !== pgm);
    // three at a time is the limit — a fourth drops the one ticked longest ago
    if (t.checked) { set.push(pgm); while (set.length > 3) set.shift(); }
    S.cmp.pgms = set;
    if (!set.length) S.cmp = null;
    render();
    return;
  }
  if (t.dataset.res) {
    const n = +t.dataset.res;
    const arr = [...(S.st.results[n] || [null, null, null, null])];
    arr[+t.dataset.pos] = t.value ? +t.value : null;
    S.st.results[n] = arr;
    if (arr.some(Boolean)) { gradePick(n); syncGradedRace(n); } else ungradePick(n);
    saveState(); render(); schedulePool(); scheduleCardRescore();
  }
  if (t.dataset.played) {
    const n = +t.dataset.n; S.st.played = S.st.played || {}; const p = S.st.played[n] = S.st.played[n] || {};
    if (t.dataset.played === 'ls') { const set = new Set(p.ls || []); if (t.checked) set.add(t.dataset.key); else set.delete(t.dataset.key); p.ls = [...set]; }
    else p[t.dataset.played] = t.checked;
    saveState(); return;
  }
  if (t.dataset.drv) {
    const n = +t.dataset.drv; S.st.drivers = S.st.drivers || {}; const d = S.st.drivers[n] = S.st.drivers[n] || {};
    if (t.value) d[t.dataset.pgm] = t.value; else delete d[t.dataset.pgm];
    if (!Object.keys(d).length) delete S.st.drivers[n];
    saveState(); scoreOne(raceOf(n)); S.dirty = true; render(); return;
  }
  if (t.dataset.live) {
    const n = +t.dataset.live, v = parseOdds(t.value);
    S.st.live = S.st.live || {}; const lv = S.st.live[n] = S.st.live[n] || {};
    if (v == null) delete lv[t.dataset.pgm]; else lv[t.dataset.pgm] = v;
    if (!Object.keys(lv).length) delete S.st.live[n];
    // v22 (#52): remember the FIRST live-odds reading per horse (powers the opt-in drift pro/con) — set once
    // and left alone on later edits; cleared together with the current value so a new run starts a fresh baseline.
    S.st.liveOpen = S.st.liveOpen || {}; const lo = S.st.liveOpen[n] = S.st.liveOpen[n] || {};
    if (v == null) delete lo[t.dataset.pgm]; else if (lo[t.dataset.pgm] == null) lo[t.dataset.pgm] = v;
    if (!Object.keys(lo).length) delete S.st.liveOpen[n];
    saveState();
    const r = raceOf(n); scoreOne(r); S.dirty = true;
    if ($('#raceTop')) { $('#raceTop').innerHTML = raceTopHtml(r); $('#raceBody').innerHTML = raceBodyHtml(r); }
    t.value = v == null ? '' : oddsStr(v);
    return;
  }
  if (t.dataset.pbase) {
    const st = S.st.picks[t.dataset.pbase] = S.st.picks[t.dataset.pbase] || {};
    st.base = +t.value; lockTix(null, true, t.dataset.pbase); saveState(); render();
  }
  if (t.dataset.tplayed) {
    const id = t.dataset.tplayed, st = S.st.picks[id] = S.st.picks[id] || {};
    st.played = t.checked; saveState(); if ((location.hash || '') === '#/picks') render(); return;
  }
  if (t.dataset.act === 'yt-load' && t.files[0]) {
    let data = null; try { data = JSON.parse(await t.files[0].text()); } catch { /* not a bets file */ }
    S._ytMsg = ytLoad(data); render(); return;
  }
  if (t.dataset.act === 'import' && t.files[0]) {
    try {
      const data = JSON.parse(await t.files[0].text());
      if (data.kind === 'marked-bets') { alert(ytLoad(data)); render(); return; }
      const sum = { races: 0, cards: 0, bets: 0, picks: 0, pays: 0, progs: 0, clash: [] }, have = await rawAll();
      for (const [k, v] of Object.entries(data.cards || {})) {
        if (v.prog) { const z = unb64(v.prog); if (!PROGS.has(k)) { idbWrite(PROG_PREFIX + k, z); PROGS.add(k); sum.progs++; } const due = v.state && ytCount(v.state) && Object.keys(v.state.locks || {}).some((n) => !((v.state.results || {})[n] || []).some(Boolean)); if (!hasCard(k) && (due || daysOld(k) <= (S.prefs.keepDays ?? 3) + 1)) await progOpen(k, z); }
        if (!v.state) continue;
        const cur = LS.get(stateKey(k), null), got = addSaved(cur, v.state || {}); LS.set(stateKey(k), got.st); if (v.raw && !have.has(k)) idbWrite(RAW_PREFIX + k, v.raw);
        const more = newIn(cur, got.st); for (const f of ['bets', 'picks', 'pays']) sum[f] += more[f];
        sum.races += got.added; if (got.added && !cur) sum.cards++; for (const x of got.clash) sum.clash.push(`${k.split('|')[0]}, ${k.split('|')[1]}, race ${x}`);
      }
      if (data.tracks) { const cur = LS.get(TRACKS_KEY, {}); for (const [k, v] of Object.entries(data.tracks)) cur[k] = { ...v, ...(cur[k] || {}), cards: { ...(v.cards || {}), ...((cur[k] || {}).cards || {}) } }; LS.set(TRACKS_KEY, cur); }
      repairDates(); repairSizes();
      if (S.key) { S.st = { ...S.st, ...LS.get(stateKey(S.key), {}) }; rescoreAll(); }
      else { const cs = LS.get(CARDS_KEY, {}), k = Object.keys(cs).sort((a, b) => cardMs(cs[b]) - cardMs(cs[a]) || cs[a].savedAt - cs[b].savedAt)[0]; if (k && hasCard(k)) openCard(k, peekCard(k)); }
      render(); schedulePool(300);
      const ct = (k, w) => `${k.toLocaleString('en-US')} ${w}${k === 1 ? '' : 's'}`, got = [sum.races ? `${ct(sum.races, 'graded race')}${sum.cards ? `, including ${ct(sum.cards, 'card')} this computer didn't have` : ''}` : '', sum.bets ? `${ct(sum.bets, 'marked bet')}` : '', sum.picks ? `saved picks for ${ct(sum.picks, 'race')} not graded yet` : '', sum.pays ? `payouts for ${ct(sum.pays, 'race')}` : '', sum.progs ? ct(sum.progs, 'program') : ''].filter(Boolean);
      alert(`${got.length > 1 ? `Added:\n${got.map((x) => `- ${x}`).join('\n')}` : got.length ? `Added ${got[0]}.` : 'Nothing new in that file. Everything in it was already here.'}${sum.clash.length ? `\n\nDifferent finish in the file. This computer's was kept:\n${sum.clash.slice(0, 12).join('\n')}` : ''}`);
    } catch { alert("That file isn't a Harness Handicapper record."); }
  }
});

document.addEventListener('toggle', (e) => {
  const t = e.target;
  if (t.matches && t.matches('[data-unpaid]')) S._unpaid = t.open;
  if (t.matches && t.matches('details.horse')) S.hOpen[t.dataset.h] = t.open;
  if (t.matches && t.matches('details.slip')) { S.prefs.slipOpen = t.open; LS.set(PREF_KEY, S.prefs); }
}, true);

document.addEventListener('paste', (e) => { const t = e.target; if (t && t.dataset && t.dataset.vnpaste != null) setTimeout(() => t.dispatchEvent(new Event('change', { bubbles: true })), 0); });
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.fill != null) { if (t.value.trim().length > 200 || /\n[\s\S]*\n/.test(t.value.trim())) fillFrom(t.value); return; }
  if (t.dataset.ytty != null) { S._ty = t.value; const o = $('#tyOut'); if (o) o.innerHTML = typedPreview(); return; }
  if (t.dataset.notes) { S.st.notes[t.dataset.notes] = t.value; saveState(); }
  if (t.dataset.ytnote) { ytChange(t, t.dataset.ytnote, t.dataset.ytn, (m) => { m.note = t.value; return m; }); return; }
  if (t.dataset.m || t.dataset.g) {
    if (t.dataset.m) S.mult[t.dataset.m] = +t.value; else setGroup(t.dataset.g, +t.value);
    saveMult(); syncTune();
    clearTimeout(S._wt);
    S._wt = setTimeout(() => {
      if (!S.key) return;
      const r = curRace() && raceOf(curRace());
      if (r) { scoreOne(r); $('#raceTop').innerHTML = raceTopHtml(r); $('#raceBody').innerHTML = raceBodyHtml(r); }
      // full re-rank in the background for the "how many picks change" line
      clearTimeout(S._wt2);
      S._wt2 = setTimeout(() => { rescoreAll(); S.dirty = false; const d = $('#tuneDiff'); if (d) d.innerHTML = diffText(); }, 250);
    }, 120);
  }
});

const drop = $('#drop');
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => loadFiles(e.dataTransfer.files));
// drop PDFs anywhere once a card is open
document.addEventListener('dragover', (e) => { if (S.key && [...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
document.addEventListener('drop', (e) => { if (S.key && e.dataTransfer?.files?.length && !e.target.closest('#drop')) { e.preventDefault(); loadFiles(e.dataTransfer.files); } });

window.addEventListener('beforeprint', () => { if (S.key) buildPrint(); });
window.addEventListener('hashchange', () => { S._ytMsg = ''; S.wtOpen = false; const d = $('#horseDlg'); if (d && d.open) d.close(); if (S.dirty && S.key) { rescoreAll(); S.dirty = false; } render(); window.scrollTo(0, 0); });

function saveMult() {
  LS.set(MULT_KEY, Object.fromEntries(Object.entries(S.mult).filter(([, v]) => v !== 1)));
}
function applyMult(m) {
  S.mult = { ...DEFAULT_MULT, ...m }; saveMult();
  if (S.key) { rescoreAll(); S.dirty = false; }
  render();
}

// v120 (Marshall, Dec 30): a button that hits an error says so, instead of looking dead. And the page says when a newer
// version is out, so both of his computers stay on the same one
function noteBar(id, html) {
  if (recording()) return; let b = document.getElementById(id);
  if (!b) { b = document.createElement('div'); b.id = id; b.className = 'notebar'; b.setAttribute('role', 'status'); document.body.appendChild(b); }
  b.innerHTML = `<span>${html}</span><button type="button" class="btn small" data-nbx>Close</button>`; b.querySelector('[data-nbx]').onclick = () => b.remove();
}
const oops = (e) => { if (!e || !e.message || /ResizeObserver|Script error|Failed to fetch|NetworkError|Load failed/i.test(e.message)) return; noteBar('oops', `<b>Something went wrong.</b> Send this to Claude: ${esc(`${e.name || 'Error'}: ${e.message}`)} (Version ${APP_VER || '?'}, ${esc(location.hash || '#/')}${e.stack ? `, ${esc((String(e.stack).match(/js\/\w+\.js[^:]*:\d+/) || [''])[0].replace(/\?v=\d+/, ''))}` : ''})`); };
window.addEventListener('error', (e) => oops(e.error || { name: 'Error', message: e.message }));
window.addEventListener('unhandledrejection', (e) => { if (e.reason instanceof Error && e.reason.name !== 'AbortError') oops(e.reason); });
async function newerCheck() {
  if (DESK || !APP_VER || document.hidden) return;
  try { const m = (await (await fetch(location.pathname, { cache: 'no-store' })).text()).match(/id="ver">Version (\d+)/); if (m && +m[1] > APP_VER) { noteBar('newer', `<b>Version ${m[1]} is ready.</b> This page is on Version ${APP_VER}. Your data stays put. <button type="button" class="btn small primary" id="newerGo">Update now</button>`); const g = $('#newerGo'); if (g) g.onclick = () => location.reload(); } } catch { /* offline: try again later */ }
}
setTimeout(newerCheck, 4000); setInterval(newerCheck, 10 * 60000); document.addEventListener('visibilitychange', newerCheck);

// reopen the most recent card on this device
(async function init() {
  await storageInit();
  if (DESK) {
    document.body.classList.add('desk');
    DESK.invoke('data_dir').then((d) => { const v = $('#ver'); if (v) v.insertAdjacentHTML('afterend', ` · Desktop app · data: <a href="#" data-act="open-data">${esc(d)}</a>`); }).catch(() => {});
  }
  S.mult = { ...DEFAULT_MULT, ...LS.get(MULT_KEY, {}) };
  S.prefs = { ...S.prefs, ...LS.get(PREF_KEY, {}) };
  if (!(S.prefs.blendV >= 101)) { if ([35, 50].includes(S.prefs.mlBlend)) delete S.prefs.mlBlend; else if (S.prefs.mlBlend === 20) S.prefs.mlBlend = 25; S.prefs.blendV = 101; LS.set(PREF_KEY, S.prefs); }   // v101: Normal is now 50%
  applyTheme();
  if (new URLSearchParams(location.search).has('w')) try { history.replaceState(null, '', location.pathname + location.hash); } catch { /* old share link: open on normal weights */ }
  repairDates();
  repairSizes();
  await progInit();
  pruneCards();
  const cards = LS.get(CARDS_KEY, {});
  const keys = Object.keys(cards).sort((a, b) => cards[b].savedAt - cards[a].savedAt);
  const last = LS.get('hh:open', null);
  const pick = last && cards[last] ? last : keys[0];
  if (pick && hasCard(pick)) openCard(pick, peekCard(pick));
  render();
  // catch up if results were entered since the last fit (or on another version); also always refreshes
  // the shared pool (v22: post-index + cross-night Trends) even for a fresh card with 0 local results yet
  schedulePool(1500);
})();
