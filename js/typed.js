// v122 (Marshall, Dec 31): bets typed the way he'd say them. "Race 2: 5 over 4-6, Race 4 3 over 1-5" is two exacta keys.
// This file only turns words into bets; the page checks them against the program and shows them before anything is saved.
//   out: { key, n, kind, shape, o, amount, raw }   a race bet
//        { key, multi, start, count, legs, amount, raw }   a double or Pick 3-6
//        { key, n, err, raw }   something it couldn't read
import { pgmFromText } from './parse.js?v=126';

const KINDS = [
  ['atb', /\b(?:across(?:\s+the\s+board)?|atb|wps|w\/p\/s|win[\s,\/]+place[\s,\/&]+(?:and\s+)?show)\b/g], ['best', /\bbest(?:\s+bet)?\b/g],
  ['superfecta', /\b(?:superfectas?|supers?|sup)\b/g], ['trifecta', /\b(?:trifectas?|tris?|triples?)\b/g], ['exacta', /\b(?:exactas?|exas?|ex)\b/g], ['high5', /\b(?:super\s+)?(?:high\s*(?:five|5)|h5)\b/g],
  ['win', /\bwin\b/g], ['place', /\bplace\b/g], ['show', /\bshow\b/g],
];
const KWORD = "(?:across|atb|wps|w\\/p\\/s|best|superfectas?|supers?|sup|trifectas?|tris?|triples?|exactas?|exas?|ex|high\\s*(?:five|5)|h5|win|place|show|box(?:ed)?|key(?:ed)?)";
const MONEY = '(?:\\$\\s*\\d*\\.?\\d+|\\d+\\s*(?:cents?|c\\b|¢)|\\d+(?:\\.\\d+)?\\s*dollars?)';
const NEED = { exacta: 2, trifecta: 3, superfecta: 4, high5: 5 }, WORD = { exacta: 'An exacta', trifecta: 'A trifecta', superfecta: 'A superfecta', high5: 'A Super High Five' };
const RACE = '\\b(?:races?|r)\\s*#?\\s*\\d{1,2}\\b', MULTI = '\\b(?:pick\\s*[3-6]|p[3-6]|(?:daily\\s+|late\\s+|early\\s+)?doubles?|dd)\\b';
const nums = (s) => (s.match(/\d{1,2}[a-z]?(?![a-z\d])/g) || []).map(pgmFromText).filter((x) => x > 0);
const once = (a) => [...new Set(a)];

function money(s) {
  let amount = null;
  const rest = s.replace(new RegExp(MONEY, 'g'), (m) => { const v = parseFloat(m.replace(/[^\d.]/g, '')); if (v > 0) amount = /c|¢/.test(m) ? v / 100 : v; return ' '; });
  return { amount, rest };
}
function kindsOf(s) {
  const at = {};   // in the order he said them
  for (const [k, re] of KINDS) s = s.replace(re, (m, ...a) => { at[k] ??= a[a.length - 2]; return ' '.repeat(m.length); });
  const kinds = Object.keys(at).sort((x, y) => at[x] - at[y]);
  let box = false, key = false;
  s = s.replace(/\b(?:box(?:ed)?|bx)\b/g, () => { box = true; return ' '; }).replace(/\bkey(?:ed)?\b/g, () => { key = true; return ' '; });
  return { kinds, box, key, rest: s };
}
// one bet's words, with the race already known
function readBet(raw, prev) {
  const m = money(raw), k = kindsOf(m.rest);
  const parts = k.rest.split(/\bover\b|\bovr\b|\bwith\b|\bw\/|>|\//).map((x) => x.replace(/\b(?:and|the|on|to|for|a|an|number|no|in|horse|horses|bet|bets|put|under|underneath|top)\b/g, ' '));
  const odd = parts.join(' ').replace(/\d{1,2}[a-z]?(?![a-z\d])/g, ' ').replace(/[\s#,.:;&()+\-]+/g, ' ').trim();
  if (odd) return { err: `I don't know what "${odd}" means` };
  const legs = parts.map((x) => once(nums(x))), all = legs.flat();
  if (!all.length) {
    if (prev && k.kinds.length) return { more: true, kinds: k.kinds, box: k.box, amount: m.amount };   // "5 over 4-6 exacta, trifecta": same horses again
    return k.kinds.length || k.box ? { err: 'Which horses?' } : null;
  }
  const over = legs.length > 1;
  return build(k.kinds, k.box, over, legs, m.amount);
}
function build(kinds, box, over, legs, amount) {
  // no kind given: the number of spots says it (5 / 4-6 is an exacta, 1-2 / 1-2 / 6-7 a trifecta)
  const bets = [], ks = kinds.length ? kinds : over || box ? [box ? 'exacta' : { 3: 'trifecta', 4: 'superfecta', 5: 'high5' }[legs.length] || 'exacta'] : null, src = { over, legs };
  if (!ks) return { err: legs[0].length > 1 ? 'Say "over" or "box", or the type of bet' : 'Is that win, place, show, across or best bet?' };
  for (const kind of ks) {
    const need = NEED[kind];
    if (!need) {
      if (over) return { err: `${kind === 'atb' ? 'Across the board' : kind === 'best' ? 'A best bet' : kind[0].toUpperCase() + kind.slice(1)} is one horse. Leave out "over"` };
      for (const p of legs[0]) bets.push({ kind, shape: 'one', o: [p], amount }); continue;
    }
    if (box) { const o = once(legs.flat()); if (o.length < need) return { err: `${WORD[kind]} box needs at least ${need} horses` }; bets.push({ kind, shape: 'box', o, amount }); continue; }
    const tops = over ? legs[0] : legs[0].slice(0, 1), unders = over ? legs.slice(1) : [legs[0].slice(1)];
    if (!tops.length || unders.some((u) => !u.length)) return { err: over ? 'A horse is missing on one side of "over"' : `${WORD[kind]} needs ${need} horses` };
    const same = unders.every((u) => [...u].sort().join() === [...unders[0]].sort().join());
    if (over && legs.length > 2 && legs.length === need && !(same && tops.length === 1 && !unders[0].includes(tops[0]))) {   // v123: his own horses in each spot
      const fits = (i, used) => i === legs.length || legs[i].some((p) => !used.includes(p) && fits(i + 1, [...used, p]));
      if (!fits(0, [])) return { err: "Those spots can't be filled without using a horse twice" };
      bets.push({ kind, shape: 'spot', o: once(legs.flat()), spots: legs, amount }); continue;
    }
    if (legs.length > 2 && legs.length !== need) return { err: `${WORD[kind]} has ${need} spots, and you gave ${legs.length}` };
    for (const t of tops) {   // "5, 3 over 4-6" is the same as 5 over 4-6 and 3 over 4-6
      const u = unders[0].filter((p) => p !== t);
      if (u.length < need - 1) return { err: `${WORD[kind]} key needs at least ${need - 1} horse${need > 2 ? 's' : ''} underneath` };
      bets.push({ kind, shape: 'key', o: [t, ...u], amount });
    }
  }
  return { bets, src, plain: !kinds.length };
}
// a comma ends a bet only when what follows is plainly another bet: a kind on its own ("5 over 4-6, tri"), one horse to win,
// place or show ("…, 5 win"), or a second "over" ("5 over 4-6, 3 over 1-5"; not "4, 2 over 6")
const STRAIGHT = '(?:across|atb|wps|w\\/p\\/s|best|win|place|show)\\b';
const cutBets = (s) => s.split(new RegExp(`\\s*(?:[;\\n]|\\s\\+\\s|\\bplus\\b|\\balso\\b)\\s*|,\\s*(?=(?:and\\s+)?(?:${MONEY}\\s*)?${KWORD}\\b)|,\\s*(?=(?:and\\s+)?\\d{1,2}[a-z]?\\s*(?:to\\s+)?${STRAIGHT})`)).flatMap((x) => {
  const out = []; let cur = '';
  for (const c of (x || '').split(',')) { if (cur && /^\s*(?:and\s+)?\d{1,2}[a-z]?\s*(?:over\b|ovr\b|w\/)/.test(c) && /\bover\b|\bovr\b|\bw\/|\b(?:across|atb|wps|best|win|place|show)\b/.test(cur)) { out.push(cur); cur = c; } else cur = cur ? `${cur},${c}` : c; }
  return [...out, cur];
}).map((x) => x.trim()).filter(Boolean);

function readMulti(word, start, body, key, raw) {
  const w = word.replace(/\s+/g, ' '), count = /double|dd/.test(w) ? 2 : +w.match(/\d/)[0], name = count === 2 ? (/late/.test(w) ? 'late double' : 'double') : `Pick ${count}`;
  let b = body, s = start;
  if (s != null) b = b.replace(/^\s*(?:-|to|thru|through)\s*r?\d{1,2}\b/, '');   // "races 4-6"
  else { const h = b.match(/^[\s:(]*(?:starting\s+)?(?:in\s+|on\s+|at\s+)?(\d{1,2})(?:\s*(?:-|to|thru|through)\s*\d{1,2})*\s*(?:\)\s*:?|:)/); if (h) { s = +h[1]; b = b.slice(h[0].length); } }
  const m = money(b), legs = m.rest.split(/\/|\bwith\b|\bw\/|\bthen\b/).map((x) => once(nums(x)));
  if (legs.length !== count || legs.some((l) => !l.length)) return { key, err: `A ${name} needs ${count} races, with a slash between them, like ${count === 2 ? '6 / 5' : '3 / 1 / 4, 6'}`, raw };
  return { key, multi: count, late: /late/.test(w), start: s, legs, amount: m.amount, raw };
}

export function readTyped(text, tracks, cur) {
  const out = []; let key = cur, n = null;
  // "Dover: race 2 …" switches tracks. Any word of a loaded track's name, four letters or more
  const names = tracks.flatMap((t) => t.name.toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/).filter((w) => w.length >= 4 && !/^(raceway|downs|park|harness|casino|racetrack|racing|fair)$/.test(w)).map((w) => [w, t.key]));
  const s = String(text || '').toLowerCase().replace(/[–—]/g, '-').replace(/…|\.{2,}/g, '\n').replace(/[’‘]/g, "'").replace(/\br\s*(\d{1,2})\s*[-)]\s*(?=\d{1,2}[a-z]?\s*over)/g, 'r$1: ');
  for (const line0 of s.split(/\n/)) {
    let line = line0;
    const re = new RegExp(`(${RACE})|(${MULTI})${names.length ? `|\\b(?:at\\s+)?(${names.map(([w]) => w).join('|')})(?:'s)?\\b(?:\\s+(?:today|tonight))?(?:\\s+(?:raceway|downs|park))?` : ''}`, 'g');
    const marks = [...line.matchAll(re)]; let at = 0, head = {};
    const flush = (end) => {
      const body = line.slice(at, end), raw = body.trim();
      if (head.multi) { out.push(readMulti(head.multi, head.race ?? null, body.replace(/^[\s:,.]+/, (x) => (/\(/.test(x) ? x : '')), key, `${head.multi}${head.race != null ? ` race ${head.race}` : ''} ${raw}`.trim())); return; }
      let prev = null;
      for (const f of cutBets(body.replace(/^[\s:,.)\-]+/, ''))) {
        if (!/[a-z\d]/.test(f)) continue;
        if (n == null) { if (/\d/.test(f)) out.push({ key, n, err: 'Which race?', raw: f }); continue; }
        const g = readBet(f, prev); if (!g) continue;
        if (g.err) { out.push({ key, n, err: g.err, raw: f }); prev = null; continue; }
        if (g.more) {   // the same horses in another kind of bet; if the first had no kind, this names it
          const b = build(g.kinds, g.box, prev.src.over, prev.src.legs, g.amount);
          if (b.err) { out.push({ key, n, err: b.err, raw: f }); continue; }
          if (prev.plain) { out.splice(prev.i, prev.c); prev.plain = false; }
          out.push(...b.bets.map((x) => ({ key, n, ...x, raw: f }))); continue;
        }
        prev = { ...g, i: out.length, c: g.bets.length }; out.push(...g.bets.map((x) => ({ key, n, ...x, raw: f })));
      }
    };
    for (const m of marks) {
      const gap = line.slice(at, m.index), blank = !/[a-z\d]/.test(gap.replace(/\b(?:in|on|at|starting|starts|the|and|i|would|say|have|today|tonight)\b/g, ''));
      if (!blank) { flush(m.index); head = {}; }
      if (m[3]) { key = names.find(([w]) => w === m[3])[1]; n = null; head = {}; } else if (m[1]) { n = +m[1].match(/\d+/)[0]; head.race = n; } else head.multi = m[2];
      if (m[1] && head.multi && !blank) head = { race: n };
      at = m.index + m[0].length;
    }
    if (/[a-z\d]/.test(line.slice(at)) || head.multi) flush(line.length);
  }
  return out;
}
