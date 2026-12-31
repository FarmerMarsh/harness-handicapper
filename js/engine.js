// Scoring engine — port of engine.py. Points formula + simulation + plays + pros/cons.
import { fmtTime, pgmLabel, betNum } from './parse.js?v=124';
const PL = (p) => (Number.isFinite(+p) ? pgmLabel(+p) : p);   // v61: coupled entries (101 → "1A") in any text we build

// seconds slower than a mile track; quarters get 1/4 of this
const TRACK_OFFSET = { 1: 0.0, 0.875: 0.4, 0.625: 1.0, 0.5: 2.0 };

// Points → win chance: p ∝ exp(score / TEMP).
// v55 (Marshall, Dec 19 — 543-race weights review): 35 → 17. At 35 the lines were badly under-confident: top
// picks we called 20–30% won 31%, 30–40% won 42%, 40–50% won 57%. 17 (with ML_SHARP 2.0 below) is the best
// fit on those races and calibrates the blended line (called 40–50% → won 45%, 60–70% → won 62%).
export const TEMP = 17;
let CUR_TEMP = TEMP;   // learning can widen or tighten the lines (temp × 0.7–1.4)

// v55 (Marshall, Dec 19): every weight re-set from a conditional-logit fit on 543 graded races (62 cards),
// cross-checked on held-out nights (top pick 29.7% → ~32.4% on unseen nights; 34% in-sample) and bootstrapped
// for stability — see the project doc weights-review-dec19.md. Biggest moves: post 7 → 18 (stable 17–22 across
// resamples), form 14 → 4 and beaten 10 → 3 (double-counting speed), trainer/driver/fresh/trend up.
// v83 (Marshall, Dec 28, 840 graded races): five small moves — form 4 → 2, beaten 3 → 1, fresh 5 → 2,
// sizefit 1 → 0.5, post 18 → 20. Each helped on its own in 95%+ of card-level resamples and in both halves of
// the record; together −0.0060 NLL a race. A forward test (moves chosen on data to Dec 22, scored on the 116 races
// after it) also improved. Refitting the whole table still does not beat it on unseen cards. Full write-up in the
// project doc weights-review-dec28.md.
export const DEFAULT_WEIGHTS = {
  speed: 30,      // one speed number (v11): avg speed rating 55% + avg adjusted mile 25% + best rating 20%, clean last 4
  close: 8,       // avg adjusted last quarter (v55: 12 → 8)
  early: 4,       // v17: how often he leaves (1st–3rd at the ¼), fitted to tonight's post and the leavers inside him, + ¼ position/time (v55: 8 → 4)
  form: 2,        // (v83: 4 → 2) avg finish last 3 starts (v17: 16 → 12; v27: 12 → 14; v55: 14 → 4 — adds almost nothing once speed is in)
  class: 8,       // class ratings faced + circuit tier + same-track purse move
  year: 7,        // current-year win / top-3 % (v55: 8 → 7)
  driver: 9,      // driver UDR (v55: 7 → 9)
  // v48 (Marshall, Dec 14): 3 → 6 — the Dec 14 backtest review found trainer has the 2nd-highest point-biserial
  // correlation with actual wins of any factor (0.148, behind only speed at 0.200), well above driver/post/odds
  // (0.136/0.129/0.112) despite being weighted far below them. The horses the model underrated as "bad value"
  // scored higher-than-field specifically on trainer/driver/post — the comparatively underweighted factors.
  trainer: 10,    // trainer win % (v55: 6 → 10)
  post: 20,       // (v83: 18 → 20) the track's real post-position win index (front page / program post rating) (v55: 7 → 18)
  late: 0,        // v31 (Marshall): dropped from scoring — not a reliable way to judge closers; closing 1/4 time
                  // (the 'close' weight above) is. The ¾→Fin stat, its Gains/Fades late pro/con lines, and tonight's
                  // pace-lean tilt logic are untouched — purely informational trip context now, no score weight.
  trend: 8,       // (v17: 10 → 4; v55: 4 → 8 — 543 races say it does help once form/beaten stop double-counting) speed figures rising or falling over the last 3–4 starts
  hot: 5,         // driver & trainer last 30 days vs the year
  conn: 3,        // v31 (Marshall): 5 → 3, less weight on driver/trainer team record, record at this track, new-barn move
  offtrack: 6,    // off-track record + sire off-track (only when the track is set to Off)
  beaten: 1,      // (v83: 3 → 1; v17: 5 → 10; v55: 10 → 3) avg beaten lengths, last 4 real starts (winners count 0)
  odds: 6,        // (v17: 4 → 7; v55: 7 → 6) last-start odds — how the bettors rated him last time
  fresh: 2,       // (v83: 5 → 2; v17: 3 → 6; v55: 6 → 9; v76: 9 → 5) days since last start (7–21 days is the sweet spot).
                  // v76 (Dec 23, 724 graded races): the only weight change the data supports. Refitting every
                  // weight by conditional logit made things WORSE held out by race night at every regularisation
                  // strength, so the rest of the table is left alone; fresh was the single factor whose own move
                  // held up — better in 100% of 1,500 night-level bootstrap resamples, 95% range −0.0037 to
                  // −0.0008 NLL per race. It shifts the top pick in 3 races out of 724, so it is a small
                  // correction to an over-weighted factor, not a change of direction.
  sizefit: 0.5,   // speed figures on today's track size vs his other sizes (v55: 4 → 1; v83: 1 → 0.5 — kept above 0 so its Settings dial still works)
};

// ---- Track size / gait / track bias / season: the "Normal" that changes with the race (v11) ----
// Multipliers on top of DEFAULT_WEIGHTS; your own settings multiply on top of these.
// Sources: Pandolfo (DRF) on half-mile, ⅝ and mile tracks; Meadowlands / Mohawk / Flamboro post tables; HRU.
// v55 (Marshall, Dec 19): half-mile opening/closing tilt removed (was early 1.75, pace 1.5, close 0.6, late 0.6).
// On 543 races closing ¼ predicted about equally on every size (half 1.30, ⅝ 1.16, ⅞+ 1.27) and opening speed
// was stronger at ⅝ than half. Post boost kept. Snapshots saved before v55 still carry the old tilt in their
// stored base multipliers — upgradeBase() takes it back out when they're re-scored for learning.
export const SIZE_MULT = {
  0.5:   { post: 1.25, tough_trip: 1.25 },  // post matters most on half-milers
  0.625: { early: 1.25, pace: 1.25, close: 0.9,  late: 0.9 },                                // mostly speed; closers not too far back
  0.875: { early: 0.9,  close: 1.25, late: 1.25, post: 0.9, tough_trip: 0.9 },               // long stretch + passing lane
  1:     { early: 0.75, pace: 0.75, close: 1.5,  late: 1.5,  post: 0.9, tough_trip: 0.75 },  // closers get their share
};
export const SIZE_LABEL = { 0.5: 'half-mile', 0.625: '⅝-mile', 0.875: '⅞-mile', 1: 'mile' };
// trotters: break more (penalty already harsher), outside posts worse, closing/form/class/post count a little more
// v25 (Marshall): trotters should count their opening ¼ more, pacers their closing ¼ more — flipped early up for
// trotters (was 0.85, under-weighted) and added a matching closing bump for pacers (had none before). Dialed
// back from the initial 1.25× to 1.1× for both (Marshall, same day) — this is the v26 state.
// v30 (Marshall): added a boost on each gait's OTHER quarter too — trotters' closing ¼ pulled out of the 1.1×
// form/class/post bundle into its own 1.15×, and pacers' opening ¼ (previously no gait-specific boost at all)
// got the same new 1.15×.
// v33 (Marshall): rolled v30's two additions back out, explicitly to the v26 state above — trotters' closing ¼
// is back in the plain 1.1× bundle, pacers get no opening-¼ boost at all. v25/v26's original flip (trotters'
// opening ¼, pacers' closing ¼, both at 1.1×) stays as-is; only the v30 add-ons were undone.
export const GAIT_MULT = { TROT: { early: 1.1, pace: 0.85, close: 1.1, late: 1.1, form: 1.1, class: 1.1, post: 1.1 }, PACE: { close: 1.1 } };
// a track that plays faster or fairer than its size
export const PLAYS_MULT = {
  speed: { early: 1.25, pace: 1.25, close: 0.85, late: 0.85 },
  closers: { early: 0.8, pace: 0.8, close: 1.2, late: 1.2 },
};
// cold months: slower fractions, more off-the-pace winners (Pandolfo: speed holds up less in winter)
export const COLD_MULT = { early: 0.9, pace: 0.9, close: 1.1, late: 1.1 };
// What we know about each track before any results come in (Pandolfo/DRF 2012–14, HRU 2017–23). plays: null = plays to its size.
export const TRACK_INFO = {
  YR: { size: 0.5, plays: 'speed', note: 'Posts 1–2 win 38%+; leavers and pocket horses' },
  Nfld: { size: 0.5, plays: 'speed', note: 'Post 8 wins ~3%; favorites 48%; front-runners from 1–5' },
  Fhld: { size: 0.5, plays: 'speed', note: 'Posts 1–2 win 43%+' },
  Har: { size: 0.5, plays: 'speed', note: 'Most speed-biased track (post 1 ~23%, post 8 ~2%)' },
  Btva: { size: 0.5, plays: 'speed', note: 'Post 1 ~29%' },
  Stga: { size: 0.5, plays: null, note: 'Speed in summer, fairer on cool nights' },
  MR: { size: 0.5, plays: null, note: 'Called fairer than other half-milers (2012), but its 2026 post table is a normal half-mile pattern' },
  DD: { size: 0.625, plays: 'speed', note: 'Plays like a half-mile track' },
  Phl: { size: 0.625, plays: 'speed', note: 'Leavers and quarter-movers from 1–3; posts 4–5 best' },
  PcD: { size: 0.625, plays: null, note: 'Posts 1–5 ~14% each; closers not too far back on cool nights' },
  MVR: { size: 0.625, plays: 'speed', note: 'Leavers and first-over; posts 4–5 best, post 9 rarely wins' },
  Mea: { size: 0.625, plays: 'closers', note: 'Least speed-favoring ⅝; posts 4–5 best' },
  TgDn: { size: 0.625, plays: null, note: 'Less speed-favoring than most ⅝s; posts 4–5 best' },
  Dtn: { size: 0.625, plays: null, note: 'No published post stats yet — learning from results' },
  ScD: { size: 0.625, plays: null, note: 'Learning from results' },
  HoP: { size: 0.875, plays: 'closers', note: 'Tight turns + passing lane help back-runners' },
  Wbs: { size: 0.875, plays: null, note: 'Woodbine Mohawk: posts 5–6 win 18–22%, rail ~9%; leader at the half wins 42%, favourites 48% (2026 program stats)' },
  Wbsb: { size: 0.875, plays: null, note: 'Posts 5–6 win ~20% each' }, Mohk: { size: 0.875, plays: null, note: 'Posts 5–6 win ~20% each' },
  M: { size: 1, plays: null, note: 'Posts 5–6 best (2026: 15% / 13%); closers in conditioned races, speed in stakes' },
  Lex: { size: 1, plays: null, note: '' },
};
// v101 (Dec 30): a track's own code and size, by its name. Programs that never print their code used to be guessed race by
// race from where those horses raced last, so a Philadelphia race full of Yonkers shippers was scored as Yonkers.
const HOME = [[/yonkers/i, 'YR', 0.5], [/northfield/i, 'Nfld', 0.5], [/philadelphia/i, 'Phl', 0.625], [/meadowlands/i, 'M', 1], [/\bmeadows\b/i, 'Mea', 0.625], [/hoosier/i, 'HoP', 0.875],
  [/dayton/i, 'Dtn', 0.625], [/saratoga/i, 'Stga', 0.5], [/monticello/i, 'MR', 0.5], [/rosecroft/i, 'RcR', 0.625], [/western fair/i, 'Lon', 0.5], [/batavia/i, 'Btva', 0.5], [/mohawk/i, 'Wbs', 0.875],
  [/pocono/i, 'PcD', 0.625], [/miami valley/i, 'MVR', 0.625], [/scioto/i, 'ScD', 0.625], [/dover/i, 'DD', 0.625], [/tioga/i, 'TgDn', 0.625], [/freehold/i, 'Fhld', 0.5], [/harrington/i, 'Har', 0.5], [/red mile/i, 'Lex', 1]];
const homeOf = (name) => HOME.find(([re]) => re.test(name || '')) || null;
export const trackSizeOf = (name, stored = null) => (homeOf(name) || [])[2] ?? stored ?? null;
export const trackCodeOf = (name, stored = null) => (homeOf(name) || [])[1] ?? stored ?? null;
// One code and one size for the whole card. A code the program itself gave is kept; the size always matches the track.
export function setHome(card) {
  const h = homeOf(card.track), open = card.races.filter((r) => !r.track_code);
  if (open.length) {
    const cnt = {}, sz = {};
    for (const r of card.races) for (const x of r.horses) (x.pp || []).slice(0, 5).forEach((p, i) => { if (!p.track) return; const k = trackKey(p.track); if (i < 2) cnt[k] = (cnt[k] || 0) + 1; (sz[k] = sz[k] || {})[p.size] = (sz[k][p.size] || 0) + 1; });
    const top = (o) => (Object.entries(o || {}).sort((a, b) => b[1] - a[1])[0] || [null])[0];
    const code = h ? h[1] : top(cnt), size = top(sz[code]);
    for (const r of open) { r.track_code = code || ''; if (r.track_size == null) r.track_size = size != null ? +size : null; }
  }
  if (h) for (const r of card.races) r.track_size = h[2];
}
export const isCold = (iso) => { const mo = new Date(iso).getUTCMonth() + 1; return mo === 12 || mo <= 3; };

// Combined base multipliers for one race. book = what this browser has learned about the track.
export function baseMult(race, { today, book, season = true } = {}) {
  const out = {}, parts = [];
  const mul = (o, why) => { if (!o) return; let any = false; for (const [k, v] of Object.entries(o)) { out[k] = (out[k] ?? 1) * v; any = true; } if (any && why) parts.push(why); };
  mul(SIZE_MULT[race.track_size], SIZE_LABEL[race.track_size] ? `${SIZE_LABEL[race.track_size]} normal` : '');
  if (race.gait === 'TROT') mul(GAIT_MULT.TROT, 'trotters');
  else mul(GAIT_MULT.PACE, 'pacers');
  const info = TRACK_INFO[race.track_code] || {};
  const plays = book && book.plays && book.plays !== 'auto' ? (book.plays === 'size' ? null : book.plays) : info.plays;
  if (plays && PLAYS_MULT[plays]) mul(PLAYS_MULT[plays], plays === 'speed' ? 'plays fast' : 'plays fair to closers');
  if (season && today && isCold(today)) mul(COLD_MULT, 'cold-weather');
  race.base_parts = parts; race.plays = plays || null;
  return out;
}
// Weighted points are rescaled to this total so adding factors (or turning some up) doesn't
// change how spread out the win chances are — only which horses get the credit.
export const BASE_SUM = 108;
// v17: the pick blends our numbers with the morning line (or live odds). Value calls still use our pure line.
// v55: ML_SHARP 1.5 → 2.0, fitted together with TEMP 17 so the morning line keeps its share of the pick.
// v101 (Marshall, Dec 30): the morning line's share 0.35 → 0.50. Over the 317 races since Dec 19 with a known line it fits
// better in 99% of card resamples, and in 98% on the 79 races run after the idea was first put to him.
// The 28 picks it changes: the old ones won 5, the new ones 13.
export const ML_BLEND = 0.5, LIVE_BLEND = 0.5, ML_SHARP = 2.0;

// v55 (Marshall, Dec 19): model-level scaling of the bonus/penalty groups, applied at scoring time to the raw
// points (stored snapshots keep raw points, so old and new races are scored the same way).
//   pace ×0.25 — lone-speed / speed-duel / closer-setup showed no measurable value
//   driver_change ×1.5 — the one adjustment the data says is under-weighted
//   tough_trip ×0.5, breaks ×0.25, layoff ×0.25 — penalized horses won exactly what the model gives them with
//   NO penalty (breaks: 10.3% actual vs 10.4% unpenalized) — form/speed already count it.
export const CAL = { pace: 0.25, driver_change: 1.5, tough_trip: 0.5, breaks: 0.25, layoff: 0.25 };
export const BASE_V = 55;
export function withCal(B) {
  const out = { ...(B || {}) };
  for (const [k, v] of Object.entries(CAL)) out[k] = (out[k] ?? 1) * v;
  out._v = BASE_V;
  return out;
}
// Stored per-horse base multipliers from before v55: take out the old half-mile tilt (only half-milers had a
// close multiplier under 0.9 — old max 0.6×1.1×1.2×1.1 = 0.87, new min 1.1×0.85 = 0.94) and add CAL.
export function upgradeBase(b, size) {
  if (b && b._v >= BASE_V) return b;
  const o = { ...(b || {}) };
  if (size === 0.5 && (o.close ?? 1) < 0.9) {
    for (const [k, v] of Object.entries({ early: 1.75, pace: 1.5, close: 0.6, late: 0.6 })) o[k] = (o[k] ?? 1) / v;
  }
  return withCal(o);
}

// v103 (Marshall, Dec 30): what a saved pick was really scored with, read from the multipliers kept beside its horses. Each
// track size gives the tough-trip credit its own multiplier (only the ⅝ leaves it alone, and lifts early speed), and only
// trotters get one on form. The gait read this way matches all 862 races that also saved it. null when nothing was kept.
export function scoredWith(b) {
  if (!b) return { size: null, gait: null };
  const trot = (b.form ?? 1) > 1.05, t = (b.tough_trip ?? 1) / (b._v >= BASE_V ? CAL.tough_trip : 1), hit = [[1.25, 0.5], [0.9, 0.875], [0.75, 1]].find(([v]) => Math.abs(t - v) < 0.02);
  return { gait: trot ? 'TROT' : 'PACE', size: hit ? hit[1] : Math.abs(t - 1) < 0.02 && (b.early ?? 1) / (trot ? GAIT_MULT.TROT.early || 1 : 1) > 0.9 && (b.early ?? 1) > 1.05 ? 0.625 : null };
}

// Everything a user can turn up or down. Multiplier 1 = normal.
export const FACTORS = [
  { key: 'speed', group: 'weight', label: 'Speed', help: 'Speed ratings and adjusted mile times in the last 4 clean starts (average, plus the best)' },
  { key: 'early', group: 'weight', label: 'Opening speed (first ¼)', help: 'How often he leaves (1st–3rd at the quarter), adjusted for tonight\'s post and the other leavers, plus quarter position and time' },
  { key: 'close', group: 'weight', label: 'Closing speed (last ¼)', help: 'Horse\'s own last-quarter time' },
  { key: 'late', group: 'weight', label: 'Late move (¾→finish)', help: 'Spots gained or lost after the 3/4 call' },
  { key: 'form', group: 'weight', label: 'Recent form', help: 'Average finish over the last 3 starts' },
  { key: 'beaten', group: 'weight', label: 'Beaten lengths', help: 'How far behind the winner, last 4 starts' },
  { key: 'fresh', group: 'weight', label: 'Days since last start', help: '7–21 days is best; long gaps also get the layoff penalty' },
  { key: 'odds', group: 'weight', label: 'Last-start odds', help: 'How the bettors rated him last time' },
  { key: 'sizefit', group: 'weight', label: 'Track-size fit', help: 'Speed ratings on today\'s track size vs his other sizes' },
  { key: 'class', group: 'weight', label: 'Class / shippers', help: 'Class ratings faced, circuit, purse moves' },
  { key: 'year', group: 'weight', label: 'This-year record', help: 'Win % and top-3 % this year' },
  { key: 'driver', group: 'weight', label: 'Driver', help: 'Driver UDR' },
  { key: 'trainer', group: 'weight', label: 'Trainer', help: 'Trainer win %' },
  { key: 'post', group: 'weight', label: 'Post position', help: 'The track\'s real win rate from each post (bigger on half-mile tracks, where post matters most)' },
  { key: 'trend', group: 'weight', label: 'Speed trend', help: 'Speed figures rising or falling over the last 3–4 starts' },
  { key: 'hot', group: 'weight', label: 'Hot / cold driver & trainer', help: 'Last 30 days vs the year (Platinum programs)' },
  { key: 'conn', group: 'weight', label: 'Connections & course', help: 'Driver/trainer team record, record at this track, first starts for a new barn' },
  { key: 'offtrack', group: 'weight', label: 'Off-track ability', help: 'Only counts when today\'s track is set to Off: off-track record and sire off-track stats' },
  { key: 'pace', group: 'adj', label: 'Pace setup', help: 'Lone speed bonus, speed-duel penalty, closer boost in a hot pace' },
  { key: 'driver_change', group: 'adj', label: 'Driver change', help: 'Upgrade bonus / downgrade penalty vs last start' },
  { key: 'tough_trip', group: 'adj', label: 'Tough-trip credit', help: 'Bonus for parked or first-over trips that still finished close' },
  { key: 'lasix', group: 'adj', label: 'First-time Lasix bump', help: 'Slight bonus for a horse making its first start on Lasix' },
  { key: 'breaks', group: 'pen', label: 'Break penalty', help: 'Breaking stride in recent starts — trotters count 10 starts back and are hit harder' },
  { key: 'layoff', group: 'pen', label: 'Layoff / stale-form penalty', help: 'Penalty for time off and old form lines' },
];
export const POST_SCALE = { 0.5: 4, 0.625: 2.5, 0.875: 1.5, 1: 1 };
export const DEFAULT_MULT = Object.fromEntries(FACTORS.map((f) => [f.key, 1]));
// v27 (Marshall): the raw, human-readable number behind each scored factor (not the 0–1 field-relative composite),
// so Trends can report a real range ("winners' opening ¼ ran 26.4–29.1") instead of a unitless 0–1 score.
// 'post' has its own dedicated post-position table on Trends already, so it's left out here.
export const TREND_RAW = {
  speed: { field: 'sr_avg', unit: 'SR' }, close: { field: 'close_q', unit: 'sec' }, form: { field: 'avg_fin3', unit: 'avg finish' },
  beaten: { field: 'beaten4', unit: 'lengths' }, odds: { field: 'last_odds', unit: '-1 odds' }, fresh: { field: 'days_real', unit: 'days' },
  sizefit: { field: 'sizefit', unit: 'SR pts' }, early: { field: 'open_q', unit: 'sec' }, class: { field: 'class_val', unit: 'pts' },
  late: { field: 'late_gain', unit: 'pos gained' }, year: { field: 'year_score', unit: 'score' },
  driver: { field: 'driver_udr', unit: 'UDR' }, trainer: { field: 'trainer_w', unit: 'win%' },
  trend: { field: 'sr_trend', unit: 'SR/start' }, hot: { field: 'hot_val', unit: 'score' }, conn: { field: 'conn_val', unit: 'score' },
  offtrack: { field: 'off_val', unit: 'score' },
};

export const PRESETS = {
  normal: { label: 'Normal', mult: {} },
  closers: { label: 'Favor closers', mult: { close: 2, late: 2, early: 0.5, pace: 1.5 } },
  speed: { label: 'Favor early speed', mult: { early: 2, pace: 2, close: 0.5, late: 0.5 } },
  form_class: { label: 'Form & class', mult: { form: 1.75, class: 1.75, beaten: 1.5, speed: 0.75 } },
  times: { label: 'Times only', mult: { driver: 0, trainer: 0, year: 0.5, post: 0, driver_change: 0 } },
};

export const WEIGHT_LABELS = {
  speed: 'Speed', close: 'Closing quarter', beaten: 'Beaten lengths', fresh: 'Days since last start', odds: 'Last-start odds', sizefit: 'Track-size fit',
  early: 'Opening speed', form: 'Recent form', class: 'Class / shippers', year: 'This year record',
  driver: 'Driver', trainer: 'Trainer', post: 'Post position', late: 'Late move (¾→fin)',
  trend: 'Speed trend', hot: 'Hot/cold driver & trainer', conn: 'Connections & course', offtrack: 'Off-track ability (when Off)',
};

export const ADJ = {
  lone_speed: 4, speed_duel: -2, closer_setup: 2, driver_up: 2, driver_up_big: 3,
  driver_down: -2, tough_trip: 2, tough_trip_cap: 4,
  first_lasix: 1.5,  // v27 (Marshall): a slight bump for a horse making its first start on Lasix
};

// rough circuit tiers (1 = toughest); unknown tracks default to 3
const TRACK_TIER = {
  M: 1, YR: 1, Wbsb: 1, Wbs: 1, Moh: 1, Lex: 1, Mohk: 1, FlmD: 3, Grvr: 3, Lon: 3, Trrvs: 3, Rcdu: 3, KD: 4, Hnvr: 4, Clntn: 4, Drsdn: 4, Ldn: 3,
  PcD: 2, Phl: 2, Mea: 2, HoP: 2, DD: 2, ScD: 2, PRc: 2, Har: 2, MVR: 2, DTN: 3, Dtn: 3, Dela: 3, Lex: 1, Nfld: 3, Aces: 3, Bang: 4, Gosh: 4, Brtn: 4, Nrthv: 3,
  Nfld: 3, Stga: 3, VD: 3, TgDn: 3, Btva: 3, MR: 3, RcR: 3, GeoD: 3, OakGr: 3, Fhld: 3,
  Frybg: 4, Cumb: 4, Farm: 4, Skow: 4, Bang: 4, Scar: 4, Wind: 4, Oxfd: 4, Fair: 4, Topsh: 4, Union: 4, Northam: 4,
  Wdstk: 4, Hstng: 4, Fwvl: 4, Cntrv: 4, Allgn: 4, Elmra: 4, Grtz: 4, Mayfd: 4, Meadv: 4, Spr: 4, Caro: 4, Chfld: 4,
};
const TRACK_NAME = {
  Wbs: 'Mohawk', FlmD: 'Flamboro', Grvr: 'Grand River', Lon: 'Western Fair', Trrvs: 'Trois-Rivières', KD: 'Kawartha', Hnvr: 'Hanover', Clntn: 'Clinton', Rcdu: 'Rideau Carleton', GeoD: 'Georgian',
  M: 'the Meadowlands', YR: 'Yonkers', Wbsb: 'Mohawk', Lex: 'the Red Mile', PcD: 'Pocono', Phl: 'Philly',
  Mea: 'the Meadows', HoP: 'Hoosier', DD: 'Dover', ScD: 'Scioto', Nfld: 'Northfield', Stga: 'Saratoga',
  VD: 'Vernon', TgDn: 'Tioga', Btva: 'Batavia', MR: 'Monticello', RcR: 'Rosecroft', GeoD: 'Georgian', OakGr: 'Oak Grove',
  PRc: 'Plainridge', Aces: 'Running Aces', Har: 'Harrington', MVR: 'Miami Valley', DTN: 'Dayton', Dtn: 'Dayton', Dela: 'Delaware (OH)', Cosh: 'Coshocton', Wostr: 'Wooster', Wseon: 'Wauseon', Knton: 'Kenton', Bang: 'Bangor',
  Frybg: 'Fryeburg Fair', Cumb: 'Cumberland Fair', Farm: 'Farmington Fair', Skow: 'Skowhegan Fair', Scar: 'Scarborough',
  Wind: 'Windsor Fair', Oxfd: 'Oxford Fair', Topsh: 'Topsham Fair', Union: 'Union Fair', Gosh: 'Goshen', Brtn: 'a fair track',
  Wdstk: 'Woodstock', Hstng: 'Hastings', Fhld: 'Freehold', Lex: 'the Red Mile', Mohk: 'Mohawk', Fwvl: 'Fowlerville', Nrthv: 'Northville',
};

export const trackKey = (t) => (t || '').replace(/[½ÁÂ1]+$/, '');
const tier = (t) => TRACK_TIER[trackKey(t)] ?? 3;
const offset = (size) => TRACK_OFFSET[size] ?? 1.0;
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

function pdate(s) {
  const m = (s || '').match(/^(\d\d)([A-Z][a-z]{2})(\d\d)$/);
  if (!m || !(m[2] in MON)) return null;
  return Date.UTC(2000 + +m[3], MON[m[2]], +m[1]);
}
const days = (a, b) => Math.round((a - b) / 86400000);

// Python-style round half to even (keeps parity with the Python prototype)
function pyRound(x, nd = 0) {
  const f = 10 ** nd, v = x * f, r = Math.round(v);
  return (Math.abs(v % 1) === 0.5 ? (r % 2 === 0 ? r : r - 1) : r) / f;
}

export function cardDate(card) {
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const m = (card.date || '').match(/([A-Za-z]+) (\d+), (\d{4})/);
  if (m && MONTHS.includes(m[1])) return Date.UTC(+m[3], MONTHS.indexOf(m[1]), +m[2]);
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

function isClean(p) {
  return !(p.scratched || p.qua || p.brk || p.dnf || p.parked3w || (p.parked_calls || 0) >= 3 || p.horse_time == null);
}
const pct = (n, d) => (d ? (100 * n) / d : null);

export function horseMetrics(h, race, today, year) {
  const m = {};
  const starts = h.pp.filter((p) => !p.scratched);
  const real = starts.filter((p) => !p.qua);
  const last5 = starts.slice(0, 5);
  const last4 = starts.slice(0, 4);           // v11: speed and form use the last 4 (Schumaker, Northfield study)
  const cleanAll = last4.filter(isClean);
  const recent = cleanAll.filter((p) => pdate(p.date) != null && days(today, pdate(p.date)) <= 120);
  const clean = recent.length ? recent : cleanAll;
  m.stale = cleanAll.length > 0 && recent.length === 0;
  m.clean_n = cleanAll.length;
  m.brk_l5 = last5.filter((p) => p.brk).length;
  m.thrown = last4.length - clean.length;
  const adj = (p, k, frac = 1) => {
    if (p[k] == null) return null;
    const v = Math.max(-1.6, Math.min(1.6, 0.2 * (p.var || 0)));
    return p[k] - (offset(p.size) + v) * frac;
  };
  const times = clean.map((p) => adj(p, 'horse_time'));
  m.avg_mark = times.length ? mean(times) : null;
  m.best_time = times.length ? Math.min(...times) : null;
  const cq = clean.filter((p) => p.last_q).map((p) => adj(p, 'last_q', 0.25));
  m.close_q = cq.length ? mean(cq) : null;
  m.close_best = cq.length ? Math.min(...cq) : null;
  const oq = clean.filter((p) => p.open_q).map((p) => adj(p, 'open_q', 0.25));
  m.open_q = oq.length ? mean(oq) : null;
  // v43 (Marshall): "Middle Race" — the 1/4-to-3/4-pole stretch (quarters 2+3 combined) average, same
  // recency/clean window as open_q/close_q — feeds the pure-data Power/Grade column and its own Full Race
  // Grid column.
  const mq = clean.filter((p) => p.midhalf_q).map((p) => adj(p, 'midhalf_q', 0.25));
  m.midhalf_q = mq.length ? mean(mq) : null;
  const op = clean.filter((p) => p.open_pos).map((p) => p.open_pos);
  m.open_pos = op.length ? mean(op) : null;
  // v17 leave rate: how often he is 1st–3rd at the quarter (clean last 4); leaving from post 6+ earns a little extra
  const lv = clean.filter((p) => p.open_pos).map((p) => {
    const c = p.open_pos <= 1 ? 1 : p.open_pos <= 2 ? 0.8 : p.open_pos <= 3 ? 0.55 : 0;
    return Math.min(1, c * (c > 0 && (p.post || 0) >= 6 ? 1.15 : 1));
  });
  m.leave = lv.length ? mean(lv) : null;
  m.leave_n = lv.length; m.leave_hits = lv.filter((x) => x > 0).length;
  const postNo = h.post_no ?? parseInt(h.pgm, 10);
  m.post_no = Number.isFinite(postNo) ? postNo : null;
  const gate = race.track_size === 0.5 ? 8 : race.track_size === 0.625 ? 9 : 10;
  m.second_tier = m.post_no != null && m.post_no > gate;
  const pf = m.post_no == null ? 1 : m.second_tier ? 0.45
    : race.track_size === 0.5 ? [1, 1, 1, 1, 0.95, 0.85, 0.75, 0.65][m.post_no - 1] ?? 0.65
    : [1, 1, 1, 1, 1, 0.92, 0.84, 0.76, 0.7, 0.65][m.post_no - 1] ?? 0.65;
  m.leave_t = m.leave == null ? null : m.leave * pf;
  const lm = clean.filter((p) => p.calls[2] && p.calls[4] && p.calls[2].pos && p.calls[4].pos)
    .map((p) => [p.calls[2].pos, p.calls[4].pos]);
  m.late_pairs = lm;
  m.late_gain = lm.length ? mean(lm.map(([a, b]) => a - b)) : null;
  const srs = clean.filter((p) => p.sr).map((p) => p.sr);
  m.sr_avg = srs.length ? mean(srs) : null;
  const srall = last4.filter((p) => p.sr && !p.qua).map((p) => p.sr);
  m.sr_best = srall.length ? Math.max(...srall) : null;
  // v43 (Marshall): fastest speed rating in the current calendar year (every qualifying start this year,
  // not just the last 4) — a new Full Race Grid column, display-only like the other "key numbers" below.
  const yearSRs = starts.filter((p) => p.sr && !p.qua && pdate(p.date) && new Date(pdate(p.date)).getUTCFullYear() === year).map((p) => p.sr);
  m.sr_best_year = yearSRs.length ? Math.max(...yearSRs) : null;
  const fins = real.slice(0, 3).map((p) => p.finish || p.field || 8);
  m.avg_fin3 = fins.length ? mean(fins) : null;
  m.fins3 = fins;
  const f4 = real.slice(0, 4).map((p) => p.finish || p.field || 8);
  m.avg_fin4 = f4.length ? mean(f4) : null;
  const bl = real.slice(0, 4).map((p) => (p.finish === 1 ? 0 : p.brk || p.dnf ? 15 : Math.min(15, p.beaten ?? (p.finish ? 2 * (p.finish - 1) : 15))));
  m.beaten4 = bl.length ? mean(bl) : null;
  // v35 (Marshall): display-only "key numbers" for the new Full Race Grid — a plain last-5-real-starts
  // window. Deliberately separate from the scoring engine's own windows above (avg_mark/close_q/open_q use
  // a recency-filtered "clean last 4"; avg_fin3 uses last 3) so this never feeds W/comp/score — same
  // display-only pattern as the v31 "Days off" column, just for a new set of numbers Marshall wants to see.
  const real5 = real.slice(0, 5);
  const fins5 = real5.map((p) => p.finish || p.field || 8);
  m.avg_fin5 = fins5.length ? mean(fins5) : null;
  // v78 (Marshall, Dec 23): the finishes themselves, newest first, for the grid to print as 1-3-5-2-7 instead
  // of an average — a 1-2-9 and a 4-4-4 both average 4 and mean very different things. The real finish only:
  // the average above substitutes field size when a line's finish didn't parse, which is fine for a mean but
  // would read as a real result here, so an unparsed one is null and prints as a dash.
  m.fins5 = real5.map((p) => (Number.isFinite(+p.finish) ? +p.finish : null));
  // v43 (Marshall): "Avg Lengths beaten last 5" — same construction as beaten4 (which stays untouched,
  // it's a real scoring input), just over the 5-start display window the rest of this block already uses.
  const bl5 = real5.map((p) => (p.finish === 1 ? 0 : p.brk || p.dnf ? 15 : Math.min(15, p.beaten ?? (p.finish ? 2 * (p.finish - 1) : 15))));
  m.beaten5 = bl5.length ? mean(bl5) : null;
  // timing fields (mark/open/close) drop broken or DNF lines — a break only times a partial, garbage mile
  // (same exclusion isClean() already applies to the scoring windows above); finish position above does NOT
  // drop them, since a broken trip still produced a real, meaningful finish.
  const timed5 = real5.filter((p) => !p.brk && !p.dnf);
  const mk5 = timed5.filter((p) => p.horse_time).map((p) => adj(p, 'horse_time'));
  m.avg_mark5 = mk5.length ? mean(mk5) : null;
  // v106 (Marshall, Dec 30): average speed figure over the same starts, for the grid's Avg/Best SR column. Display only.
  const sr5 = timed5.filter((p) => p.sr).map((p) => p.sr);
  m.sr_avg5 = sr5.length ? mean(sr5) : null;
  const oq5 = timed5.filter((p) => p.open_q).map((p) => adj(p, 'open_q', 0.25));
  m.avg_open5 = oq5.length ? mean(oq5) : null;
  const cq5 = timed5.filter((p) => p.last_q).map((p) => adj(p, 'last_q', 0.25));
  m.avg_close5 = cq5.length ? mean(cq5) : null;
  // v43 (Marshall): "Middle Race" (1/4-to-3/4 pole) 5-start display window, same pattern as avg_open5/avg_close5.
  const mq5 = timed5.filter((p) => p.midhalf_q).map((p) => adj(p, 'midhalf_q', 0.25));
  m.avg_midhalf5 = mq5.length ? mean(mq5) : null;
  // v44 (Marshall): "Avg Time Last 3" — same display-only construction as avg_mark5, just a tighter 3-start
  // window (own real/timed slice, not real5.slice(0,3), so a horse with exactly 3-4 real starts isn't
  // shortchanged by first filtering brk/dnf out of only 5).
  const real3 = real.slice(0, 3);
  const timed3 = real3.filter((p) => !p.brk && !p.dnf);
  const mk3 = timed3.filter((p) => p.horse_time).map((p) => adj(p, 'horse_time'));
  m.avg_mark3 = mk3.length ? mean(mk3) : null;
  // v79 (Marshall, Dec 23): the timing columns print the last three starts themselves, newest first, instead of
  // one average — 28.1 / 29.4 / 27.3 says something an average of 28.3 cannot. Same adjusted numbers the
  // averages were built from, over the same last-3 timed window, so the sequence and the figure that shades it
  // always agree. Broken and DNF lines are dropped here exactly as they are from the averages: a break times a
  // partial, garbage mile, so a horse's three timed starts are not always his three most recent races.
  // v83: every last-3 stack now holds one entry per start, null where the line didn't give that number. They used
  // to drop the missing ones, so a start without a time slid the older starts up a row and the quarter printed
  // beside a call position from a different race.
  const stack3 = (key, k) => timed3.map((p) => (p[key] ? (k == null ? adj(p, key) : adj(p, key, k)) : null));
  m.marks3 = stack3('horse_time');
  m.posts3 = timed3.map((p) => (Number.isFinite(p.post) ? p.post : null));   // v83 (Marshall): the post he left from
  // v82 (Marshall, Dec 23): where he actually was at the first and third calls, over the same last-3 timed
  // window as the quarters they sit beside, newest first. A 28.1 closing quarter means one thing from 2nd at
  // the 3/4 and quite another from 8th. Broken and DNF lines are excluded here too — a horse pulled up after a
  // break drops to last, and his call position says nothing about how he was travelling.
  const posAt = (p, i) => { const c = (p.calls || [])[i]; return c && Number.isFinite(+c.pos) ? +c.pos : null; };
  m.pos14_3 = timed3.map((p) => posAt(p, 0));
  m.pos34_3 = timed3.map((p) => posAt(p, 2));
  const p14 = m.pos14_3.filter((x) => x != null), p34 = m.pos34_3.filter((x) => x != null);
  m.avg_pos14 = p14.length ? mean(p14) : null;
  m.avg_pos34 = p34.length ? mean(p34) : null;
  const oq3 = timed3.filter((p) => p.open_q).map((p) => adj(p, 'open_q', 0.25));
  m.opens3 = stack3('open_q', 0.25); m.avg_open3 = oq3.length ? mean(oq3) : null;
  const cq3 = timed3.filter((p) => p.last_q).map((p) => adj(p, 'last_q', 0.25));
  m.closes3 = stack3('last_q', 0.25); m.avg_close3 = cq3.length ? mean(cq3) : null;
  const mq3 = timed3.filter((p) => p.midhalf_q).map((p) => adj(p, 'midhalf_q', 0.25));
  m.mids3 = stack3('midhalf_q', 0.25); m.avg_mid3 = mq3.length ? mean(mq3) : null;
  // v35: purse step up/down vs. the horse's own recent starts (from Marshall's original project notes)
  const recentPurses = real.slice(0, 3).filter((p) => p.purse).map((p) => p.purse);
  m.purse_recent = recentPurses.length ? mean(recentPurses) : null;
  m.purse_step = race.purse != null && m.purse_recent != null ? race.purse - m.purse_recent : null;
  const lo = real.find((p) => p.odds != null);
  m.last_odds = lo ? lo.odds : null;
  m.last_fav = !!(lo && lo.fav);
  m.odds_val = lo ? -Math.log(1 + lo.odds) : null;
  m.won_last = !!(real.length && real[0].finish === 1);
  const lastAny = starts.length ? pdate(starts[0].date) : null;
  const lastReal = real.length ? pdate(real[0].date) : null;
  m.days_any = lastAny != null ? days(today, lastAny) : null;
  m.days_real = lastReal != null ? days(today, lastReal) : null;
  m.qual_since = !!(starts.length && starts[0].qua && real.length);
  const dd = m.days_any;
  m.fresh_val = dd == null ? null : dd < 6 ? 0.8 : dd <= 21 ? 1 : dd <= 35 ? 0.75 : dd <= 60 ? 0.45 : 0.2;
  // v31 fix (Marshall): fresh_val above is deliberately based on days_any (counts a recent qualifier as
  // "activity"), so it's the right thing for scoring. But the "Days off" column displays days_real (days
  // since the last REAL start) — a horse that qualified recently but hasn't raced for real in 60+ days was
  // showing a stale day count colored green, because fresh_val read it as fresh off the qualifier. This is
  // the same 7–21-day sweet-spot bucketing, applied to days_real instead, used only to color that column.
  const dr = m.days_real;
  m.fresh_disp = dr == null ? null : dr < 6 ? 0.8 : dr <= 21 ? 1 : dr <= 35 ? 0.75 : dr <= 60 ? 0.45 : 0.2;
  // track-size fit: speed ratings at today's size vs his other sizes (last 10 real, no breaks)
  const sz = real.slice(0, 10).filter((p) => p.sr && !p.brk && !p.dnf && p.size);
  const here = sz.filter((p) => p.size === race.track_size), there = sz.filter((p) => p.size !== race.track_size);
  m.size_here_n = here.length; m.size_there_n = there.length;
  m.sizefit = race.track_size && here.length && there.length ? mean(here.map((p) => p.sr)) - mean(there.map((p) => p.sr)) : null;
  m.last_purse = real.length && real[0].purse ? real[0].purse : null;
  m.class_ratio = m.last_purse && race.purse ? race.purse / m.last_purse : null;
  m.last_track = real.length ? real[0].track : '';
  const crs = real.slice(0, 3).filter((p) => p.cr).map((p) => p.cr);
  m.cr_avg3 = crs.length ? mean(crs) : null;
  m.cr_diff = m.cr_avg3 != null && race.cr ? m.cr_avg3 - race.cr : null;
  const todayTrk = race.track_code || 'PcD';
  m.ship = real.length > 0 && trackKey(m.last_track) !== todayTrk;
  m.tier_diff = m.ship ? tier(todayTrk) - tier(m.last_track) : 0;
  const pr = !m.ship && m.class_ratio ? -(m.class_ratio - 1) * 10 : 0;
  m.class_val = m.cr_diff == null && !m.class_ratio ? null : (m.cr_diff || 0) + 2.5 * m.tier_diff + pr;
  m.wide5 = last5.filter((p) => !(p.qua || p.scratched) && (p.parked3w || (p.parked_calls || 0) >= 2)).length;
  m.tough = last5.filter((p) => !(p.qua || p.brk || p.dnf || p.scratched) &&
    (p.parked3w || (p.parked_calls || 0) >= 3) && p.finish && (p.finish <= 3 || (p.beaten ?? 99) <= 3));
  m.last_driver = real.length ? real[0].driver : '';
  const life = h.stats.Life || {}, yr = h.stats[String(year)] || {};
  for (const [key, st] of [['life', life], ['yr', yr]]) {
    const s = st.starts || 0;
    m[`${key}_starts`] = s;
    m[`${key}_wins`] = st.wins || 0;
    m[`${key}_win`] = pct(st.wins || 0, s);
    m[`${key}_top3`] = pct((st.wins || 0) + (st.places || 0) + (st.shows || 0), s);
    m[`${key}_mark`] = st.mark ?? null;
    m[`${key}_mark_trk`] = st.mark_track || '';
    m[`${key}_mark_adj`] = st.mark ? st.mark - offset(st.mark_size ?? 0.625) : null;
  }
  const ys = 0.4 * (m.yr_win || 0) + 0.6 * (m.yr_top3 || 0);
  const ls = 0.4 * (m.life_win || 0) + 0.6 * (m.life_top3 || 0);
  if (m.yr_starts >= 8) m.year_score = ys;
  else if (m.life_starts) { const w = m.yr_starts / 8; m.year_score = w * ys + (1 - w) * ls; }
  else m.year_score = null;
  // small samples (USTA programs print current-meet stats) are pulled toward an average driver / barn
  const toward = (v, n, avg, k = 40) => (v == null ? null : n != null && n < k ? (v * n + avg * (k - n)) / k : v);
  m.driver_udr = toward(h.drv_udr ?? null, h.drv_st, 0.200);
  m.trainer_w = toward(h.trn_w ?? null, h.trn_st, 12);
  m.post_rating = h.post_rating ?? null;
  // speed trend: least-squares slope of speed figures over the last 4 real starts without a break (oldest → newest)
  const tr = real.filter((p) => p.sr && !p.brk && !p.dnf).slice(0, 4).map((p) => p.sr).reverse();
  m.sr_seq = tr;
  if (tr.length >= 3) {
    const n = tr.length, mx = (n - 1) / 2, my = mean(tr);
    let num = 0, den = 0;
    tr.forEach((y, x) => { num += (x - mx) * (y - my); den += (x - mx) ** 2; });
    m.sr_trend = num / den;
  } else m.sr_trend = null;
  // finish-position trend: same least-squares approach over the last 4 real starts without a break/DNF,
  // sign flipped so positive = improving (finish position getting lower/better over time)
  const trF = real.filter((p) => (p.finish || p.field) && !p.brk && !p.dnf).slice(0, 4).map((p) => p.finish || p.field || 8).reverse();
  m.fin_seq = trF;
  if (trF.length >= 3) {
    const n2 = trF.length, mx2 = (n2 - 1) / 2, my2 = mean(trF);
    let num2 = 0, den2 = 0;
    trF.forEach((y, x) => { num2 += (x - mx2) * (y - my2); den2 += (x - mx2) ** 2; });
    m.fin_trend = -(num2 / den2);
  } else m.fin_trend = null;
  // v37 (Marshall): combined Improving/Declining/Steady signal for the Full Race Grid's Trend column — a
  // vote from speed trend and finish-position trend each (-1/0/+1), summed. Reuses the same sr_trend
  // threshold (2.5) that already drives the existing Improving/Declining pro/con text below.
  const trendVote = (v, soft) => (v == null ? 0 : v >= soft ? 1 : v <= -soft ? -1 : 0);
  m.trend_combo = trendVote(m.sr_trend, 2.5) + trendVote(m.fin_trend, 0.6);
  // v41 (Marshall): "falling off a cliff" tier — strict/rare on purpose, requires BOTH the speed-figure
  // slope and the finish-position slope to each be ~3x the normal decline threshold, not just one of them.
  m.trend_cliff = m.sr_trend != null && m.fin_trend != null && m.sr_trend <= -2.5 * 3 && m.fin_trend <= -0.6 * 3;
  m.trend_label = (m.sr_trend == null && m.fin_trend == null) ? null
    : m.trend_cliff ? 'Cliff'
    : m.trend_combo > 0 ? 'Improving' : m.trend_combo < 0 ? 'Declining' : 'Steady';
  // trotters: breaks over the last 10 lines (qualifiers count — manners are manners)
  const l10 = starts.slice(0, 10);
  m.brk_l10 = l10.filter((p) => p.brk).length;
  m.brk_last = !!(starts[0] && starts[0].brk);
  m.lines_n = l10.length;
  // hot / cold: last 30 days vs last 365 (Platinum)
  const shrink = (d, n, k) => (d == null ? null : d * (n / (n + k)));
  m.drv_hot = h.drv30 && h.drv30.st >= 10 && h.drv30.r != null && h.drv_udr != null ? h.drv30.r - h.drv_udr : null;
  m.trn_hot = h.trn30 && h.trn30.st >= 4 && h.trn30.r != null && h.trn_utr != null ? h.trn30.r - h.trn_utr : null;
  m.drv30_st = h.drv30?.st ?? null; m.trn30_st = h.trn30?.st ?? null;
  m.hot_val = m.drv_hot == null && m.trn_hot == null ? null
    : (shrink(m.drv_hot, m.drv30_st || 0, 40) || 0) + 0.8 * (shrink(m.trn_hot, m.trn30_st || 0, 10) || 0);
  // connections & course
  m.conn_bits = []; let cv = 0, cn = 0;
  if (h.drtr && h.drtr.st >= 3 && h.drtr.w != null && h.drv_w != null) {
    const sh = (h.drtr.w * h.drtr.st + h.drv_w * 8) / (h.drtr.st + 8);
    cv += (sh - h.drv_w) / 100; cn++;
    m.combo = { st: h.drtr.st, w: h.drtr.w };
    m.conn_bits.push(`Dr/Tr ${h.drtr.st} starts, ${h.drtr.w}% wins`);
  }
  const trk = h.stats.Track;
  if (trk && trk.starts >= 3 && m.life_top3 != null) {
    const t3 = (100 * (trk.wins + trk.places + trk.shows)) / trk.starts;
    cv += ((t3 - m.life_top3) / 100) * (trk.starts / (trk.starts + 5)); cn++;
    m.course = { ...trk, t3 };
    m.conn_bits.push(`Here: ${trk.starts} starts ${trk.wins}-${trk.places}-${trk.shows}`);
  }
  if (h.new_trainer && h.new_trainer.starts_since <= 1 && h.trn_utr != null) {
    const d = h.trn_utr - h.new_trainer.prev_utr;
    cv += 1.5 * d; cn++;
    m.new_barn = { ...h.new_trainer, d };
    m.conn_bits.push(`${h.new_trainer.starts_since === 0 ? '1st' : '2nd'} start for new barn (was ${h.new_trainer.prev.split(' ').slice(-1)[0]}, UTR ${h.new_trainer.prev_utr.toFixed(3)} → ${h.trn_utr.toFixed(3)})`);
  }
  m.conn_val = cn ? cv : null;
  // off-track ability (only used when the track is Off)
  const off = h.stats.Off;
  m.off_rec = off && off.starts ? off : null;
  if (off && off.starts >= 2 && m.life_top3 != null) {
    const t3 = (100 * (off.wins + off.places + off.shows)) / off.starts;
    m.off_val = ((t3 - m.life_top3) / 100) * (off.starts / (off.starts + 4)) + (h.sire_off && h.sire_off.st >= 50 ? (h.sire_off.w - 13) / 200 : 0);
    m.off_t3 = t3;
  } else m.off_val = h.sire_off && h.sire_off.st >= 50 ? (h.sire_off.w - 13) / 200 : null;
  return m;
}

function norm(vals, higherBetter = true, missing = 0.25) {
  const xs = vals.filter((v) => v != null);
  if (!xs.length) return vals.map(() => missing);
  const lo = Math.min(...xs), hi = Math.max(...xs);
  return vals.map((v) => {
    if (v == null) return missing;
    if (hi === lo) return 0.6;
    const t = (v - lo) / (hi - lo);
    return higherBetter ? t : 1 - t;
  });
}

// v41 (Marshall): Full Race Grid's "Power/Grade" column, rebuilt to be pure data — no model score/rank
// involved at all. Composite of 4 field-relative components, each already real-data metrics computed in
// horseMetrics(): speed (sr_avg, higher better), early (open_q, lower better), middle race (midhalf_q, the
// 1/4-to-3/4-pole stretch, lower better), close (close_q, lower better). Equal-weighted average of the 4
// norm()'d components, 0-100 scale; Grade letter uses the same A/B/C band as before (rank1/ranks2-3/ranks4-6)
// but off THIS ranking, not h.rank. Deliberately separate from h.power/h.grade (score*10 / model-rank), which
// still drive Core Contenders' badges, tags and the ITM-rate-validated grade cutline there — this is a
// different column, different data.
function dataPowerGrade(hs) {
  const speed = norm(hs.map((h) => h.m.sr_avg), true);
  const early = norm(hs.map((h) => h.m.open_q), false);
  const mid = norm(hs.map((h) => h.m.midhalf_q), false);
  const close = norm(hs.map((h) => h.m.close_q), false);
  hs.forEach((h, i) => {
    const has = h.m.sr_avg != null || h.m.open_q != null || h.m.midhalf_q != null || h.m.close_q != null;
    h.dataPower = has ? Math.round(25 * (speed[i] + early[i] + mid[i] + close[i])) : null;
  });
  const byPower = [...hs].filter((h) => h.dataPower != null).sort((a, b) => b.dataPower - a.dataPower);
  byPower.forEach((h, i) => { h.dataGrade = i === 0 ? 'A' : i <= 2 ? 'B' : i <= 5 ? 'C' : null; });
  hs.filter((h) => h.dataPower == null).forEach((h) => { h.dataGrade = null; });
  // v43 (Marshall): adjust each horse's post-position rating (h.m.post_idx, the track win-index number that
  // already drives scoring) by their own opening-quarter speed rank — a fast-opening horse in an outside
  // post is less exposed to that post's usual bias than a slow-opening horse drawn in the very same post, so
  // the post rating shifts toward the field's best (for fast-early horses) or worst (for slow-early horses),
  // scaled to about a third of the field's own best-to-worst post-index spread ("moderate", Marshall's call).
  // Reuses the same `early` rank dataPower already computed above — this is display-only, it doesn't feed
  // back into win_prob (post_idx itself already does that).
  const postVals = hs.map((h) => h.m.post_idx).filter((v) => v != null);
  const postSpread = postVals.length > 1 ? Math.max(...postVals) - Math.min(...postVals) : 0;
  hs.forEach((h, i) => {
    if (h.m.post_idx == null) { h.m.post_adj = null; return; }
    h.m.post_adj = h.m.post_idx + (early[i] - 0.5) * 2 * (postSpread / 3);
  });
}

function driverKey(name) {
  const n = name.replace('(P)', '').replace(/\./g, ' ').trim();
  let last, first;
  if (n.includes(',')) {
    const i = n.indexOf(',');
    last = n.slice(0, i).trim(); first = n.slice(i + 1).trim();
  } else {
    const parts = n.split(/\s+/).filter((x) => !['jr', 'sr', 'iii', 'ii'].includes(x.toLowerCase()));
    if (parts.length === 1) return [parts[0].toLowerCase(), ''];
    first = parts[0]; last = parts[parts.length - 1];
    if (!/^[A-Za-z]+$/.test(last)) last = parts[parts.length - 2];
  }
  last = last ? last.split(/\s+/)[0] : '';
  return [last.toLowerCase(), first ? first[0].toLowerCase() : ''];
}

function sameDriver(a, b) {
  const [la, fa] = driverKey(a), [lb, fb] = driverKey(b);
  if (!la || !lb) return false;
  const lm = la.startsWith(lb) || lb.startsWith(la);
  return lm && (!fa || !fb || fa === fb);
}

export function cardDriverTable(card) {
  const tbl = [];
  for (const r of card.races) for (const h of r.horses) if (h.driver && h.drv_udr != null) tbl.push([h.driver, h.drv_udr]);
  return tbl;
}
function lookupUdr(tbl, name) {
  for (const [n, u] of tbl) if (sameDriver(n, name)) return [n, u];
  return [null, null];
}

// --- simulation: Plackett–Luce via the Gumbel trick, seeded so results are repeatable ---
// v55 (Marshall, Dec 19): place discounts fitted on 481 graded races (Lo/Bacon-Shone style). Without them the
// recalibrated win line overstated exotics (trifecta box said 18.9%, hit 11.4%); with them 11.4% / 11.4%,
// exacta box 19.6% / 19.8%.
export const PLACE_L2 = 0.77, PLACE_L3 = 0.52;
// one row per betting interest: the best-ranked horse of each coupled pair, carrying the pair's win chance
function betInterests(ranked) {
  const seen = new Map();
  for (const h of ranked) {
    const k = betNum(h.pgm), prev = seen.get(k);
    if (prev) prev.win_prob += h.win_prob;
    else seen.set(k, { ...h, coupled_with: null });
  }
  const out = [...seen.values()];
  for (const h of out) {
    const mates = ranked.filter((x) => betNum(x.pgm) === betNum(h.pgm) && x.pgm !== h.pgm);
    if (mates.length) h.coupled_with = mates.map((x) => x.pgm);
  }
  return out.sort((a, b) => b.win_prob - a.win_prob);
}
// v62 (Marshall, Dec 19 — speed): same Plackett-Luce race simulation, rewritten to run ~10x faster.
// Before, every run drew a Gumbel value for all three stages (3 x field size, each two Math.log calls) and then
// sorted the whole field — 40,000 times a race, ~57% of the program's CPU on loading a card. The Gumbel-max trick
// says argmax(log w + Gumbel) is just a weighted draw from w, so the same distribution comes out of drawing
// finishers one at a time from their weights: no logs, no sort, and only the first six places (all anything
// downstream reads). Checked against the old version race by race — every probability matches inside Monte Carlo
// error, with the same star ratings.
const SIM_PLACES = 6;
// Still 40,000 runs a race: the rewrite is fast enough that cutting the count would only buy ~10% more speed, and
// keeping it holds the hit probabilities as precise as they were. Checked for bias over ten seeds against the old
// version — the two agree to within 1 sigma, so this samples the same distribution, not a changed model.
// v88 (Marshall, Dec 28 — speed): the result depends only on the ranked win chances (the seed is fixed), so a race whose
// chances haven't moved gets its last result back instead of another 40,000 runs. Everything below reads it, nothing
// writes to it. The key is the chances at full precision: any change at all, however small, runs it again.
const SIM_MEMO = new Map(), SIM_KEEP = 600;
function simulate(ranked) {
  const key = ranked.map((h) => h.win_prob).join();
  let res = SIM_MEMO.get(key);
  if (res) SIM_MEMO.delete(key); else res = runSim(ranked);
  SIM_MEMO.set(key, res);   // most recently used last
  if (SIM_MEMO.size > SIM_KEEP) SIM_MEMO.delete(SIM_MEMO.keys().next().value);
  return res;
}
export function runSim(ranked, n = 40000, seed = 7) {
  let sd = seed >>> 0;
  const k = ranked.length;
  const P = Math.min(SIM_PLACES, k);
  // weights per stage: winner by win chance, 2nd and 3rd-onward by the discounted strengths (PLACE_L2/PLACE_L3)
  const w1 = new Float64Array(k), w2 = new Float64Array(k), w3 = new Float64Array(k);
  for (let i = 0; i < k; i++) {
    const p = Math.max(ranked[i].win_prob, 0);
    w1[i] = p; w2[i] = p ** PLACE_L2; w3[i] = p ** PLACE_L3;
  }
  const cnt = new Uint32Array(k * k);
  const c = { key234: 0, key23: 0, box3: 0, box4: 0, straight: 0, exKey: 0, exBox3: 0, exBox2: 0, sfKey: 0, sfBox4: 0, sfKey3: 0 };
  const near = new Array(k).fill(0);
  const tri = new Uint32Array(4096);   // exact 1-2-3 orders, index a*256+b*16+c (ranked indices)
  const order = new Int32Array(P);
  // v88: the weight left in the field depends only on who has already finished, so each total is added up once per
  // group of finishers (in the same horse order as before, so it is the same number to the last bit) and looked up after
  const small = k <= 16, left2 = small ? new Float64Array(1 << k).fill(-1) : null, left3 = small ? new Float64Array(1 << k).fill(-1) : null;
  const sumLeft = (w, mask) => { let t = 0; for (let i = 0; i < k; i++) if (!(mask & (1 << i))) t += w[i]; return t; };
  const tot1 = sumLeft(w1, 0);
  for (let s = 0; s < n; s++) {
    let mask = 0;
    for (let j = 0; j < P; j++) {
      const w = j === 0 ? w1 : j === 1 ? w2 : w3;
      let tot;
      if (j === 0) tot = tot1;
      else if (small) { const T = j === 1 ? left2 : left3; tot = T[mask]; if (tot < 0) tot = T[mask] = sumLeft(w, mask); }
      else tot = sumLeft(w, mask);
      let pick = -1;
      if (tot > 0) {
        sd = (sd + 0x6D2B79F5) | 0;   // mulberry32, written out in place
        let z = Math.imul(sd ^ (sd >>> 15), 1 | sd);
        z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z;
        let x = (((z ^ (z >>> 14)) >>> 0) / 4294967296) * tot;
        for (let i = 0; i < k; i++) {
          if (mask & (1 << i)) continue;
          x -= w[i];
          if (x <= 0) { pick = i; break; }
        }
      }
      if (pick < 0) for (let i = 0; i < k; i++) if (!(mask & (1 << i))) { pick = i; break; }   // all-zero weights, or rounding
      mask |= 1 << pick; order[j] = pick;
      cnt[pick * k + j]++;
      if (pick >= 1 && pick <= 4 && Math.abs(j - pick) <= 1) near[pick]++;
    }
    const o1 = order[0], o2 = order[1], o3 = P > 2 ? order[2] : -1, o4 = P > 3 ? order[3] : -1;
    if (k >= 3 && k <= 16) tri[o1 * 256 + o2 * 16 + o3]++;
    const in123 = (x) => x >= 1 && x <= 3;
    if (o1 === 0 && in123(o2) && in123(o3)) c.key234++;
    if (o1 === 0 && (o2 === 1 || o2 === 2) && (o3 === 1 || o3 === 2)) c.key23++;
    if (o1 < 3 && o2 < 3 && o3 >= 0 && o3 < 3) c.box3++;
    if (o1 < 4 && o2 < 4 && o3 >= 0 && o3 < 4) c.box4++;
    if (o1 === 0 && o2 === 1 && o3 === 2) c.straight++;
    if (o1 === 0 && (o2 === 1 || o2 === 2)) c.exKey++;
    if (o1 < 3 && o2 < 3) c.exBox3++;
    if (o1 < 2 && o2 < 2) c.exBox2++;
    if (k >= 5) {
      const in1to4 = (x) => x >= 1 && x <= 4;
      if (o1 === 0 && in1to4(o2) && in1to4(o3) && in1to4(o4)) c.sfKey++;
      if (o1 < 4 && o2 < 4 && o3 < 4 && o4 >= 0 && o4 < 4) c.sfBox4++;
      if (o1 === 0 && in123(o2) && in123(o3) && in123(o4)) c.sfKey3++;
    }
  }
  const posCount = Array.from({ length: k }, (_, i) => Array.from(cnt.subarray(i * k, i * k + k)));
  const res = { n };
  res.pos_prob = posCount.map((row) => row.slice(0, Math.min(k, 6)).map((x) => x / n));
  res.top5_prob = posCount.map((row) => row.slice(0, 5).reduce((a, b) => a + b, 0) / n);
  res.top3_prob = posCount.map((row) => row.slice(0, 3).reduce((a, b) => a + b, 0) / n);
  res.key_1_over_234 = c.key234 / n; res.key_1_over_23 = c.key23 / n;
  res.box3 = c.box3 / n; res.box4 = c.box4 / n; res.straight = c.straight / n;
  res.ex_key_1_over_23 = c.exKey / n; res.ex_box3 = c.exBox3 / n; res.ex_box2 = c.exBox2 / n;
  res.sf_key_1_over_2345 = k >= 5 ? c.sfKey / n : 0; res.sf_box4 = k >= 5 ? c.sfBox4 / n : 0; res.sf_key_1_over_234 = k >= 5 ? (c.sfKey3 || 0) / n : 0;
  const nr = [];
  for (let i = 1; i < Math.min(5, k); i++) nr.push(near[i] / n);
  res.undercard_near = nr.length ? nr.reduce((a, b) => a + b, 0) / nr.length : 0;
  res.tri = (a, b, c) => tri[a * 256 + b * 16 + c] / n;
  return res;
}

// v102 (Marshall, Dec 30): undercard stars now answer one question: how likely are at least two of our 2nd, 3rd and 4th
// picks to finish in the top 3, in any order, whoever wins. On 919 graded races the five bands came in at 33%, 45%, 47%,
// 60% and 73%. The old measure (each of picks 2-5 within one spot of where we had him) is kept as race.depth: the
// low-confidence note and the card plan were set on it.
const UNDER_CUTS = [0.35, 0.42, 0.49, 0.56];
const underStars = (u) => 1 + UNDER_CUTS.filter((c) => u >= c).length;
// Exact chances from a list of win chances, no simulation: each horse's chance of a top 3 finish, and the chance that two
// or more of the horses ranked 2nd to 4th get there. Same 2nd and 3rd place model as the simulation. Checked on 919
// races: horses we gave 55% hit the top 3 62% of the time, 75% -> 71%, 25% -> 25%, 15% -> 12%.
export function top3Odds(ps) {
  const k = ps.length, t3 = new Array(k).fill(0); let two = 0;
  if (k < 3) return { t3: t3.fill(1), two: 0 };
  const tot = ps.reduce((a, p) => a + Math.max(p, 0), 0) || 1, w1 = ps.map((p) => Math.max(p, 1e-9) / tot), w2 = w1.map((p) => p ** PLACE_L2), w3 = w1.map((p) => p ** PLACE_L3);
  const s2 = w2.reduce((a, x) => a + x, 0), s3 = w3.reduce((a, x) => a + x, 0), mid = (i) => (i >= 1 && i <= 3 ? 1 : 0);
  for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) {
    if (b === a) continue;
    const pb = w1[a] * (w2[b] / (s2 - w2[a])), left = s3 - w3[a] - w3[b];
    for (let c = 0; c < k; c++) {
      if (c === a || c === b) continue;
      const q = pb * (w3[c] / left); t3[a] += q; t3[b] += q; t3[c] += q;
      if (mid(a) + mid(b) + mid(c) >= 2) two += q;
    }
  }
  return { t3: t3.map((x) => Math.min(1, x)), two };
}
function depthConf(sim) {
  const u = sim.undercard_near;
  // v55: cuts moved with the place-discounted simulation so the star mix stays the same (old 0.433/0.458/0.48/0.53)
  for (const [stars, cut] of [[1, 0.435], [2, 0.461], [3, 0.488], [4, 0.548]]) if (u < cut) return stars;
  return 5;
}

// v18: winner stars follow the win chance, so they always agree with the key rule (over 30% = key, v38):
// 5 = 37%+, 4 = over 30%, 3 = 22%+, 2 = 19%+, 1 = less. One star off when there is little to go on.
// v48 (Marshall, Dec 14): re-cut after the backtest review (343 graded races) found 1-3 star barely
// separated in practice (20.9% / 22.0% / 22.9% actual win rate) while the raw win_prob calibration curve
// underneath clearly does (10-20% bucket → 15.2% actual, 20-30% → 28.8%, 30-40% → 41.7%, 40-50% → 52.9%).
// Two changes: the top two bands now track that calibration curve directly (5★ at 40%+ instead of 37%+,
// matching where real win rate hits ~53%; 4★ at 30%+ matching ~42%), and the "close second horse" demotion
// is tightened (0.9 → 0.95) so it stops pulling as many real 3-star reads down into the 1-2 star pool, which
// is likely what was flattening the bottom of the scale. Provisional — re-check once enough post-trainer-
// weight-change (see DEFAULT_WEIGHTS.trainer) races are graded, since that change shifts win_prob itself.
function confidence(ranked) {
  if (ranked.length < 2) return 3;
  const p = ranked[0].win_prob, top = ranked[0].m;
  let c = p >= 0.40 ? 5 : p >= 0.30 ? 4 : p >= 0.23 ? 3 : p >= 0.16 ? 2 : 1;
  if (ranked[1].win_prob >= p * 0.95 && c > 1 && c < 4) c -= 1;                      // a second horse right with him
  if (top.clean_n <= 2 || top.stale || top.brk_l5 >= 2) c -= 1;
  return Math.max(1, Math.min(5, c));
}

// "50 CENT", "20 CENT", "$1", "$2", "$.50", "$1.00", "$.10" … → dollars
const BASE_RE = '(\\d+ CENT|\\$\\d*\\.\\d+|\\$\\d+(?:\\.\\d+)?)';
function baseValue(t) {
  if (!t) return null;
  const c = t.match(/^(\d+) CENT$/);
  if (c) return +c[1] / 100;
  const v = parseFloat(t.replace('$', ''));
  return isFinite(v) && v > 0 ? v : null;
}
export function wagerBase(race, name) {
  const w = race.wagers || '';
  if (!w.includes(name)) return null;
  const m = w.match(new RegExp(BASE_RE + '\\s*-?\\s*' + name));
  return (m && baseValue(m[1])) || (race.mins || {})[name.toLowerCase()] || 1.0;   // v95: the track's known minimum when none is printed
}
// v95: Super High Five goes by several names. null when the race doesn't list it
export function high5Base(race) {
  const m = (race.wagers || '').match(new RegExp('(?:' + BASE_RE + '\\s*-?\\s*)?(?:(?:SUPER|JACKPOT)\\s+)?(?:\\bHI(?:GH)?[-\\s]?(?:5|FIVE)\\b|PENTAFECTA)'));
  if (!m) return null;
  const b = baseValue(m[1]), k = (race.mins || {}).high5;
  return { base: b || k || 1, printed: !!(b || k) };
}

// Marshall (Nov 16): key the top pick when he's over 25% to win, otherwise box the best picks.
// v38 (Dec 2): raised to 30% (Marshall's call) — also moved the 5-star cutoff to 37% so the
// 4-star band (over 30% but under 5-star) doesn't collapse to a near-unused 2-point sliver.
// v69: sharpening exponent on the finished line — see the note in the scoring step below.
// v85 (Marshall, Dec 28): 1.4 → 1.2. Over the 297 races since Dec 19 the shown top pick averaged 42.4% and won 37.0%;
// at 1.2 it averages 38.1%, and 1.2 has the best fit of 1.0–1.4. Display only, as before: no pick, star or bet moves.
// v101: 1.2 → 1.15 with the 50% morning-line share: shown 39.3% on average, won 39.7% over 317 races.
export const CAL_GAMMA = 1.15;
export const KEY_AT = 0.30;
// v68 (Marshall, Dec 20): above this the straight win bet is still shown but flagged as no value. Over the Dec 19
// payouts the 30-35% band returned +3.1% while 40-50% returned about -60%: those picks win more often and pay
// too little to cover it. The pick and the exotics are unchanged — only the win bet carries the warning.
export const WIN_MAX = 0.40;
// v47 (Marshall, Dec 14): a second, higher bar just for exotics — the win-pick grading and the 5-star
// confidence cutoff stay on KEY_AT (30%). A trifecta/exacta only gets keyed when the top horse clears
// KEY_AT_EXOTIC (33.5%) on his own; short of that, box the top 2 (exacta) / top 3 (trifecta) by rank —
// no more CLUSTER detection, this replaces it with Marshall's simpler two-state system.
// v56 (Marshall, Dec 19): 33.5% → 45%. On the recalibrated (honest) line, keying at 33.5–40% hit the trifecta
// 2.9% vs 11.7% for boxing the top 3; at 45%+ the 4-combo key beats the 6-combo box per dollar (14.2% vs 16.0%).
export const KEY_AT_EXOTIC = 0.45;
// v61: keying is a betting decision, so it reads the interest list — a coupled entry's two horses count as one
const keyWinnerExotic = (race) => (race.betRanked || race.ranked).length >= 2 && (race.betRanked || race.ranked)[0].win_prob >= KEY_AT_EXOTIC;
// confidence /5 for a ticket, from the model's chance it hits
const starsFor = (hit, cuts) => 1 + cuts.filter((c) => hit >= c).length;
// v55/v56: re-cut to fifths on 481 graded races with the recalibrated line + place discounts + the 45% exotic key
// bar. Checked against results: 5★ trifectas hit 23.7% (model 19.0%), 5★ exactas 34.7% (32.6%).
const EX_CUTS = [0.126, 0.166, 0.212, 0.269], TRI_CUTS = [0.069, 0.093, 0.116, 0.15];
// Exact combo hit probability for ANY trifecta leg construction (key/cluster/overlay alike),
// reusing the same validated Plackett-Luce simulation every other trifecta number already comes from
// (race.sim.tri — exact 1-2-3 finish orders over 40,000 draws) rather than approximating a new one.
function triLegsHit(race, legs) {
  const tri = race.sim.tri;
  const [A, B, C] = legs;
  let p = 0;
  for (const a of A) for (const b of B) { if (b === a) continue; for (const c of C) { if (c === a || c === b) continue; p += tri(a, b, c); } }
  return p;
}

// v39 (Marshall, Dec 5): a suggested overall $ stake per ticket, scaled by the ticket's own /5 confidence
// (the same rating every ticket already carries) — independent of its combos×base total, which is untouched.
// This is "how much would I actually put on this," sitting alongside the existing $50 card-plan fill, not a
// replacement for it or for how any ticket itself is built.
const STAKE_UNIT = 2;
const STAKE_MULT = { 1: 0.5, 2: 1, 3: 1.5, 4: 2, 5: 3 };
export function suggestedStake(t) {
  if (!t || !t.conf) return null;
  return Math.round(STAKE_UNIT * STAKE_MULT[t.conf] * 2) / 2;   // nearest 50 cents
}

// number of distinct tickets a set of legs covers (each finisher must be a different horse)
export function countCombos(legs) {
  let n = 0;
  const walk = (i, used) => {
    if (i === legs.length) { n++; return; }
    for (const x of legs[i]) if (!used.includes(x)) walk(i + 1, [...used, x]);
  };
  walk(0, []);
  return n;
}
export function legsHit(legs, fin) {
  // v114: when both halves of an entry finish in the order, the pools pay on the next different number
  if (legs) { const seen = new Set(); fin = fin.filter((x) => !seen.has(betNum(x)) && seen.add(betNum(x))); }
  if (!legs || fin.length < legs.length) return null;
  // v61: a coupled entry (1 / 1A) is one betting interest — either horse finishing there cashes the ticket
  return legs.every((leg, i) => leg.some((x) => betNum(x) === betNum(fin[i])));
}
export function legsText(legs) {
  const same = legs.every((l) => l.length === legs[0].length && l.every((x) => legs[0].includes(x)));
  if (same && legs[0].length > 1) return legs[0].map(PL).join('-') + ' box';
  if (legs.every((l) => l.length === 1)) return legs.map((l) => PL(l[0])).join('-');
  return legs.map((l) => l.map(PL).join(',')).join(' / ');
}

// v47 (Marshall, Dec 14): simplified to two states, no more CLUSTER detection. A true standout
// (KEY_AT_EXOTIC, 33.5%+ to win) gets keyed: win horse on top, #2/#3 for 2nd, #2/#3/#4 added in for 3rd.
// Short of that, box the top 3 by rank — the race's own order is the box, nothing else to detect.
function trifectaCall(race) {
  const rk = race.betRanked, s = race.sim, base = wagerBase(race, 'TRIFECTA') ?? 1.0;
  const pg = (i) => rk[i].pgm;
  if (rk.length < 3) return { type: 'N/A', text: 'field too small', combos: 0, cost: 0, hit: 0, base, legs: null, strength: '' };
  const pc = (i) => Math.round((rk[i] ? rk[i].win_prob : 0) * 100);
  const caution = race.confidence <= 2 && race.depth <= 2;
  if (keyWinnerExotic(race) && rk.length >= 4) {
    const second = [pg(1), pg(2)], third = [pg(1), pg(2), pg(3)];
    const legs = [[pg(0)], second, third];
    // v55 fix: triLegsHit works in ranked indices (race.sim.tri), not program numbers — passing the pgm legs
    // (since v47) looked up the wrong cells and left every keyed trifecta at ~0% / 1★.
    const hit = triLegsHit(race, [[0], [1, 2], [1, 2, 3]]);
    return { type: 'KEY', text: `#${PL(pg(0))} key / ${second.map((x) => '#' + PL(x)).join(',')} for 2nd / add #${PL(pg(3))} for 3rd`, legs, combos: countCombos(legs), cost: countCombos(legs) * base, hit, base, caution, conf: starsFor(hit, TRI_CUTS),
      strength: `Winner ${pc(0)}% to win (${Math.round(KEY_AT_EXOTIC * 100)}%+) — key him, #${PL(pg(1))}/#${PL(pg(2))} for 2nd, #${PL(pg(1))}/#${PL(pg(2))}/#${PL(pg(3))} for 3rd.` };
  }
  const top = [pg(0), pg(1), pg(2)];
  // v77 (Marshall, Dec 23): v68's box-to-key conversion is reverted. Over the 43 races it converted it returned
  // -64.1% against +5.2% had they stayed boxes, about $124 across four nights, and the key beat the box in only
  // 21% of 3,000 bootstrap resamples. The +16.5% for KEY that motivated it was a selection effect: the engine
  // keys only when it already has a standout over 45%, so that figure measured confident races, not the effect
  // of forcing a key onto a race the engine wanted to box. A box stays a box at every price.
  const legs = [top, top, top];
  return { type: 'BOX', text: top.map((x) => '#' + PL(x)).join('-') + ' box', legs, combos: 6, cost: 6 * base, hit: s.box3, base, caution, conf: starsFor(s.box3, TRI_CUTS),
    strength: `No standout at ${Math.round(KEY_AT_EXOTIC * 100)}%+ (top horse ${pc(0)}%) — box our top three in the order we have them, #${top.map(PL).join('-#')}.` };
}

function exactaCall(race) {
  const rk = race.betRanked, s = race.sim, base = wagerBase(race, 'EXACTA');
  const pg = (i) => rk[i].pgm;
  const b = base ?? 1;
  if (rk.length < 3) return { type: 'N/A', text: 'field too small', combos: 0, cost: 0, hit: 0, base: b, legs: null };
  if (race.trifecta.type === 'KEY') return { type: 'KEY', text: `#${PL(pg(0))} key over #${PL(pg(1))}, #${PL(pg(2))}`, legs: [[pg(0)], [pg(1), pg(2)]], combos: 2, cost: 2 * b, hit: s.ex_key_1_over_23, base: b, conf: starsFor(s.ex_key_1_over_23, EX_CUTS) };
  const top = [pg(0), pg(1)];
  return { type: 'BOX', text: top.map((x) => '#' + PL(x)).join('-') + ' box', legs: [top, top], combos: 2, cost: 2 * b, hit: s.ex_box2, base: b, conf: starsFor(s.ex_box2, EX_CUTS) };
}

function superfectaCall(race) {
  const rk = race.betRanked, s = race.sim, base = wagerBase(race, 'SUPERFECTA');
  const pg = (i) => rk[i].pgm;
  if (base == null || rk.length < 5) return { type: 'N/A', text: 'not offered', combos: 0, cost: 0, hit: 0, base, legs: null };
  // Marshall (Nov 6): superfecta only when we're strong enough to key, and keep it cheap —
  // top pick over the next three (6 combos), never a 24-combo box.
  // Marshall (Nov 16): only with a key AND at least two strong horses behind him (each 14%+ to win)
  const strong2 = rk[1].win_prob >= 0.14 && rk[2].win_prob >= 0.14;
  if (race.trifecta.type === 'KEY' && strong2) {
    const u = [pg(1), pg(2), pg(3)];
    return { type: 'KEY', text: `#${PL(pg(0))} over ${u.map((x) => '#' + PL(x)).join(', ')}`, legs: [[pg(0)], u, u, u], combos: 6, cost: 6 * base, hit: s.sf_key_1_over_234, base };
  }
  return { type: 'PASS', text: 'pass', combos: 0, cost: 0, hit: s.sf_key_1_over_234, base, legs: null, why: race.trifecta.type === 'KEY' ? 'needs two strong horses behind the key' : 'only played when the trifecta is a key' };
}

// v39 (Marshall, Dec 5): a ticket deliberately built around a horse the market is mispricing, even when our
// own numbers don't have it in the top 3 — reuses the existing good-value definition (valueCall(), same bar
// the Value tile already flags elsewhere) rather than inventing a new price-finding step. Only exists when
// such a horse is genuinely sitting outside the top 3; otherwise there's nothing real to build around, so
// race.overlay is null rather than forcing a ticket on a race that doesn't have one.
function overlayCall(race) {
  const rk = race.betRanked;   // v61: bettable interests — a coupled entry can't fill two spots on one ticket
  if (rk.length < 4) return null;
  const candidates = rk.filter((h) => h.value_win === 'good' && h.rank > 3).sort((a, b) => b.win_ratio - a.win_ratio);
  if (!candidates.length) return null;
  const ov = candidates[0];
  const oi = rk.findIndex((h) => h.pgm === ov.pgm);
  const all = Array.from({ length: rk.length }, (_, i) => i);
  const top = rk[0], second = rk[1];
  const exBase = wagerBase(race, 'EXACTA') ?? 1;
  const triBase = wagerBase(race, 'TRIFECTA') ?? 1.0;
  // exacta: top pick over the value horse, straight (1 combo) — cheap, backs the market's mispricing
  const exHit = triLegsHit(race, [[0], [oi], all]);
  // trifecta: top two picks plus the value horse, boxed among themselves (6 combos) — lets the overlay
  // land in any of the three spots rather than betting on exactly where
  const box = [0, 1, oi];
  const triHit = triLegsHit(race, [box, box, box]);
  const why = `#${PL(ov.pgm)} is rated rank ${ov.rank} by our numbers but priced at ${ov.ml} on the morning line — our own line has him around ${ov.line}.`;
  return {
    pgm: ov.pgm, why,
    exacta: { type: 'OVERLAY', text: `#${PL(top.pgm)} over #${PL(ov.pgm)}`, legs: [[top.pgm], [ov.pgm]], combos: 1, cost: 1 * exBase, hit: exHit, base: exBase, conf: starsFor(exHit, EX_CUTS) },
    trifecta: { type: 'OVERLAY', text: `#${PL(top.pgm)}, #${PL(second.pgm)}, #${PL(ov.pgm)} box`, legs: [[top.pgm, second.pgm, ov.pgm], [top.pgm, second.pgm, ov.pgm], [top.pgm, second.pgm, ov.pgm]], combos: 6, cost: 6 * triBase, hit: triHit, base: triBase, conf: starsFor(triHit, TRI_CUTS) },
  };
}

// Morning-line probabilities, normalized so they add to 100% across the starters.
function marketProbs(ranked) {
  const raw = ranked.map((h) => { const d = h.live_dec ?? h.ml_dec; return d != null && d >= 0 ? 1 / (d + 1) : null; });
  const known = raw.filter((x) => x != null);
  if (known.length < Math.max(2, ranked.length - 1)) return null;
  const fill = known.length < raw.length ? Math.min(...known) * 0.6 : 0;
  const tot = raw.reduce((a, x) => a + (x ?? fill), 0);
  return { probs: raw.map((x) => (x ?? fill) / tot), overround: tot };
}

// Standard morning-line odds ladder (odds-to-1)
const LADDER = [[1, 9], [1, 5], [2, 5], [1, 2], [3, 5], [4, 5], [1, 1], [6, 5], [7, 5], [3, 2], [8, 5], [9, 5], [2, 1], [5, 2], [3, 1],
  [7, 2], [4, 1], [9, 2], [5, 1], [6, 1], [7, 1], [8, 1], [10, 1], [12, 1], [15, 1], [20, 1], [30, 1], [50, 1], [99, 1]];
export function toLine(dec) {
  let best = LADDER[0], bd = Infinity;
  for (const [a, b] of LADDER) { const d = Math.abs(Math.log((a / b) + 1) - Math.log(dec + 1)); if (d < bd) { bd = d; best = [a, b]; } }
  return { dec: best[0] / best[1], text: `${best[0]}-${best[1]}` };
}

// v102 (Marshall, Dec 30): the value tags are for horses to use underneath a key or in a box, so they go by the top 3, not
// the win. Our numbers alone against the odds, each turned into a top 3 chance the same way. On 360 races, against horses
// at the same morning line and field size (about 190 races from Dec 23 on give the same picture):
//   good  ours at least 1.25x the odds', and 25%+ to hit the top 3 with the morning line counted: 46% hit, 32% expected
//   big   the same at 1.5x: 46% hit, 28% expected
//   poor  ours at most 0.7x, on horses 8-1 or shorter: 36% hit, 47% expected
// Our own top pick is never tagged; he is the one on top.
export const UND_GOOD = 1.25, UND_BIG = 1.5, UND_MIN = 0.25, UND_POOR = 0.7, UND_ML = 8;
// rows in ranked order: { pgm, own, mkt, dec, t3 } = our win chance alone, the odds' win chance, odds to 1, shown top 3
export function underFlags(rows) {
  if (rows.length < 4 || rows.some((x) => !(x.own >= 0) || x.mkt == null)) return { good: [], bad: [], info: new Map() };
  const own = top3Odds(rows.map((x) => x.own)).t3, mk = top3Odds(rows.map((x) => x.mkt)).t3;
  const xs = rows.map((x, i) => ({ ...x, mt3: mk[i], ratio: own[i] / Math.max(mk[i], 1e-6), i })), info = new Map(xs.map((x) => [x.pgm, x]));
  const out = xs.filter((x) => x.i > 0 && x.dec != null);
  return { info, good: out.filter((x) => x.ratio >= UND_GOOD && x.t3 >= UND_MIN).sort((a, b) => b.ratio - a.ratio).slice(0, 3).map((x) => x.pgm),
    bad: out.filter((x) => x.ratio <= UND_POOR && x.dec <= UND_ML).sort((a, b) => a.ratio - b.ratio).slice(0, 2).map((x) => x.pgm) };
}

// Our line: the numbers' win chances written as a morning line (same track take as this race's ML),
// so it reads like the program: 10-1 on the ML vs 5-1 on our line = good value.
function valueCall(race) {
  const rk = race.ranked;
  const mk = marketProbs(rk);
  const OR = mk ? Math.max(1.0, mk.overround) : 1.2;
  for (const h of rk) {
    const ln = toLine(1 / ((h.own_prob ?? h.win_prob) * OR) - 1);
    h.mkt_dec = h.live_dec ?? h.ml_dec;
    h.line_dec = ln.dec; h.line = ln.text;
    h.ml_prob = null; h.value = null; h.value_ratio = null; h.value_win = null; h.win_ratio = null; h.ml_t3 = null; h.value_big = false;
  }
  race.value_win = { good: [], bad: [] };
  if (!mk) return { good: [], bad: [] };
  rk.forEach((h, i) => { h.ml_prob = mk.probs[i]; });
  const has = (h) => h.mkt_dec != null;
  // good: ML at least 1.75× our line and 2+ points longer (e.g. ML 10-1, our line 5-1)
  const good = rk.filter((h) => has(h) && h.mkt_dec >= 1.75 * h.line_dec && h.mkt_dec - h.line_dec >= 2)
    .map((h) => ((h.win_ratio = h.mkt_dec / h.line_dec), h)).sort((a, b) => b.win_ratio - a.win_ratio).slice(0, 3);
  // bad: our line at least 3× the ML and 2+ points longer, on horses 8-1 or shorter (e.g. ML 3-1, our line 9-1).
  // v55 (Marshall, Dec 19): 2× → 3×. At 2× the flagged horses won 16.6% against an ML-implied 18.1% — the flag
  // was mostly wrong. At 3× (on the recalibrated line) they won 12.7% against an ML-implied 20.1%.
  const bad = rk.filter((h) => has(h) && h.mkt_dec <= 8 && h.line_dec >= 3 * h.mkt_dec && h.line_dec - h.mkt_dec >= 2)
    .map((h) => ((h.win_ratio = h.line_dec / h.mkt_dec), h)).sort((a, b) => b.win_ratio - a.win_ratio).slice(0, 2);
  // the win-price flags. Nothing on the page shows them now; the favorite rating and the Pick 3/4/5 calls still use them
  for (const h of good) h.value_win = 'good';
  for (const h of bad) h.value_win = 'bad';
  race.value_win = { good: good.map((h) => h.pgm), bad: bad.map((h) => h.pgm) };
  const u = underFlags(rk.map((h) => ({ pgm: h.pgm, own: h.own_prob ?? h.win_prob, mkt: h.ml_prob, dec: h.mkt_dec, t3: h.top3 })));
  for (const h of rk) {
    const x = u.info.get(h.pgm); if (x) h.ml_t3 = x.mt3;
    h.value = u.good.includes(h.pgm) ? 'good' : u.bad.includes(h.pgm) ? 'bad' : null;
    if (h.value) { h.value_ratio = h.value === 'good' ? x.ratio : 1 / Math.max(x.ratio, 1e-6); h.value_big = h.value === 'good' && x.ratio >= UND_BIG; }
  }
  return { good: u.good, bad: u.bad };
}

// v34 (Marshall): "is the favorite actually good" — he saw a competitor site flag this and wanted it here too.
// Answers one question: does OUR line back up the market's own favorite (shortest morning-line/live odds), or
// does it think the public is overbetting him? Reuses machinery that already exists rather than inventing new
// scoring: valueCall()'s bad-value flag is the strongest signal (our own line already prices him too short), and
// the 1.35×-clear / 30%-to-key bar is the same one trifectaCall() uses to decide KEY vs BOX, so "STRONG" here
// lines up with races we'd already key on top.
//   STRONG      — the favorite is also our top pick, clear of the next-best horse (1.35×+, same as a KEY trifecta)
//   AVERAGE     — the favorite is our top pick too, but without real separation — a contestable chalk
//   WEAK        — the favorite isn't even our top pick, though we stop short of calling him bad value outright
//   VULNERABLE  — the favorite is one of our flagged bad-value horses (our line already thinks he's overbet)
function favoriteCall(race) {
  const rk = race.ranked;
  const withOdds = rk.filter((h) => h.mkt_dec != null);
  if (!withOdds.length) return { pgm: null, label: null, fade: false, why: 'no morning line or live odds to compare against' };
  const fav = withOdds.reduce((a, b) => (b.mkt_dec < a.mkt_dec ? b : a));
  const isTop = fav.rank === 1;
  const second = rk[1];
  const sep = isTop && second && second.win_prob > 0 ? fav.win_prob / second.win_prob : null;
  let label, why;
  if (fav.value_win === 'bad') {
    label = 'VULNERABLE';
    why = `#${PL(fav.pgm)} is one of our bad-value horses — our own line has him around ${fav.line}, well above his ${toLine(fav.mkt_dec).text} morning line.`;
  } else if (isTop && fav.win_prob > KEY_AT && sep != null && sep >= 1.35) {
    label = 'STRONG';
    why = `#${PL(fav.pgm)} is also our top pick, clear of the field (${Math.round(fav.win_prob * 100)}% vs ${Math.round(second.win_prob * 100)}% for #${PL(second.pgm)}).`;
  } else if (isTop) {
    label = 'AVERAGE';
    why = `#${PL(fav.pgm)} is our top pick too, but without much separation from #${PL(second ? second.pgm : '?')} — a contestable favorite.`;
  } else {
    label = 'WEAK';
    why = `#${PL(fav.pgm)} isn't our top pick — #${PL(rk[0].pgm)} rates higher on our numbers.`;
  }
  return { pgm: fav.pgm, label, fade: label === 'WEAK' || label === 'VULNERABLE', why };
}

// v35 (Marshall, Nov 29): Core Contenders grade/badges — the HarnessElite-style dashboard concept, built as a
// thin re-presentation of fields the engine already trusts (h.score/h.comp/h.m), not a parallel model.
// Grade cutline (A=rank1, B=ranks2-3, C=ranks4-6, none=rank7+) is checked against Marshall's 207-race Record
// export (Nov 29): real ITM rate by predicted rank is 65.7% / 55.1% / 30.8% / 12.3% for those four bands, with
// the sharpest break in the data landing right at the B/C line (rank 3 at 51.2% vs rank 4 at 38.2%) — so this
// is validated, not guessed. "Power Rating" (score*10) is a within-race relative number only, not comparable
// race-to-race (the export has no historical score magnitudes to calibrate an absolute scale against).
function bandTier(vals, idx) {
  // simple 4-tier rank banding (best/mid/neutral/worst) used ONLY to decide badge on/off thresholds below —
  // NOT the same algorithm as the Full Race Grid's own color bands (see hvBand() in app.js), which reuses the
  // site's real ahead-count/tie-aware highlights() algorithm for visual coloring. Badges are pass/fail pills,
  // not colored cells, so this simpler rank cut is enough for them.
  const sorted = vals.map((v, i) => ({ v, i })).filter((x) => x.v != null).sort((a, b) => b.v - a.v);
  const rank = sorted.findIndex((x) => x.i === idx) + 1;
  if (rank === 0) return null;
  if (rank === 1) return 'best';
  if (rank <= 3) return 'mid';
  if (rank <= 6) return 'neutral';
  return 'worst';
}
function coreContenders(race) {
  const hs = race.ranked;
  const top3Band = (b) => b === 'best' || b === 'mid';
  const postVals = hs.map((h) => h.comp.post), drvVals = hs.map((h) => h.comp.driver), trnVals = hs.map((h) => h.comp.trainer);
  const t3Vals = hs.map((h) => (h.m.life_starts >= 5 ? h.m.life_top3 : null));
  const trendVals = hs.map((h) => h.comp.trend), earlyVals = hs.map((h) => h.comp.early);
  hs.forEach((h, i) => {
    const sep = i === 0 && hs[1] ? h.win_prob / hs[1].win_prob : null;
    const paceBonus = (h.m.adj || []).some(([k]) => ['lone_speed', 'speed_duel', 'closer_setup'].includes(k));
    const toughBonus = (h.m.tough || []).length > 0;
    const postBand = bandTier(postVals, i), drvBand = bandTier(drvVals, i), trnBand = bandTier(trnVals, i);
    const t3Band = bandTier(t3Vals, i), trendBand = bandTier(trendVals, i), earlyBand = bandTier(earlyVals, i);
    const badges = {
      top3: h.rank <= 3,
      dominant: i === 0 && sep != null && sep >= 1.35,
      fa: top3Band(trendBand),
      sit: paceBonus || toughBonus || top3Band(earlyBand),
      value: h.value === 'good',
      post: top3Band(postBand),
      driver: top3Band(drvBand) || top3Band(trnBand),
      itm: top3Band(t3Band),
    };
    h.grade = h.rank === 1 ? 'A' : h.rank <= 3 ? 'B' : h.rank <= 6 ? 'C' : null;
    h.power = Math.round(h.score * 10);
    h.badges = badges;
    // profile tag: first rule that matches, in priority order
    const isFav = race.fav && race.fav.pgm === h.pgm;
    h.tag = isFav && h.grade !== 'A' ? 'Favorite, Not Our Top Pick'
      : badges.dominant ? 'Dominant Favorite'
      : h.rank === 1 ? 'Leading Chance'
      : badges.fa ? 'On The Improve'
      : badges.itm ? 'Carries Form'
      : badges.sit ? 'Good Trip Shape'
      : h.grade === 'B' ? 'Solid Contender'
      : h.grade === 'C' ? 'Depth Play'
      : null;
  });
}

// ---------------- big pools ----------------
// v88 (Marshall, Dec 28): pools worth a look before the race. Tracks print them next to the bet, each in its own words:
//   "$1 PICK 5 (5-6-7-8-9) **$10,000 GUARANTEED POOL** **MANDATORY PAYOUT**"      Yonkers
//   "50 CENT PICK 4 (6-7-8-9) ($50,000 ESTIMATED POOL) (TAKEOUT 15%)"            Meadowlands
//   "$0.20 $75000 GUAR PICK 5(1-2-3-4-5)"                                        Woodbine
//   "PICK 5 ($3000 GUARANTEED) (1-2-3-4-5)"                                      Monticello
// POOL_MIN is Marshall's number. A carryover gets a lower bar because it is money already lost by earlier bettors and
// added on top of tonight's pool, where a guarantee is mostly tonight's own bets.
export const POOL_MIN = 50000, CARRY_MIN = 10000;
const BET_SRC = '(?:SURVIVOR\\s+)?P(?:IC)?K\\s*[3-9]|(?:JACKPOT\\s+|SUPER\\s+)?HI(?:GH)?[-\\s]?5|PENTAFECTA|SUPERFECTA|TRIFECTA|TRIPLE|EXACTA|(?:DAILY|LATE|EARLY)\\s+DOUBLE|SWINGER|OMNI';
const POOL_WORD = 'GUARANTEED|GUARANTEE|GUAR|GTD|ESTIMATED|EST|CARRY[-\\s]?OVER|JACKPOT|POOL';
const poolBetName = (t) => { const n = t.match(/P(?:IC)?K\s*(\d)/); return n ? `${/SURVIVOR/.test(t) ? 'Survivor ' : ''}Pick ${n[1]}` : /5|PENTA/.test(t) ? 'High 5' : /SUPERFECTA/.test(t) ? 'Superfecta' : null; };
export function racePools(text) {
  const w = String(text || '').toUpperCase().replace(/\s+/g, ' ');
  const bets = [...w.matchAll(new RegExp(BET_SRC, 'g'))].map((m) => ({ at: m.index, end: m.index + m[0].length, name: poolBetName(m[0]) }));
  const found = new Map();
  const add = (at, end, amount, words) => {
    // an amount written right in front of a bet belongs to it; otherwise it describes the bet before it
    const open = /[(*]\s*$/.test(w.slice(0, at)), next = bets.find((b) => b.at >= end), prev = [...bets].reverse().find((b) => b.end <= at);
    const bet = !open && next && /^\s*$/.test(w.slice(end, next.at)) ? next : prev || null;
    if (!bet || !bet.name || !(amount > 0)) return;
    const e = found.get(bet) || { bet: bet.name, pool: 0, carry: 0 };
    if (/CARRY/.test(words)) e.carry = Math.max(e.carry, amount); else { e.pool = Math.max(e.pool, amount); e.est = /EST/.test(words); }
    const nx = bets.find((b) => b.at >= bet.end), seg = w.slice(bet.end, nx ? nx.at : w.length);
    const legs = seg.match(/\((\d{1,2}(?:\s*-\s*\d{1,2})+)\)/);
    e.legs = legs ? legs[1].split('-').map((x) => parseInt(x, 10)) : null; e.mandatory = /MANDATORY/.test(seg);
    found.set(bet, e);
  };
  const used = [];   // words already paired with the amount in front of them ("$12,345 CARRYOVER $2 PICK 3")
  const num = (a, k) => parseFloat(a.replace(/,/g, '')) * (k ? 1000 : 1);
  for (const m of w.matchAll(new RegExp(`\\$\\s?(\\d[\\d,]*(?:\\.\\d+)?)\\s?(K\\b)?\\s*((?:(?:${POOL_WORD})\\b\\s*)+)`, 'g'))) { used.push([m.index, m.index + m[0].length]); add(m.index, m.index + m[0].length, num(m[1], m[2]), m[3]); }
  for (const m of w.matchAll(/((?:GUARANTEED|GUAR|GTD|ESTIMATED|CARRY[-\s]?OVER)(?:\s+POOL)?)\s*(?:OF|IS|:|-|–)?\s*\$\s?(\d[\d,]*(?:\.\d+)?)\s?(K\b)?(?!\s*(?:GUAR|GTD|EST|CARRY))/g)) if (!used.some(([a, b]) => m.index >= a && m.index < b)) add(m.index, m.index + m[0].length, num(m[2], m[3]), m[1]);
  return [...found.values()];
}
export const isBigPool = (x) => x.pool >= POOL_MIN || x.carry >= CARRY_MIN;
export function bigPools(card) {
  const out = [];
  for (const r of card.races) for (const x of racePools(r.wagers)) if (isBigPool(x)) out.push({ ...x, race: r.number });
  return out.sort((a, b) => (b.carry + b.pool) - (a.carry + a.pool) || a.race - b.race);
}

// Multi-race wagers listed in the program header, e.g. "50 CENT PICK 4 (1-2-3-4)".
// v94 (Marshall, Dec 29): minimums for tracks whose program prints none. v95: also used for the bets suggested on race
// pages (his call). Pick 4 is his best guess; no Western card on hand printed it. Races already graded keep their cost.
export const TRACK_MINS = [[/^Western Fair/i, { exacta: 1, trifecta: 0.2, superfecta: 0.2, high5: 0.2, dd: 1, pick3: 1, pick4: 0.2, pick5: 0.2 }],
  [/dover/i, { exacta: 1, trifecta: 1, superfecta: 0.5 }]];   // v121 (Marshall, Dec 31)
export const trackMins = (track) => (TRACK_MINS.find(([re]) => re.test(track || '')) || [, {}])[1];
export function multiRaceBets(card) {
  const mins = trackMins(card.track);
  const out = [];
  const re = new RegExp('(?:' + BASE_RE + '\\s+)?(?:\\$[\\d,]+\\s+(?:GUARANTEED|GUAR|GTD)\\.?\\s+)?((?:1ST HALF\\s+)?(?:DAILY|LATE|EARLY)\\s+DOUBLE|PICK\\s*[3-6])\\s*(?:\\([^)]*GUARANTEE[^)]*\\)\\s*)?(?:-?\\s*\\$[\\d,]+\\s+GUARANTEED?\\s*)?\\(([\\d\\s-]+)\\)', 'g');   // v94: Western prints "PICK 5 - $7500 GUARANTEED(1-2-3-4-5)"
  for (const r of card.races) {
    let m;
    while ((m = re.exec(r.wagers || ''))) {
      const races = m[3].split('-').map((x) => parseInt(x, 10)).filter((x) => x > 0);
      if (races.length < 2) continue;
      let name = m[2].replace(/1ST HALF\s+/, '').replace(/\s+/g, ' ').trim();
      name = name.replace(/^PICK\s*(\d)$/, 'Pick $1').replace(/(\w+) DOUBLE/, (x, a) => a[0] + a.slice(1).toLowerCase() + ' Double');
      // when the program doesn't print a base: $1 for doubles and Pick 3, 50¢ for Pick 4/5/6
      const base = baseValue(m[1]) ?? mins[/Double/.test(name) ? 'dd' : `pick${name.slice(-1)}`] ?? (/Pick [456]/.test(name) ? 0.5 : 1);
      const id = `${name}-${races.join('-')}`;
      if (!out.some((x) => x.id === id)) out.push({ id, name, races, base });
    }
    // v89: Woodbine prints its doubles in words, sometimes with another bet in between: "DAILY DOUBLE & SWINGER (Races 9 and 10)"
    const w = r.wagers || '', dd = /(?<!2ND HALF )DAILY DOUBLE(?!\s*\()/.test(w) || /DAILY DOUBLE\s*\(Races/i.test(w), rs = dd && w.match(/\(Races\s+(\d+)\s+and\s+(\d+)\)/i);
    if (rs) { const races = [+rs[1], +rs[2]], id = `Daily Double-${races.join('-')}`; if (!out.some((x) => x.id === id)) out.push({ id, name: 'Daily Double', races, base: 1 }); }
    // v94: Western's last double, "LATE DOUBLE (Races 12 and 13)"
    const ld = w.match(/LATE DOUBLE\s*\(Races\s+(\d+)\s+and\s+(\d+)\)/i);
    if (ld) { const races = [+ld[1], +ld[2]], id = `Late Double-${races.join('-')}`; if (!out.some((x) => x.id === id)) out.push({ id, name: 'Late Double', races, base: mins.dd ?? 1 }); }
  }
  return out.sort((a, b) => a.races[0] - b.races[0] || a.races.length - b.races.length);
}

// Build a multi-race ticket under a budget: start with the top pick in every leg, then keep adding the
// horse that raises the hit chance most per extra dollar until the next one won't fit.
const PICK_MIN_HIT = { 2: 0.14, 3: 0.08, 4: 0.05, 5: 0.03, 6: 0.02 };
export function buildMultiTicket(races, base, budget, fixed = {}) {
  const legs = races.map((r) => {
    const cand = (r.betRanked || r.ranked).filter((h) => h.win_prob > 0);   // v61: one chip per betting interest — picking #1 already covers #1A
    const fx = fixed[r.number] && fixed[r.number].filter((p) => cand.some((h) => h.pgm === p));
    return { r, cand, sel: fx && fx.length ? cand.filter((h) => fx.includes(h.pgm)) : [cand[0]], locked: !!(fx && fx.length) };
  });
  const cover = (l) => l.sel.reduce((a, h) => a + h.win_prob, 0);
  const combos = () => legs.reduce((a, l) => a * l.sel.length, 1);
  for (;;) {
    let best = null, bestScore = 0;
    const c = combos();
    for (const l of legs) {
      if (l.locked) continue;
      const nxt = l.cand.find((h) => !l.sel.includes(h));
      if (!nxt || cover(l) >= 0.85) continue;
      const newCost = (c / l.sel.length) * (l.sel.length + 1) * base;
      if (newCost > budget + 1e-9) continue;
      const gain = Math.log((cover(l) + nxt.win_prob) / cover(l));
      const costUp = Math.log((l.sel.length + 1) / l.sel.length);
      const sc = gain / costUp;
      if (sc > bestScore) { bestScore = sc; best = [l, nxt]; }
    }
    if (!best || bestScore < 0.12) break;
    best[0].sel.push(best[1]);
  }
  const hit = legs.reduce((a, l) => a * cover(l), 1);
  const mkt = legs.every((l) => l.sel.every((h) => h.ml_prob != null)) ? legs.reduce((a, l) => a * l.sel.reduce((x, h) => x + h.ml_prob, 0), 1) : null;
  const valueLegs = legs.filter((l) => l.sel.length <= 2 && l.sel.some((h) => h.value_win === 'good')).map((l) => l.r.number);
  const n = races.length;
  const minHit = PICK_MIN_HIT[n] ?? 0.03;
  const overlay = mkt ? hit / mkt : null;
  const cost = combos() * base;
  let verdict = 'PASS', why;
  if (!valueLegs.length) why = 'no good-value horse to build it around';
  else if (hit < minHit) why = `too spread out to cover well for $${budget} (${(hit * 100).toFixed(1)}% hit chance)`;
  else if (overlay != null && overlay < 1.3) why = 'the morning line already rates these horses about the same';
  else { verdict = 'PLAY'; why = `built around value in race${valueLegs.length > 1 ? 's' : ''} ${valueLegs.join(', ')}`; }
  return { legs: legs.map((l) => ({ n: l.r.number, sel: l.sel.map((h) => h.pgm), cover: cover(l), locked: l.locked })),
    combos: combos(), cost, hit, mkt, overlay, valueLegs, verdict, why, minHit };
}

// v117: linearScore for one horse with everything that doesn't change worked out first. Returns a function of the extra
// group multipliers; the answer is the same as linearScore(f, base x extra, size)
export function scoreParts(f, base, size = null) {
  const U = { ...DEFAULT_MULT, ...(base || {}) }, B = upgradeBase(f.b, size), m = (k) => (U[k] ?? 1) * (B[k] ?? 1);
  const ks = Object.keys(DEFAULT_WEIGHTS).filter((k) => k !== 'offtrack' || f.off), w = ks.map((k) => DEFAULT_WEIGHTS[k] * (k in U ? m(k) : 1)), c = ks.map((k) => f.c[k] ?? 0.5);
  const as = Object.entries(f.a).map(([g, v]) => [g, v * (g in U ? m(g) : 1), g in U]), off = f.p.breaks * m('breaks') + f.p.layoff * m('layoff') + f.p.thin;
  return (x) => {
    let s = 0, ws = 0;
    for (let i = 0; i < ks.length; i++) { const v = w[i] * (x[ks[i]] ?? 1); ws += v; s += v * c[i]; }
    if (ws > 0) s *= BASE_SUM / ws;
    for (const [g, v, on] of as) s += on ? v * (x[g] ?? 1) : v;
    return s - off;
  };
}
// Score from stored features with any set of multipliers (used to test weight mixes against results).
// v55: size lets pre-v55 snapshots drop the old half-mile tilt (upgradeBase); without it only CAL is added.
export function linearScore(f, mult, size = null) {
  const U = { ...DEFAULT_MULT, ...(mult || {}) }, B = upgradeBase(f.b, size);
  const M = Object.fromEntries(Object.keys(U).map((k) => [k, U[k] * (B[k] ?? 1)]));
  let s = 0, ws = 0;
  for (const k of Object.keys(DEFAULT_WEIGHTS)) {
    if (k === 'offtrack' && !f.off) continue;
    const w = DEFAULT_WEIGHTS[k] * (M[k] ?? 1);
    ws += w;
    s += w * (f.c[k] ?? 0.5);
  }
  if (ws > 0) s *= BASE_SUM / ws;
  for (const [g, v] of Object.entries(f.a)) s += v * (M[g] ?? 1);
  s -= f.p.breaks * M.breaks + f.p.layoff * M.layoff + f.p.thin;
  return s;
}

// Typical post index (% above / below an average post's win rate) by track size, used only when
// nothing better is known. ½: Northfield/Yonkers/Freehold/Flamboro; ⅝: Pocono/Miami Valley/Meadows;
// ⅞: Mohawk + Meadowlands blend (middle posts best); mile: Meadowlands 2026.
export const GENERIC_POST = {
  0.5: [60, 36, 12, 12, -4, -28, -44, -68, -60, -70],
  0.625: [17, 22, 26, 44, 44, -5, -5, -46, -64, -65],
  0.875: [5, 5, 0, 15, 40, 40, 5, -25, -40, -60],
  1: [20, 5, 8, 10, 45, 25, 0, -22, -37, -57],
};
// win index from results you've entered: wins / starts by post, vs the track's average post
export function learnedPostIndex(rp) {
  if (!rp || !rp.starts) return null;
  const W = rp.wins.reduce((a, b) => a + (b || 0), 0), S = rp.starts.reduce((a, b) => a + (b || 0), 0);
  if (!S || !W) return null;
  const avg = W / S;
  return rp.starts.map((st, i) => (st ? { idx: 100 * ((rp.wins[i] || 0) / st / avg - 1), n: st } : null));
}

function postIndex(race, h) {
  const r = postIndexSrc(race, h);
  h.m.post_src = r ? r.src : null;
  return r ? r.v : null;
}
function postIndexSrc(race, h) {
  const ps = race.post_stats && !race.post_stats.generic ? race.post_stats : null, post = h.post_no ?? h.pgm;
  if (ps && ps.trot && race.gait === 'TROT' && ps.trot.win && post >= 1 && post <= ps.trot.win.length && (!ps.trot.starts || ps.trot.starts[post - 1] > 50)) {
    return { v: ps.trot.win[post - 1], src: 'track win index (trotters)' };
  }
  if (ps && ps.fast && ps.fast.win && post >= 1 && post <= ps.fast.win.length) {
    const i = post - 1;
    const src = race.cond === 'off' && ps.off && ps.off.starts && ps.off.starts[i] > 50 ? ps.off : ps.fast;
    if (!src.starts || src.starts[i] > 50) {
      let v = src.win[i];
      if (ps.last30 && ps.last30.starts && ps.last30.starts[i] > 50 && race.cond !== 'off') v = 0.75 * v + 0.25 * ps.last30.win[i];
      return { v, src: 'track win index' };
    }
  }
  if (h.post_rating != null) return { v: h.post_rating, src: 'rating' };
  if (!(post >= 1)) return null;
  const i = post - 1, book = race.book || {};
  // a real post table saved from an earlier program at this track
  const saved = book.post_tm && book.post_tm.fast && book.post_tm.fast.win;
  if (saved && i < saved.length && (!book.post_tm.fast.starts || book.post_tm.fast.starts[i] > 50)) return { v: saved[i], src: 'track win index (saved)' };
  const gen = GENERIC_POST[race.track_size] || GENERIC_POST[0.625];
  const g = gen[Math.min(i, gen.length - 1)];
  // blend in what your results at this track show, as they build up
  const L = learnedPostIndex(book.res_post);
  if (L && L[i]) { const w = L[i].n / (L[i].n + 150); return { v: w * L[i].idx + (1 - w) * g, src: `post index (${L[i].n} starts here + typical)` }; }
  return { v: g, src: `typical ${SIZE_LABEL[race.track_size] || '⅝-mile'} post index` };
}

export function scoreRace(race, { today, year, mult, driverTable, scratched = [], sim = true, cond = 'fast', book = null, books = null, season = true, base = true, temp = 1, blend = ML_BLEND, live = null, liveOpen = null, drivers = null }) {
  race.cond = cond;
  CUR_TEMP = TEMP * (temp || 1);
  race.temp = CUR_TEMP;
  const grp = (key) => (key === 'lone_speed' || key === 'speed_duel' || key === 'closer_setup' ? 'pace'
    : key.startsWith('driver_') ? 'driver_change' : key === 'first_lasix' ? 'lasix' : 'tough_trip');
  let cur = null;
  const A = (key, v) => { const g = grp(key); cur.adjRaw[g] = (cur.adjRaw[g] || 0) + v; return v * (M[g] ?? 1); };
  const hs = race.horses.filter((h) => !scratched.includes(h.pgm));
  if (!race.track_code) {
    const cnt = {};
    for (const h of race.horses) for (const p of h.pp.slice(0, 2)) if (p.track) { const k = trackKey(p.track); cnt[k] = (cnt[k] || 0) + 1; }
    let best = '', bc = 0;
    for (const [k, v] of Object.entries(cnt)) if (v > bc) { best = k; bc = v; }
    race.track_code = best;
  }
  if (race.track_size == null) {
    const sz = {};
    for (const h of race.horses) for (const p of h.pp.slice(0, 5)) if (p.track && trackKey(p.track) === race.track_code) sz[p.size] = (sz[p.size] || 0) + 1;
    const top = Object.entries(sz).sort((a, b) => b[1] - a[1])[0];
    race.track_size = top ? +top[0] : null;
  }
  if (!book && books) book = books[race.track_code] || null;
  race.book = book;
  if (race.track_size == null && TRACK_INFO[race.track_code]) race.track_size = TRACK_INFO[race.track_code].size;
  race.post_scale = POST_SCALE[race.track_size] ?? 2;   // used for wording only — the real post index already carries the size effect
  // v55: CAL (model-level bonus/penalty scaling) always applies, even with the track normal turned off
  const B = withCal(base ? baseMult(race, { today, book, season }) : {});
  race.base_mult = B;
  const U = { ...DEFAULT_MULT, ...(mult || {}) };
  const M = Object.fromEntries(Object.keys(U).map((k) => [k, U[k] * (B[k] ?? 1)]));
  const W = Object.fromEntries(Object.entries(DEFAULT_WEIGHTS).map(([k, v]) => [k, v * (M[k] ?? 1)]));
  if (cond !== 'off') W.offtrack = 0;
  const wsum = Object.values(W).reduce((a, b) => a + b, 0);
  const wnorm = wsum > 0 ? BASE_SUM / wsum : 1;
  // v18: late driver changes entered at the track
  for (const h of race.horses) {
    const d = drivers && drivers[h.pgm];
    if (h._d0 && (!d || d.name !== h.driver)) { Object.assign(h, h._d0); delete h._d0; }
    if (d && !h._d0 && !sameDriver(d.name, h.driver)) {
      h._d0 = { driver: h.driver, drv_udr: h.drv_udr, drv_st: h.drv_st, drv_w: h.drv_w, drv30: h.drv30, drtr: h.drtr };
      Object.assign(h, { driver: d.name, drv_udr: d.udr ?? 0.2, drv_st: d.st ?? null, drv_w: d.w ?? null, drv30: d.drv30 ?? null, drtr: null });
      h.drv_changed = h._d0.driver;
    } else if (!h._d0) delete h.drv_changed;
  }
  for (const h of hs) h.m = horseMetrics(h, race, today, year);
  // v17: leavers = horses that leave at least about half the time once tonight's post is counted
  const early = hs.filter((h) => h.m.leave_t != null && h.m.leave_t >= 0.5 && h.m.clean_n >= 2 && !h.m.stale);
  for (const h of hs) {
    const inside = early.filter((o) => o !== h && o.m.post_no != null && h.m.post_no != null && o.m.post_no < h.m.post_no).length;
    h.m.leavers_inside = inside;
    h.m.early_val = h.m.leave_t == null ? null : h.m.leave_t * Math.max(0.5, 1 - 0.12 * inside);
  }
  race.pace = { early: early.map((h) => h.pgm) };
  const closers = hs.filter((h) => h.m.close_q != null).sort((a, b) => a.m.close_q - b.m.close_q).slice(0, 3);
  for (const h of hs) {
    const m = h.m; m.adj = []; m.adjRaw = {}; cur = m;
    if (early.length === 1 && early.includes(h)) m.adj.push(['lone_speed', A('lone_speed', ADJ.lone_speed)]);
    if (early.length >= 3 && early.includes(h)) m.adj.push(['speed_duel', A('speed_duel', ADJ.speed_duel)]);
    if (early.length >= 3 && closers.includes(h) && (m.open_pos || 0) >= 4.5) m.adj.push(['closer_setup', A('closer_setup', ADJ.closer_setup)]);
    m.drv_change = null;
    if (m.last_driver && h.driver && !sameDriver(h.driver, m.last_driver)) {
      const [, pu] = lookupUdr(driverTable || [], m.last_driver);
      const tu = m.driver_udr;
      m.drv_change = { prev: m.last_driver, prev_udr: pu };
      if (tu != null && pu != null) {
        const d = tu - pu;
        if (d >= 0.10) m.adj.push(['driver_up_big', A('driver_up_big', ADJ.driver_up_big)]);
        else if (d >= 0.05) m.adj.push(['driver_up', A('driver_up', ADJ.driver_up)]);
        else if (d <= -0.05) m.adj.push(['driver_down', A('driver_down', ADJ.driver_down)]);
        m.drv_change.delta = d;
      } else if (tu != null && tu >= 0.30) {
        m.adj.push(['driver_up', A('driver_up', ADJ.driver_up)]);
        m.drv_change.delta = null;
      }
    }
    if (m.tough.length) m.adj.push(['tough_trip', A('tough_trip', Math.min(ADJ.tough_trip_cap, ADJ.tough_trip * m.tough.length))]);
    // v27 (Marshall): a horse making its first start on Lasix gets a slight overall bump.
    if (h.equip_note && /1ST TIME LASIX|FIRST TIME LASIX/i.test(h.equip_note)) m.adj.push(['first_lasix', A('first_lasix', ADJ.first_lasix)]);
  }
  const col = (k) => hs.map((h) => h.m[k]);
  const comp = {
    speed: (() => { const a = norm(col('sr_avg')), b = norm(col('avg_mark'), false), c = norm(col('sr_best')); return a.map((x, i) => 0.55 * x + 0.25 * b[i] + 0.2 * c[i]); })(),
    close: norm(col('close_q'), false), form: norm(col('avg_fin3'), false),
    beaten: norm(col('beaten4'), false), odds: norm(col('odds_val'), true, 0.45), fresh: hs.map((h) => h.m.fresh_val ?? 0.5),
    sizefit: norm(col('sizefit'), true, 0.45),
    early: (() => { const a = norm(col('open_pos'), false), b = norm(col('open_q'), false); return a.map((x, i) => 0.6 * (hs[i].m.early_val ?? 0.25) + 0.2 * x + 0.2 * b[i]); })(),
    class: norm(col('class_val'), true, 0.4), late: norm(col('late_gain'), true, 0.4), year: norm(col('year_score')),
    driver: norm(col('driver_udr')), trainer: norm(col('trainer_w')),
    post: hs.map((h) => { const v = postIndex(race, h); h.m.post_idx = v; return v == null ? 0.5 : Math.max(0, Math.min(1, 0.5 + v / 130)); }),
    trend: norm(col('sr_trend'), true, 0.45), hot: norm(col('hot_val'), true, 0.5), conn: norm(col('conn_val'), true, 0.5),
    offtrack: norm(col('off_val'), true, 0.45),
  };
  hs.forEach((h, i) => {
    const m = h.m;
    let s = 0;
    for (const k of Object.keys(W)) s += W[k] * (comp[k] ? comp[k][i] : 0);
    s *= wnorm;
    const trot = race.gait === 'TROT';
    const brk = trot ? Math.min(16, 5 * m.brk_l5 + 2 * (m.brk_l10 - m.brk_l5) + (m.brk_last ? 3 : 0)) : Math.min(10, 4 * m.brk_l5);
    let lay = 0;
    if (m.days_real != null && m.days_real > 180) lay += m.qual_since ? 6 : 10;
    else if (m.days_real != null && m.days_real > 45) lay += m.qual_since ? 3 : 6;
    if (m.stale) lay += 3;
    const thin = m.clean_n <= 1 ? 4 : 0;
    const pen = brk * M.breaks + lay * M.layoff + thin;
    h.feat = { c: Object.fromEntries(Object.keys(DEFAULT_WEIGHTS).map((k) => [k, comp[k] ? +comp[k][i].toFixed(4) : 0])),
      a: { ...m.adjRaw }, p: { breaks: brk, layoff: lay, thin }, off: cond === 'off', b: B,
      // v27 (Marshall): raw per-factor numbers for the Trends "winners' performance range" stat.
      raw: Object.fromEntries(Object.entries(TREND_RAW).map(([k, { field }]) => [k, m[field] != null ? +(+m[field]).toFixed(3) : null])) };
    const bonus = m.adj.reduce((a, [, v]) => a + v, 0);
    h.score = pyRound(s - pen + bonus, 1);
    h.bonus = bonus; h.penalty = pen;
    h.comp = Object.fromEntries(Object.keys(W).map((k) => [k, comp[k] ? comp[k][i] : 0]));
  });
  let ranked = [...hs].sort((a, b) => b.score - a.score);
  const ex = ranked.map((h) => Math.exp(h.score / CUR_TEMP));
  const tot = ex.reduce((a, b) => a + b, 0);
  ranked.forEach((h, i) => { h.own_prob = ex[i] / tot; h.win_prob = h.own_prob; h.own_rank = i + 1; h.live_dec = live && live[h.pgm] != null ? +live[h.pgm] : null;
    h.live_open_dec = liveOpen && liveOpen[h.pgm] != null ? +liveOpen[h.pgm] : null; });
  // v17: blend our numbers with the public's (morning line, or live odds once you type them in)
  const anyLive = ranked.some((h) => h.live_dec != null);
  const mk0 = marketProbs(ranked);
  const bw = mk0 ? Math.max(0, Math.min(0.8, anyLive ? Math.max(blend ?? 0, LIVE_BLEND) : blend ?? 0)) : 0;
  race.blend = bw; race.live = anyLive;
  if (bw > 0) {
    // morning lines are flatter than the real betting (a 5-2 program favourite wins far more than his line says), so sharpen them
    const sharp = anyLive ? 1 : ML_SHARP;
    const lg = ranked.map((h, i) => (1 - bw) * Math.log(h.own_prob) + bw * sharp * Math.log(mk0.probs[i]));
    const mx = Math.max(...lg), e2 = lg.map((x) => Math.exp(x - mx)), t2 = e2.reduce((a, b) => a + b, 0);
    ranked.forEach((h, i) => { h.win_prob = e2[i] / t2; });
    ranked = [...ranked].sort((a, b) => b.win_prob - a.win_prob);
  }
  // v69 (Marshall, Dec 20): the quoted line came out too flat. Over 4,903 horse-observations in 622 graded races
  // the stated chance was short of the real one everywhere above 15% and long of it below 10% — horses we called
  // 20-30% won 25% of the time, 30-40% won 32%, while horses we called 0-10% won only 61% as often as we said.
  // CAL_GAMMA sharpens the finished line (p^g, renormalised), fitted at 1.4 by 5-fold cross-validation held out
  // by race night: out-of-sample Brier 0.08930 -> 0.08842, and the worst band goes from 39% off to 8% off.
  //
  // Deliberately a DISPLAY calibration only. win_raw keeps the pre-calibration number and every betting decision
  // still runs on it — the key bars, the star cuts and the simulation were all fitted against that scale, and
  // Marshall's instruction was to fix the accuracy without betting the picks any harder. Re-sharpening the scale
  // the bars sit on moved 49% of races over the win bar to 75% and wiped out the keyed exotics entirely, which is
  // exactly the change he didn't ask for. Re-tune the bars on the calibrated scale only with payout data to fit.
  ranked.forEach((h) => { h.win_raw = h.win_prob; });
  if (CAL_GAMMA !== 1) {
    const sh = ranked.map((h) => Math.pow(Math.max(h.win_raw, 1e-12), CAL_GAMMA));
    const ts = sh.reduce((a, b) => a + b, 0) || 1;
    ranked.forEach((h, i) => { h.win_cal = sh[i] / ts; });
  } else ranked.forEach((h) => { h.win_cal = h.win_raw; });
  ranked.forEach((h, i) => { h.fair_odds = 1 / h.own_prob - 1; h.rank = i + 1; h.pick = CUR_TEMP * Math.log(h.win_prob); });
  race.ranked = ranked;
  dataPowerGrade(ranked);
  race.active = hs;
  race.confidence = confidence(ranked);
  race.trip = tripPicture(race, ranked, early);
  if (!sim) return race;
  // v61 (Marshall, Dec 19): exotics are built from betting INTERESTS, not horses. A coupled entry (1 and 1A —
  // same owner/trainer) is a single interest at the window: you cannot box #1 with #1A, the tote won't take it.
  // So the simulation and every ticket run on one row per interest (the better-ranked horse carries the pair's
  // combined win chance). The cards, grid and pros/cons still show both horses separately.
  race.betRanked = betInterests(ranked);
  race.coupled = race.betRanked.length !== ranked.length;
  race.sim = simulate(race.betRanked);
  race.depth = depthConf(race.sim);
  const t3 = top3Odds(ranked.map((h) => h.win_prob)), ub = race.coupled ? top3Odds(race.betRanked.map((h) => h.win_prob)) : t3;
  ranked.forEach((h, i) => { h.top3 = t3.t3[i]; });
  race.under_p = ub.two; race.undercard = race.betRanked.length >= 4 ? underStars(ub.two) : 1;
  race.trifecta = trifectaCall(race);
  race.exacta = exactaCall(race);
  race.superfecta = superfectaCall(race);
  race.value = valueCall(race);
  race.fav = favoriteCall(race);
  race.overlay = overlayCall(race);   // v39: needs race.value's good/bad flags, so it runs right after valueCall
  // v39: suggested $ stake per ticket, sits alongside the existing $50 card-plan fill (see suggestedStake()).
  for (const t of [race.trifecta, race.exacta, race.superfecta, race.overlay && race.overlay.exacta, race.overlay && race.overlay.trifecta]) {
    if (t) t.suggest = suggestedStake(t);
  }
  // v35 (Marshall, Nov 29): longshot straight tickets removed site-wide — replaced by Core Contenders
  // grade/badges below plus the plain-English "Picks to consider" list in app.js. race.longshots is kept as
  // an always-empty array (rather than deleted) so any code still reading r.longshots.length/.map() — the
  // Record page's historical grading of snapshots saved before this change included — degrades to "nothing
  // here" instead of throwing.
  race.longshots = [];
  coreContenders(race);
  for (const h of hs) [h.pros, h.cons] = prosCons(h, hs, race, year);
  return race;
}

// v49 (Marshall, Dec 14): one phase of the race, horse vs horse. key is the display-window stat the Full
// Race Grid already shows (avg_open5/avg_midhalf5/avg_close5) so these numbers trace straight back to a
// column the page already has. "margin" decides who's still "in it" at that point of the race — within
// 0.4 of the best for that phase counts as a real contest, not a token appearance.
const PHASE_MARGIN = 0.4;
function phaseLine(ranked, key) {
  const withVal = ranked.filter((h) => h.m[key] != null).map((h) => ({ pgm: h.pgm, post: h.m.post_no, val: h.m[key] }));
  if (withVal.length < 2) return null;
  withVal.sort((a, b) => a.val - b.val);
  const best = withVal[0].val;
  const contest = withVal.filter((x) => x.val - best <= PHASE_MARGIN);
  return { ranked: withVal, contest, best };
}
// v17 "who gets the trip": projected leader, pocket, first-over and the closer with cover.
// v49 (rework, Marshall, Dec 14): the v48 version led with a rigid "2-3 horses, one from an outside post"
// duel template. Marshall wants it simpler and more honest to how he'd actually read a race: opening ¼ is
// just "who's going for the lead" (however many that is), mid race is "who's moving" (gaining ground, not
// just posting a fast raw split), and closing ¼ is NOT just "who has the best raw closing number" — it has
// to weigh how hot the pace up front is. A strong closer behind a real speed fight (several horses burning
// each other up early) has a real shot at tired leaders; the same closer behind a soft, uncontested pace has
// much less to run at. paceHeat carries that read: 'hot' widens the closer pool and the note explains why;
// 'mild' keeps it to the one horse who clearly stands out and says the pace isn't doing him many favors.
function tripPicture(race, ranked, leavers) {
  const byEarly = ranked.filter((h) => h.m.early_val != null).sort((a, b) => b.m.early_val - a.m.early_val || (a.m.post_no ?? 99) - (b.m.post_no ?? 99));
  if (byEarly.length < 3) return null;
  const n = leavers.length;
  const leader = byEarly[0];
  const soft = leader.m.early_val < 0.35;
  const pocket = byEarly.slice(1).find((h) => h.m.early_val >= 0.3) || null;
  const used = new Set([leader, pocket]);
  const projFO = ranked.slice(0, 4).find((h) => !used.has(h)) || null;
  used.add(projFO);
  // v104 (Marshall, Dec 30): named first-over only when his own past races show that trip, same rule as the con. Otherwise
  // nobody is. The horse still can't be the closer with cover, so the other roles are unchanged.
  const firstOver = projFO && racesWide(projFO, ranked) ? projFO : null;
  const cover = ranked.filter((h) => !used.has(h) && h.m.close_q != null && h.rank <= Math.max(5, Math.ceil(ranked.length * 0.7))).sort((a, b) => a.m.close_q - b.m.close_q)[0] || null;
  const shape = soft ? 'soft' : n <= 1 ? 'lone' : n === 2 ? 'honest' : 'contested';
  const text = { soft: 'No real leaver — whoever makes the front can walk them and steal it', lone: 'One leaver — he should get the front without a fight',
    honest: 'Two leavers — an honest pace, front and pocket both live', contested: `${n} leavers — a fight for the front that sets it up for closers` }[shape];
  const pg = (h) => (h ? h.pgm : null);
  for (const [h, role] of [[leader, 'leader'], [pocket, 'pocket'], [firstOver, 'first-over'], [cover, 'cover']]) if (h) h.m.trip_role = role;

  const open = phaseLine(ranked, 'avg_open5');
  const mid = phaseLine(ranked, 'avg_midhalf5');
  const close = phaseLine(ranked, 'avg_close5');

  // Opening ¼: who's actually going for the lead — the genuine speed, not everyone loosely "in contest."
  const openGoers = open ? open.ranked.slice(0, 4).filter((x) => x.val - open.best <= 0.25).map((x) => x.pgm) : [];

  // Mid race: who's moving — gaining ground from their opening spot, not just posting a fast raw split.
  // A horse already near the top of the opening order can't "move" much further, so this naturally surfaces
  // horses coming from off the pace rather than re-naming the leaders.
  let midMovers = [];
  if (open && mid) {
    const openRank = new Map(open.ranked.map((x, i) => [x.pgm, i]));
    const midRank = new Map(mid.ranked.map((x, i) => [x.pgm, i]));
    midMovers = mid.ranked.map((x) => ({ pgm: x.pgm, delta: (openRank.get(x.pgm) ?? mid.ranked.length) - (midRank.get(x.pgm) ?? mid.ranked.length) }))
      .filter((x) => x.delta >= 2).sort((a, b) => b.delta - a.delta).slice(0, 3).map((x) => x.pgm);
  }

  // Closing ¼: how hot is the pace up top? More genuine opening-speed horses and a contested/honest shape
  // both push toward "hot" — a real fight that tires the leaders out, not just one leaver cruising alone.
  const paceHeat = (shape === 'contested' || openGoers.length >= 3) ? 'hot' : (shape === 'honest' && openGoers.length >= 2) ? 'warm' : 'mild';
  let closers = [];
  if (close) {
    const notGoers = close.ranked.filter((x) => !openGoers.includes(x.pgm));
    const pool = notGoers.length ? notGoers : close.ranked;
    if (paceHeat === 'hot') closers = pool.slice(0, 3).map((x) => x.pgm);
    else if (paceHeat === 'warm') closers = pool.slice(0, 2).map((x) => x.pgm);
    else closers = pool.slice(0, 1).filter((x) => x.val - close.best <= 0.3).map((x) => x.pgm);   // mild pace: only a true standout counts
  }

  return { leader: pg(leader), pocket: pg(pocket), firstOver: pg(firstOver), cover: pg(cover), shape, text, leavers: leavers.map((h) => h.pgm),
    // v59 (Marshall, Dec 19): the opening line starts from the projected LEADER (same ranking as the role box —
    // how often he leaves, post-adjusted), and the quickest raw opening quarters besides him are named as pressing.
    // Before, the line came only from raw quarter times and could name a different horse than the role box.
    open: { leader: pg(leader), press: openGoers.filter((p) => p !== pg(leader)).slice(0, 2) },
    mid: midMovers.length ? { pgms: midMovers } : null,
    closing: closers.length ? { pgms: closers, paceHeat } : null };
}

// v102 (Marshall, Dec 30): the first-over con went to whichever of our top four wasn't projected to lead or sit second,
// about half of all top picks. Now his own lines have to show it: on the outside at two or more calls, or three wide, in at
// least two of his last five starts. Never on a horse who ranks 1st or 2nd in opening quarter.
function racesWide(h, ranked) {
  const wide = (h.m.wide5 || 0) >= 2, r1 = (x) => Math.round(x * 10) / 10, v = h.m.avg_open3;
  if (!wide) return false;
  return v == null || !isFinite(v) || ranked.filter((x) => x.m.avg_open3 != null && r1(x.m.avg_open3) < r1(v)).length >= 2;
}

function rankOf(h, hs, key, higherBetter = true) {
  const vals = hs.map((x) => x.m[key]).filter((v) => v != null);
  const v = h.m[key];
  if (v == null || !vals.length) return [null, vals.length];
  return [vals.filter((x) => (higherBetter ? x > v : x < v)).length + 1, vals.length];
}

// name the specific rival(s) a pro/con is being measured against, e.g. "behind #4 and #7"
function rivalNames(h, hs, key, higherBetter = true, n = 2) {
  return hs.filter((x) => x !== h && x.m[key] != null)
    .sort((a, b) => (higherBetter ? b.m[key] - a.m[key] : a.m[key] - b.m[key]))
    .slice(0, n).map((x) => '#' + PL(x.pgm));
}
const joinAnd = (arr) => (arr.length <= 1 ? arr[0] || '' : arr.slice(0, -1).join(', ') + ' and ' + arr[arr.length - 1]);

function lengths(x) {
  if (x == null) return '';
  const w = Math.trunc(x), f = x - w;
  const fr = { 0.25: '¼', 0.5: '½', 0.75: '¾' }[Math.round(f * 4) / 4] || '';
  if (x < 0.2) return x <= 0.05 ? 'a nose' : 'a head';
  return w || fr ? `${w || ''}${fr}` : String(x);
}

export function shortName(n) {
  const parts = n.replace(/\./g, '').split(/\s+/).filter((p) => !['jr', 'sr', 'iii', '(p)'].includes(p.toLowerCase()));
  return parts.length >= 2 ? `${parts[0][0]}. ${parts[parts.length - 1]}` : n;
}

const f0 = (x) => pyRound(x).toFixed(0);
const money = (x) => '$' + x.toLocaleString('en-US');
// "X-to-1" display for a live-odds value, mirroring app.js's oddsStr() (kept local — engine.js has no
// dependency on app.js) — used only by the live-odds-drift pro/con below.
function oddsStr(x) {
  if (x == null || !isFinite(x)) return '—';
  if (x < 1) { for (const [a, b] of [[1, 9], [1, 5], [2, 5], [1, 2], [3, 5], [4, 5], [1, 1]]) if (x <= a / b + 0.05) return `${a}-${b}`; }
  if (x >= 99) return '99-1+';
  return x < 10 ? `${x.toFixed(1)}-1` : `${Math.round(x)}-1`;
}

function prosCons(h, hs, race, year) {
  const m = h.m, pros = [], cons = [];
  const P = (t, imp, cat) => pros.push([t, imp, cat]);
  const C = (t, imp, cat) => cons.push([t, imp, cat]);
  let [r, k] = rankOf(h, hs, 'sr_avg');
  if (r === 1) P(`Top speed figures in field (avg SR ${f0(m.sr_avg)})`, 3, 'Speed');
  else if (r === 2) P(`2nd-best speed figures (avg SR ${f0(m.sr_avg)}) — behind ${joinAnd(rivalNames(h, hs, 'sr_avg', true, 1))}`, 2, 'Speed');
  else if (r && r >= k - 1 && k >= 4) C(`Speed figures near the bottom (avg SR ${f0(m.sr_avg)}) — behind ${joinAnd(rivalNames(h, hs, 'sr_avg', true, 2))}`, 2, 'Speed');
  [r, k] = rankOf(h, hs, 'avg_mark', false);
  if (r === 1) P(`Fastest avg mile in field (${fmtTime(m.avg_mark)} adj)`, 3, 'Speed');
  [r, k] = rankOf(h, hs, 'close_q', false);
  if (r === 1) P(`Best closer: last 1/4 avg ${fmtTime(m.close_q)} (best ${fmtTime(m.close_best)})`, 3, 'Trip/Post');
  else if (r === 2) P(`Strong closer: last 1/4 avg ${fmtTime(m.close_q)} — behind only ${joinAnd(rivalNames(h, hs, 'close_q', false, 1))}`, 2, 'Trip/Post');
  else if (r && r === k && k >= 4) C(`Weakest finisher: last 1/4 avg ${fmtTime(m.close_q)} — behind ${joinAnd(rivalNames(h, hs, 'close_q', false, 2))}`, 3, 'Trip/Post');
  if (m.open_pos != null) {
    const oq = m.open_q != null ? ` (opens in ${fmtTime(m.open_q)})` : '';
    if (m.leave_n >= 2 && m.leave_t != null && m.leave_t >= 0.5) P(`Gate speed: 1st–3rd at the 1/4 in ${m.leave_hits} of last ${m.leave_n}${oq}`, m.leave_t >= 0.8 ? 3 : 2, 'Trip/Post');
    else if (m.leave_n >= 2 && m.leave >= 0.6 && m.leave_t < 0.5) C(`Leaver stuck with ${m.second_tier ? 'the second tier' : 'post ' + m.post_no} — hard to make the front tonight`, 2, 'Trip/Post');
    else if (m.open_pos <= 2.0) P(`Gate speed: avg ${m.open_pos.toFixed(1)} at the 1/4${oq}`, 2, 'Trip/Post');
    else if (m.open_pos >= 6) C(`Opens slow: avg ${m.open_pos.toFixed(1)} at the 1/4${oq} — behind ${joinAnd(rivalNames(h, hs, 'open_pos', false, 2))}`, 2, 'Trip/Post');
  }
  const fins = m.fins3.join('-');
  if (m.won_last) P(`Won last start (last 3: ${fins})`, 3, 'Form');
  else if (m.avg_fin3 != null && m.avg_fin3 <= 2.5) P(`Sharp form: ${fins} last 3`, 2, 'Form');
  else if (m.fins3.includes(1)) P(`Recent win (last 3: ${fins})`, 2, 'Form');
  else if (m.fins3.length >= 3 && Math.max(...m.fins3) <= 4) P(`Consistent: top 4 in each of last 3 (${fins})`, 2, 'Form');
  else if (m.avg_fin3 != null && m.avg_fin3 >= 6) C(`Poor recent form: ${fins} last 3`, 2, 'Form');
  else if (m.avg_fin3 != null && m.avg_fin3 >= 4 && !m.fins3.includes(1)) C(`No win in last 3 (${fins})`, 1, 'Form');
  const cr = m.class_ratio;
  if (m.ship) {
    const nm = TRACK_NAME[trackKey(m.last_track)] || trackKey(m.last_track);
    if (m.tier_diff > 0) P(`Ships in from a tougher circuit (${nm})`, 2, 'Class');
    else if (m.tier_diff < 0) C(`Ships in from a weaker circuit (${nm})`, m.tier_diff === -1 ? 2 : 3, 'Class');
  } else if (cr != null) {
    if (cr <= 0.85) P(`Class drop: ${money(m.last_purse)} → ${money(race.purse)}`, cr <= 0.7 ? 3 : 2, 'Class');
    else if (cr >= 1.18) C(`Class rise: ${money(m.last_purse)} → ${money(race.purse)}`, cr >= 1.5 ? 3 : 2, 'Class');
  }
  const cd = m.cr_diff;
  if (cd != null) {
    if (cd >= 3) P(`Has faced tougher: avg class rating ${f0(m.cr_avg3)} vs ${race.cr} today`, cd >= 6 ? 3 : 2, 'Class');
    else if (cd <= -4) C(`Faced softer: avg class rating ${f0(m.cr_avg3)} vs ${race.cr} today`, cd <= -8 ? 3 : 2, 'Class');
  }
  const tags = Object.fromEntries(m.adj);
  if ('lone_speed' in tags) P('Lone speed: only true early horse in the field', 3, 'Trip/Post');
  if ('speed_duel' in tags) C(`Speed duel likely with ${race.pace.early.filter((x) => x !== h.pgm).map((x) => '#' + PL(x)).join(', ')}`, 2, 'Trip/Post');
  if ('closer_setup' in tags) P('Hot pace up front sets up his late kick', 2, 'Trip/Post');
  // v27-fix: no separate "First time Lasix" pro here — it duplicated the equip_note-derived
  // pro below (line ~1187) and the two competed for the same low-importance Form slot.
  const tp = race.trip;
  if (tp && !('lone_speed' in tags)) {
    if (m.trip_role === 'leader' && tp.shape !== 'contested' && tp.shape !== 'soft') P('Projected leader — should make the front', 2, 'Trip/Post');
    else if (m.trip_role === 'pocket' && tp.leader) P(`Projected pocket trip behind #${PL(tp.leader)}`, 2, 'Trip/Post');
    else if (m.trip_role === 'first-over' && h.rank <= 4 && race.track_size != null && race.track_size <= 0.625) C('Likely has to come first-over — the hard trip', 1, 'Trip/Post');
  }
  const dc = m.drv_change;
  if (dc) {
    const prev = dc.prev.split(',')[0];
    const d = dc.delta;
    if (d != null && d >= 0.05) P(`Driver upgrade: ${shortName(h.driver)} (UDR ${m.driver_udr.toFixed(3)}) for ${prev} (${dc.prev_udr.toFixed(3)})`, d >= 0.10 ? 3 : 2, 'Connections');
    else if (d != null && d <= -0.05) C(`Driver downgrade: ${shortName(h.driver)} (${m.driver_udr.toFixed(3)}) for ${prev} (${dc.prev_udr.toFixed(3)})`, 2, 'Connections');
    else if (d == null && 'driver_up' in tags) P(`Picks up top driver ${shortName(h.driver)} (UDR ${m.driver_udr.toFixed(3)}, was ${prev})`, 2, 'Connections');
  }
  if (h.drv_changed && h._d0) {
    const d = (h.drv_udr ?? 0.2) - (h._d0.drv_udr ?? 0.2);
    const txt = `Late driver change: ${shortName(h.driver)} for ${shortName(h._d0.driver)}`;
    if (d >= 0.03) P(txt + ' — an upgrade', d >= 0.08 ? 3 : 2, 'Connections'); else if (d <= -0.03) C(txt + ' — a downgrade', d <= -0.08 ? 3 : 2, 'Connections'); else C(txt, 1, 'Connections');
  }
  if (m.tough.length) {
    const t = m.tough[0];
    const how = t.finish === 1 ? 'won' : `finished ${t.finish}` + (t.beaten ? `, beaten ${lengths(t.beaten)}` : '');
    P(`Tough-trip credit: parked/first-over ${t.date.slice(0, 5)} and still ${how}`, t.finish === 1 ? 3 : 2, 'Trip/Post');
  }
  if (race.gait === 'TROT') {
    if (m.brk_l10 >= 2) C(`Breaker: broke in ${m.brk_l10} of last ${m.lines_n}${m.brk_last ? ', including last start' : ''}`, 3, 'Form');
    else if (m.brk_l10 === 1) C(`Broke stride in 1 of last ${m.lines_n}${m.brk_last ? ' (last start)' : ''}`, m.brk_last ? 3 : 2, 'Form');
    else if (m.lines_n >= 6) P(`Clean-gaited: no breaks in last ${m.lines_n}`, 2, 'Form');
  } else if (m.brk_l5 >= 2) C(`Broke in ${m.brk_l5} of last 5`, 3, 'Form');
  else if (m.brk_l5 === 1) C('Broke stride in 1 of last 5', 1, 'Form');
  // speed trend
  if (m.sr_trend != null) {
    const seq = m.sr_seq.join(' → ');
    if (m.sr_trend >= 2.5) P(`Improving: speed figures ${seq}`, m.sr_trend >= 4 ? 3 : 2, 'Speed');
    else if (m.sr_trend <= -2.5) C(`Declining: speed figures ${seq}`, m.sr_trend <= -4 ? 3 : 2, 'Speed');
  }
  // hot / cold connections (last 30 days vs the year)
  if (m.drv_hot != null && m.drv30_st >= 15) {
    if (m.drv_hot >= 0.06) P(`Hot driver: UDR ${h.drv30.r.toFixed(3)} last 30 days (year ${h.drv_udr.toFixed(3)})`, m.drv_hot >= 0.1 ? 3 : 2, 'Connections');
    else if (m.drv_hot <= -0.06) C(`Cold driver: UDR ${h.drv30.r.toFixed(3)} last 30 days (year ${h.drv_udr.toFixed(3)})`, m.drv_hot <= -0.1 ? 3 : 2, 'Connections');
  }
  if (m.trn_hot != null && m.trn30_st >= 6) {
    if (m.trn_hot >= 0.08) P(`Hot barn: UTR ${h.trn30.r.toFixed(3)} last 30 days (year ${h.trn_utr.toFixed(3)})`, m.trn_hot >= 0.15 ? 3 : 2, 'Connections');
    else if (m.trn_hot <= -0.08) C(`Cold barn: UTR ${h.trn30.r.toFixed(3)} last 30 days (year ${h.trn_utr.toFixed(3)})`, m.trn_hot <= -0.15 ? 3 : 2, 'Connections');
  }
  // connections & course
  if (m.combo && m.combo.st >= 5) {
    if (m.combo.w >= 25 && m.combo.w >= (h.drv_w || 0) + 8) P(`Driver/trainer team wins ${m.combo.w}% together (${m.combo.st} starts)`, 2, 'Connections');
    else if (m.combo.st >= 10 && m.combo.w <= 5) C(`Driver/trainer team ${m.combo.w}% together (${m.combo.st} starts)`, 1, 'Connections');
  }
  if (m.course && m.course.starts >= 4) {
    if (m.course.t3 >= 50 && m.course.t3 >= (m.life_top3 || 0) + 10) P(`Likes this track: ${m.course.starts} starts ${m.course.wins}-${m.course.places}-${m.course.shows} here`, 2, 'Trip/Post');
    else if (m.course.starts >= 6 && m.course.t3 <= 20) C(`Poor record here: ${m.course.starts} starts ${m.course.wins}-${m.course.places}-${m.course.shows}`, 2, 'Trip/Post');
  }
  if (m.new_barn) {
    const nb = m.new_barn, which = nb.starts_since === 0 ? 'First' : 'Second';
    if (nb.d >= 0.05) P(`${which} start for a better barn (UTR ${nb.prev_utr.toFixed(3)} → ${h.trn_utr.toFixed(3)})`, nb.d >= 0.1 ? 3 : 2, 'Connections');
    else if (nb.d <= -0.05) C(`${which} start for a weaker barn (UTR ${nb.prev_utr.toFixed(3)} → ${h.trn_utr.toFixed(3)})`, 2, 'Connections');
  }
  // off-track ability, only when the track is off
  if (race.cond === 'off' && m.off_rec) {
    const o = m.off_rec;
    if (o.starts >= 3 && m.off_t3 >= 50) P(`Handles off tracks: ${o.starts} starts ${o.wins}-${o.places}-${o.shows}`, 3, 'Trip/Post');
    else if (o.starts >= 3 && m.off_t3 <= 15) C(`Struggles on off tracks: ${o.starts} starts ${o.wins}-${o.places}-${o.shows}`, 3, 'Trip/Post');
    if (h.sire_off && h.sire_off.st >= 100 && h.sire_off.w >= 17) P(`Sire's foals win ${h.sire_off.w}% on off tracks`, 1, 'Trip/Post');
  }
  if (m.days_real != null && m.days_real > 45) C(`Off ${m.days_real} days since last race${m.qual_since ? ' (qualified since)' : ''}`, m.qual_since ? 2 : 3, 'Form');
  if (m.clean_n <= 1) C(`Only ${m.clean_n} clean line(s) in last 5 — little to go on`, 2, 'Form');
  const ys = m.yr_starts, yw = m.yr_wins;
  if (ys >= 10 && (m.yr_win || 0) < 6) C(`${yw} win${yw !== 1 ? 's' : ''} from ${ys} starts in ${year}`, 2, 'Class');
  else if (ys >= 6 && (m.yr_win || 0) >= 25) P(`${yw} wins from ${ys} starts in ${year} (${f0(m.yr_win)}%)`, 2, 'Class');
  const upgraded = !!(m.drv_change && m.adj.some(([k]) => k.startsWith('driver_up')));
  if (m.driver_udr != null) {
    if (m.driver_udr >= 0.300 && !upgraded) P(`Top driver ${h.driver} (UDR ${m.driver_udr.toFixed(3)})`, 2, 'Connections');
    else if (m.driver_udr < 0.160) {
      const best = rivalNames(h, hs, 'driver_udr', true, 1);
      C(`Low-percentage driver (UDR ${m.driver_udr.toFixed(3)})${best.length ? ` — ${best[0]} is the sharpest in this field` : ''}`, 1, 'Connections');
    }
  }
  if (h.trn_w != null && m.trn_hot == null && (h.trn_st == null || h.trn_st >= 15)) {
    const st = h.trn_st != null ? ` (${h.trn_st} starts)` : '';
    if (h.trn_w >= 20) P(`Strong barn: trainer wins ${h.trn_w}%${st}`, 1, 'Connections');
    else if (h.trn_w <= 5) C(`Weak barn: trainer wins ${h.trn_w}%${st}`, 1, 'Connections');
  }
  const prt = m.post_idx != null ? Math.round(m.post_idx) : null;
  if (prt != null) {
    const pn = h.post_no ?? h.pgm;
    const trkTxt = race.track_size === 0.5 ? ' on a half-mile track' : race.track_size === 0.625 ? ' on a ⅝ track' : '';
    const src = m.post_src || 'post index';
    if (prt >= 20) P(`Good post: PP${pn} (${src} +${prt})${trkTxt}`, prt >= 40 ? 3 : 2, 'Trip/Post');
    else if (prt <= -20) C(`Tough post: PP${pn} (${src} ${prt})${trkTxt}`, prt <= -40 ? 3 : 2, 'Trip/Post');
  }
  if (m.sizefit != null && m.size_here_n >= 2 && SIZE_LABEL[race.track_size]) {
    const d = Math.round(m.sizefit), lab = SIZE_LABEL[race.track_size];
    if (d >= 4) P(`Better on ${lab} tracks: speed figures +${d} vs his other tracks`, d >= 7 ? 2 : 1, 'Trip/Post');
    else if (d <= -4) C(`Not as good on ${lab} tracks: speed figures ${d} vs his other tracks`, d <= -7 ? 2 : 1, 'Trip/Post');
  } else if (m.sizefit == null && m.size_there_n >= 3 && m.size_here_n === 0 && SIZE_LABEL[race.track_size] && (h.age || 0) >= 6) {
    C(`First try on a ${SIZE_LABEL[race.track_size]} track lately (age ${h.age})`, 1, 'Trip/Post');
  }
  const lg = m.late_gain;
  if (lg != null && m.late_pairs.length >= 2) {
    [r] = rankOf(h, hs, 'late_gain');
    if (lg >= 1.5) P(`Gains late: +${lg.toFixed(1)} spots from 3/4 to finish`, r === 1 && lg >= 2 ? 3 : 2, 'Trip/Post');
    else if (lg <= -1.5) C(`Fades late: ${lg.toFixed(1)} spots from 3/4 to finish`, lg <= -2.5 ? 3 : 2, 'Trip/Post');
  }
  if (h.equip_note) P(h.equip_note.charAt(0) + h.equip_note.slice(1).toLowerCase().replace('lasix', 'Lasix'), 1, 'Form');
  // v22 (#52, opt-in, Marshall's lowest priority this round): once you've typed live odds in twice for the
  // same horse, flag real drift between the first reading and the latest one — a market signal, not a
  // handicapping stat, so it's its own category and only ever appears when you've actually engaged with live odds.
  if (h.live_open_dec != null && h.live_dec != null && h.live_open_dec > 0 && h.live_dec !== h.live_open_dec) {
    const ratio = h.live_dec / h.live_open_dec;
    const was = oddsStr(h.live_open_dec), now = oddsStr(h.live_dec);
    if (ratio >= 1.4) C(`Drifting: was ${was}, now ${now}`, ratio >= 2 ? 2 : 1, 'Market');
    else if (ratio <= 1 / 1.4) P(`Taking money: was ${was}, now ${now}`, ratio <= 0.5 ? 2 : 1, 'Market');
  }
  pros.sort((a, b) => b[1] - a[1]); cons.sort((a, b) => b[1] - a[1]);
  return [pros.slice(0, 4), cons.slice(0, 4)];
}

// v39 (Marshall, Dec 5): one headline pick across the whole card, for a night you only want to make one
// real bet on. Must clear the same bar as a KEYed trifecta (anything looser isn't a genuine standout) —
// among those, highest win% first, ties broken by the race's own trifecta hit%, then by whether the
// favorite call itself is STRONG (an extra, independent check that the market agrees).
export function bestBetOfCard(card) {
  // v61: a win bet is on the betting interest — #1 pays if #1A wins — so this ranks on the interest's chance
  const bri = (r) => (r.betRanked || r.ranked)[0];
  const cands = card.races.filter((r) => r.ranked && r.ranked.length >= 3 && r.trifecta && r.trifecta.type === 'KEY');
  if (!cands.length) return null;
  cands.sort((a, b) => (bri(b).win_prob - bri(a).win_prob) || (b.trifecta.hit - a.trifecta.hit)
    || ((b.fav && b.fav.label === 'STRONG' ? 1 : 0) - (a.fav && a.fav.label === 'STRONG' ? 1 : 0)));
  const r = cands[0], top = bri(r);
  return { race: r.number, pgm: top.pgm, win_prob: top.win_prob, win_cal: top.win_cal ?? top.win_prob, coupled_with: top.coupled_with, no_value: top.win_prob > WIN_MAX,
    why: `#${PL(top.pgm)} in Race ${r.number} — ${Math.round(top.win_prob * 100)}% to win, the clearest standout on the card tonight.` };
}

// v47 (Marshall, Dec 14): the single best exacta and the single best trifecta across the whole card —
// same "one headline pick" idea as bestBetOfCard, just for the exotics. Ranked by the model's own hit
// chance for that call (works whether it's a KEY or a BOX — a tight, well-covered box can out-hit a loose
// key), ties broken by stars. avoidRace lets the caller nudge toward a different race than one already
// picked (Best Bet, or the other exotic), without insisting on it when the next one down isn't close.
export function bestExoticOfCard(card, which, avoidRace = null) {
  const cands = card.races.filter((r) => r.ranked && r.ranked.length >= 3 && r[which] && r[which].legs);
  if (!cands.length) return null;
  const score = (r) => r[which].hit + (r[which].conf || 0) * 0.001;
  cands.sort((a, b) => score(b) - score(a));
  let pick = cands[0];
  if (avoidRace != null && pick.number === avoidRace && cands.length > 1) {
    const alt = cands[1];
    if (score(alt) >= score(pick) * 0.85) pick = alt;   // close enough — spread the plays across the card
  }
  const r = pick, t = r[which];
  return { race: r.number, type: t.type, text: t.text, hit: t.hit, conf: t.conf, cost: t.cost, combos: t.combos, base: t.base,
    why: `Race ${r.number} — ${t.type === 'KEY' ? 'a true key' : 'our top ' + (which === 'trifecta' ? 'three' : 'two') + ' boxed'}, model hit ~${Math.round(t.hit * 100)}%.` };
}

