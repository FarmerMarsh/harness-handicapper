// The in-card adjustment. (v106: the across-cards learning report that used to live here is gone; nothing used it.)
import { TEMP, linearScore, scoreParts } from './engine.js?v=117';

// ---------------- v56: in-card adjustment (Marshall, Dec 19) ----------------
// The default weights stay fixed across cards. Within ONE card, once CARD_MIN races have official results, fit a
// slight tilt on the six slider groups from that card's graded races only, and use it for the card's remaining
// races. Each card is independent — a newly loaded card starts on the plain defaults until its own races are graded.
// Backtest on 62 cards (fit on a card's earlier races, predict its later ones, 375 races): 137 winners vs 133
// for defaults alone, better log-loss, top pick changed in ~5% of races. Settings chosen there: CARD_MIN 3,
// CARD_LAM 2 (pull toward no change), each group capped at ±25%.
export const CARD_GROUPS = {
  speed: ['speed', 'trend', 'sizefit'],
  form: ['form', 'beaten', 'year', 'fresh'],
  class: ['class', 'odds'],
  conn: ['driver', 'trainer', 'hot', 'conn', 'driver_change'],
  post: ['post', 'tough_trip'],
  pace: null,   // tilt: early + pace bonus × f, close + late ÷ f
};
export const CARD_GROUP_LABEL = { speed: 'Speed', form: 'Form', class: 'Class', conn: 'Driver / trainer', post: 'Post & trip', pace: 'Early speed vs closers' };
export const CARD_MIN = 3, CARD_LAM = 2, CARD_CAP = Math.log(1.25);
const CG = Object.keys(CARD_GROUPS);
// group multipliers → per-factor multipliers (what scoreRace / linearScore take)
export function cardGroupMult(g) {
  const out = {};
  const mul = (k, v) => { out[k] = (out[k] ?? 1) * v; };
  for (const [id, keys] of Object.entries(CARD_GROUPS)) {
    const v = g[id] ?? 1;
    if (v === 1) continue;
    if (keys) for (const k of keys) mul(k, v);
    else { mul('early', v); mul('pace', v); mul('close', 1 / v); mul('late', 1 / v); }
  }
  return out;
}
// rows: this card's graded races [{ feat, win, size }]; base: the multipliers already in use (your sliders)
export function fitCardAdjust(rows, base = {}, temp = TEMP) {
  rows = rows.filter((r) => r.feat && r.feat.length >= 2 && r.feat.some(([p]) => p === r.win));
  if (rows.length < CARD_MIN) return null;
  // v117: each horse is unpacked once. The fit tries hundreds of tilts, and doing the full score for every one made
  // changing tracks on a card with results take most of a second on a slow computer
  const prep = rows.map((r) => ({ hs: r.feat.map(([, f]) => scoreParts(f, base, r.size)), w: r.feat.findIndex(([p]) => p === r.win) }));
  const obj = (lg) => {
    const gm = cardGroupMult(Object.fromEntries(CG.map((k, i) => [k, Math.exp(lg[i])])));
    let ll = 0;
    for (const { hs, w } of prep) {
      const sc = hs.map((h) => h(gm) / temp), mx = Math.max(...sc);
      let e = 0; for (const x of sc) e += Math.exp(x - mx);
      ll += sc[w] - (mx + Math.log(e));
    }
    return ll - CARD_LAM * lg.reduce((a, x) => a + x * x, 0);
  };
  // projected gradient ascent with backtracking — 6 parameters, a handful of races: fast and stable
  let lg = new Array(CG.length).fill(0), f0 = obj(lg), step = 0.2;
  const clip = (x) => Math.max(-CARD_CAP, Math.min(CARD_CAP, x));
  for (let it = 0; it < 60 && step > 1e-4; it++) {
    const h = 1e-4, grad = lg.map((_, i) => { const a = [...lg]; a[i] += h; const b = [...lg]; b[i] -= h; return (obj(a) - obj(b)) / (2 * h); });
    const gn = Math.hypot(...grad);
    if (gn < 1e-6) break;
    const cand = lg.map((x, i) => clip(x + (step * grad[i]) / gn)), f1 = obj(cand);
    if (f1 > f0 + 1e-9) { lg = cand; f0 = f1; step *= 1.3; } else step *= 0.5;
  }
  const g = Object.fromEntries(CG.map((k, i) => [k, +Math.exp(lg[i]).toFixed(3)]));
  return { n: rows.length, g, mult: cardGroupMult(g) };
}
