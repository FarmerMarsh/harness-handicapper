// v123 (Marshall, Dec 31): old programs can't be downloaded a day or two after the races, so payouts have to go onto a graded
// card without its program. A pasted OffTrackBetting page finds its own card: same date, and the finishes on the page have to
// be the ones already saved. Picks and saved finishes are never changed here.
//   states: [[key, state]…]   returns { key, track, date, pay: [n…], grade: [[n, order]…], clash: [[n, saved, page]…], had } or { err }
const bn = (p) => (p >= 100 ? p % 100 : p);
const once = (o) => { const seen = new Set(); return (o || []).filter(Boolean).map(Number).filter((p) => !seen.has(bn(p)) && seen.add(bn(p))).map(bn); };
const day = (d) => { const x = new Date(d); return isNaN(x) ? '' : `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`; };
const words = (s) => String(s || '').toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/).filter((w) => w.length > 3 && !/^(raceway|downs|park|harness|casino|racetrack|racing|racino|track|harrahs|ballys)$/.test(w));
const sameName = (a, b) => { const w = words(b); return words(a).some((x) => w.includes(x)); };
const ran = (f) => (f || []).some(Boolean);

export function matchResults(races, states) {
  const nums = Object.keys(races).map(Number).sort((a, b) => a - b); if (!nums.length) return { err: 'No race on that page has payouts yet.' };
  const track = nums.map((n) => races[n].track).find(Boolean) || 'That track', dates = [...new Set(nums.map((n) => races[n].date).filter(Boolean))], d = dates.length === 1 ? day(dates[0]) : '';
  if (!d) return { err: dates.length ? 'That page has more than one date on it. Paste one day at a time.' : "I can't find the date on that page. Select the whole page (Ctrl+A) and copy it again." };
  const label = `${track}, ${dates[0]}`, on = states.filter(([k]) => day(k.split('|')[1]) === d);
  if (!on.length) return { err: `You have no saved card for that date (${label}).` };
  const look = on.map(([key, st]) => {
    const both = nums.filter((n) => ran((st.results || {})[n])), agree = both.filter((n) => { const a = once(st.results[n]), b = once(races[n].fin); return a[0] === b[0] && a[1] === b[1]; });
    return { key, st, both, agree, name: sameName(track, key.split('|')[0]) };
  }).sort((a, b) => b.agree.length - a.agree.length || b.name - a.name);
  // two or more finishes that match settle it. With fewer to go on, the track's name has to match as well
  const x = look.find((c) => (c.agree.length >= 2 && c.agree.length >= 0.6 * c.both.length) || (c.name && c.agree.length === c.both.length));
  if (!x) { const c = look.find((q) => q.name); return { err: c ? `The finishes on that page don't match your saved ${c.key.split('|')[0]} card for ${dates[0]}, so nothing was added.` : `None of your saved cards for ${dates[0]} match ${track}.` }; }
  const { st, key } = x, pays = st.payouts || {}, pay = x.agree.filter((n) => !pays[n]), grade = [];
  for (const n of nums) {   // a pick saved before the race, but no result ever entered
    const L = (st.locks || {})[n], snap = L && L.snap; if (ran((st.results || {})[n]) || !snap || !snap.order || (st.snaps || {})[n]) continue;
    const field = new Set(snap.order), order = races[n].fin.filter((p) => field.has(p)).slice(0, 4);
    if (order.length >= 2 && order[0] === races[n].fin[0]) grade.push([n, order]);
  }
  return { key, track: key.split('|')[0], date: key.split('|')[1], pay, grade, had: x.agree.length - pay.length, clash: x.both.filter((n) => !x.agree.includes(n)).map((n) => [n, once(st.results[n]).slice(0, 3), once(races[n].fin).slice(0, 3)]) };
}
export function applyResults(st, races, m) {
  st.payouts = st.payouts || {}; st.results = st.results || {}; st.snaps = st.snaps || {};
  for (const [n, order] of m.grade) { st.results[n] = [0, 1, 2, 3].map((i) => order[i] ?? null); st.snaps[n] = st.locks[n].snap; delete st.locks[n]; st.payouts[n] = races[n]; }
  for (const n of m.pay) st.payouts[n] = races[n];
}
