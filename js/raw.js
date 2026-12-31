// v121 (Marshall, Dec 31): the raw facts of every horse on a graded card, straight from the program, so an idea that comes up
// later can be tested on races already run. Lists instead of names to keep it small; COLS says what each place holds.
export const RAW_V = 1;
export const COLS = {
  horse: ['number', 'age', 'sex', 'morning line', 'claim price', 'first-time or changed equipment', 'lasix', 'last starts earnings', 'driver', 'trainer', 'driver starts', 'driver win %', 'driver UDR', 'trainer starts', 'trainer win %', 'trainer UTR', 'records', 'lines'],
  record: ['starts', 'wins', '2nds', '3rds', 'earned', 'mark (seconds)', 'mark track size'],   // this year, last year, life
  line: ['date', 'track', 'size', 'condition', 'variant', 'purse', 'class', 'post', 'field', "leader's 1/4", "leader's 1/2", "leader's 3/4", "winner's time", 'own last 1/4', 'own time', 'odds', 'favorite', 'positions', 'lengths behind', 'parked', 'broke', 'finished', 'qualifier', 'speed rating'],
};
const r2 = (x) => (x == null || !isFinite(x) ? null : Math.round(x * 100) / 100);
const bit = (x) => (x ? 1 : 0);
export function rawFacts(card) {
  const years = [...new Set(card.races.flatMap((r) => r.horses.flatMap((h) => Object.keys(h.stats || {}).filter((k) => /^20\d\d$/.test(k)))))].sort().reverse();
  const rec = (s) => (s ? [s.starts ?? null, s.wins ?? null, s.places ?? null, s.shows ?? null, s.earnings ?? null, r2(s.mark), s.mark_size ?? null] : null);
  const line = (p) => (p.scratched ? [p.date, p.track, 'scratched'] : [p.date, p.track, p.size ?? null, (p.cond || '').trim(), p.var ?? null, p.purse ?? null, p.cls || '', p.post ?? null, p.field ?? null,
    r2(p.lead_q1), r2(p.lead_q2), r2(p.lead_q3), r2(p.lead_fin), r2(p.last_q), r2(p.horse_time), p.odds ?? null, bit(p.fav), (p.calls || []).map((c) => (c ? c.pos : null)), (p.calls || []).map((c) => (c ? r2(c.margin) : null)),
    (p.calls || []).map((c) => (c ? c.parked || 0 : 0)), bit(p.brk), bit(!p.dnf), bit(p.qua), p.sr ?? null]);
  return { v: RAW_V, years: years.slice(0, 2), races: Object.fromEntries(card.races.map((r) => [r.number, { purse: r.purse ?? null, gait: r.gait || '', distance: r.distance || '', conditions: r.conditions || '',
    horses: r.horses.map((h) => [h.pgm, h.age ?? null, h.sex || '', h.ml_dec ?? null, h.claim || '', h.equip_note || '', bit(h.lasix), h.earn_l5 ?? null, h.driver || '', h.trainer || '',
      h.drv_st ?? null, h.drv_w ?? null, h.drv_udr ?? null, h.trn_st ?? null, h.trn_w ?? null, h.trn_utr ?? null, [years[0], years[1], 'Life'].map((k) => rec((h.stats || {})[k])), (h.pp || []).slice(0, 8).map(line)]) }])) };
}
