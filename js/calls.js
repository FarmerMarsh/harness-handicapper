// v114 (Marshall, Dec 30): Play or Pass. From the betting review of 314 races with payouts (Dec 19 to 29): exactas and
// trifectas in races under 4 stars gave back 25 to 33 cents on the dollar, so those are a pass. What is left:
//   exacta key 1 / 2,3        the 5 races on the card we are surest of, 4 stars or more
//   trifecta key 1 / 2,3,4    5 stars only
//   superfecta key 1 / 2,3,4  one a card, as a small shot: the 4+ star race with the most starters. The race with the best
//                             chance to hit kept being a short field that paid nothing (-40% to -63% at three settings)
// Always a key, never a box. The rules are fixed so the Record can judge them fairly.
import { trackBase, interests } from './youtube.js?v=123';
import { countCombos } from './engine.js?v=123';
export const EX_MAX = 5, EX_STARS = 4, TRI_STARS = 5;
const sure = (r) => { const p = (r.betRanked || r.ranked).map((h) => Math.pow(Math.max(h.win_prob, 1e-9), 1.15)); return p[0] / p.reduce((a, x) => a + x, 0); };
const ticket = (legs, base) => ({ legs, base, cost: Math.round(countCombos(legs) * base * 100) / 100 });
// held: calls already fixed because the race has gone off, by race number. They keep their place among the five
export function cardCalls(races, held = {}) {
  const rows = races.filter((r) => r.ranked && r.ranked.length >= 2).map((r) => {
    const o = interests((r.betRanked || r.ranked).map((h) => h.pgm)), b = (k) => (trackBase(r, k) || {}).base ?? null;
    return { r, n: r.number, o, stars: r.confidence, sure: sure(r), base: { ex: b('exacta'), tri: b('trifecta'), sf: b('superfecta') } };
  });
  const out = {}, open = rows.filter((x) => !held[x.n]), kept = rows.filter((x) => held[x.n]).map((x) => held[x.n]);
  const left = Math.max(0, EX_MAX - kept.filter((c) => c.ex).length);
  const ex = new Set(open.filter((x) => x.stars >= EX_STARS && x.o.length >= 3 && x.base.ex != null).sort((a, b) => b.sure - a.sure || a.n - b.n).slice(0, left).map((x) => x.n));
  const sf = kept.some((c) => c.sf) ? null : open.filter((x) => x.stars >= EX_STARS && x.o.length >= 5 && x.base.sf != null).sort((a, b) => b.o.length - a.o.length || b.sure - a.sure || a.n - b.n)[0];
  for (const x of rows) {
    if (held[x.n]) { out[x.n] = held[x.n]; continue; }
    const { o, base } = x, top = o.slice(0, 1), c = { v: 1, stars: x.stars, base, ex: null, tri: null, sf: null };
    if (ex.has(x.n)) c.ex = ticket([top, o.slice(1, 3)], base.ex);
    if (x.stars >= TRI_STARS && o.length >= 4 && base.tri != null) c.tri = ticket([top, o.slice(1, 4), o.slice(1, 4)], base.tri);
    if (sf && sf.n === x.n) c.sf = ticket([top, o.slice(1, 4), o.slice(1, 4), o.slice(1, 4)], base.sf);
    c.play = !!(c.ex || c.tri);
    c.why = c.play ? '' : o.length < 3 ? 'Field too small.' : x.stars < EX_STARS ? `Only ${x.stars} star${x.stars === 1 ? '' : 's'}. We play exotics at 4 stars or more.` : base.ex == null ? 'No exacta in this race.' : 'Not one of the 5 races we are surest of tonight.';
    out[x.n] = c;
  }
  return out;
}
